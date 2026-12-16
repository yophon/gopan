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
import { TauError } from "./errors.js";
import type { EventBus, EventChannel, EventName } from "./extension-events.js";
import type { ExtensionTasks } from "./extension-tasks.js";
import type { Tool } from "./tools.js";
/** The registry was invalidated or disposed: the host replaced it (a reload) or closed it. */
export declare function staleRegistryError(): TauError;
/**
 * Another agent holds the registry now (registry.handover). The registry was not replaced and its
 * extensions stay loaded: only what was bound to the previous agent — an api's actions, that agent's
 * ctx and its writer — stopped working.
 */
export declare function staleBindingError(): TauError;
/**
 * pi EventBus over a plain map (the kernel has no Node event emitter); handler failures go to `report`.
 * `service` (P101) is the registry's lookup of its published services.
 */
export declare function createEventBus(report: (channel: string, error: Error) => void, service: EventBus["service"]): EventBus;
/** One registration: `apply` makes it visible in the registry's (or host's) view, `revert` takes it out. */
export interface Contribution {
    apply(): void;
    revert(): void;
}
/**
 * preparing: the setup runs (static registrations allowed). ready: the setup and its children
 * finished, not yet published. published: visible. failed / closed: stale (closed = unloaded or
 * disposed).
 */
export type ScopeState = "preparing" | "ready" | "published" | "failed" | "closed";
export interface ScopeOptions {
    name: string;
    /** The setup function, to refuse a child that would recurse into an ancestor. */
    factory: unknown;
    parent?: ExtensionScope;
    /** A child whose failure does not fail its parent (api.plugin's `optional`). */
    optional?: boolean;
    /** False once the registry is invalidated or disposed. */
    registryActive: () => boolean;
    /** A cleanup that failed: reported with the extension and resource label, never retried (G9). */
    reportDispose: (error: Error) => void;
    /** A warning of an extension that is already published (a dynamic registration's conflict). */
    warnPublished: (message: string) => void;
}
/** One extension (or api.plugin child) and everything it registered and owns. */
export declare class ExtensionScope {
    readonly name: string;
    readonly factory: unknown;
    readonly parent: ExtensionScope | undefined;
    readonly optional: boolean;
    /** This extension's own tool catalog (P95: dynamic, latest registration of a name wins). */
    readonly tools: Map<string, Tool>;
    /** How to withdraw each name's claim on the registry's tool view. */
    readonly toolClaims: Map<string, () => void>;
    private state;
    private readonly options;
    /** Registrations and children in call order: published in this order, reverted latest first. */
    private readonly items;
    private readonly children;
    private readonly tasks;
    private readonly failures;
    private readonly disposers;
    private readonly warnings;
    /** Work held until the tree is published (bus emits made during setup), root only. */
    private readonly deferred;
    private disposal;
    constructor(options: ScopeOptions);
    get preparing(): boolean;
    get published(): boolean;
    /** Children adopted so far (names anonymous ones). */
    get childCount(): number;
    /** Live: neither failed nor closed, nor any ancestor, nor the registry. */
    alive(): boolean;
    assertLive(): void;
    /** Which case a scope that is not live is in: the registry's end first, then this scope's or an ancestor's. */
    private staleError;
    /** Static registrations (event definitions, children) belong to the setup only (G2). */
    assertPreparing(member: string): void;
    /** Host actions act on the agent: not before the extension is published (no half-loaded extension acts). */
    assertPublished(member: string): void;
    private root;
    /**
     * Add a registration: staged until the tree is published, applied at once after that.
     * `applied`: the caller already made it visible (a host's legacy onRollback). The returned
     * function withdraws it (works on a stale scope too, like the unsubscribe functions).
     */
    contribute(contribution: Contribution, applied?: boolean): () => void;
    /** Work that must wait until the whole tree is published (dropped with a failed setup). */
    defer(run: () => void): void;
    warn(message: string): void;
    /** A child created by api.plugin during this scope's setup; its setup task is awaited before publishing. */
    adopt(child: ExtensionScope, task: Promise<void>): void;
    childFailed(child: ExtensionScope, error: Error): void;
    /** Wait for every child task, including ones started while waiting (they never reject). */
    settle(): Promise<void>;
    /** G1: a required child that failed fails its parent, even when the parent caught the error. */
    requiredFailure(): {
        scope: ExtensionScope;
        error: Error;
    } | undefined;
    /** The setup (and its children) finished: no more static registrations. */
    ready(): void;
    /**
     * Apply every staged registration of this tree in call order; synchronous, runs no extension
     * code. A throwing apply (a host's bug) leaves the applied part for revertAll() to take back.
     */
    publish(): void;
    /** Optional children that failed anywhere in the published tree, for the load report. */
    optionalFailures(): {
        extension: string;
        error: Error;
    }[];
    /** Warnings of this tree's setup, once published (a failed setup's warnings are dropped). */
    takeWarnings(): string[];
    /** Run what waited for publication (bus emits made during setup); failures go to `report`. */
    flush(report: (error: Error) => void): void;
    /** The setup failed: stale at once, and nothing it staged is ever published. */
    fail(): void;
    /** Unload: stale at once (nothing registers while it is taken out). */
    close(): void;
    /** Take every applied registration of this tree out of the views, latest first. */
    revertAll(report: (error: Error) => void): void;
    /**
     * api.onDispose: a resource to release when the extension goes. On a scope that no longer takes
     * resources (failed, closed, invalidated) the cleanup runs at once and the call throws (G2).
     */
    onDispose(cleanup: () => unknown, label?: string): () => void;
    /** Release this tree's resources: children latest first, then its own latest first; once. */
    dispose(): Promise<void>;
    private disposeNow;
    private release;
    /** The extension's view of the registry's bus: subscriptions are its resources, emits wait for publication. */
    bus(bus: EventBus): EventBus;
    /** The channel an extension defined: usable once published, stale with the scope. */
    channel<K extends EventName>(channel: EventChannel<K>): EventChannel<K>;
}
/** Whether `owner` (a task's owner) is `scope` or one of its api.plugin descendants (P121). */
export declare function ownedBy(owner: object, scope: ExtensionScope): boolean;
/**
 * P121: `ctx` as code of `scope` gets it (its handlers, its tools): the same members, except that
 * ctx.tasks.register() records the task as this extension's, so registry.unload() cancels it, and is
 * refused once the extension went. A ctx without tasks is returned as it is; copies are kept per ctx.
 */
export declare function ownedContext<C extends object>(ctx: C, scope: ExtensionScope, tasks: ExtensionTasks): C;
