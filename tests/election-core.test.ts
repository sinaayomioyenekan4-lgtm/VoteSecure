import { describe, it, expect, beforeEach } from "vitest";
import {
  Cl,
  ClarityType,
  uintCV,
  stringAsciiCV,
  stringUtf8CV,
  listCV,
  tupleCV,
  someCV,
  noneCV,
} from "@stacks/transactions";

const ERR_UNAUTHORIZED = 100;
const ERR_INVALID_PHASE = 101;
const ERR_PHASE_EXPIRED = 102;
const ERR_PHASE_NOT_STARTED = 103;
const ERR_ELECTION_NOT_FOUND = 104;
const ERR_INVALID_CANDIDATE = 105;
const ERR_INVALID_TIMESTAMP = 106;
const ERR_ALREADY_INITIALIZED = 107;
const ERR_NOT_INITIALIZED = 108;
const ERR_INVALID_ADMIN = 109;
const ERR_PHASE_LOCKED = 110;

const PHASE_REGISTRATION = 0;
const PHASE_VOTING = 1;
const PHASE_REVEAL = 2;
const PHASE_CLOSED = 3;

interface Election {
  title: string;
  description: string;
  candidates: number[];
  "phase-timings": {
    "registration-start": bigint;
    "registration-end": bigint;
    "voting-start": bigint;
    "voting-end": bigint;
    "reveal-end": bigint;
  };
  "current-phase": number;
  admin: string;
  "eligibility-contract": string;
  "created-at": bigint;
  finalized: boolean;
}

interface PhaseLog {
  phase: number;
  block: bigint;
  caller: string;
}

class ElectionCoreMock {
  private elections = new Map<number, Election>();
  private admins = new Map<number, string[]>();
  private phaseLogs = new Map<number, PhaseLog[]>();
  private nonce = 0;
  public blockHeight = 1000n;
  public sender = "ST1ADMIN";

  reset() {
    this.elections.clear();
    this.admins.clear();
    this.phaseLogs.clear();
    this.nonce = 0;
    this.blockHeight = 1000n;
    this.sender = "ST1ADMIN";
  }

  private validateTimestamps(timings: Election["phase-timings"]): boolean {
    return (
      timings["registration-start"] <= timings["registration-end"] &&
      timings["registration-end"] < timings["voting-start"] &&
      timings["voting-start"] < timings["voting-end"] &&
      timings["voting-end"] < timings["reveal-end"]
    );
  }

  initializeElection(
    title: string,
    description: string,
    candidates: number[],
    phaseTimings: Election["phase-timings"],
    eligibilityContract: string
  ): { ok: true; value: number } | { ok: false; value: number } {
    if (candidates.length === 0)
      return { ok: false, value: ERR_INVALID_CANDIDATE };
    if (phaseTimings["registration-start"] > this.blockHeight)
      return { ok: false, value: ERR_INVALID_TIMESTAMP };
    if (!this.validateTimestamps(phaseTimings))
      return { ok: false, value: ERR_INVALID_TIMESTAMP };

    const id = this.nonce++;
    this.elections.set(id, {
      title,
      description,
      candidates,
      "phase-timings": phaseTimings,
      "current-phase": PHASE_REGISTRATION,
      admin: this.sender,
      "eligibility-contract": eligibilityContract,
      "created-at": this.blockHeight,
      finalized: false,
    });
    this.admins.set(id, [this.sender]);
    this.phaseLogs.set(id, [
      {
        phase: PHASE_REGISTRATION,
        block: this.blockHeight,
        caller: this.sender,
      },
    ]);
    return { ok: true, value: id };
  }

  advancePhase(
    id: number,
    newPhase: number
  ): { ok: true; value: number } | { ok: false; value: number } {
    const election = this.elections.get(id);
    if (!election) return { ok: false, value: ERR_ELECTION_NOT_FOUND };
    if (election.finalized) return { ok: false, value: ERR_PHASE_LOCKED };

    const isAdmin =
      election.admin === this.sender ||
      (this.admins.get(id) || []).includes(this.sender);
    if (!isAdmin) return { ok: false, value: ERR_UNAUTHORIZED };

    const timings = election["phase-timings"];
    const now = this.blockHeight;

    if (newPhase === PHASE_VOTING) {
      if (election["current-phase"] !== PHASE_REGISTRATION)
        return { ok: false, value: ERR_INVALID_PHASE };
      if (now < timings["registration-end"])
        return { ok: false, value: ERR_PHASE_EXPIRED };
    } else if (newPhase === PHASE_REVEAL) {
      if (election["current-phase"] !== PHASE_VOTING)
        return { ok: false, value: ERR_INVALID_PHASE };
      if (now < timings["voting-end"])
        return { ok: false, value: ERR_PHASE_EXPIRED };
    } else if (newPhase === PHASE_CLOSED) {
      if (election["current-phase"] !== PHASE_REVEAL)
        return { ok: false, value: ERR_INVALID_PHASE };
      if (now < timings["reveal-end"])
        return { ok: false, value: ERR_PHASE_EXPIRED };
    } else {
      return { ok: false, value: ERR_INVALID_PHASE };
    }

    election["current-phase"] = newPhase;
    const log = this.phaseLogs.get(id) || [];
    log.push({ phase: newPhase, block: this.blockHeight, caller: this.sender });
    this.phaseLogs.set(id, log);
    return { ok: true, value: newPhase };
  }

