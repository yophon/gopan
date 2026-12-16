/**
 * P95 (microkernel.md §4): what one extension owns, from its setup until it is unloaded. P93 (D93)
 * journaled a setup's registrations to undo them on failure; P95 keeps a record per extension
 * instead. pi's loader (1.4.0 loader.ts) keeps tools and handlers per extension and stages shared
 * changes; Cordis 4.1.0 (registry.ts plugin, fiber.ts _unload) owns child instances by their parent
 * and closes them first; OpenCode (core/plugin.ts activate) publishes a prepared batch at once.
 * tau's choices: everything a setup registers stays private until the whole tree (the extension and
 * its api.plugin children) finished, then one synchronous step publishes it; a failed setup is simply
 * never published. Resources (api.onDispose) live until the extension is unloaded or the registry
 * disposed, children first, latest first, each at most once; one that arrives after that is released
 * at once (G2). An api handed out goes stale with its scope, its ancestors or the registry.
 */
import { TauError, toError } from "./errors.js";
/**
 * Why a captured api or ctx stopped working. P117: one sentence used to name every cause at once, and
 * was also thrown after a handover, where no registry was replaced and nothing was unloaded. The code
 * stays "stale_extension"; the message says which case it is and what to do about it. One function
 * per case, so an entry bundles only the messages it can throw.
 */
function stale(why) {
    return new TauError("stale_extension", `This extension api/ctx is stale: ${why}`);
}
/** The registry was invalidated or disposed: the host replaced it (a reload) or closed it. */
export function staleRegistryError() {
    return stale("its registry was disposed (the host loaded a replacement, e.g. on reload, or shut down). A reloaded extension gets a new api from its setup; do not keep using one captured before.");
}
/** The registry is live, the extension is not: it was unloaded, or its setup (or its parent's) failed. */
function staleScopeError(failed) {
    return stale(failed
        ? "the extension's setup failed, so it was never loaded (registry.loadErrors has the reason) and nothing it registered took effect."
        : "the extension was unloaded (registry.unload); what it registered is gone. Stop the work that still holds this api or ctx.");
}
/**
 * Another agent holds the registry now (registry.handover). The registry was not replaced and its
 * extensions stay loaded: only what was bound to the previous agent — an api's actions, that agent's
 * ctx and its writer — stopped working.
 */
export function staleBindingError() {
    return stale("it is bound to an agent that is no longer the registry's current one (registry.handover: the host started, resumed or forked a session). The registry and its extensions are still loaded. In a handler, use the ctx it receives (ctx.writer acts on the current agent), not an api or ctx captured earlier.");
}
/**
 * pi EventBus over a plain map (the kernel has no Node event emitter); handler failures go to `report`.
 * `service` (P101) is the registry's lookup of its published services.
 */
