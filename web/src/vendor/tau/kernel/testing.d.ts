import { type AssistantMessage } from "./messages.js";
import type { ChatTransport, TransportRequest } from "./transport.js";
/** A tool call the scripted model makes. Calls without an `id` get call_1, call_2, … in the order the script makes them. */
export interface ScriptedToolCall {
    name: string;
    arguments?: Record<string, unknown>;
    id?: string;
}
/** A reply written out: a text, a text with tool calls, or a failed request. */
export type ScriptedMessage = string | {
    text?: string;
    toolCalls?: readonly ScriptedToolCall[];
} | {
    error: string;
};
/**
 * One request's reply: a ScriptedMessage, or a function of the request that returns one (or another
 * function). What such a function throws is the request's failure, as thrown: a TauError keeps its
 * code and whatever is attached to it.
 */
export type ScriptedReply = ScriptedMessage | ((request: TransportRequest) => ScriptedReply | Promise<ScriptedReply>);
export interface ScriptedTransportOptions {
    /** Text goes out as deltas of this many characters (code points). Omitted: one delta per reply. */
    chunkSize?: number;
}
export interface ScriptedTransport extends ChatTransport {
    /** The requests received so far, in order (the one past the script's end included). */
    readonly requests: readonly TransportRequest[];
    /** Replies not yet used. */
    readonly remaining: number;
}
/**
 * The AssistantMessage a written-out reply stands for, required fields filled in (api and provider
 * "scripted", empty usage). A failed request is the message the loop records for it: stopReason
 * "error" with the text as errorMessage.
 */
export declare function assistantMessage(reply: ScriptedMessage): AssistantMessage;
/**
 * A ChatTransport that answers the n-th request with the n-th reply. A text is streamed as
 * text_delta events, tool calls as tool_call events, then response_end with the whole message;
 * `{ error }` fails the request with TauError("stream_error"), which the loop records as a reply with
 * stopReason "error". The request's signal is checked between two events: once it fired the request
 * fails with TauError("aborted"), and the loop records what was streamed with stopReason "aborted".
 *
 * A request past the end of the script throws TauError("invalid_state") from the call itself, not
 * from the stream: the script is wrong, so the run rejects instead of recording a failed reply.
 */
export declare function scriptedTransport(replies: readonly ScriptedReply[], options?: ScriptedTransportOptions): ScriptedTransport;
