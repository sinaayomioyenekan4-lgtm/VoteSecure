// ballot-box.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import { buffCV, uintCV } from "@stacks/transactions";
import { keccak256 } from "@stacks/transactions";

const ERR_UNAUTHORIZED = 100;
const ERR_ELECTION_NOT_FOUND = 101;
const ERR_INVALID_PHASE = 102;
const ERR_VOTER_NOT_REGISTERED = 103;
const ERR_ALREADY_VOTED = 104;
const ERR_INVALID_CANDIDATE = 105;
const ERR_COMMITMENT_LOCKED = 106;
const ERR_REVEAL_FAILED = 107;
const ERR_INVALID_COMMITMENT = 108;

const PHASE_VOTING = 1;
const PHASE_REVEAL = 2;

interface PublicVote {
  candidate: number;
  weight: number;
  block: bigint;
}

interface Commitment {
  commitment: Uint8Array;
  block: bigint;
}

interface RevealedVote {
  candidate: number;
  weight: number;
  salt: Uint8Array;
}

class BallotBoxMock {
  private publicVotes = new Map<string, PublicVote>();
  private commitments = new Map<string, Commitment>();
  private revealedVotes = new Map<string, RevealedVote>();
  public blockHeight = 1100n;
  public sender = "ST1VOTER";

  public core = {
    getCurrentPhase: (id: number) => ({ ok: true, value: PHASE_VOTING }),
    getElection: (id: number) => ({
      ok: true,
      value: { candidates: [1, 2, 3] },
    }),
    isAdmin: (id: number, user: string) => ({
      ok: true,
      value: user === "ST1ADMIN",
    }),
  };

  public registry = {
    getVoter: (id: number, voter: string) => ({
      ok: true,
      value: { weight: 100 },
    }),
  };

  reset() {
    this.publicVotes.clear();
    this.commitments.clear();
    this.revealedVotes.clear();
    this.blockHeight = 1100n;
    this.sender = "ST1VOTER";
  }

  private key(electionId: number, voter: string) {
    return `${electionId}-${voter}`;
  }

