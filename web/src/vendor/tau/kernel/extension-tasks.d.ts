/**
 * open: takes tasks. draining: refuses tasks, the live ones were asked to cancel. closing: they all
 * ended, dispose runs. closed: dispose completed and nothing failed. degraded: a deadline passed or
 * something failed; resources may still be held. The last two are final.
 */
export type ExtensionTasksState = "open" | "draining" | "closing" | "closed" | "degraded";
export interface ExtensionTaskHandle {
    /**
     * The task has ended; call it once the work really stopped (in a finally). True: it ended on its
     * own and its result may be delivered. False: it was asked to cancel (by cancel() or by close())
     * and its result must be dropped, or it had finished before.
     */
    finish(): boolean;
    /**
     * Ask the task to stop: runs the cancel callback given to register(), at most once, and rethrows
     * what it throws. The task stays registered until finish(). No effect once it finished.
     */
    cancel(): void;
}
export interface ExtensionTasksCloseOptions {
    /**
     * The host settles it when cancelled tasks have had long enough to end. Absent: wait for all of
     * them. Either deadline counts as passed whether it fulfils or rejects; close() takes over its
     * rejection (a timer the host aborts afterwards is not an unhandled rejection).
     */
    drainDeadline?: Promise<unknown>;
    /** The host settles it when dispose has had long enough. Absent: wait for it. */
    disposeDeadline?: Promise<unknown>;
}
export interface ExtensionTasksCloseReport {
    /** "closed" exactly when errors is empty: every task confirmed its end and dispose completed. */
    state: "closed" | "degraded";
    drain: "completed" | "timeout";
    /** The tasks still running when the drain deadline passed, in registration order. */
    pending: string[];
    /**
     * skipped: the drain timed out, so dispose was not called (the pending tasks may be using what it
     * releases). timeout: dispose was still running at its deadline and keeps running. failed: it threw.
     */
    dispose: "completed" | "failed" | "timeout" | "skipped";
    /** Cancel callbacks that failed, the timeouts (TauError "timeout") and the dispose failure. */
    errors: Error[];
}
export declare class ExtensionTasks {
    private readonly live;
    private readonly failures;
    private phase;
    private closing;
    private drained;
    /** P121: the owner register() records, set only while owned() runs its callback. */
    private owner;
    /** P121: cancelOwned() calls waiting for their tasks; each checks again whenever a task finishes. */
    private readonly waiters;
    get state(): ExtensionTasksState;
    /** Labels of the tasks registered and not finished, oldest first; still accurate after a timeout. */
    pending(): string[];
    /**
     * Register a task before starting its work. `cancel` asks the work to stop (synchronously; a
     * promise it returns is not awaited, its rejection is kept for the close report). Throws
     * stale_extension once close() was called: the work must not start.
     */
    register(label: string, cancel?: () => void): ExtensionTaskHandle;
    /** P121: run `register` (one that calls register() synchronously) with the tasks it registers owned by `owner`. */
    owned<T>(owner: object, register: () => T): T;
    /**
     * P121 (registry.unload): ask the live tasks whose owner `owns` accepts to cancel, latest first, and
     * wait until they all finished or `deadline` settled. Resolves with the labels of those still
     * running and the failures of their cancel callbacks; never rejects. The others are left alone.
     */
    cancelOwned(owns: (owner: object) => boolean, deadline?: Promise<unknown>): Promise<{
        pending: string[];
        errors: Error[];
    }>;
    /**
     * Close once; later calls return the first call's report and their arguments are ignored. In this
     * call: new tasks are refused and every live task is asked to cancel, latest first. Then: wait
     * until all of them finished or `drainDeadline` settled; if any is left, stop there (dispose is
     * not called); otherwise call `dispose` and wait until it settled or `disposeDeadline` settled.
     * Resolves with the report, also when something failed.
     */
    close(dispose: () => unknown, options?: ExtensionTasksCloseOptions): Promise<ExtensionTasksCloseReport>;
    private closeNow;
    private requestCancel;
    private waitForTasks;
    private release;
    private report;
}
