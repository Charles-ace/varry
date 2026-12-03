use anchor_lang::prelude::*;

pub const SIDE_LONG: u8 = 0;
pub const SIDE_SHORT: u8 = 1;

pub const DEMO_FEED_SIZE: usize = 134;

#[account]
pub struct Vault {
    pub admin: Pubkey,
    pub locked_worst_case: u64,
    pub max_position_size: u64,
    pub bump: u8,
}

impl Vault {
    pub const SPACE: usize = 8 + 32 + 8 + 8 + 1;
}

#[account]
pub struct Market {
    pub market_id: u64,
    pub admin: Pubkey,
    pub feed_account: Pubkey,
    pub expected_owner: Pubkey,
    pub expected_exponent: i32,
    pub epoch_start: i64,
    pub epoch_end: i64,
    pub strike_k: u128,
    pub n_min: u32,
    pub is_demo: bool,
    pub sample_count: u32,
    pub last_price: i64,
    pub last_publish_time: i64,
    pub has_sample: bool,
    pub sum_r_sq: u128,
    pub rv: u128,
    pub is_void: bool,
    pub is_settled: bool,
    pub total_long_size: u64,
    pub total_short_size: u64,
    pub vault_reserved: u64,
    pub max_age_sec: i64,
    pub max_gap_sec: i64,
    pub first_publish_time: i64,
    pub position_count: u32,
    pub bump: u8,
}

impl Market {
    pub const SPACE: usize = 8  // discriminator
        + 8   // market_id
        + 32  // admin
        + 32  // feed_account
        + 32  // expected_owner
        + 4   // expected_exponent
        + 8   // epoch_start
        + 8   // epoch_end
        + 16  // strike_k
        + 4   // n_min
        + 1   // is_demo
        + 4   // sample_count
        + 8   // last_price
        + 8   // last_publish_time
        + 1   // has_sample
        + 16  // sum_r_sq
        + 16  // rv
        + 1   // is_void
        + 1   // is_settled
        + 8   // total_long_size
        + 8   // total_short_size
        + 8   // vault_reserved
        + 8   // max_age_sec
        + 8   // max_gap_sec
        + 8   // first_publish_time
        + 4   // position_count
        + 1;  // bump
}

#[account]
pub struct Position {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub side: u8,
    pub size: u64,
    pub collateral: u64,
    pub claimed: bool,
    pub bump: u8,
}

impl Position {
    pub const SPACE: usize = 8 + 32 + 32 + 1 + 8 + 8 + 1 + 1;
}
