import type { AgentLog } from "./agent-parts.js";
import type { CustomMessageInput, SendMessageOptions } from "./extensions.js";
import type { LoopInput } from "./loop-input.js";
import type { AgentMessage } from "./messages.js";
import type { RunLifecycle } from "./run-lifecycle.js";
/**
 * What SessionWriter.trySendMessage did with a message. queued: the agent took it; `recorded` resolves
 * once the session log has it and rejects when it never will (the write failed, the host dropped it from
 * the queue, or the agent was replaced before it ran). switching: the host is handing the registry to
 * another agent (registry.handover) and took nothing. stale: the writer no longer belongs to the
 * registry's current agent (handed over, or the registry closed); nothing was taken.
 */
export type Delivery = {
    status: "queued";
    recorded: Promise<void>;
} | {
    status: "switching";
} | {
    status: "stale";
};
export interface MessageDeliveryHost {
    readonly input: LoopInput;
    readonly lifecycle: RunLifecycle;
    readonly log: AgentLog;
    /** False once another agent bound the registry (undefined: no registry). */
    current(): boolean | undefined;
    /** The host's resumeTurn, through this agent's binding. */
    resumeTurn(): (() => void) | undefined;
    report(event: string, error: Error): void;
}
export declare class MessageDelivery {
    private readonly host;
    private readonly pending;
    /** Sent while a navigation holds the agent; appended when it ends. */
    private readonly held;
    constructor(host: MessageDeliveryHost);
    /** sendMessage: write, queue or hold `input`; a background write's failure is the log's to rethrow. */
    send(input: CustomMessageInput, options: SendMessageOptions | undefined): void;
    /** trySendMessage: as send(), with the message's own promise of being recorded. */
    trySend(input: CustomMessageInput, options: SendMessageOptions | undefined): Delivery;
    private route;
    /** Append one message outside a run: a tracked one settles by its own write, others are background writes. */
    private write;
    /** Messages held during a navigation land once it released the agent. */
    land(): void;
    /**
     * Run `write` for `message`; a tracked message's delivery settles by it: recorded once it resolved
     * (the message is in the log and its view), or when it failed after the log confirmed the message
     * (`stored`: a read after the write failed); else rejected with the failure. Failures are reported. Returns the write itself, for a caller that awaits it (Agent.appendMessage).
     */
    settle<T>(message: AgentMessage, write: (stored: () => void) => Promise<T>): Promise<T>;
    /** The loop committed a queued or held message (LoopCommitHost.delivered). */
    delivered(message: AgentMessage): void;
    /** The host took these out of the queues (Agent.clearQueue): kept until it writes them or moves on. */
    release(messages: readonly AgentMessage[]): void;
    /** Messages discarded outright (clearSteeringQueue, clearFollowUpQueue). */
    discard(messages: readonly AgentMessage[]): void;
    /** An operation starts: what the host took out of the queues and did not write is lost. */
    dropReleased(): void;
    /** The agent was replaced (registry.handover): nothing it still holds will reach a log. */
    dropAll(): void;
    private fail;
}
