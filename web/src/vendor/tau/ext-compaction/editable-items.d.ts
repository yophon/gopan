import { type AgentMessage } from "@yophon/tau-kernel";
export type ContextItem = Extract<AgentMessage, {
    role: "user" | "assistant" | "toolResult" | "custom";
}>;
/** Lineage of an assistant reply written without one: matches no model, so transports drop its signatures. */
export declare const UNKNOWN_LINEAGE = "unknown";
export declare const MISSING_RESULT_TEXT = "[tau] no result: the call was interrupted or its result was removed";
/**
 * Parse edited items: `{ "items": [...] }` or a bare array, in tau's message format. Content may be a
 * plain string; missing assistant fields get defaults. Throws an Error naming the first problem.
 */
export declare function parseItems(text: string): ContextItem[];
/**
 * A log message as the working copy holds it: rebuilt from known fields like an edit, so host-only
 * ones (a result's details, usage, nestedCalls, a custom message's details) stay in the log. A
 * message the edit format refuses (empty content, say) loses only those fields. New object.
 */
export declare function logItem(message: ContextItem): ContextItem;
/**
 * Each reply is followed by its tool results. The input stays untouched. Results that
 * answer no open call there (orphans, duplicates, results of errored/aborted replies, which
 * transports skip) are dropped; calls left without one get an error stand-in.
 */
export declare function repairPairs(items: readonly ContextItem[]): ContextItem[];
/**
 * The meter line: turn, context estimate (the last reply's reported usage plus what came after it),
 * cumulative tokens of every reply in `messages`, cost when a transport priced it, elapsed time. Pass
 * the session's messages (its branch) as `messages`, so removed history still counts in the totals,
 * and what the next request sends as `context` (default `messages`); only the estimate reads it.
 */
export declare function meterLine(messages: readonly AgentMessage[], turn: number, elapsedMs: number, window?: number, context?: readonly AgentMessage[]): string;
/** Instructions for the model: where its working context is and how editing it works. */
export declare function editableNotes(path?: string): string;
