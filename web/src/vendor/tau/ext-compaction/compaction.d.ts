import { type AgentMessage, type CompactionResult, type SessionEntry, type Usage } from "@yophon/tau-kernel";
import type { Complete } from "@yophon/tau-providers";
/**
 * Context compaction, ported from pi 1.2.0, with pi 1.4's summary output limit (P48)
 * (packages/coding-agent/src/core/compaction/compaction.ts + utils.ts; the
 * harness copy lags behind it, P22): cut-point selection over the session
 * projection, structured summarization prompts (verbatim), iterative summary
 * updates, split-turn handling, file-operation extraction, summary usage.
 * Deviations: results throw TauError instead of pi's Result type; summaries go
 * through a Complete (P74: createCompaction's summary path over the agent's
 * channel, P16's transport seam) instead of pi's model registry (D3), so they use
 * the conversation's model and protocol unless a summary model routes them; the
 * two split-turn calls run sequentially (pi used Promise.all until 0.80.4). P67
 * moved this out of the kernel; token counting stayed there (token-estimate.ts).
 */
export interface CompactionSettings {
    /** Enable automatic compaction decisions. */
    enabled: boolean;
    /** Tokens reserved for summary prompt and output. */
    reserveTokens: number;
    /** Approximate recent-context tokens to keep after compaction. */
    keepRecentTokens: number;
}
export declare const DEFAULT_COMPACTION_SETTINGS: CompactionSettings;
/**
 * The settings in effect for a context window. tau deviation: pi applies the
 * configured reserve/keep budgets as they are, which on a small window (local
 * 8K–32K endpoints, which tau recommends) means a summary request before every
 * turn that cannot free enough room. Both budgets are capped at a quarter of the
 * window; from 80K tokens up nothing changes.
 */
export declare function compactionSettingsForWindow(settings: CompactionSettings, contextWindow: number | undefined): CompactionSettings;
export declare function shouldCompact(contextTokens: number, contextWindow: number, settings: CompactionSettings): boolean;
/** Find the context-visible user-role message that starts the turn containing an entry. */
export declare function findTurnStartIndex(entries: readonly SessionEntry[], entryIndex: number, startIndex: number): number;
export interface CutPointResult {
    firstKeptEntryIndex: number;
    turnStartIndex: number;
    isSplitTurn: boolean;
}
/** Find the compaction cut point that keeps approximately the requested recent-token budget. */
export declare function findCutPoint(entries: readonly SessionEntry[], startIndex: number, endIndex: number, keepRecentTokens: number): CutPointResult;
export declare const SUMMARIZATION_SYSTEM_PROMPT = "You are a context summarization assistant. Your task is to read a conversation between a user and an AI assistant, then produce a structured summary following the exact format specified.\n\nDo NOT continue the conversation. Do NOT respond to any questions in the conversation. ONLY output the structured summary.";
/**
 * Serialize messages to plain text for summarization prompts. Thinking is
 * omitted (pi 1.2.0): providers return summaries of the real reasoning and
 * replayed thinking is often not part of the live context, so including it can
 * make the summary request larger than the context it summarizes. System
 * messages are prompt state, not conversation.
 */
export declare function serializeConversation(messages: readonly AgentMessage[]): string;
export interface FileOperations {
    read: Set<string>;
    written: Set<string>;
    edited: Set<string>;
}
/**
 * File operations of the tool calls in an assistant message, or of the nested calls
 * recorded on a tool result (pi: calls made from codemode scripts).
 */
export declare function extractFileOpsFromMessage(message: AgentMessage, fileOps: FileOperations): void;
export declare function computeFileLists(fileOps: FileOperations): {
    readFiles: string[];
    modifiedFiles: string[];
};
export declare function formatFileOperations(readFiles: string[], modifiedFiles: string[]): string;
export interface CompactionPreparation {
    firstKeptEntryId: string;
    messagesToSummarize: AgentMessage[];
    turnPrefixMessages: AgentMessage[];
    isSplitTurn: boolean;
    tokensBefore: number;
    previousSummary?: string;
    fileOps: FileOperations;
    settings: CompactionSettings;
}
/**
 * Prepare a path for compaction over its projection (pi 1.2.0
 * prepareCompaction); undefined when there is nothing to summarize — including
 * a tail whose kept budget already covers everything, which used to send an
 * empty summary request every turn (pi 0.86.0 guard).
 */
export declare function prepareCompaction(pathEntries: readonly SessionEntry[], settings: CompactionSettings): CompactionPreparation | undefined;
/** Generate or update a conversation summary and return its usage (pi generateSummaryWithUsage). */
export declare function generateSummaryWithUsage(complete: Complete, messages: readonly AgentMessage[], options: {
    reserveTokens: number;
    /** The model's output limit (pi 1.4: summaries are not capped below it); unknown keeps 0.8 × reserveTokens. */
    maxTokens?: number;
    customInstructions?: string;
    previousSummary?: string;
}): Promise<{
    text: string;
    usage: Usage;
}>;
/** Generate or update a conversation summary (pi's generateSummary). */
export declare function generateSummary(complete: Complete, messages: readonly AgentMessage[], options: {
    reserveTokens: number;
    customInstructions?: string;
    previousSummary?: string;
}): Promise<string>;
/**
 * Run a prepared compaction: summarize (split-turn aware, sequential calls) and
 * assemble the result. The usage of every summarization call is summed into
 * `usage` (pi 0.81.0, D19). Without history before a split turn, the previous
 * summary carries over instead of being replaced by "No prior history." (pi 0.86.0).
 */
export declare function runCompaction(complete: Complete, preparation: CompactionPreparation, customInstructions?: string, 
/** The model's output limit for every summary request (pi 1.4); unknown keeps the reserveTokens shares. */
summaryMaxTokens?: number): Promise<CompactionResult>;
