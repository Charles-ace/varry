use anchor_lang::prelude::*;
use anchor_lang::system_program;

pub mod errors;
pub mod math;
pub mod state;

use errors::VarryError;
use math::{
    compute_payout, compute_return_ppm, market_vault_liability, parse_price_update_v2,
    DEFAULT_MAX_POSITION_SIZE, MIN_SAMPLE_AGE_SEC,
};
use state::{Market, Position, Vault, DEMO_FEED_SIZE, SIDE_LONG, SIDE_SHORT};

declare_id!("C5rQCQv5qZHbhriXegmY55p2VgVXAEsBCHxXLSbLaQfi");

#[program]
pub mod varry {
    use super::*;

    pub fn initialize_vault(ctx: Context<InitializeVault>, seed_lamports: u64) -> Result<()> {
        let vault = &mut ctx.accounts.vault;
        vault.admin = ctx.accounts.admin.key();
        vault.locked_worst_case = 0;
        vault.max_position_size = DEFAULT_MAX_POSITION_SIZE;
        vault.bump = ctx.bumps.vault;

        if seed_lamports > 0 {
            let cpi_ctx = CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.admin.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                },
            );
            system_program::transfer(cpi_ctx, seed_lamports)?;
        }
        Ok(())
    }

    pub fn create_market(
        ctx: Context<CreateMarket>,
        market_id: u64,
        feed_account: Pubkey,
        expected_owner: Pubkey,
        expected_exponent: i32,
        epoch_start: i64,
        epoch_end: i64,
        strike_k: u128,
        n_min: u32,
        is_demo: bool,
        max_age_sec: i64,
        max_gap_sec: i64,
    ) -> Result<()> {
        require!(epoch_end > epoch_start, VarryError::InvalidMarketParams);
        require!(strike_k > 0, VarryError::InvalidMarketParams);
        require!(n_min > 0, VarryError::InvalidMarketParams);
        require!(max_age_sec > 0 && max_gap_sec > 0, VarryError::InvalidMarketParams);

        let market = &mut ctx.accounts.market;
        market.market_id = market_id;
        market.admin = ctx.accounts.admin.key();
        market.feed_account = feed_account;
        market.expected_owner = expected_owner;
        market.expected_exponent = expected_exponent;
        market.epoch_start = epoch_start;
        market.epoch_end = epoch_end;
        market.strike_k = strike_k;
        market.n_min = n_min;
        market.is_demo = is_demo;
        market.sample_count = 0;
        market.last_price = 0;
        market.last_publish_time = 0;
        market.has_sample = false;
        market.sum_r_sq = 0;
        market.rv = 0;
        market.is_void = false;
        market.is_settled = false;
        market.total_long_size = 0;
        market.total_short_size = 0;
        market.vault_reserved = 0;
        market.max_age_sec = max_age_sec;
        market.max_gap_sec = max_gap_sec;
        market.first_publish_time = 0;
        market.position_count = 0;
        market.bump = ctx.bumps.market;
        Ok(())
    }

    pub fn open_position(ctx: Context<OpenPosition>, side: u8, size: u64) -> Result<()> {
        require!(side == SIDE_LONG || side == SIDE_SHORT, VarryError::InvalidSide);
        require!(size > 0, VarryError::NonPositiveSize);

        let vault = &mut ctx.accounts.vault;
        let market = &mut ctx.accounts.market;
        require!(size <= vault.max_position_size, VarryError::ExceedsMaxPositionSize);

        let now = Clock::get()?.unix_timestamp;
        require!(now < market.epoch_start, VarryError::EpochAlreadyStarted);

        let collateral = if side == SIDE_LONG {
            size
        } else {
            size.checked_mul(3).ok_or(VarryError::MathOverflow)?
        };

        let new_long = if side == SIDE_LONG {
            market
                .total_long_size
                .checked_add(size)
                .ok_or(VarryError::MathOverflow)?
        } else {
            market.total_long_size
        };
        let new_short = if side == SIDE_SHORT {
            market
                .total_short_size
                .checked_add(size)
                .ok_or(VarryError::MathOverflow)?
        } else {
            market.total_short_size
        };

        let new_position_count = market
            .position_count
            .checked_add(1)
            .ok_or(VarryError::MathOverflow)?;
        let new_reserved = market_vault_liability(new_long, new_short)?
            .checked_add(new_position_count as u64)
            .ok_or(VarryError::MathOverflow)?;
        let old_reserved = market.vault_reserved;

        let rent_min = Rent::get()?.minimum_balance(Vault::SPACE);
        let vault_lamports = vault.to_account_info().lamports();
        let available_including_old = vault_lamports
            .saturating_sub(rent_min)
            .saturating_sub(vault.locked_worst_case.saturating_sub(old_reserved));
        require!(
            available_including_old >= new_reserved,
            VarryError::ExceedsVaultSolvency
        );

        let cpi_ctx = CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.user.to_account_info(),
                to: market.to_account_info(),
            },
        );
        system_program::transfer(cpi_ctx, collateral)?;

        vault.locked_worst_case = vault
            .locked_worst_case
            .saturating_sub(old_reserved)
            .checked_add(new_reserved)
            .ok_or(VarryError::MathOverflow)?;
        market.vault_reserved = new_reserved;
        market.total_long_size = new_long;
        market.total_short_size = new_short;
        market.position_count = new_position_count;

        let pos = &mut ctx.accounts.position;
        pos.market = market.key();
        pos.owner = ctx.accounts.user.key();
        pos.side = side;
        pos.size = size;
        pos.collateral = collateral;
        pos.claimed = false;
        pos.bump = ctx.bumps.position;

        Ok(())
    }

    pub fn post_sample(ctx: Context<PostSample>) -> Result<()> {
        let market = &mut ctx.accounts.market;
        require!(!market.is_settled, VarryError::AlreadySettled);

        let feed_info = &ctx.accounts.feed_account;
        require_keys_eq!(feed_info.key(), market.feed_account, VarryError::WrongFeedAccount);
        require_keys_eq!(*feed_info.owner, market.expected_owner, VarryError::WrongFeedOwner);

        let data = feed_info.try_borrow_data()?;
        let parsed = parse_price_update_v2(&data)?;
        require!(
            parsed.exponent == market.expected_exponent,
            VarryError::ExponentMismatch
        );
        require!(
            parsed.publish_time >= market.epoch_start && parsed.publish_time < market.epoch_end,
            VarryError::OutsideEpochWindow
        );

        let now = Clock::get()?.unix_timestamp;
        let age = now
            .checked_sub(parsed.publish_time)
            .ok_or(VarryError::MathOverflow)?;
        require!(age <= market.max_age_sec, VarryError::StaleSample);
        require!(age >= MIN_SAMPLE_AGE_SEC, VarryError::FuturePublishTime);

        if market.has_sample {
            require!(
                parsed.publish_time > market.last_publish_time,
                VarryError::NonIncreasingPublishTime
            );
            let gap = parsed.publish_time - market.last_publish_time;
            if gap > market.max_gap_sec {
                market.is_void = true;
                market.last_price = parsed.price;
                market.last_publish_time = parsed.publish_time;
                market.sample_count = market
                    .sample_count
                    .checked_add(1)
                    .ok_or(VarryError::MathOverflow)?;
                return Ok(());
            }

            if !market.is_void {
                let r_k = compute_return_ppm(market.last_price, parsed.price)?;
                let r_sq = (r_k * r_k) as u128;
                market.sum_r_sq = market
                    .sum_r_sq
                    .checked_add(r_sq)
                    .ok_or(VarryError::MathOverflow)?;
            }
            market.last_price = parsed.price;
            market.last_publish_time = parsed.publish_time;
            market.sample_count = market
                .sample_count
                .checked_add(1)
                .ok_or(VarryError::MathOverflow)?;
        } else {
            market.has_sample = true;
            market.first_publish_time = parsed.publish_time;
            market.last_price = parsed.price;
            market.last_publish_time = parsed.publish_time;
            market.sample_count = 1;
        }

        Ok(())
    }

    pub fn settle(ctx: Context<Settle>) -> Result<()> {
        let vault = &mut ctx.accounts.vault;
        let market = &mut ctx.accounts.market;
        require!(!market.is_settled, VarryError::AlreadySettled);

        let now = Clock::get()?.unix_timestamp;
        let settle_time = market
            .epoch_end
            .checked_add(market.max_age_sec)
            .ok_or(VarryError::MathOverflow)?;
        require!(now >= settle_time, VarryError::EpochNotEnded);

        let n = market.sample_count.saturating_sub(1);
        let start_deadline = market
            .epoch_start
            .checked_add(market.max_gap_sec)
            .ok_or(VarryError::MathOverflow)?;
        let end_cutoff = market
            .epoch_end
            .checked_sub(market.max_gap_sec)
            .ok_or(VarryError::MathOverflow)?;
        let coverage_failed = market.sample_count == 0
            || market.first_publish_time > start_deadline
            || market.last_publish_time < end_cutoff;

        if market.is_void || n < market.n_min || coverage_failed {
            market.is_void = true;
            market.rv = 0;
        } else {
            let rv = market.sum_r_sq / (n as u128);
            market.rv = rv;

            let long_payout = if market.total_long_size > 0 {
                compute_payout(SIDE_LONG, market.total_long_size, rv, market.strike_k)?
            } else {
                0
            };
            let short_payout = if market.total_short_size > 0 {
                compute_payout(SIDE_SHORT, market.total_short_size, rv, market.strike_k)?
            } else {
                0
            };
            let dust = market.position_count as u64;
            let total_needed = long_payout
                .checked_add(short_payout)
                .and_then(|x| x.checked_add(dust))
                .ok_or(VarryError::MathOverflow)?;
            let user_collateral = market
                .total_long_size
                .checked_add(
                    market
                        .total_short_size
                        .checked_mul(3)
                        .ok_or(VarryError::MathOverflow)?,
                )
                .ok_or(VarryError::MathOverflow)?;

            if total_needed > user_collateral {
                let shortfall = total_needed - user_collateral;
                **vault.to_account_info().try_borrow_mut_lamports()? -= shortfall;
                **market.to_account_info().try_borrow_mut_lamports()? += shortfall;
            } else if user_collateral > total_needed {
                let surplus = user_collateral - total_needed;
                **market.to_account_info().try_borrow_mut_lamports()? -= surplus;
                **vault.to_account_info().try_borrow_mut_lamports()? += surplus;
            }
        }

        vault.locked_worst_case = vault.locked_worst_case.saturating_sub(market.vault_reserved);
        market.vault_reserved = 0;
        market.is_settled = true;

        Ok(())
    }

    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let market = &ctx.accounts.market;
        let pos = &mut ctx.accounts.position;
        require!(market.is_settled, VarryError::NotSettled);
        require!(!pos.claimed, VarryError::AlreadyClaimed);

        let payout = if market.is_void {
            pos.collateral
        } else {
            compute_payout(pos.side, pos.size, market.rv, market.strike_k)?
        };

        pos.claimed = true;
        if payout > 0 {
            **market.to_account_info().try_borrow_mut_lamports()? -= payout;
            **ctx.accounts.user.to_account_info().try_borrow_mut_lamports()? += payout;
        }
        Ok(())
    }

    pub fn init_demo_feed(ctx: Context<InitDemoFeed>) -> Result<()> {
        let rent = Rent::get()?.minimum_balance(DEMO_FEED_SIZE);
        let admin_key = ctx.accounts.admin.key();
        let seeds: &[&[u8]] = &[b"demo_feed", admin_key.as_ref(), &[ctx.bumps.demo_feed]];
        let signer_seeds = [seeds];
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.system_program.to_account_info(),
            system_program::CreateAccount {
                from: ctx.accounts.admin.to_account_info(),
                to: ctx.accounts.demo_feed.to_account_info(),
            },
            &signer_seeds,
        );
        system_program::create_account(cpi_ctx, rent, DEMO_FEED_SIZE as u64, &crate::ID)?;
        Ok(())
    }

    pub fn write_demo_feed(
        ctx: Context<WriteDemoFeed>,
        price: i64,
        exponent: i32,
        publish_time: i64,
        verification_level: u8,
    ) -> Result<()> {
        let mut data = ctx.accounts.demo_feed.try_borrow_mut_data()?;
        require!(data.len() >= DEMO_FEED_SIZE, VarryError::InvalidFeedData);

        data.fill(0);
        // 0..8: Pyth PriceUpdateV2 discriminator
        data[0..8].copy_from_slice(&[0x22, 0xf1, 0x23, 0x63, 0x9d, 0x7e, 0xf4, 0xcd]);
        // 8..40: write_authority
        data[8..40].copy_from_slice(ctx.accounts.admin.key().as_ref());
        // 40: verification_level (1 = Full)
        data[40] = verification_level;
        // 73..81: price (i64 LE)
        data[73..81].copy_from_slice(&price.to_le_bytes());
        // 89..93: exponent (i32 LE)
        data[89..93].copy_from_slice(&exponent.to_le_bytes());
        // 93..101: publish_time (i64 LE)
        data[93..101].copy_from_slice(&publish_time.to_le_bytes());

        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(
        init,
        payer = admin,
        space = Vault::SPACE,
        seeds = [b"vault"],
        bump
    )]
    pub vault: Account<'info, Vault>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateMarket<'info> {
    #[account(
        seeds = [b"vault"],
        bump = vault.bump,
        has_one = admin @ VarryError::Unauthorized
    )]
    pub vault: Account<'info, Vault>,
    #[account(
        init,
        payer = admin,
        space = Market::SPACE,
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump
    )]
    pub market: Account<'info, Market>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OpenPosition<'info> {
    #[account(
        mut,
        seeds = [b"vault"],
        bump = vault.bump
    )]
    pub vault: Account<'info, Vault>,
    #[account(
        mut,
        seeds = [b"market", market.market_id.to_le_bytes().as_ref()],
        bump = market.bump
    )]
    pub market: Account<'info, Market>,
    #[account(
        init,
        payer = user,
        space = Position::SPACE,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub user: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PostSample<'info> {
    #[account(
        mut,
        seeds = [b"market", market.market_id.to_le_bytes().as_ref()],
        bump = market.bump
    )]
    pub market: Account<'info, Market>,
    /// CHECK: Owner and key are verified against market.expected_owner and market.feed_account
    pub feed_account: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(
        mut,
        seeds = [b"vault"],
        bump = vault.bump
    )]
    pub vault: Account<'info, Vault>,
    #[account(
        mut,
        seeds = [b"market", market.market_id.to_le_bytes().as_ref()],
        bump = market.bump
    )]
    pub market: Account<'info, Market>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(
        mut,
        seeds = [b"market", market.market_id.to_le_bytes().as_ref()],
        bump = market.bump
    )]
    pub market: Account<'info, Market>,
    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump = position.bump,
        constraint = position.owner == user.key() @ VarryError::Unauthorized
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub user: Signer<'info>,
}

#[derive(Accounts)]
pub struct InitDemoFeed<'info> {
    #[account(
        seeds = [b"vault"],
        bump = vault.bump,
        has_one = admin @ VarryError::Unauthorized
    )]
    pub vault: Account<'info, Vault>,
    /// CHECK: PDA initialized with exact 134-byte PriceUpdateV2 layout owned by crate::ID
    #[account(
        mut,
        seeds = [b"demo_feed", admin.key().as_ref()],
        bump
    )]
    pub demo_feed: UncheckedAccount<'info>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct WriteDemoFeed<'info> {
    #[account(
        seeds = [b"vault"],
        bump = vault.bump,
        has_one = admin @ VarryError::Unauthorized
    )]
    pub vault: Account<'info, Vault>,
    /// CHECK: PDA owned by crate::ID holding 134-byte PriceUpdateV2-style mock feed
    #[account(
        mut,
        seeds = [b"demo_feed", admin.key().as_ref()],
        bump,
        owner = crate::ID @ VarryError::WrongFeedOwner
    )]
    pub demo_feed: UncheckedAccount<'info>,
    pub admin: Signer<'info>,
}