export function createEventBus(report, service) {
    const channels = new Map();
    return {
        registryKey: Object.freeze({}),
        service,
        emit: (channel, data) => {
            for (const handler of [...(channels.get(channel) ?? [])]) {
                try {
                    const result = handler(data);
                    if (result && typeof result.then === "function") {
                        result.then(undefined, (error) => report(channel, toError(error)));
                    }
                }
                catch (error) {
                    report(channel, toError(error));
                }
            }
        },
        on: (channel, handler) => {
            // Each subscription is its own entry, so unsubscribing removes exactly this one.
            const registered = (data) => handler(data);
            const list = channels.get(channel) ?? [];
            list.push(registered);
            channels.set(channel, list);
            return () => {
                const index = list.indexOf(registered);
                if (index >= 0)
                    list.splice(index, 1);
            };
        },
    };
}
/** One extension (or api.plugin child) and everything it registered and owns. */
export class ExtensionScope {
    name;
    factory;
    parent;
    optional;
    /** This extension's own tool catalog (P95: dynamic, latest registration of a name wins). */
    tools = new Map();
    /** How to withdraw each name's claim on the registry's tool view. */
    toolClaims = new Map();
    state = "preparing";
    options;
    /** Registrations and children in call order: published in this order, reverted latest first. */
    items = [];
    children = [];
    tasks = [];
    failures = [];
    disposers = [];
    warnings = [];
    /** Work held until the tree is published (bus emits made during setup), root only. */
    deferred = [];
    disposal;
    constructor(options) {
        this.options = options;
        this.name = options.name;
        this.factory = options.factory;
        this.parent = options.parent;
        this.optional = options.optional === true;
    }
    get preparing() {
        return this.state === "preparing";
    }
    get published() {
        return this.state === "published";
    }
    /** Children adopted so far (names anonymous ones). */
    get childCount() {
        return this.children.length;
    }
    /** Live: neither failed nor closed, nor any ancestor, nor the registry. */
    alive() {
        if (this.state === "failed" || this.state === "closed")
            return false;
        return this.parent ? this.parent.alive() : this.options.registryActive();
    }
    assertLive() {
        if (!this.alive())
            throw this.staleError();
    }
    /** Which case a scope that is not live is in: the registry's end first, then this scope's or an ancestor's. */
    staleError() {
        if (!this.options.registryActive())
            return staleRegistryError();
        let failed = false;
        for (let scope = this; scope && !failed; scope = scope.parent) {
            failed = scope.state === "failed";
        }
        return staleScopeError(failed);
    }
    /** Static registrations (event definitions, children) belong to the setup only (G2). */
    assertPreparing(member) {
        this.assertLive();
        if (this.state !== "preparing") {
            throw new TauError("invalid_extension", `api.${member}() of "${this.name}" only works while its setup runs; handlers, tools, bus subscriptions and resources may still change after it`);
        }
    }
    /** Host actions act on the agent: not before the extension is published (no half-loaded extension acts). */
    assertPublished(member) {
        this.assertLive();
        if (this.state !== "published") {
            throw new TauError("invalid_extension", `api.${member}() is not available while "${this.name}" is being set up; call it from a handler`);
        }
    }
    root() {
        return this.parent ? this.parent.root() : this;
    }
    /**
     * Add a registration: staged until the tree is published, applied at once after that.
     * `applied`: the caller already made it visible (a host's legacy onRollback). The returned
     * function withdraws it (works on a stale scope too, like the unsubscribe functions).
     */
    contribute(contribution, applied = false) {
        const entry = { contribution, applied, dropped: false };
        if (!applied && this.state === "published") {
            contribution.apply();
            entry.applied = true;
        }
        this.items.push(entry);
        return () => {
            if (entry.dropped)
                return;
            entry.dropped = true;
            const index = this.items.indexOf(entry);
            if (index >= 0)
                this.items.splice(index, 1);
            if (!entry.applied)
                return;
            entry.applied = false;
            contribution.revert();
        };
    }
    /** Work that must wait until the whole tree is published (dropped with a failed setup). */
    defer(run) {
        this.root().deferred.push(run);
    }
    warn(message) {
        if (this.state === "published")
            this.options.warnPublished(message);
        else
            this.warnings.push(message);
    }
    /** A child created by api.plugin during this scope's setup; its setup task is awaited before publishing. */
    adopt(child, task) {
        this.children.push(child);
        this.items.push(child);
        this.tasks.push(task);
    }
    childFailed(child, error) {
        this.failures.push({ scope: child, error });
    }
    /** Wait for every child task, including ones started while waiting (they never reject). */
    async settle() {
        for (let index = 0; index < this.tasks.length; index++)
            await this.tasks[index];
    }
    /** G1: a required child that failed fails its parent, even when the parent caught the error. */
    requiredFailure() {
        return this.failures.find((failure) => !failure.scope.optional);
    }
    /** The setup (and its children) finished: no more static registrations. */
    ready() {
        if (this.state === "preparing")
            this.state = "ready";
    }
    /**
     * Apply every staged registration of this tree in call order; synchronous, runs no extension
     * code. A throwing apply (a host's bug) leaves the applied part for revertAll() to take back.
     */
    publish() {
        for (const item of [...this.items]) {
            if (item instanceof ExtensionScope) {
                if (item.state === "ready")
                    item.publish();
                continue;
            }
            if (item.applied || item.dropped)
                continue;
            item.contribution.apply();
            item.applied = true;
        }
        this.state = "published";
    }
    /** Optional children that failed anywhere in the published tree, for the load report. */
    optionalFailures() {
        const own = this.failures.filter((failure) => failure.scope.optional);
        return [
            ...own.map((failure) => ({ extension: failure.scope.name, error: failure.error })),
            ...this.children.filter((child) => child.published).flatMap((child) => child.optionalFailures()),
        ];
    }
    /** Warnings of this tree's setup, once published (a failed setup's warnings are dropped). */
    takeWarnings() {
        const own = this.warnings.splice(0);
        return [...own, ...this.children.filter((child) => child.published).flatMap((child) => child.takeWarnings())];
    }
    /** Run what waited for publication (bus emits made during setup); failures go to `report`. */
    flush(report) {
        for (const run of this.deferred.splice(0)) {
            try {
                run();
            }
            catch (error) {
                report(toError(error));
            }
        }
    }
    /** The setup failed: stale at once, and nothing it staged is ever published. */
    fail() {
        if (this.state !== "closed")
            this.state = "failed";
        this.deferred.length = 0;
    }
    /** Unload: stale at once (nothing registers while it is taken out). */
    close() {
        if (this.state !== "failed")
            this.state = "closed";
    }
    /** Take every applied registration of this tree out of the views, latest first. */
    revertAll(report) {
        for (const item of [...this.items].reverse()) {
            if (item instanceof ExtensionScope) {
                item.revertAll(report);
                continue;
            }
            if (!item.applied)
                continue;
            item.applied = false;
            try {
                item.contribution.revert();
            }
            catch (error) {
                report(toError(error));
            }
        }
    }
    /**
     * api.onDispose: a resource to release when the extension goes. On a scope that no longer takes
     * resources (failed, closed, invalidated) the cleanup runs at once and the call throws (G2).
     */
    onDispose(cleanup, label) {
        if (typeof cleanup !== "function") {
            throw new TauError("invalid_extension", `api.onDispose() of "${this.name}" needs a function`);
        }
        const disposer = { cleanup, label };
        if (!this.alive() || this.disposal) {
            void this.release(disposer);
            throw this.staleError();
        }
        this.disposers.push(disposer);
        return () => {
            const index = this.disposers.indexOf(disposer);
            if (index >= 0)
                this.disposers.splice(index, 1);
        };
    }
    /** Release this tree's resources: children latest first, then its own latest first; once. */
    dispose() {
        if (this.state !== "failed")
            this.state = "closed";
        this.disposal ??= this.disposeNow();
        return this.disposal;
    }
    async disposeNow() {
        // A child still setting up is not awaited: it finds its parent stale and disposes itself.
        for (const child of [...this.children].reverse())
            await child.dispose();
        for (const disposer of this.disposers.splice(0).reverse())
            await this.release(disposer);
    }
    async release(disposer) {
        try {
            await disposer.cleanup();
        }
        catch (cause) {
            const error = toError(cause);
            const what = disposer.label ? `"${disposer.label}"` : "a resource";
            this.options.reportDispose(new Error(`Extension "${this.name}" failed to release ${what}; it stays unreleased: ${error.message}`, {
                cause: error,
            }));
        }
    }
    /** The extension's view of the registry's bus: subscriptions are its resources, emits wait for publication. */
    bus(bus) {
        return {
            registryKey: bus.registryKey,
            service: (key) => {
                this.assertLive();
                return bus.service(key);
            },
            emit: (channel, data) => {
                this.assertLive();
                if (this.state === "published")
                    bus.emit(channel, data);
                else
                    this.defer(() => bus.emit(channel, data));
            },
            on: (channel, handler) => {
                this.assertLive();
                let off;
                return this.contribute({
                    apply: () => {
                        off = bus.on(channel, handler);
                    },
                    revert: () => {
                        off?.();
                        off = undefined;
                    },
                });
            },
        };
    }
    /** The channel an extension defined: usable once published, stale with the scope. */
    channel(channel) {
        return {
            handlers: () => {
                this.assertPublished("defineEvent channel.handlers");
                return channel.handlers();
            },
            guarded: async (run) => {
                this.assertPublished("defineEvent channel.guarded");
                return channel.guarded(run);
            },
            notify: async (event, ctx) => {
                this.assertPublished("defineEvent channel.notify");
                return channel.notify(event, ctx);
            },
        };
    }
}
/** Whether `owner` (a task's owner) is `scope` or one of its api.plugin descendants (P121). */
export function ownedBy(owner, scope) {
    for (let at = owner; at; at = at.parent)
        if (at === scope)
            return true;
    return false;
}
const ownedContexts = new WeakMap();
/**
 * P121: `ctx` as code of `scope` gets it (its handlers, its tools): the same members, except that
 * ctx.tasks.register() records the task as this extension's, so registry.unload() cancels it, and is
 * refused once the extension went. A ctx without tasks is returned as it is; copies are kept per ctx.
 */
export function ownedContext(ctx, scope, tasks) {
    const base = ctx.tasks;
    if (typeof base?.register !== "function")
        return ctx;
    const byScope = ownedContexts.get(ctx) ?? new Map();
    ownedContexts.set(ctx, byScope);
    let owned = byScope.get(scope);
    if (!owned) {
        owned = Object.create(Object.getPrototypeOf(ctx), Object.getOwnPropertyDescriptors(ctx));
        const register = (label, cancel) => {
            scope.assertLive();
            return tasks.owned(scope, () => base.register(label, cancel));
        };
        Object.defineProperty(owned, "tasks", { value: Object.freeze({ register }), enumerable: true, configurable: true });
        byScope.set(scope, owned);
    }
    return owned;
}
