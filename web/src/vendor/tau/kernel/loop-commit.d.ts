import type { AgentEvent } from "./agent-core.js";
import type { ExtensionContext, ExtensionRegistry } from "./extensions.js";
import { type AgentMessage, type AssistantMessage, type ToolCall } from "./messages.js";
import type { NestedCallRecords } from "./nested-calls.js";
import { type ToolBatch, type ToolOutcome } from "./tool-outcome.js";
/** The log writer a committer records through (the agent's SessionCoordinator.record fits). */
export interface LoopCommitLog {
    /**
     * Log a message after every queued write; returns its entry id. P114: `ending` comes with a tool
     * result only — true when it and every result its batch committed before it asked to end the run
     * (terminate). The last result of a batch with `ending` set is where the standard loop stops
     * requesting, known here before the write so a log can store it with the message.
     */
    record(message: AgentMessage, onRecorded?: () => void, ending?: boolean): Promise<string>;
}
/** What committing reads: the hooks, the log writer and the nested-call records. */
export interface LoopCommitHost {
    readonly extensions: ExtensionRegistry | undefined;
    readonly log: LoopCommitLog;
    readonly nested: Pick<NestedCallRecords, "take">;
}
export declare class LoopCommitter {
    private readonly host;
    constructor(host: LoopCommitHost);
    /** Fire message_start/message_end for a non-streamed message, then log it. */
    commitMessage(message: AgentMessage, ctx: ExtensionContext): Promise<AgentMessage>;
    /** commitMessage, also returning the session entry id. */
    commitMessageWithId(message: AgentMessage, ctx: ExtensionContext, onRecorded?: () => void): Promise<{
        message: AgentMessage;
        entryId: string;
    }>;
    /** message_start and message_end for a message that was not streamed: what the handlers left of it. */
    private ended;
    /**
     * A streamed reply (message_start fired when it began): message_end handlers, then the log. P114:
     * the reply the handlers left is frozen in place before it is logged, and returned as it is — the
     * one object the log copies, the assistant_message event carries and the loop takes tool calls from.
     */
    commitReply(message: AssistantMessage, ctx: ExtensionContext): Promise<{
        message: AssistantMessage;
        entryId: string;
    }>;
    /** Commit one tool result to messages/session and produce the AgentEvent pair tail (ToolBatchHost.commit). */
    commitToolResult(toolCall: ToolCall, outcome: ToolOutcome, ctx: ExtensionContext, batch: ToolBatch): Promise<AgentEvent>;
}