  addAdmin(
    id: number,
    newAdmin: string
  ): { ok: true; value: true } | { ok: false; value: number } {
    const election = this.elections.get(id);
    if (!election) return { ok: false, value: ERR_ELECTION_NOT_FOUND };
    if (election.admin !== this.sender)
      return { ok: false, value: ERR_INVALID_ADMIN };

    const current = this.admins.get(id) || [];
    if (current.length >= 10) return { ok: false, value: ERR_UNAUTHORIZED };
    if (current.includes(newAdmin))
      return { ok: false, value: ERR_UNAUTHORIZED };

    this.admins.set(id, [...current, newAdmin]);
    return { ok: true, value: true };
  }

  finalizeElection(
    id: number
  ): { ok: true; value: true } | { ok: false; value: number } {
    const election = this.elections.get(id);
    if (!election) return { ok: false, value: ERR_ELECTION_NOT_FOUND };
    if (election["current-phase"] !== PHASE_CLOSED)
      return { ok: false, value: ERR_INVALID_PHASE };

    const isAdmin =
      election.admin === this.sender ||
      (this.admins.get(id) || []).includes(this.sender);
    if (!isAdmin) return { ok: false, value: ERR_UNAUTHORIZED };

    election.finalized = true;
    return { ok: true, value: true };
  }

  getElection(id: number): Election | null {
    return this.elections.get(id) || null;
  }

  getPhaseLog(id: number): PhaseLog[] {
    return this.phaseLogs.get(id) || [];
  }
}

describe("election-core.clar", () => {
  let core: ElectionCoreMock;

  beforeEach(() => {
    core = new ElectionCoreMock();
    core.reset();
  });

  it("initializes election with valid parameters", () => {
    const result = core.initializeElection(
      "DAO Vote 2025",
      "Elect next governance council",
      [1, 2, 3],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2ELIGIBILITY"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);

    const election = core.getElection(0);
    expect(election?.title).toBe("DAO Vote 2025");
    expect(election?.candidates).toEqual([1, 2, 3]);
    expect(election?.["current-phase"]).toBe(PHASE_REGISTRATION);
    expect(election?.admin).toBe("ST1ADMIN");
  });

  it("rejects invalid candidate list", () => {
    const result = core.initializeElection(
      "Empty",
      "No candidates",
      [],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2ELIGIBILITY"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CANDIDATE);
  });

  it("rejects invalid phase ordering", () => {
    const result = core.initializeElection(
      "Bad Order",
      "Wrong phases",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 900n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2ELIGIBILITY"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_TIMESTAMP);
  });

  it("advances from registration to voting", () => {
    core.initializeElection(
      "Test",
      "Desc",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2"
    );
    core.blockHeight = 1105n;
    const result = core.advancePhase(0, PHASE_VOTING);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(PHASE_VOTING);
    expect(core.getElection(0)?.["current-phase"]).toBe(PHASE_VOTING);
  });

  it("rejects advance if phase not ready", () => {
    core.initializeElection(
      "Test",
      "Desc",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2"
    );
    core.blockHeight = 1090n;
    const result = core.advancePhase(0, PHASE_VOTING);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PHASE_EXPIRED);
  });

  it("allows only admin to advance phase", () => {
    core.initializeElection(
      "Test",
      "Desc",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2"
    );
    core.blockHeight = 1105n;
    core.sender = "ST2HACKER";
    const result = core.advancePhase(0, PHASE_VOTING);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("adds secondary admin", () => {
    core.initializeElection(
      "Test",
      "Desc",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2"
    );
    const result = core.addAdmin(0, "ST2DELEGATE");
    expect(result.ok).toBe(true);
    core.sender = "ST2DELEGATE";
    core.blockHeight = 1105n;
    const advance = core.advancePhase(0, PHASE_VOTING);
    expect(advance.ok).toBe(true);
  });

  it("finalizes election only in closed phase", () => {
    core.initializeElection(
      "Test",
      "Desc",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2"
    );
    core.blockHeight = 1305n;
    core.advancePhase(0, PHASE_VOTING);
    core.advancePhase(0, PHASE_REVEAL);
    core.advancePhase(0, PHASE_CLOSED);
    const result = core.finalizeElection(0);
    expect(result.ok).toBe(true);
    expect(core.getElection(0)?.finalized).toBe(true);
  });

  it("logs all phase transitions", () => {
    core.initializeElection(
      "Test",
      "Desc",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2"
    );
    core.blockHeight = 1105n;
    core.advancePhase(0, PHASE_VOTING);
    core.blockHeight = 1205n;
    core.advancePhase(0, PHASE_REVEAL);
    core.blockHeight = 1305n;
    core.advancePhase(0, PHASE_CLOSED);
    const logs = core.getPhaseLog(0);
    expect(logs.length).toBe(4);
    expect(logs[1].phase).toBe(PHASE_VOTING);
    expect(logs[2].phase).toBe(PHASE_REVEAL);
    expect(logs[3].phase).toBe(PHASE_CLOSED);
  });

  it("enforces max 10 secondary admins", () => {
    core.initializeElection(
      "Test",
      "Desc",
      [1],
      {
        "registration-start": 1000n,
        "registration-end": 1100n,
        "voting-start": 1101n,
        "voting-end": 1200n,
        "reveal-end": 1300n,
      },
      "ST2"
    );
    for (let i = 0; i < 9; i++) {
      core.addAdmin(0, `ST2ADMIN${i}`);
    }
    const result = core.addAdmin(0, "ST2ADMIN10");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });
});
