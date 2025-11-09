// voter-registry.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import { uintCV, someCV, noneCV } from "@stacks/transactions";

const ERR_UNAUTHORIZED = 100;
const ERR_ELECTION_NOT_FOUND = 101;
const ERR_INVALID_PHASE = 102;
const ERR_ALREADY_REGISTERED = 103;
const ERR_REGISTRATION_CLOSED = 104;
const ERR_VOTER_NOT_FOUND = 105;
const ERR_WEIGHT_ZERO = 106;
const ERR_DELEGATION_LOOP = 107;
const ERR_MAX_DELEGATIONS = 108;
const ERR_INVALID_DELEGATE = 109;

const PHASE_REGISTRATION = 0;
const PHASE_VOTING = 1;

interface Voter {
  weight: number;
  registeredAt: bigint;
  delegate: string | null;
  delegationDepth: number;
}

class VoterRegistryMock {
  private voters = new Map<string, Voter>();
  private totalWeights = new Map<number, number>();
  private delegationCount = new Map<number, number>();
  public blockHeight = 1000n;
  public sender = "ST1VOTER";
  public core = {
    getCurrentPhase: (id: number) => ({ ok: true, value: PHASE_REGISTRATION }),
    isAdmin: (id: number, user: string) => ({
      ok: true,
      value: user === "ST1ADMIN",
    }),
  };

  reset() {
    this.voters.clear();
    this.totalWeights.clear();
    this.delegationCount.clear();
    this.blockHeight = 1000n;
    this.sender = "ST1VOTER";
  }

  private key(electionId: number, voter: string) {
    return `${electionId}-${voter}`;
  }

  registerVoter(
    electionId: number,
    weight: number,
    delegate: string | null
  ): { ok: true; value: true } | { ok: false; value: number } {
    if (this.core.getCurrentPhase(electionId).value !== PHASE_REGISTRATION)
      return { ok: false, value: ERR_INVALID_PHASE };
    if (weight <= 0) return { ok: false, value: ERR_WEIGHT_ZERO };
    if (this.voters.has(this.key(electionId, this.sender)))
      return { ok: false, value: ERR_ALREADY_REGISTERED };
    if (delegate === this.sender)
      return { ok: false, value: ERR_INVALID_DELEGATE };

    let depth = 0;
    if (delegate) {
      const count = (this.delegationCount.get(electionId) || 0) + 1;
      if (count > 1000) return { ok: false, value: ERR_MAX_DELEGATIONS };
      this.delegationCount.set(electionId, count);
      depth = 1;
    }

    this.voters.set(this.key(electionId, this.sender), {
      weight,
      registeredAt: this.blockHeight,
      delegate,
      delegationDepth: depth,
    });
    this.totalWeights.set(
      electionId,
      (this.totalWeights.get(electionId) || 0) + weight
    );
    return { ok: true, value: true };
  }

  updateDelegate(
    electionId: number,
    newDelegate: string | null
  ): { ok: true; value: true } | { ok: false; value: number } {
    const key = this.key(electionId, this.sender);
    const voter = this.voters.get(key);
    if (!voter) return { ok: false, value: ERR_VOTER_NOT_FOUND };
    if (this.core.getCurrentPhase(electionId).value !== PHASE_REGISTRATION)
      return { ok: false, value: ERR_INVALID_PHASE };
    if (newDelegate === this.sender)
      return { ok: false, value: ERR_INVALID_DELEGATE };

    this.voters.set(key, {
      ...voter,
      delegate: newDelegate,
      delegationDepth: newDelegate ? 1 : 0,
    });
    return { ok: true, value: true };
  }

  adminRegisterVoter(
    electionId: number,
    voter: string,
    weight: number
  ): { ok: true; value: true } | { ok: false; value: number } {
    if (!this.core.isAdmin(electionId, this.sender).value)
      return { ok: false, value: ERR_UNAUTHORIZED };
    if (weight <= 0) return { ok: false, value: ERR_WEIGHT_ZERO };
    if (this.voters.has(this.key(electionId, voter)))
      return { ok: false, value: ERR_ALREADY_REGISTERED };

    this.voters.set(this.key(electionId, voter), {
      weight,
      registeredAt: this.blockHeight,
      delegate: null,
      delegationDepth: 0,
    });
    this.totalWeights.set(
      electionId,
      (this.totalWeights.get(electionId) || 0) + weight
    );
    return { ok: true, value: true };
  }

  getVoter(electionId: number, voter: string): Voter | null {
    return this.voters.get(this.key(electionId, voter)) || null;
  }

  getTotalRegistered(electionId: number): number {
    return this.totalWeights.get(electionId) || 0;
  }

  isRegistered(electionId: number, voter: string): boolean {
    return this.voters.has(this.key(electionId, voter));
  }
}

describe("voter-registry.clar", () => {
  let registry: VoterRegistryMock;

  beforeEach(() => {
    registry = new VoterRegistryMock();
    registry.reset();
  });

  it("registers voter with valid weight", () => {
    const result = registry.registerVoter(0, 100, null);
    expect(result.ok).toBe(true);
    const voter = registry.getVoter(0, "ST1VOTER");
    expect(voter?.weight).toBe(100);
    expect(registry.getTotalRegistered(0)).toBe(100);
  });

  it("rejects zero weight", () => {
    const result = registry.registerVoter(0, 0, null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_WEIGHT_ZERO);
  });

  it("prevents double registration", () => {
    registry.registerVoter(0, 100, null);
    const result = registry.registerVoter(0, 50, null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_REGISTERED);
  });

  it("allows delegate assignment", () => {
    registry.registerVoter(0, 100, "ST2DELEGATE");
    const voter = registry.getVoter(0, "ST1VOTER");
    expect(voter?.delegate).toBe("ST2DELEGATE");
    expect(voter?.delegationDepth).toBe(1);
  });

  it("rejects self-delegation", () => {
    const result = registry.registerVoter(0, 100, "ST1VOTER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DELEGATE);
  });

  it("enforces max 1000 delegations", () => {
    for (let i = 0; i < 1000; i++) {
      registry.sender = `STVOTER${i}`;
      registry.registerVoter(0, 1, "ST2DELEGATE");
    }
    registry.sender = "STVOTER1000";
    const result = registry.registerVoter(0, 1, "ST2DELEGATE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_DELEGATIONS);
  });

  it("allows delegate update", () => {
    registry.registerVoter(0, 100, null);
    const result = registry.updateDelegate(0, "ST2NEW");
    expect(result.ok).toBe(true);
    const voter = registry.getVoter(0, "ST1VOTER");
    expect(voter?.delegate).toBe("ST2NEW");
  });

  it("admin can register voter", () => {
    registry.sender = "ST1ADMIN";
    const result = registry.adminRegisterVoter(0, "ST2USER", 200);
    expect(result.ok).toBe(true);
    expect(registry.getVoter(0, "ST2USER")?.weight).toBe(200);
  });

  it("non-admin cannot use admin register", () => {
    registry.sender = "ST1HACKER";
    const result = registry.adminRegisterVoter(0, "ST2USER", 200);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("blocks registration after phase", () => {
    registry.core.getCurrentPhase = () => ({ ok: true, value: PHASE_VOTING });
    const result = registry.registerVoter(0, 100, null);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PHASE);
  });

  it("accurately tracks total weight", () => {
    registry.registerVoter(0, 100, null);
    registry.sender = "ST2VOTER";
    registry.registerVoter(0, 200, null);
    expect(registry.getTotalRegistered(0)).toBe(300);
  });
});
