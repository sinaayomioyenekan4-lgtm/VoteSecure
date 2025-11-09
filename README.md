# 🗳️ VoteSecure: Secure Blockchain E-Voting with Verifiable Ballots & Instant Audits

Welcome to **VoteSecure** – the ultimate Web3 solution for trustless, tamper-proof elections on the Stacks blockchain!  

This project solves **real-world election fraud, voter suppression, lack of transparency, and painfully slow audits** that plague traditional voting systems. Whether it's DAO governance, community polls, corporate boards, or even national elections, VoteSecure delivers immutable records, cryptographic verifiability, and instant public audits – all powered by Clarity smart contracts on Bitcoin-secured Stacks.

No more "trust us" from central authorities. Every vote is provable, every tally is reproducible, and anyone can verify the entire process in seconds.

## ✨ Features
🗳️ Create unlimited elections with custom rules  
👥 Eligibility gating (STX balance, NFT ownership, allowlist, or SIP-010 token)  
🔐 Double-voting prevention + voter anonymity options via commitments  
⏱ Phased timeline: Registration → Voting → Reveal → Tally  
📊 Live dashboards + instant cryptographic proofs of correct tally  
🔍 Full on-chain audit trail – exportable for independent verification  
⚔️ Built-in dispute resolution with staking/slashing  
🛡️ 100% Clarity – no re-entrancy, overflow, or hidden bugs  
🔗 Bitcoin finality – votes settled on the most secure blockchain

## 🛠 How It Works

### For Election Creators (Admins/DAOs)
- Call `create-election` on the factory with:
  - Title & description
  - Candidate list (or yes/no referendum)
  - Phase timestamps
  - Eligibility rules (e.g., "must hold >= 1000 STX")
- Get a unique election ID and deployed contract address instantly
- Optionally delegate admin rights via multisig

### For Voters
- Register during registration phase → address added to voter roll
- During voting phase:
  - Option A (public): `cast-vote` with candidate ID
  - Option B (private): `commit-vote` with keccak256(vote + salt), then `reveal-vote` after voting closes
- One person = one vote enforced on-chain

### For Verifiers & Auditors
- Anyone can call `verify-tally-proof` → returns Merkle proof + ZK-style verification (via hash chains)
- `export-audit-log` → full CSV of every action with timestamps
- `challenge-result` → stake STX to open dispute, resolved by governance or oracle

Boom! Results you can trust, auditable by anyone with a browser.

## 🏗 Architecture – 9 Modular Smart Contracts (All in Clarity)

Designed for maximum security, upgradability via factory pattern, and clear separation of concerns:

1. **election-factory.clar**  
   Deploy new elections, track all active/past elections, proxy upgrades.

2. **election-core.clar**  
   Stores election metadata, phase management, admin controls, events.

3. **eligibility-gate.clar**  
   Pluggable module – checks STX balance, SIP-010 tokens, NFTs, or allowlists.

4. **voter-registry.clar**  
   Maps addresses → voting weight, prevents double registration, supports delegation.

5. **commitment-manager.clar**  
   Handles commit/reveal phase for voter privacy (keccak256 + salt).

6. **ballot-box.clar**  
   Secure vote storage, double-vote protection, encrypted blob support.

7. **tally-engine.clar**  
   Final tally with Merkle-tree proofs, quadratic voting option, winner declaration.

8. **audit-trail.clar**  
   Immutable append-only log of every action (register, vote, commit, reveal, dispute).

9. **dispute-resolver.clar**  
   Stake-based challenges, time-locked resolution, automatic slashing of bad actors.