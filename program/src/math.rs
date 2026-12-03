use crate::errors::VarryError;
use anchor_lang::prelude::*;

pub const PPM_SCALE: i128 = 1_000_000;
pub const MAX_RETURN_PPM: i128 = 1_000_000;
pub const MIN_RETURN_PPM: i128 = -1_000_000;
pub const MAX_SAMPLE_AGE_SEC: i64 = 45;
pub const MIN_SAMPLE_AGE_SEC: i64 = -10;
pub const MAX_GAP_SEC: i64 = 45;
pub const DEFAULT_MAX_POSITION_SIZE: u64 = 100_000_000; // 0.1 SOL

pub struct ParsedPriceUpdate {
    pub price: i64,
    pub exponent: i32,
    pub publish_time: i64,
}

/// Parse 134-byte Pyth PriceUpdateV2 layout by verified byte offsets:
/// 0..8:   discriminator
/// 8..40:  write_authority
/// 40:     verification_level (1 = Full)
/// 41..73: feed_id
/// 73..81: price (i64 LE)
/// 81..89: conf (u64 LE)
/// 89..93: exponent (i32 LE)
/// 93..101: publish_time (i64 LE)
pub fn parse_price_update_v2(data: &[u8]) -> Result<ParsedPriceUpdate> {
    require!(data.len() >= 133, VarryError::InvalidFeedData);
    require!(data[40] == 1, VarryError::NotFullVerification);

    let price = i64::from_le_bytes(
        data[73..81]
            .try_into()
            .map_err(|_| VarryError::InvalidFeedData)?,
    );
    let exponent = i32::from_le_bytes(
        data[89..93]
            .try_into()
            .map_err(|_| VarryError::InvalidFeedData)?,
    );
    let publish_time = i64::from_le_bytes(
        data[93..101]
            .try_into()
            .map_err(|_| VarryError::InvalidFeedData)?,
    );

    require!(price > 0, VarryError::InvalidPrice);

    Ok(ParsedPriceUpdate {
        price,
        exponent,
        publish_time,
    })
}

/// r_k = clamp(trunc(((P_k - P_{k-1}) * 1,000,000) / P_{k-1}), -1_000_000, 1_000_000)
pub fn compute_return_ppm(p_prev: i64, p_curr: i64) -> Result<i128> {
    require!(p_prev > 0 && p_curr > 0, VarryError::InvalidPrice);
    let p0 = p_prev as i128;
    let p1 = p_curr as i128;
    let num = (p1 - p0)
        .checked_mul(PPM_SCALE)
        .ok_or(VarryError::MathOverflow)?;
    let raw = num / p0;
    Ok(raw.clamp(MIN_RETURN_PPM, MAX_RETURN_PPM))
}

/// pnl_long = trunc(S * (clamp(RV, 0, 4K) - K) / K)
pub fn compute_long_pnl(size: u64, rv: u128, strike_k: u128) -> Result<i128> {
    require!(strike_k > 0, VarryError::InvalidMarketParams);
    let cap_c = strike_k.checked_mul(4).ok_or(VarryError::MathOverflow)?;
    let clamped_rv = rv.min(cap_c);
    let delta: i128 = (clamped_rv as i128) - (strike_k as i128);
    let num = (size as i128)
        .checked_mul(delta)
        .ok_or(VarryError::MathOverflow)?;
    Ok(num / (strike_k as i128))
}

pub fn compute_payout(side: u8, size: u64, rv: u128, strike_k: u128) -> Result<u64> {
    let pnl_long = compute_long_pnl(size, rv, strike_k)?;
    let s = size as i128;
    let payout_i128 = if side == 0 {
        s + pnl_long
    } else {
        3 * s - pnl_long
    };
    u64::try_from(payout_i128.max(0)).map_err(|_| error!(VarryError::MathOverflow))
}

/// Worst-case net liability the vault must cover for a market with (long_s, short_s):
/// At f = -1: total payout = 4 * short_s
/// At f = +3: total payout = 4 * long_s
/// User collateral in market = long_s + 3 * short_s
/// Required from vault = max(4 * long_s, 4 * short_s).saturating_sub(long_s + 3 * short_s)
pub fn market_vault_liability(long_s: u64, short_s: u64) -> Result<u64> {
    let worst_minus1 = (short_s as u128) * 4;
    let worst_plus3 = (long_s as u128) * 4;
    let worst_payout = worst_minus1.max(worst_plus3);
    let user_collateral = (long_s as u128) + 3 * (short_s as u128);
    let needed = worst_payout.saturating_sub(user_collateral);
    u64::try_from(needed).map_err(|_| error!(VarryError::MathOverflow))
}
