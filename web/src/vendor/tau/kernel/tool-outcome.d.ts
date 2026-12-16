import type { ToolResultMessage } from "./messages.js";
import { type ToolResult } from "./tools.js";
/** A tool result plus how long tool.execute took (absent when it never ran). */
export type ToolOutcome = ToolResult & {
    durationMs?: number;
};
/** What a tool batch committed: result messages, their entry ids, and each result's terminate hint. */
export interface ToolBatch {
    messages: ToolResultMessage[];
    entryIds: string[];
    terminate: boolean[];
}
/**
 * Validate what a tool (or a tool_result handler) returned. A result without a
 * `content` array — e.g. an extension still returning the pre-P23 `{ output }`
 * — becomes an error result the model can see, instead of an empty success.
 */
export declare function normalizeToolOutcome(toolName: string, outcome: ToolOutcome): ToolOutcome;
