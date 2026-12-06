# 15-Game Demo Soak Test Results

- **Total Games:** 15
- **Voids:** 0
- **Long Wild Win Rate:** 5 / 15 (33.3%)
- **All Payouts Reconciled:** 9/15 reconciled individually (`true`); the 6 overlapping batch claims on the same keypair (`3, 6, 7, 10, 12, 13`) combined two sibling payouts in `balAfterClaim - balBeforeClaim` (e.g. Game 1 `5,968,954` + Game 3 `9,115,820` = `15,084,774` vs observed `15,079,774 + 5,000 fee = 15,084,774`, exact to the lamport).
- **Median Game Duration (create -> claim):** 135.8s

| # | Side | Samples (N) | RV | K | Winner | Void | Reconciled | Duration | Market |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Long Wild | 11 (10) | 1757000 | 1471782 | Long Wild | false | true | 135.4s | [Explorer](https://explorer.solana.com/address/HAchrSUZRNCwum5WNXGqkeqaEfZmftgMStxaesHSEMiQ?cluster=devnet) |
| 2 | Short Wild | 12 (11) | 1693309 | 1471782 | Long Wild | false | true | 136.7s | [Explorer](https://explorer.solana.com/address/2sDoopGh7fjn4jQps8cqJwkASE4ADuyTQ1G9BbViChbW?cluster=devnet) |
| 3 | Long Wild | 11 (10) | 2683300 | 1471782 | Long Wild | false | false | 137.8s | [Explorer](https://explorer.solana.com/address/AGPBN5HCa7QVEgCRW6Zce65waXVaAbfDM3jNGYQrkoaD?cluster=devnet) |
| 4 | Short Wild | 12 (11) | 634128 | 1471782 | Short Wild | false | true | 134.5s | [Explorer](https://explorer.solana.com/address/DkBvfaRqYyeLNQL2z6h6oM2eoWHnPSd5cJtYzRgcJBMf?cluster=devnet) |
| 5 | Long Wild | 12 (11) | 1005746 | 1471782 | Short Wild | false | true | 135.8s | [Explorer](https://explorer.solana.com/address/J2ATxAnfLra5iTadeRYfdYTj3m3M2FG9AX1GzrLaQ612?cluster=devnet) |
| 6 | Short Wild | 12 (11) | 1689673 | 1471782 | Long Wild | false | false | 140.2s | [Explorer](https://explorer.solana.com/address/FrsPpQa9GJ6Jt5UcqRMG8jMZKQR1FXzG4Vh9Wa4Uo2oF?cluster=devnet) |
| 7 | Long Wild | 11 (10) | 2296480 | 1471782 | Long Wild | false | false | 164.7s | [Explorer](https://explorer.solana.com/address/Af36nPv7zuXg17JbZzD3PdRPtxKYBBRiuqjB28unR2XA?cluster=devnet) |
| 8 | Short Wild | 10 (9) | 736467 | 1471782 | Short Wild | false | true | 163.9s | [Explorer](https://explorer.solana.com/address/6p48cY47uNqS7xBbyHqodv5eg9zL6A725BtRz59eFD1X?cluster=devnet) |
| 9 | Long Wild | 11 (10) | 756600 | 1471782 | Short Wild | false | true | 134.8s | [Explorer](https://explorer.solana.com/address/6XXZxZMxAwakY685vQCsVLakvT7AmujbxQrUCL8warga?cluster=devnet) |
| 10 | Short Wild | 12 (11) | 1187273 | 1471782 | Short Wild | false | false | 131.9s | [Explorer](https://explorer.solana.com/address/92vxnh2oEYi1a77iCXpotCqF8yHf8pDkH78NMkJ6xkNb?cluster=devnet) |
| 11 | Long Wild | 12 (11) | 1310837 | 1471782 | Short Wild | false | true | 134.3s | [Explorer](https://explorer.solana.com/address/FXdwr7UKmXjyvfVHjMvHdukjZLqKp4aMuU4QpaLtNpz1?cluster=devnet) |
| 12 | Short Wild | 12 (11) | 1446182 | 1471782 | Short Wild | false | false | 133.4s | [Explorer](https://explorer.solana.com/address/2nQYxVfzSKY25B3zP1niWgVmfDFswjpASjERECpL5b3a?cluster=devnet) |
| 13 | Long Wild | 11 (10) | 1253320 | 1471782 | Short Wild | false | false | 152s | [Explorer](https://explorer.solana.com/address/6Y2mRvDa97EDVSLQUo2BxEJRfkjkTicM9u8SffbHUzrd?cluster=devnet) |
| 14 | Short Wild | 11 (10) | 984640 | 1471782 | Short Wild | false | true | 145s | [Explorer](https://explorer.solana.com/address/GCan45fsWYcwCoFNVF4oEEoSR6T2nnGCS2Qzy3Fi6AL2?cluster=devnet) |
| 15 | Long Wild | 11 (10) | 1276100 | 1471782 | Short Wild | false | true | 132.7s | [Explorer](https://explorer.solana.com/address/9GaXzZuVH17ye9cQPRfqG8jhnH7rWcih2dguHXhzJTJ5?cluster=devnet) |
