import { type Agent, type CompactionResult, type Extension, type ExtensionContext, type TauAbortSignal } from "@yophon/tau-kernel";
import { type RetrySettings } from "@yophon/tau-providers";
import type { BranchSummarizer } from "@yophon/tau-sessions";
import { type CompactionReason } from "./events.js";
import { type Compactor, type CompactorOptions } from "./policy.js";
import { type ContextSource, type ContextUsage } from "./usage.js";
/**
 * What a compaction reports to the host, field for field the AgentEvents the kernel emitted until
 * P74: its outcome and its summary requests' retries.
 */
export type CompactionEvent = {
    type: "compaction";
    result: CompactionResult;
    reason?: CompactionReason;
} | {
    type: "compaction_failed";
    reason: CompactionReason;
    errorMessage?: string;
    aborted: boolean;
} | {
    type: "summarization_retry_scheduled";
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    errorMessage: string;
} | {
    type: "summarization_retry_attempt_start";
    source: "compaction";
    reason: CompactionReason;
} | {
    type: "summarization_retry_attempt_start";
    source: "branchSummary";
} | {
    type: "summarization_retry_finished";
};
export interface CompactionOptions extends CompactorOptions {
    /** Another policy; default pi's (createCompactor() over the options above). */
    policy?: Compactor;
    /** Compact before a turn when the policy says so (default true; settings.enabled false also turns it off). */
    auto?: boolean;
    /** The summary requests' retries (default DEFAULT_RETRY_SETTINGS; hosts pass the agent's AgentOptions.retry). */
    retry?: Partial<RetrySettings>;
    /**
     * The compactions the agent loop runs (before a turn, a requested one, an overflow recovery), as
     * they go: called inside the loop, in order with the agent's own events. An overflow
     * recovery's outcome is reported when the turn is over (the next turn_start, or agent_end), as
     * the kernel's event was. Manual compactions and branch summaries report to their own onEvent.
     */
    onEvent?: (event: CompactionEvent) => void;
}
/** Compaction for one agent: register `extension` in its registry, call the rest from the host. */
export interface Compaction {
    /** Defines the three compaction events; turn_start, turn_end and message_end handlers. */
    extension: Extension;
    /**
     * Compact now (was Agent.compact): undefined when there is nothing to compact; rejects with
     * TauError("cancelled") when a session_before_compact handler cancelled, TauError("aborted") when
     * `signal` aborted, TauError("compaction_failed") otherwise (session_compact_failed fired first),
     * TauError("busy") when a run or navigation holds the agent. It does not hold the agent itself.
     */
    compact(agent: Agent, options?: {
        customInstructions?: string;
        reason?: "manual" | "threshold";
        signal?: TauAbortSignal;
        onEvent?: (event: CompactionEvent) => void;
    }): Promise<CompactionResult | undefined>;
    /** Compact before the agent's next request (was ctx.compact), reason "manual". */
    request(customInstructions?: string): void;
    /** How full the context is (was Agent.getContextUsage): the estimate, the window, this policy's reserve. */
    usage(source: ContextSource): ContextUsage;
    /** Writes branch summaries for /tree (@yophon/tau-sessions' navigate({ summarizer }), P78); undefined when the policy writes none. */
    summarizer(agent: Agent, options?: {
        onEvent?: (event: CompactionEvent) => void;
    }): BranchSummarizer | undefined;
}
/**
 * Compaction under the agent's control flow, from outside the kernel. One per agent: it keeps that
 * agent's requested compaction and overflow state. `options` may be a function, read at each
 * compaction (a host whose settings change, the CLI's /reload) with the context of the agent it is
 * read for (P77a: a host wraps a summary model's transport in that agent's provider events).
 */
export declare function createCompaction(options?: CompactionOptions | ((ctx?: ExtensionContext) => CompactionOptions)): Compaction;
