import type { AgentEvent } from "./agent-core.js";
import type { AgentInternals } from "./agent-internals.js";
import { TauError } from "./errors.js";
import type { ExtensionContext } from "./extensions.js";
import type { AssistantMessage } from "./messages.js";
import type { ChatStreamEvent } from "./transport.js";
/** What pulling a response reads of the agent: the one hook it calls (P100: a loop's hook port fits). */
export interface TurnStreamHost {
    readonly extensions: Pick<NonNullable<AgentInternals["extensions"]>, "notifyMessageUpdate"> | undefined;
}
/** The final message, or why there is none — never both (P78a: response_end is final). */
export type StreamedResponse = {
    message: AssistantMessage;
    failure?: undefined;
} | {
    message?: undefined;
    failure: TauError;
};
export declare function pullResponse(host: TurnStreamHost, stream: AsyncIterable<ChatStreamEvent>, partial: AssistantMessage, ctx: ExtensionContext, requestStart: number): AsyncGenerator<AgentEvent, StreamedResponse>;
