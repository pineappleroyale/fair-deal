import {
  DRAND_QUICKNET_GENESIS_TIME,
  DRAND_QUICKNET_PERIOD,
  FAIR_DEAL_COMMIT_LEAD_MS,
} from "./constants.js";

const GENESIS_MS = DRAND_QUICKNET_GENESIS_TIME * 1000;
const PERIOD_MS = DRAND_QUICKNET_PERIOD * 1000;

const assertRound = (round: number): void => {
  if (!Number.isSafeInteger(round) || round < 1) {
    throw new RangeError(`drand round must be a positive safe integer, got ${round}.`);
  }
};

/**
 * Latest quicknet round published at Unix time `t` (seconds, may be fractional):
 * `roundAt(t) = floor((t − genesis) / period) + 1`.
 */
export function roundAt(t: number): number {
  if (!Number.isFinite(t) || t < DRAND_QUICKNET_GENESIS_TIME) {
    throw new RangeError(`roundAt expects a Unix time at or after the quicknet genesis, got ${t}.`);
  }
  return Math.floor((t - DRAND_QUICKNET_GENESIS_TIME) / DRAND_QUICKNET_PERIOD) + 1;
}

/** Publication time of quicknet round `round`, in Unix seconds: `genesis + (round − 1) × period`. */
export function timeOf(round: number): number {
  assertRound(round);
  return DRAND_QUICKNET_GENESIS_TIME + (round - 1) * DRAND_QUICKNET_PERIOD;
}

/**
 * drand round committed for a round created at `commitTimeMs` (Unix milliseconds, §4.2):
 * `roundAt((commitTimeMs + FAIR_DEAL_COMMIT_LEAD_MS) / 1000) + 1`, computed in integer milliseconds.
 */
export function selectDrandRound(commitTimeMs: number): number {
  if (!Number.isSafeInteger(commitTimeMs)) {
    throw new RangeError(`commitTimeMs must be an integer number of milliseconds, got ${commitTimeMs}.`);
  }
  const elapsedMs = commitTimeMs + FAIR_DEAL_COMMIT_LEAD_MS - GENESIS_MS;
  if (elapsedMs < 0) {
    throw new RangeError("commitTimeMs is before the quicknet genesis.");
  }
  return Math.floor(elapsedMs / PERIOD_MS) + 2;
}
