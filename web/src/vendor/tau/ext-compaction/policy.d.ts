import type { ChatTransport, CompactionResult, SessionEntry, TauAbortSignal, Usage } from "@yophon/tau-kernel";
import type { Complete } from "@yophon/tau-providers";
import { type CompactionPreparation, type CompactionSettings } from "./compaction.js";
import type { CompactionReason } from "./events.js";
import type { ContextUsage } from "./usage.js";
/** What a compaction hands the policy (was the kernel's CompactorRequest, P67). */
export interface CompactorRequest {
    reason: CompactionReason;
    customInstructions?: string;
    signal?: TauAbortSignal;
    /** Bound to this compaction: its signal and its retry events. */
    complete: Complete;
    /** The agent model's context window and output limit (AgentOptions.model). */
    contextWindow?: number;
    maxOutputTokens?: number;
}
/** What a branch summary hands the policy (after session_before_tree, when no handler supplied one). */
export interface BranchSummaryRequest {
    /** The entries the navigation leaves behind, oldest first. */
    entries: readonly SessionEntry[];
    customInstructions?: string;
    replaceInstructions?: boolean;
    signal: TauAbortSignal;
    /** Bound to this navigation: its signal and its retry events. */
    complete: Complete;
    contextWindow?: number;
    maxOutputTokens?: number;
}
/**
 * How the context is kept within the window (was the kernel's Compactor seam, P67): the policy
 * decides whether, where to cut and what to say; createCompaction() decides when and records what
 * comes back. `P` is the policy's own preparation, handed to session_before_compact handlers as it is.
 */
export interface Compactor<P = unknown> {
    /** Before each turn: compact now (reason "threshold")? Absent: only requested and overflow compactions. */
    shouldCompact?(usage: ContextUsage): boolean;
    /** Tokens a compaction keeps free at this window: Compaction.usage().reserveTokens (read's allow_large). */
    reserveTokens?(contextWindow: number): number;
    /** What to summarize on this path (root first); undefined = nothing to compact, and no event fires. */
    prepare(path: readonly SessionEntry[], options: {
        contextWindow?: number;
    }): P | undefined;
    /** Summarize a preparation. Never writes: createCompaction() checks and records the result. */
    compact(preparation: P, request: CompactorRequest): Promise<CompactionResult>;
    /** The summary of the branch a navigation leaves. Absent: navigation moves without one. */
    summarizeBranch?(request: BranchSummaryRequest): Promise<{
        summary: string;
        details?: unknown;
        usage?: Usage;
    }>;
}
/** P53c (yo-agent's YO_COMPACT_MODEL): a separate model for summaries (compaction, turn prefixes, branch summaries). */
export interface SummaryModel {
    transport: ChatTransport;
    model: string;
    /** Its output cap, for the summary request's max_tokens (pi 1.4); absent: the reserve-based size. */
    maxOutputTokens?: number;
}
export interface CompactorOptions {
    /** Compaction thresholds (pi's compaction settings; P40c's settings file). Auto-compaction also needs the model's context window. */
    settings?: Partial<CompactionSettings>;
    /** pi's branchSummary.reserveTokens (P40c): tokens kept free when a branch is summarized; default the compaction's. */
    branchSummary?: {
        reserveTokens?: number;
    };
    /** Summaries go to this model instead of the agent's (P53c). */
    summaryModel?: SummaryModel;
}
/**
 * pi's compaction policy: a threshold of the window minus reserveTokens, a cut that keeps
 * about keepRecentTokens, structured (iteratively updated) summaries with the files read and
 * changed, split turns, and branch summaries. Small windows scale both budgets down (tau).
 */
export declare function createCompactor(options?: CompactorOptions): Compactor<CompactionPreparation>;