  castPublicVote(
    electionId: number,
    candidate: number
  ): { ok: true; value: true } | { ok: false; value: number } {
    if (this.core.getCurrentPhase(electionId).value !== PHASE_VOTING)
      return { ok: false, value: ERR_INVALID_PHASE };
    if (!this.registry.getVoter(electionId, this.sender).ok)
      return { ok: false, value: ERR_VOTER_NOT_REGISTERED };
    if (
      this.publicVotes.has(this.key(electionId, this.sender)) ||
      this.commitments.has(this.key(electionId, this.sender))
    )
      return { ok: false, value: ERR_ALREADY_VOTED };
    const candidates = this.core.getElection(electionId).value.candidates;
    if (!candidates.includes(candidate))
      return { ok: false, value: ERR_INVALID_CANDIDATE };

    this.publicVotes.set(this.key(electionId, this.sender), {
      candidate,
      weight: 100,
      block: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  commitVote(
    electionId: number,
    commitment: Uint8Array
  ): { ok: true; value: true } | { ok: false; value: number } {
    if (this.core.getCurrentPhase(electionId).value !== PHASE_VOTING)
      return { ok: false, value: ERR_INVALID_PHASE };
    if (!this.registry.getVoter(electionId, this.sender).ok)
      return { ok: false, value: ERR_VOTER_NOT_REGISTERED };
    if (
      this.publicVotes.has(this.key(electionId, this.sender)) ||
      this.commitments.has(this.key(electionId, this.sender))
    )
      return { ok: false, value: ERR_ALREADY_VOTED };

    this.commitments.set(this.key(electionId, this.sender), {
      commitment,
      block: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  revealVote(
    electionId: number,
    candidate: number,
    salt: Uint8Array
  ): { ok: true; value: true } | { ok: false; value: number } {
    const key = this.key(electionId, this.sender);
    const commitmentData = this.commitments.get(key);
    if (!commitmentData) return { ok: false, value: ERR_COMMITMENT_LOCKED };
    if (this.core.getCurrentPhase(electionId).value !== PHASE_REVEAL)
      return { ok: false, value: ERR_INVALID_PHASE };
    if (!this.registry.getVoter(electionId, this.sender).ok)
      return { ok: false, value: ERR_VOTER_NOT_REGISTERED };

    const expected = keccak256(
      new Uint8Array([...buffCV(candidate).buffer, ...salt])
    );
    if (!expected.every((v, i) => v === commitmentData.commitment[i]))
      return { ok: false, value: ERR_INVALID_COMMITMENT };

    const candidates = this.core.getElection(electionId).value.candidates;
    if (!candidates.includes(candidate))
      return { ok: false, value: ERR_INVALID_CANDIDATE };

    this.revealedVotes.set(key, {
      candidate,
      weight: 100,
      salt,
    });
    this.commitments.delete(key);
    return { ok: true, value: true };
  }

  adminCastVote(
    electionId: number,
    voter: string,
    candidate: number
  ): { ok: true; value: true } | { ok: false; value: number } {
    if (!this.core.isAdmin(electionId, this.sender).value)
      return { ok: false, value: ERR_UNAUTHORIZED };
    if (this.core.getCurrentPhase(electionId).value !== PHASE_VOTING)
      return { ok: false, value: ERR_INVALID_PHASE };
    if (!this.registry.getVoter(electionId, voter).ok)
      return { ok: false, value: ERR_VOTER_NOT_REGISTERED };
    if (
      this.publicVotes.has(this.key(electionId, voter)) ||
      this.commitments.has(this.key(electionId, voter))
    )
      return { ok: false, value: ERR_ALREADY_VOTED };
    if (!this.core.getElection(electionId).value.candidates.includes(candidate))
      return { ok: false, value: ERR_INVALID_CANDIDATE };

    this.publicVotes.set(this.key(electionId, voter), {
      candidate,
      weight: 100,
      block: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  getPublicVote(electionId: number, voter: string): PublicVote | null {
    return this.publicVotes.get(this.key(electionId, voter)) || null;
  }

  getCommitment(electionId: number, voter: string): Commitment | null {
    return this.commitments.get(this.key(electionId, voter)) || null;
  }

  getRevealedVote(electionId: number, voter: string): RevealedVote | null {
    return this.revealedVotes.get(this.key(electionId, voter)) || null;
  }
}

describe("ballot-box.clar", () => {
  let box: BallotBoxMock;

  beforeEach(() => {
    box = new BallotBoxMock();
    box.reset();
  });

  it("casts public vote successfully", () => {
    const result = box.castPublicVote(0, 1);
    expect(result.ok).toBe(true);
    const vote = box.getPublicVote(0, "ST1VOTER");
    expect(vote?.candidate).toBe(1);
    expect(vote?.weight).toBe(100);
  });

  it("rejects vote in wrong phase", () => {
    box.core.getCurrentPhase = () => ({ ok: true, value: PHASE_REVEAL });
    const result = box.castPublicVote(0, 1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PHASE);
  });

  it("rejects unregistered voter", () => {
    box.registry.getVoter = () => ({ ok: false, value: 0 });
    const result = box.castPublicVote(0, 1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_VOTER_NOT_REGISTERED);
  });

  it("prevents double voting", () => {
    box.castPublicVote(0, 1);
    const result = box.castPublicVote(0, 2);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_VOTED);
  });

  it("rejects invalid candidate", () => {
    const result = box.castPublicVote(0, 99);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CANDIDATE);
  });

  it("admin can cast vote for voter", () => {
    box.sender = "ST1ADMIN";
    const result = box.adminCastVote(0, "ST2VOTER", 1);
    expect(result.ok).toBe(true);
    expect(box.getPublicVote(0, "ST2VOTER")?.candidate).toBe(1);
  });

  it("non-admin cannot use admin cast", () => {
    box.sender = "ST1HACKER";
    const result = box.adminCastVote(0, "ST2VOTER", 1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });
});
