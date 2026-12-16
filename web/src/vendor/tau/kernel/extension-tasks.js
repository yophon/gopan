/**
 * P107 (kernel-design-p106.md §1 instance.close(), §3 Draining → Closing → Closed/Degraded): the work
 * one extension instance still has running, and the order its owner closes in. A task (a subagent, a
 * scheduled job) registers before it starts and says how to cancel it; the handle it gets back ends
 * it exactly once. Closing refuses new tasks, asks every live one to cancel, waits until each one
 * confirmed its end, and only then releases the resources. Cancelling is a request: a task that was
 * told to stop still counts as running until it calls finish().
 *
 * DeepSeek DSH 0.2.2-rc.5 (dsh-agent/src/index.ts 377) takes back its active agents when an instance
 * is released; tau's ExtensionScope releases latest first. tau's choices here: the kernel has no
 * timers, so the host passes each deadline as a promise it settles when the time is up, one for
 * draining and one for releasing (§3); a deadline proves nothing was released, so after a drain
 * timeout the resources are left alone (the tasks may still be using them) and after a release
 * timeout they are reported as not known to be released; close() does not reject, every failure is
 * in its report, and the report says "closed" only when nothing at all went wrong.
 */
import { TauError, toError } from "./errors.js";
const quoted = (labels) => labels.map((label) => `"${label}"`).join(", ");
function cancelFailure(label, cause) {
    return new Error(`Cancelling task "${label}" failed; it may still be running: ${toError(cause).message}`, {
        cause,
    });
}
function assertDeadline(name, deadline) {
    if (deadline === undefined || typeof deadline?.then === "function")
        return;
    throw new TauError("invalid_options", `ExtensionTasks.close() ${name} must be a promise the host settles when the time is up (the kernel has no timers)`);
}
const ignore = () => { };
export class ExtensionTasks {
    live = new Set();
    failures = [];
    phase = "open";
    closing;
    drained;
    /** P121: the owner register() records, set only while owned() runs its callback. */
    owner;
    /** P121: cancelOwned() calls waiting for their tasks; each checks again whenever a task finishes. */
    waiters = new Set();
    get state() {
        return this.phase;
    }
    /** Labels of the tasks registered and not finished, oldest first; still accurate after a timeout. */
    pending() {
        return [...this.live].map((task) => task.label);
    }
    /**
     * Register a task before starting its work. `cancel` asks the work to stop (synchronously; a
     * promise it returns is not awaited, its rejection is kept for the close report). Throws
     * stale_extension once close() was called: the work must not start.
     */
    register(label, cancel) {
        if (typeof label !== "string" || label.trim() === "") {
            throw new TauError("invalid_extension", "A task needs a label: it names what is still running when closing times out");
        }
        if (cancel !== undefined && typeof cancel !== "function") {
            throw new TauError("invalid_extension", `The cancel callback of task "${label}" must be a function`);
        }
        if (this.phase !== "open") {
            throw new TauError("stale_extension", `Task "${label}" was refused: its extension instance is closing or closed. Do not start its work.`);
        }
        const task = { label, cancel, cancelled: false, owner: this.owner };
        this.live.add(task);
        return {
            finish: () => {
                if (!this.live.delete(task))
                    return false;
                task.cancel = undefined;
                if (this.live.size === 0)
                    this.drained?.();
                for (const waiter of [...this.waiters])
                    waiter();
                return !task.cancelled;
            },
            cancel: () => {
                if (this.live.has(task))
                    this.requestCancel(task);
            },
        };
    }
    /** P121: run `register` (one that calls register() synchronously) with the tasks it registers owned by `owner`. */
    owned(owner, register) {
        const previous = this.owner;
        this.owner = owner;
        try {
            return register();
        }
        finally {
            this.owner = previous;
        }
    }
    /**
     * P121 (registry.unload): ask the live tasks whose owner `owns` accepts to cancel, latest first, and
     * wait until they all finished or `deadline` settled. Resolves with the labels of those still
     * running and the failures of their cancel callbacks; never rejects. The others are left alone.
     */
    async cancelOwned(owns, deadline) {
        assertDeadline("drainDeadline", deadline);
        deadline?.then(undefined, ignore);
        const tasks = [...this.live].filter((task) => task.owner !== undefined && owns(task.owner));
        const errors = [];
        for (const task of [...tasks].reverse()) {
            try {
                this.requestCancel(task);
            }
            catch (error) {
                errors.push(cancelFailure(task.label, error));
            }
        }
        const left = () => tasks.filter((task) => this.live.has(task));
        if (left().length > 0) {
            await new Promise((resolve) => {
                const done = () => {
                    this.waiters.delete(check);
                    resolve();
                };
                const check = () => {
                    if (left().length === 0)
                        done();
                };
                this.waiters.add(check);
                // A deadline that rejects has passed too.
                deadline?.then(done, done);
            });
        }
        return { pending: left().map((task) => task.label), errors };
    }
    /**
     * Close once; later calls return the first call's report and their arguments are ignored. In this
     * call: new tasks are refused and every live task is asked to cancel, latest first. Then: wait
     * until all of them finished or `drainDeadline` settled; if any is left, stop there (dispose is
     * not called); otherwise call `dispose` and wait until it settled or `disposeDeadline` settled.
     * Resolves with the report, also when something failed.
     */
    close(dispose, options = {}) {
        if (this.closing)
            return this.closing;
        if (typeof dispose !== "function") {
            throw new TauError("invalid_options", "ExtensionTasks.close() needs the function that releases the resources");
        }
        assertDeadline("drainDeadline", options.drainDeadline);
        assertDeadline("disposeDeadline", options.disposeDeadline);
        // A deadline is not always waited for (nothing pending, dispose skipped): its rejection is handled here.
        options.drainDeadline?.then(undefined, ignore);
        options.disposeDeadline?.then(undefined, ignore);
        // Assigned before any callback runs, so a close() from inside a cancel callback gets this one.
        let adopt;
        this.closing = new Promise((resolve) => {
            adopt = resolve;
        });
        adopt(this.closeNow(dispose, options));
        return this.closing;
    }
    async closeNow(dispose, options) {
        this.phase = "draining";
        for (const task of [...this.live].reverse()) {
            try {
                this.requestCancel(task);
            }
            catch (error) {
                this.failures.push(cancelFailure(task.label, error));
            }
        }
        await this.waitForTasks(options.drainDeadline);
        // Decided by what is still registered, not by which promise settled first.
        const pending = this.pending();
        if (pending.length > 0) {
            this.failures.push(new TauError("timeout", `${pending.length} task(s) had not ended at the drain deadline after being asked to cancel: ${quoted(pending)}. They may still be using this instance's resources, so nothing was released.`));
            return this.report("timeout", pending, "skipped");
        }
        this.phase = "closing";
        const disposed = await this.release(dispose, options.disposeDeadline);
        if (disposed === "timeout") {
            this.failures.push(new TauError("timeout", "Releasing this instance's resources had not finished at the dispose deadline; they are not known to be released."));
        }
        return this.report("completed", pending, disposed);
    }
    requestCancel(task) {
        if (task.cancelled)
            return;
        task.cancelled = true;
        const cancel = task.cancel;
        task.cancel = undefined;
        if (!cancel)
            return;
        const result = cancel();
        if (typeof result?.then === "function") {
            result.then(undefined, (error) => {
                this.failures.push(cancelFailure(task.label, error));
            });
        }
    }
    waitForTasks(deadline) {
        if (this.live.size === 0)
            return Promise.resolve();
        return new Promise((resolve) => {
            this.drained = resolve;
            // A deadline that rejects has passed too.
            deadline?.then(() => resolve(), () => resolve());
        });
    }
    release(dispose, deadline) {
        const disposal = new Promise((resolve) => resolve(dispose())).then(() => "completed", (error) => {
            this.failures.push(new Error(`Releasing this instance's resources failed; they are not known to be released: ${toError(error).message}`, { cause: error }));
            return "failed";
        });
        if (!deadline)
            return disposal;
        const timeout = () => "timeout";
        return Promise.race([disposal, deadline.then(timeout, timeout)]);
    }
    report(drain, pending, dispose) {
        const errors = [...this.failures];
        const state = errors.length === 0 ? "closed" : "degraded";
        this.phase = state;
        return { state, drain, pending, dispose, errors };
    }
}
