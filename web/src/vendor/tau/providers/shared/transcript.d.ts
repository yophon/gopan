import { type AgentMessage, type ToolDefinition } from "@yophon/tau-kernel";
export declare const COMPACTION_SUMMARY_PREFIX = "The conversation history before this point was compacted into the following summary:\n\n<summary>\n";
export declare const COMPACTION_SUMMARY_SUFFIX = "\n</summary>";
export declare const BRANCH_SUMMARY_PREFIX = "The following is a summary of a branch that this conversation came back from:\n\n<summary>\n";
export declare const BRANCH_SUMMARY_SUFFIX = "</summary>";
/** pi's user message carrying the images of the tool results just before it. */
export declare const TOOL_RESULT_IMAGES_TEXT = "Attached image(s) from tool result:";
/**
 * Resolve a transcript for the wire (pi resolveTranscript): without
 * mid-conversation system messages the replayed system state is folded into
 * one leading system message; with them, later system messages stay in place.
 * Tools are always the replayed current set.
 */
export declare function resolveTranscript(messages: readonly AgentMessage[], midConversationSystemMessages: boolean | undefined): {
    systemPrompt: string;
    messages: AgentMessage[];
    tools: ToolDefinition[];
};
