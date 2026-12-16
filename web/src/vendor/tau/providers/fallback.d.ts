/** What a failure was, for deciding whether to switch. */
export type FallbackReason = "rate_limit" | "overloaded" | "network" | "auth" | "billing";
export declare const FALLBACK_REASONS: readonly FallbackReason[];
/** Classify a failure: an HTTP status when there is one, else the message. Undefined: do not switch. */
export declare function fallbackReasonOf(failure: unknown): FallbackReason | undefined;
