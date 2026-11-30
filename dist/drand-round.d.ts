/**
 * Latest quicknet round published at Unix time `t` (seconds, may be fractional):
 * `roundAt(t) = floor((t − genesis) / period) + 1`.
 */
export declare function roundAt(t: number): number;
/** Publication time of quicknet round `round`, in Unix seconds: `genesis + (round − 1) × period`. */
export declare function timeOf(round: number): number;
/**
 * drand round committed for a round created at `commitTimeMs` (Unix milliseconds, §4.2):
 * `roundAt((commitTimeMs + FAIR_DEAL_COMMIT_LEAD_MS) / 1000) + 1`, computed in integer milliseconds.
 */
export declare function selectDrandRound(commitTimeMs: number): number;
