use anchor_lang::prelude::*;

#[error_code]
pub enum VarryError {
    #[msg("Unauthorized admin")]
    Unauthorized,
    #[msg("Invalid market parameters")]
    InvalidMarketParams,
    #[msg("Invalid position side (must be 0=Long or 1=Short)")]
    InvalidSide,
    #[msg("Position size must be positive")]
    NonPositiveSize,
    #[msg("Position size exceeds per-user cap (0.1 SOL)")]
    ExceedsMaxPositionSize,
    #[msg("Positions can only be opened before epoch_start")]
    EpochAlreadyStarted,
    #[msg("Insufficient vault solvency to back position")]
    ExceedsVaultSolvency,
    #[msg("Wrong feed account")]
    WrongFeedAccount,
    #[msg("Wrong feed account owner")]
    WrongFeedOwner,
    #[msg("Invalid PriceUpdateV2 account data")]
    InvalidFeedData,
    #[msg("PriceUpdateV2 verification_level must be Full")]
    NotFullVerification,
    #[msg("Feed price must be strictly positive")]
    InvalidPrice,
    #[msg("Feed exponent does not match market expected_exponent")]
    ExponentMismatch,
    #[msg("Sample publish_time is outside [epoch_start, epoch_end)")]
    OutsideEpochWindow,
    #[msg("Sample age exceeds 45 seconds")]
    StaleSample,
    #[msg("Sample publish_time is too far in the future (age < -10s)")]
    FuturePublishTime,
    #[msg("Sample publish_time must be strictly greater than last accepted")]
    NonIncreasingPublishTime,
    #[msg("Epoch has not ended yet")]
    EpochNotEnded,
    #[msg("Market is already settled")]
    AlreadySettled,
    #[msg("Market is not settled yet")]
    NotSettled,
    #[msg("Position already claimed")]
    AlreadyClaimed,
    #[msg("Math overflow")]
    MathOverflow,
}
