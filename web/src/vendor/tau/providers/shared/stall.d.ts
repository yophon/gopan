import { type Platform } from "@yophon/tau-kernel";
export declare const DEFAULT_STALL_TIMEOUT_MS = 120000;
/**
 * Race a pending step against the stall clock. Losers are always cleaned up:
 * the sleep is aborted when the step wins, and a timed-out step's eventual
 * rejection is marked handled so it cannot become an unhandled rejection.
 * Exported for alternative transports (P16) so they share the same watchdog.
 */
export declare function withStallTimeout<T>(step: Promise<T>, platform: Platform, stallTimeoutMs: number | undefined, what: string): Promise<T>;
