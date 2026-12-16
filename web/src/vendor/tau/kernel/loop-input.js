// One agent's input state (P94: split out of turn-loop.ts so the agent and any loop driver share it):
// the steering and follow-up queues, input extensions queue while a run is in flight, custom messages
// held for the next run or until the current turn ends, and the declarations the last loadout hid
// from requests. The agent writes it (steer, followUp, sendMessage); the loop decides when it is
// consumed. Input handlers that fail while queued fail the run that consumes them (finishInputs).
// P108: input the loop declared it does not take (LoopCapabilities) is refused before an input
// handler sees it or a queue holds it, so nothing waits for a loop that never consumes it.
import { TauError, toError } from "./errors.js";
import { userContentText, } from "./messages.js";
import { PendingMessageQueue } from "./pending-queue.js";
/** A queue the loop never consumes (P108): enqueueing is refused, so no input waits there for nothing. */
class RefusedQueue extends PendingMessageQueue {
    kind;
    constructor(mode, kind) {
        super(mode);
        this.kind = kind;
    }
    enqueue() {
        throw this.refusal();
    }
    refusal() {
        return new TauError("unsupported", `This agent's loop takes no ${this.kind} input; nothing was queued`);
    }
}
export class LoopInput {
    steering;
    followUp;
    host;
    /** Custom messages held for the next run's context (sendMessage deliverAs:"nextTurn"). */
    nextTurn = [];
    /** Custom messages sent with triggerTurn:false while the loop runs; committed after the current turn_end (pi 0.84.4). */
    afterTurn = [];
    extensionInputs;
    inputFailure;
    /** Declared tools that prepareLoadout hooks leave out of requests (pi _hiddenDeclarations). */
    hidden = new Set();
    /** How the queues drain, and whether the loop consumes them (P108: undeclared = consumed, as before). */
    constructor(host, queues) {
        this.host = host;
        const { steeringMode, followUpMode } = queues;
        this.steering =
            queues.steering === false ? new RefusedQueue(steeringMode, "steering") : new PendingMessageQueue(steeringMode);
        this.followUp =
            queues.followUp === false ? new RefusedQueue(followUpMode, "follow-up") : new PendingMessageQueue(followUpMode);
    }
    /** Tools the last loadout left out of requests. */
    get hiddenDeclarations() {
        return this.hidden;
    }
    /** The loop declared a loadout: these declarations stay out of requests until the next one. */
    setHiddenDeclarations(hidden) {
        this.hidden = hidden;
    }
    /** Hold a custom message for the next run's first request (sendMessage deliverAs:"nextTurn"). */
    holdForNextTurn(message) {
        this.nextTurn.push(message);
    }
    /** Hold a custom message until the current turn_end (sendMessage triggerTurn:false while looping). */
    holdAfterTurn(message) {
        this.afterTurn.push(message);
    }
    /** Take the messages held for the next run. */
    takeNextTurn() {
        return this.nextTurn.splice(0);
    }
    /** Put messages taken for a run but never logged back at the front, in order (P113: a write failed). */
    restoreNextTurn(messages) {
        this.nextTurn.unshift(...messages);
    }
    /** Take the messages held until the current turn ended. */
    takeAfterTurn() {
        return this.afterTurn.splice(0);
    }
    /** Put messages taken at a turn's end but never logged back at the front, in order (P114: a write failed). */
    restoreAfterTurn(messages) {
        this.afterTurn.unshift(...messages);
    }
    hasQueuedMessages() {
        return this.steering.hasItems() || this.followUp.hasItems();
    }
    /** Whether input from extensions is still passing the input handlers. */
    get hasPendingInputs() {
        return this.extensionInputs !== undefined;
    }
    /** Refuse input the loop does not consume (P108) before an input handler sees it. */
    assertTakes(behavior) {
        const queue = behavior === "steer" ? this.steering : this.followUp;
        if (queue instanceof RefusedQueue)
            throw queue.refusal();
    }
    /** Input handlers can await session writes, so they must never hold the log writer. */
    enqueueExtensionInput(content, behavior) {
        this.assertTakes(behavior);
        const previous = this.extensionInputs ?? Promise.resolve();
        this.extensionInputs = previous.then(async () => {
            try {
                await this.queueInput(content, behavior, "extension");
            }
            catch (error) {
                this.inputFailure ??= toError(error);
            }
        });
    }
    /** Wait for input from extensions to be queued; rethrow the first input handler failure. */
    async finishInputs() {
        while (this.extensionInputs) {
            const pending = this.extensionInputs;
            await pending;
            if (pending === this.extensionInputs)
                this.extensionInputs = undefined;
        }
        if (this.inputFailure) {
            const error = this.inputFailure;
            this.inputFailure = undefined;
            throw error;
        }
    }
    /** Run input handlers on queued input, then enqueue what survives (pi _queueUserInput). */
    async queueInput(content, behavior, source) {
        this.assertTakes(behavior);
        const queue = behavior === "steer" ? this.steering : this.followUp;
        const extensions = this.host.extensions;
        if (!extensions) {
            queue.enqueue({ role: "user", content, timestamp: Date.now() });
            return "queued";
        }
        const text = userContentText(content);
        const images = typeof content === "string" ? undefined : content.filter((block) => block.type === "image");
        const result = await extensions.runInput(text, this.host.extensionContext(), {
            source,
            streamingBehavior: behavior,
            ...(images && images.length > 0 ? { images } : {}),
        });
        if (result.handled)
            return "handled";
        queue.enqueue({ role: "user", content: rewrittenInput(content, text, result), timestamp: Date.now() });
        return "queued";
    }
}
/** Input content after input handlers: rewritten text replaces the text blocks; images follow the handlers. */
export function rewrittenInput(original, originalText, result) {
    const originalImages = typeof original === "string" ? [] : original.filter((block) => block.type === "image");
    const images = result.images ?? originalImages;
    if (result.text === originalText && images === originalImages)
        return original;
    if (images.length === 0)
        return result.text;
    return [{ type: "text", text: result.text }, ...images];
}
