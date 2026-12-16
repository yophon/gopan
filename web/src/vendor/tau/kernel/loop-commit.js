import { copyJson, deepFreeze } from "./message-copy.js";
import { combineUsage, } from "./messages.js";
import { normalizeToolOutcome } from "./tool-outcome.js";
export class LoopCommitter {
    host;
    constructor(host) {
        this.host = host;
    }
    /** Fire message_start/message_end for a non-streamed message, then log it. */
    async commitMessage(message, ctx) {
        return (await this.commitMessageWithId(message, ctx)).message;
    }
    /** commitMessage, also returning the session entry id. */
    async commitMessageWithId(message, ctx, onRecorded) {
        const final = await this.ended(message, ctx);
        const entryId = await this.host.log.record(final, onRecorded);
        return { message: final, entryId };
    }
    /** message_start and message_end for a message that was not streamed: what the handlers left of it. */
    async ended(message, ctx) {
        const extensions = this.host.extensions;
        if (!extensions)
            return message;
        await extensions.notifyMessageStart(message, ctx);
        return extensions.runMessageEnd(message, ctx);
    }
    /**
     * A streamed reply (message_start fired when it began): message_end handlers, then the log. P114:
     * the reply the handlers left is frozen in place before it is logged, and returned as it is — the
     * one object the log copies, the assistant_message event carries and the loop takes tool calls from.
     */
    async commitReply(message, ctx) {
        const extensions = this.host.extensions;
        const final = deepFreeze(extensions ? (await extensions.runMessageEnd(message, ctx)) : message);
        const entryId = await this.host.log.record(final);
        return { message: final, entryId };
    }
    /** Commit one tool result to messages/session and produce the AgentEvent pair tail (ToolBatchHost.commit). */
    async commitToolResult(toolCall, outcome, ctx, batch) {
        const { durationMs, usage: ownUsage, terminate, ...result } = normalizeToolOutcome(toolCall.name, outcome);
        // The calls this tool made through ctx.executeTool() and their usage (pi).
        const nested = this.host.nested.take(toolCall.id);
        const usage = nested?.usage ? (ownUsage ? combineUsage(ownUsage, nested.usage) : nested.usage) : ownUsage;
        const toolResultMessage = {
            role: "toolResult",
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            content: result.content,
            isError: result.isError === true,
            timestamp: Date.now(),
            ...(result.details !== undefined ? { details: result.details } : {}),
            ...(durationMs !== undefined ? { durationMs } : {}),
            ...(usage ? { usage } : {}),
            ...(nested?.calls ? { nestedCalls: nested.calls } : {}),
        };
        // Early termination needs every result of the batch to ask for it (turn-loop.ts reads batch.terminate).
        const ending = terminate === true && batch.terminate.every(Boolean);
        // P114: the message_end handlers get the tool's own blocks (a tool result's images are shrunk
        // there, and @yophon/tau-tools' createToolResultImages knows the ones its tool_result handler
        // already did by identity). What they left is committed as a copy, as JSON (what a log keeps),
        // frozen like a reply: it shares nothing with the object the tool returned, so a tool that keeps
        // and edits its result changes no history, and finishTurn, turn_end and the tool_result event
        // read an object none of them can edit.
        const logged = deepFreeze(copyJson(await this.ended(toolResultMessage, ctx)));
        const entryId = await this.host.log.record(logged, undefined, ending);
        batch.messages.push(logged);
        batch.entryIds.push(entryId);
        batch.terminate.push(terminate === true);
        // P77a: the event carries the result as logged, as assistant_message does — its content and
        // details are the committed message's, so they are frozen too.
        const shown = loggedToolResult(result, logged);
        return {
            type: "tool_result",
            toolCall,
            result: terminate ? { ...shown, terminate } : shown,
            ...(durationMs !== undefined ? { durationMs } : {}),
        };
    }
}
/** A tool result as its logged message has it (P77a): content, isError and details from the message. */
function loggedToolResult(result, logged) {
    const { details: _details, isError, ...rest } = result;
    return {
        ...rest,
        content: logged.content,
        ...(isError !== undefined || logged.isError ? { isError: logged.isError } : {}),
        ...(logged.details !== undefined ? { details: logged.details } : {}),
    };
}
