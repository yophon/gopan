// Scheduling primitives of a tool batch (P84; P88 split them out of tool-batch.ts): the host's
// limits, execution slots, the cooperative timeout and the bounded progress relay (P85a).
// ToolBatchRunner decides when each primitive applies; nothing here knows about hooks or the log.
// The relay follows pi agent-loop.ts executePreparedToolCall (each update notifies on its own,
// execution waits for every notification before tool_execution_end) and adds tau's bound.
import { AbortHandle } from "./abort.js";
import { TauError } from "./errors.js";
function invalidScheduling(message) {
    return new TauError("invalid_options", `toolScheduling: ${message}`);
}
function isPositiveInteger(value) {
    return typeof value === "number" && Number.isInteger(value) && value >= 1;
}
/** Check a host's ToolScheduling (JS callers get past the types) and snapshot it. */
export function validateScheduling(scheduling, platform) {
    if (scheduling === undefined)
        return undefined;
    if (scheduling === null || typeof scheduling !== "object")
        throw invalidScheduling("expected an object");
    const { maxConcurrency, resourceKey, timeoutMs, maxPendingUpdates } = scheduling;
    if (maxConcurrency !== undefined && !isPositiveInteger(maxConcurrency)) {
        throw invalidScheduling(`maxConcurrency must be a positive integer, got ${String(maxConcurrency)}`);
    }
    if (resourceKey !== undefined && typeof resourceKey !== "function") {
        throw invalidScheduling("resourceKey must be a function");
    }
    if (timeoutMs !== undefined) {
        if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
            throw invalidScheduling(`timeoutMs must be a positive finite number, got ${String(timeoutMs)}`);
        }
        if (typeof platform?.sleep !== "function") {
            throw invalidScheduling("timeoutMs needs Platform.sleep, which this platform does not provide");
        }
    }
    if (maxPendingUpdates !== undefined && !isPositiveInteger(maxPendingUpdates)) {
        throw invalidScheduling(`maxPendingUpdates must be a positive integer, got ${String(maxPendingUpdates)}`);
    }
    return {
        ...(maxConcurrency !== undefined ? { maxConcurrency } : {}),
        ...(resourceKey !== undefined ? { resourceKey: resourceKey } : {}),
        ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        ...(maxPendingUpdates !== undefined ? { maxPendingUpdates } : {}),
    };
}
/** Queue an item, dropping the oldest unread ones beyond `max` (P84 maxPendingUpdates). */
export function pushBounded(queue, item, max) {
    if (max !== undefined)
        while (queue.length >= max)
            queue.shift();
    queue.push(item);
}
/**
 * One call's progress on its way out (P85a): each update goes through `notify` (the
 * tool_execution_update hooks), then to `deliver`. Without extensions an update is delivered
 * at once, synchronously, as before. Unbounded (`max` undefined) every update notifies at
 * once, as pi does; bounded, one notification is in flight and at most `max` updates wait,
 * the oldest waiting dropped first. A failing notification or delivery never becomes an
 * unhandled rejection: the first failure is rethrown by close().
 */
export class ProgressRelay {
    notify;
    deliver;
    max;
    waiting = [];
    open = true;
    inFlight = 0;
    failure;
    drained;
    constructor(notify, deliver, max) {
        this.notify = notify;
        this.deliver = deliver;
        this.max = max;
    }
    /** A tool reported progress; ignored once closed (pi acceptingUpdates). */
    push(update) {
        if (!this.open)
            return;
        if (!this.notify) {
            this.deliver?.(update);
            return;
        }
        if (this.max === undefined || this.inFlight === 0)
            this.dispatch(this.notify, update);
        else
            pushBounded(this.waiting, update, this.max);
    }
    /** Stop accepting updates, wait for every accepted one, rethrow the first failure. */
    async close() {
        this.open = false;
        while (this.inFlight > 0) {
            await new Promise((resolve) => {
                this.drained = resolve;
            });
        }
        if (this.failure)
            throw this.failure.error;
    }
    dispatch(notify, update) {
        this.inFlight++;
        let notified;
        try {
            notified = notify(update);
        }
        catch (error) {
            notified = Promise.reject(error);
        }
        notified
            .then(() => this.deliver?.(update))
            .then(undefined, (error) => {
            this.failure ??= { error };
        })
            .then(() => {
            this.inFlight--;
            const next = this.waiting.shift();
            if (next)
                this.dispatch(notify, next);
            else if (this.inFlight === 0) {
                const drained = this.drained;
                this.drained = undefined;
                drained?.();
            }
        });
    }
}
/**
 * Execution slots of one parallel batch (P84): at most `max` running, one holder per
 * resource key. A freed slot goes to the earliest waiter that can run, so a call blocked
 * on its key does not hold back calls with other keys, while calls sharing a key keep
 * their source order. Aborting the run settles every waiter at once.
 */
export class ToolSlots {
    max;
    signal;
    running = 0;
    held = new Set();
    waiting = [];
    onAbort = () => {
        for (const waiter of this.waiting.splice(0))
            waiter.cancel();
    };
    constructor(max, signal) {
        this.max = max;
        this.signal = signal;
        signal?.addEventListener("abort", this.onAbort, { once: true });
    }
    enqueue(waiter) {
        if (this.signal?.aborted) {
            waiter.cancel();
            return;
        }
        this.waiting.push(waiter);
        this.pump();
    }
    /** Drop the run-signal listener once nothing runs or waits any more. */
    dispose() {
        this.signal?.removeEventListener("abort", this.onAbort);
    }
    pump() {
        let index = 0;
        while (index < this.waiting.length && this.running < this.max) {
            const waiter = this.waiting[index];
            if (waiter.key !== undefined && this.held.has(waiter.key)) {
                index++;
                continue;
            }
            this.waiting.splice(index, 1);
            this.running++;
            if (waiter.key !== undefined)
                this.held.add(waiter.key);
            let released = false;
            waiter.start(() => {
                if (released)
                    return;
                released = true;
                this.running--;
                if (waiter.key !== undefined)
                    this.held.delete(waiter.key);
                this.pump();
            });
        }
    }
}
/**
 * Cooperative timeout of one execution (P84): the call runs on its own signal, which
 * follows the run's signal and also aborts when Platform.sleep elapses. `finish()`
 * cancels the timer and removes the run-signal listener.
 */
export class CallTimeout {
    signal;
    call = new AbortHandle();
    timer = new AbortHandle();
    upstream;
    timedOut = false;
    finished = false;
    onUpstreamAbort = () => {
        this.call.abort(this.upstream?.reason);
    };
    constructor(ms, message, upstream, platform) {
        this.signal = this.call.signal;
        this.upstream = upstream;
        if (upstream?.aborted) {
            this.call.abort(upstream.reason);
            return;
        }
        upstream?.addEventListener("abort", this.onUpstreamAbort, { once: true });
        let elapsed;
        try {
            elapsed = platform.sleep?.(ms, this.timer.signal) ?? Promise.reject(new Error("Platform.sleep is missing"));
        }
        catch (cause) {
            elapsed = Promise.reject(cause);
        }
        elapsed.then(() => {
            if (this.finished || this.call.isAborted)
                return;
            this.timedOut = true;
            this.call.abort(new TauError("timeout", message));
        }, () => {
            // Cancelled by finish(), or a platform whose sleep failed: no timeout.
        });
    }
    /** The execution settled: release the timer and listener; true when it had timed out. */
    finish() {
        this.finished = true;
        this.timer.abort();
        this.upstream?.removeEventListener("abort", this.onUpstreamAbort);
        return this.timedOut;
    }
}
