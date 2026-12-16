import type { AgentEvent } from "./agent-core.js";
import type { ThinkingLevel } from "./extensions.js";
import { type AgentMessage, type ToolCall, type UserContent } from "./messages.js";
import type { TauAbortSignal } from "./platform.js";
import type { ChatTransport } from "./transport.js";
declare const loopTools: unique symbol;
/** The tools of a run, made by fixedTools() of @yophon/tau-kernel/loop/tools. Opaque: a host only passes it on. */
export interface LoopTools {
    readonly [loopTools]: true;
}
export interface LoopOptions {
    model: string;
    transport: ChatTransport;
    /** Omitted: resume a history whose last message is not yet answered. */
    input?: UserContent;
    /** Every tool call in it has its result (inspectHistory). Copied unless frozen all the way down. */
    history?: readonly AgentMessage[];
    systemPrompt?: string;
    thinkingLevel?: ThinkingLevel;
    signal?: TauAbortSignal;
    /** As AgentOptions.maxTurnsPerPrompt: a cap on model turns, TauError("max_turns") past it. Omitted: none. */
    maxTurns?: number;
    /** Omitted: nothing is declared, and a call the model makes anyway gets a paired error result. */
    tools?: LoopTools;
    /**
     * Called with each message, in order, before its event is published and before a tool it calls
     * starts; a rejection stops the run there. The message is frozen. `info.final`: once this message
     * is stored, this history asks the model nothing more — a reply that runs no tool call, or the last
     * result of a batch whose every result asked to end (terminate). Store it with the message, in one
     * write. It describes the history, not how the run ended: a batch that unanimously asked to end is
     * final also when the run was cancelled meanwhile or its consumer had left. Any other last message
     * is not final and that history can be resumed: after the turn limit, three replies in a row cut
     * off inside a tool call, a rejected write, or a cancelled or abandoned batch whose results are
     * abort errors (they carry no terminate).
     */
    append?: (message: AgentMessage, info: {
        readonly final: boolean;
    }) => void | Promise<void>;
}
/**
 * What a host reads back from its store: the last message that is not a system message, and the tool
 * calls still missing a result, in call order. A run takes a history only when `pending` is empty.
 * Throws TauError("invalid_state") for a result without its call or a call id used twice at once.
 */
export declare function inspectHistory(history: readonly AgentMessage[]): {
    last?: AgentMessage;
    pending: ToolCall[];
};
/**
 * Run the standard loop over a private copy of `history`. Events are the default Agent's, ending with
 * agent_end (the whole history, frozen) and agent_settled. A run that throws or whose consumer leaves
 * has no agent_end: `append` is where a host sees every message either way.
 */
export declare function runLoop(options: LoopOptions): AsyncGenerator<AgentEvent>;
export {};
