import { type ContextUsageEstimate, type ExtensionContext, type ModelInfo, type ReadonlySessionManager, type SessionEntry, type SessionProjection } from "@yophon/tau-kernel";
/**
 * Estimate the projected context without trusting usage captured before a
 * later context edit or compaction on the branch (pi 1.2.0
 * estimateProjectedContextTokens): the kept tail of a compaction still carries
 * assistant usage from the pre-compaction context, and a /compact right below
 * the threshold would otherwise compact again on the next turn.
 */
export declare function estimateProjectedContextTokens(projection: SessionProjection, branchEntries: readonly SessionEntry[]): ContextUsageEstimate;
/**
 * The estimate, the model's window, and the tokens a compaction keeps free at that window
 * (`reserveTokens`, the policy's; absent without one): what Agent.getContextUsage() returned
 * until P74. The read tool's allow_large reads what is left between them (P49).
 */
export type ContextUsage = ContextUsageEstimate & {
    contextWindow?: number;
    reserveTokens?: number;
};
/** What a context estimate reads: an agent (its sessionManager() and modelInfo) or a handler's context. */
export type ContextSource = {
    sessionManager(): ReadonlySessionManager;
    readonly modelInfo: ModelInfo;
} | Pick<ExtensionContext, "sessionManager" | "modelInfo">;
/**
 * How full the context of `source` is now: the projected estimate and the model's window, with
 * `reserveTokens` when a reserve for that window is given (Compaction.usage passes the policy's).
 */
export declare function contextUsage(source: ContextSource, reserveFor?: (contextWindow: number) => number | undefined): ContextUsage;
