/** Identifier of the frozen dealing algorithm. Any change to it becomes a new identifier. */
export declare const FAIR_DEAL_ALGORITHM = "pineapple-deck-v1";
/** drand quicknet chain hash (League of Entropy). */
export declare const DRAND_QUICKNET_CHAIN_HASH = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
/** drand quicknet signature scheme: signatures on G1, public key on G2, unchained rounds. */
export declare const DRAND_QUICKNET_SCHEME = "bls-unchained-g1-rfc9380";
/** drand quicknet group public key (G2, compressed, 96 bytes). */
export declare const DRAND_QUICKNET_PUBLIC_KEY: string;
/** RFC 9380 hash-to-curve domain separation tag of the quicknet G1 signatures. */
export declare const DRAND_QUICKNET_SIGNATURE_DST = "BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_";
/** drand quicknet genesis time, in Unix seconds. Round 1 is published at this time. */
export declare const DRAND_QUICKNET_GENESIS_TIME = 1692803367;
/** drand quicknet period, in seconds. */
export declare const DRAND_QUICKNET_PERIOD = 3;
/** drand HTTP relays, in fallback order. Relays are untrusted transport: signatures are always verified. */
export declare const DRAND_RELAY_URLS: readonly string[];
/** Minimum delay, in milliseconds, between a round's commitment and its drand round. */
export declare const FAIR_DEAL_COMMIT_LEAD_MS = 3000;
/** Timeout, in milliseconds, of one drand relay request. */
export declare const DRAND_FETCH_TIMEOUT_MS = 2000;
/** Maximum wait, in milliseconds, for the drand round before a round's first deal. */
export declare const FAIR_DEAL_BEACON_MAX_WAIT_MS = 10000;
/** Proofs whose verification URL would exceed this many bytes are shared as a file instead. */
export declare const FAIR_DEAL_PROOF_URL_MAX_BYTES = 32768;
/** Number of rounds a device keeps in its local journal. */
export declare const FAIR_DEAL_JOURNAL_MAX_ROUNDS = 50;
/** `format` field of a proof file. */
export declare const FAIR_DEAL_PROOF_FORMAT = "fair-deal-proof";
/** `formatVersion` field of a proof file. */
export declare const FAIR_DEAL_PROOF_FORMAT_VERSION = 1;
