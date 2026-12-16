import type { Platform, TauAbortSignal } from "./platform.js";
import type { ToolUpdateStream } from "./tools.js";
/**
 * Host limits on tool execution (P84, AgentOptions.toolScheduling). Every field is
 * optional; leaving one out keeps the pre-P84 behavior for it.
 */
export interface ToolScheduling {
    /**
     * Most top-level calls of one parallel batch executing at once (a positive integer).
     * Calls past the cap wait in source order. Nested calls (ctx.executeTool) are not
     * scheduled: they run under the slot their parent holds and never wait for one.
     */
    maxConcurrency?: number;
    /**
     * Mutual-exclusion key of a call of a parallel batch, from the tool name and the final
     * arguments (after tool_call rewrites and validation). Calls sharing a key run one at a
     * time in source order; calls with different keys, or none (`undefined`), run in parallel.
     * Throwing or returning a non-string fails that call before tool_execution_start.
     */
    resourceKey?: (toolName: string, args: Readonly<Record<string, unknown>>) => string | undefined;
    /**
     * Cooperative timeout of each tool execution, nested calls included, in milliseconds
     * (positive, finite). When it elapses the call's own signal aborts with a
     * TauError("timeout") — the run's signal is untouched — and, once the tool exits, its
     * result becomes an error. A tool that ignores its signal keeps its slot and resource key
     * until it exits. Needs Platform.sleep.
     */
    timeoutMs?: number;
    /**
     * Bound on unread progress (a positive integer). One batch keeps at most this many
     * tool_update events its consumer has not read, dropping the oldest. P85a: each call's
     * tool_execution_update hooks then run one update at a time, with at most this many
     * updates waiting behind the one in flight; newer progress coalesces the oldest waiting
     * away, so a slow hook sees the latest progress, not every update. Tool results,
     * tool_execution_end and tool_result hooks are never dropped and follow the last
     * progress notification.
     */
    maxPendingUpdates?: number;
}
/** Check a host's ToolScheduling (JS callers get past the types) and snapshot it. */
export declare function validateScheduling(scheduling: unknown, platform: Pick<Platform, "sleep"> | undefined): ToolScheduling | undefined;
/** Queue an item, dropping the oldest unread ones beyond `max` (P84 maxPendingUpdates). */
export declare function pushBounded<T>(queue: T[], item: T, max: number | undefined): void;
/** One progress report of a running tool. */
export interface ToolUpdate {
    partialOutput: string;
    stream?: ToolUpdateStream;
}
/**
 * One call's progress on its way out (P85a): each update goes through `notify` (the
 * tool_execution_update hooks), then to `deliver`. Without extensions an update is delivered
 * at once, synchronously, as before. Unbounded (`max` undefined) every update notifies at
 * once, as pi does; bounded, one notification is in flight and at most `max` updates wait,
 * the oldest waiting dropped first. A failing notification or delivery never becomes an
 * unhandled rejection: the first failure is rethrown by close().
 */
export declare class ProgressRelay {
    private readonly notify;
    private readonly deliver;
    private readonly max;
    private readonly waiting;
    private open;
    private inFlight;
    private failure;
    private drained;
    constructor(notify: ((update: ToolUpdate) => Promise<void>) | undefined, deliver: ((update: ToolUpdate) => void) | undefined, max: number | undefined);
    /** A tool reported progress; ignored once closed (pi acceptingUpdates). */
    push(update: ToolUpdate): void;
    /** Stop accepting updates, wait for every accepted one, rethrow the first failure. */
    close(): Promise<void>;
    private dispatch;
}
interface SlotWaiter {
    key: string | undefined;
    /** Start executing; call `release` once the execution settled. */
    start(release: () => void): void;
    /** The run aborted while this call waited: settle it without a slot. */
    cancel(): void;
}
/**
 * Execution slots of one parallel batch (P84): at most `max` running, one holder per
 * resource key. A freed slot goes to the earliest waiter that can run, so a call blocked
 * on its key does not hold back calls with other keys, while calls sharing a key keep
 * their source order. Aborting the run settles every waiter at once.
 */
export declare class ToolSlots {
    private readonly max;
    private readonly signal;
    private running;
    private readonly held;
    private readonly waiting;
    private readonly onAbort;
    constructor(max: number, signal: TauAbortSignal | undefined);
    enqueue(waiter: SlotWaiter): void;
    /** Drop the run-signal listener once nothing runs or waits any more. */
    dispose(): void;
    private pump;
}
/**
 * Cooperative timeout of one execution (P84): the call runs on its own signal, which
 * follows the run's signal and also aborts when Platform.sleep elapses. `finish()`
 * cancels the timer and removes the run-signal listener.
 */
export declare class CallTimeout {
    readonly signal: TauAbortSignal;
    private readonly call;
    private readonly timer;
    private readonly upstream;
    private timedOut;
    private finished;
    private readonly onUpstreamAbort;
    constructor(ms: number, message: string, upstream: TauAbortSignal | undefined, platform: Pick<Platform, "sleep">);
    /** The execution settled: release the timer and listener; true when it had timed out. */
    finish(): boolean;
}
export {};
