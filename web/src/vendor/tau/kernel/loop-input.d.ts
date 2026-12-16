import type { ExtensionContext, ExtensionRegistry, InputSource, QueuedInputDisposition } from "./extensions.js";
import type { LoopCapabilities } from "./loop-contract.js";
import { type CustomMessage, type ImageContent, type UserContent } from "./messages.js";
import { PendingMessageQueue, type QueueMode } from "./pending-queue.js";
/** What queueing input reads: the input hooks and their context. */
export interface LoopInputHost {
    readonly extensions: ExtensionRegistry | undefined;
    extensionContext(): ExtensionContext;
}
export declare class LoopInput {
    readonly steering: PendingMessageQueue;
    readonly followUp: PendingMessageQueue;
    private readonly host;
    /** Custom messages held for the next run's context (sendMessage deliverAs:"nextTurn"). */
    private readonly nextTurn;
    /** Custom messages sent with triggerTurn:false while the loop runs; committed after the current turn_end (pi 0.84.4). */
    private readonly afterTurn;
    private extensionInputs;
    private inputFailure;
    /** Declared tools that prepareLoadout hooks leave out of requests (pi _hiddenDeclarations). */
    private hidden;
    /** How the queues drain, and whether the loop consumes them (P108: undeclared = consumed, as before). */
    constructor(host: LoopInputHost, queues: {
        steeringMode: QueueMode;
        followUpMode: QueueMode;
    } & Pick<LoopCapabilities, "steering" | "followUp">);
    /** Tools the last loadout left out of requests. */
    get hiddenDeclarations(): ReadonlySet<string>;
    /** The loop declared a loadout: these declarations stay out of requests until the next one. */
    setHiddenDeclarations(hidden: ReadonlySet<string>): void;
    /** Hold a custom message for the next run's first request (sendMessage deliverAs:"nextTurn"). */
    holdForNextTurn(message: CustomMessage): void;
    /** Hold a custom message until the current turn_end (sendMessage triggerTurn:false while looping). */
    holdAfterTurn(message: CustomMessage): void;
    /** Take the messages held for the next run. */
    takeNextTurn(): CustomMessage[];
    /** Put messages taken for a run but never logged back at the front, in order (P113: a write failed). */
    restoreNextTurn(messages: CustomMessage[]): void;
    /** Take the messages held until the current turn ended. */
    takeAfterTurn(): CustomMessage[];
    /** Put messages taken at a turn's end but never logged back at the front, in order (P114: a write failed). */
    restoreAfterTurn(messages: CustomMessage[]): void;
    hasQueuedMessages(): boolean;
    /** Whether input from extensions is still passing the input handlers. */
    get hasPendingInputs(): boolean;
    /** Refuse input the loop does not consume (P108) before an input handler sees it. */
    private assertTakes;
    /** Input handlers can await session writes, so they must never hold the log writer. */
    enqueueExtensionInput(content: UserContent, behavior: "steer" | "followUp"): void;
    /** Wait for input from extensions to be queued; rethrow the first input handler failure. */
    finishInputs(): Promise<void>;
    /** Run input handlers on queued input, then enqueue what survives (pi _queueUserInput). */
    queueInput(content: UserContent, behavior: "steer" | "followUp", source: InputSource): Promise<QueuedInputDisposition>;
}
/** Input content after input handlers: rewritten text replaces the text blocks; images follow the handlers. */
export declare function rewrittenInput(original: UserContent, originalText: string, result: {
    text: string;
    images?: ImageContent[];
}): UserContent;
