import { AgentBindings } from "./agent-binding.js";
import { TauError, toError } from "./errors.js";
import { createEventBus, ExtensionScope, ownedBy, ownedContext, staleRegistryError } from "./extension-scope.js";
import { ExtensionTasks } from "./extension-tasks.js";
import { copyMessages, requestMessages } from "./message-copy.js";
import { getCurrentSystemMessage } from "./projection.js";
import { ServiceTable } from "./services.js";
import { assertToolSchema } from "./tools.js";
export * from "./extension-events.js";
export * from "./extension-types.js";
export * from "./tracing.js";
/**
 * The extension API began as a mirror of pi's (pi-mono/packages/coding-agent/src/core/extensions/
 * types.ts): same event names, event shapes and result conventions. P71 (D71) split it by layer:
 * the kernel keeps what running an agent needs; a host adds its own registrations and events
 * through HostExtensionPoints (the CLI's user interface ones live in @yophon/tau-host-ext).
 */
/** Same list, element by element (pi sameMessages): detects in-place edits of a context list. */
function sameMessages(left, right) {
    return left.length === right.length && left.every((message, index) => message === right[index]);
}
/** P95 (G5): a top-level write while another runs is refused, not queued. */
function busyError(write) {
    return new TauError("busy", `ExtensionRegistry.${write}() was called while another add() or unload() runs; the host submits one write at a time (a setup must not call add() on its own registry — use api.plugin)`);
}
/** The kernel's own events (P71): the registry dispatches these; any other name is a host's or a package's. */
const KERNEL_EVENTS = [
    "agent_start",
    "agent_end",
    "agent_before_settle",
    "agent_settled",
    "turn_start",
    "turn_end",
    "input",
    "context",
    "context_with_system",
    "prepare_request",
    "before_agent_start",
    "message_start",
    "message_update",
    "message_end",
    "tool_call",
    "before_tool_execution",
    "tool_execution_start",
    "tool_execution_update",
    "tool_execution_end",
    "tool_result",
    "model_select",
    "session_start",
    "session_shutdown",
    "session_info_changed",
];
const KERNEL_EVENT_SET = new Set(KERNEL_EVENTS);
/** Whether `name` is one of the kernel's own events (P71). */
export function isKernelEvent(name) {
    return KERNEL_EVENT_SET.has(name);
}
export class ExtensionRegistry {
    /** The published tools (P95: rebuilt from the live extensions' catalogs; the first claim of a name wins). */
    tools = new Map();
    /** Every extension that failed to load so far (never published; see add()). */
    loadErrors = [];
    /** Registration conflicts so far (first registration kept). */
    warnings = [];
    /** P95: who claimed each tool name, in claim order; `tools` is rebuilt from it. */
    toolClaims = [];
    /** P71: who owns each non-kernel event ("host", or the extension that defined it). */
    eventOwners = new Map();
    /** P95: event names defined by an extension still setting up (taken, not yet visible). */
    reservedEvents = new Map();
    /** P95: the published extensions, in load order. */
    records = [];
    requirements = new WeakMap();
    /** P95: extensions whose setup is running; disposed with the registry. */
    pending = new Set();
    /** P71: the host's extension points, when the host gave some to load(). */
    host;
    extensionCount = 0;
    invalidated = false;
    tasks = new ExtensionTasks();
    releaseErrors = [];
    bindings = new AgentBindings(() => this.assertActive());
    errorSink;
    /** P86: the opt-in tracer; undefined (the default) traces nothing and wraps nothing. */
    tracer;
    /** P95: the top-level write (add or unload) in progress; another one is refused as busy, not queued (G5). */
    writing = false;
    /** P95: dispose() once. */
    disposal;
    /**
     * The host's view of the bus (pi EventBus). Extensions get a view scoped to their record (P93,
     * P95): it goes stale with a failed setup, an unload or an invalidated registry; this one does not.
     */
    events = createEventBus((channel, error) => this.reportError(`events:${channel}`, error), (key) => this.service(key));
    /** P101: the services the published extensions provide. */
    services = new ServiceTable();
    handlers = Object.fromEntries(KERNEL_EVENTS.map((event) => [event, []]));
    static async load(extensions, options = {}) {
        const registry = new ExtensionRegistry();
        if (options.host)
            registry.useHost(options.host);
        const failed = [];
        await registry.write(() => registry.addNow(extensions, failed));
        if (options.strict && failed.length > 0) {
            await registry.dispose();
            throw new TauError("invalid_extension", `${failed.length} extension${failed.length === 1 ? "" : "s"} failed to load: ${failed
                .map((failure) => `${failure.extension}: ${failure.error.message}`)
                .join("; ")}`, failed[0].error);
        }
        return registry;
    }
    useHost(host) {
        this.host = host;
        for (const event of host.events ?? []) {
            if (isKernelEvent(event) || this.eventOwners.has(event)) {
                this.warnings.push(`Host event "${event}" conflicts with ${this.eventOwners.get(event) ?? "the kernel"}`);
                continue;
            }
            this.eventOwners.set(event, "host");
            this.list(event);
        }
        host.attach?.(this);
    }
    /**
     * Run extensions' setup against this registry (e.g. project extensions after a trust
     * decision), one at a time. P95: each extension has its own record. What its setup registers
     * — tools, handlers, event definitions, api.events subscriptions, host registrations, children
     * from api.plugin — stays private until the setup and its children finished, then is published
     * in one synchronous step; a setup that throws is never published, releases what it acquired
     * (api.onDispose) and is reported in `errors`; the others still load (pi). Same-name tools keep
     * the first registration and report a warning. Invalidating the registry fails the setup in
     * progress and every later one.
     *
     * The host submits one write at a time (G5): while an add() or unload() runs, another one is
     * not queued but answered at once with a `busy` error for each entry (a setup that awaited an
     * add() on its own registry would wait for itself). Never throws; the results (busy ones
     * aside) also accumulate in `loadErrors` / `warnings`.
     */
    add(extensions) {
        if (this.writing) {
            return Promise.resolve({
                errors: extensions.map((entry) => ({
                    extension: typeof entry === "function" ? "extension" : entry.name,
                    error: busyError("add"),
                })),
                warnings: [],
            });
        }
        return this.write(() => this.addNow(extensions));
    }
    /** One top-level write; the flag is set before `run` starts, so a setup calling add() sees it. */
    async write(run) {
        this.writing = true;
        try {
            return await run();
        }
        finally {
            this.writing = false;
        }
    }
    /** `failed` collects the extensions of this call that did not load (not their optional children). */
    async addNow(extensions, failed) {
        const errors = [];
        const warnings = [];
        for (const entry of extensions) {
            this.extensionCount++;
            const name = typeof entry === "function" ? `extension #${this.extensionCount}` : entry.name;
            const factory = typeof entry === "function" ? entry : entry.factory;
            const scope = this.createScope(name, factory);
            this.pending.add(scope);
            try {
                scope.assertLive();
                if (typeof entry !== "function" && entry.requires?.length) {
                    const dependencies = [...entry.requires];
                    for (const id of dependencies) {
                        if (id === name || !this.records.some((record) => record.name === id))
                            throw new TauError("invalid_extension", `Missing required extension: ${name} -> ${id}`);
                    }
                    this.requirements.set(scope, dependencies);
                }
                await this.setUp(scope, factory);
                this.publish(scope);
                this.records.push(scope);
                warnings.push(...scope.takeWarnings());
                errors.push(...scope.optionalFailures());
                scope.flush((error) => this.reportError("events", error));
            }
            catch (cause) {
                await this.discard(scope);
                const failure = { extension: name, error: toError(cause) };
                errors.push(failure);
                failed?.push(failure);
            }
            finally {
                this.pending.delete(scope);
            }
        }
        this.loadErrors.push(...errors);
        this.warnings.push(...warnings);
        return { errors, warnings };
    }
    createScope(name, factory, parent, optional) {
        return new ExtensionScope({
            name,
            factory,
            ...(parent ? { parent } : {}),
            optional: optional === true,
            registryActive: () => !this.invalidated,
            reportDispose: (error) => {
                if (this.invalidated)
                    this.releaseErrors.push(error);
                this.reportError("extension_dispose", error);
            },
            warnPublished: (message) => this.warnings.push(message),
        });
    }
    /**
     * Run one setup and wait for the children it started, awaited or not. A required child's
     * failure fails it even if the setup caught that failure (G1).
     */
    async setUp(scope, factory) {
        let failure;
        try {
            await factory(this.createApi(scope));
        }
        catch (cause) {
            failure = { cause };
            // Stale before waiting: children still setting up find their parent gone.
            scope.fail();
        }
        await scope.settle();
        if (failure)
            throw failure.cause;
        // P101: a refused duplicate service fails the setup even if it caught the error.
        const refused = this.services.refusal(scope);
        if (refused)
            throw refused;
        const required = scope.requiredFailure();
        if (required) {
            throw new TauError("invalid_extension", `Required child extension "${required.scope.name}" failed: ${required.error.message}`, required.error);
        }
        // Invalidated, or an ancestor failed, while it ran: nothing it registered may be published.
        scope.assertLive();
        scope.ready();
    }
    /** Publish a prepared tree in one synchronous step; a host apply that throws takes it all back. */
    publish(scope) {
        scope.assertLive();
        try {
            scope.publish();
        }
        catch (error) {
            scope.fail();
            scope.revertAll((failure) => this.reportError("extension_rollback", failure));
            throw error;
        }
    }
    /** A setup failed: stale, its children settled, anything applied taken back, its resources released. */
    async discard(scope) {
        scope.fail();
        await scope.settle();
        scope.revertAll((error) => this.reportError("extension_rollback", error));
        await scope.dispose();
    }
    /**
     * Unload one extension (P95): every published extension named `name` (the latest first) goes
     * stale, its registrations leave the views at once — tools, handlers, events it defined, bus
     * subscriptions, host registrations, its children's too — and its resources are released,
     * children first. The others are left as if it had never loaded; one limitation: an event it
     * defined is undefined afterwards, even if a later extension had tried to define it too.
     * A top-level write like add(): rejects `busy` while another runs, and rejects for an unknown
     * name or an invalidated registry. Cleanup failures are reported (extension_dispose), not thrown.
     * P121: before its resources are released, the tasks it registered through ctx.tasks (in its
     * handlers and tools) are asked to cancel and awaited, until `drainDeadline` (as close()); if some
     * are still running then, its resources are left alone and a TauError("timeout") is reported.
     */
    unload(name, options = {}) {
        if (this.invalidated)
            return Promise.reject(staleRegistryError());
        if (this.writing)
            return Promise.reject(busyError("unload"));
        const dependent = this.records.find((scope) => this.requirements.get(scope)?.includes(name));
        if (dependent)
            return Promise.reject(new TauError("invalid_options", `Cannot unload required extension: ${dependent.name} -> ${name}`));
        const targets = this.records.filter((scope) => scope.name === name).reverse();
        if (targets.length === 0) {
            return Promise.reject(new TauError("invalid_options", `No loaded extension named "${name}"`));
        }
        return this.write(async () => {
            for (const scope of targets) {
                this.records.splice(this.records.indexOf(scope), 1);
                scope.close();
                scope.revertAll((error) => this.reportError("extension_rollback", error));
            }
            const owns = (owner) => targets.some((scope) => ownedBy(owner, scope));
            const drained = await this.tasks.cancelOwned(owns, options.drainDeadline);
            for (const error of drained.errors)
                this.reportError("extension_unload", error);
            if (drained.pending.length > 0) {
                const message = `Unloading "${name}": task(s) still running at the drain deadline, so its resources were not released: ${drained.pending.join(", ")}`;
                return this.reportError("extension_unload", new TauError("timeout", message));
            }
            for (const scope of targets)
                await scope.dispose();
        });
    }
    /**
     * Mark this registry stale (pi runtime invalidate): every api and ctx it handed out throws
     * from now on. Hosts call it after a replacement registry took over. P95: also starts releasing
     * every extension's resources, as dispose() does; await dispose() to know when that finished.
     */
    invalidate() {
        void this.dispose();
    }
    /**
     * Invalidate and release every extension's resources (P95): the setups still running, then the
     * loaded extensions latest first, each extension's children before its own, latest first, each
     * at most once. Failures are reported (extension_dispose), never thrown. Idempotent. The views
     * (tools, handlers) are left as they were: the registry is stale.
     */
    dispose() {
        this.disposal ??= this.close().then(() => undefined);
        return this.disposal;
    }
    /** P121: the ctx `tool`'s execute gets, its tasks owned by the extension that registered the tool. */
    toolContext(ctx, tool) {
        const claim = this.toolClaims.find(({ name, scope }) => scope.tools.get(name) === tool);
        return claim ? ownedContext(ctx, claim.scope, this.tasks) : ctx;
    }
    registerTask(label, cancel) {
        this.assertActive();
        return this.tasks.register(label, cancel);
    }
    /** P107: stop accepting writes synchronously. Cancellation alone does not release resources. */
    close(options = {}) {
        this.invalidated = true;
        return this.tasks.close(async () => {
            await this.disposeAll();
            if (this.releaseErrors.length)
                throw new Error(this.releaseErrors.map((e) => e.message).join(", "));
        }, options);
    }
    async disposeAll() {
        // Never run extension code inside invalidate() itself.
        await Promise.resolve();
        for (const scope of [...this.pending])
            await scope.dispose();
        for (const scope of [...this.records].reverse())
            await scope.dispose();
    }
    /** Throw when this registry was invalidated; the Agent checks it before acting on a ctx call. */
    assertActive() {
        if (this.invalidated)
            throw staleRegistryError();
    }
    /** Claim a tool name for `scope` (P95): published with it; a name another extension provides is a warning. */
    claimTool(scope, name) {
        if (scope.toolClaims.has(name))
            return;
        const claim = { name, scope };
        const withdraw = scope.contribute({
            apply: () => {
                const owner = this.toolClaims.find((other) => other.name === name && other.scope.tools.has(name))?.scope;
                if (owner && owner !== scope)
                    scope.warn(`Tool "${name}" conflicts with ${owner.name}`);
                this.toolClaims.push(claim);
                this.rebuildTools();
            },
            revert: () => {
                const index = this.toolClaims.indexOf(claim);
                if (index >= 0)
                    this.toolClaims.splice(index, 1);
                this.rebuildTools();
            },
        });
        scope.toolClaims.set(name, withdraw);
    }
    /** Rebuild the published tools from the claims (in place: the Agent reads this map). */
    rebuildTools() {
        const view = new Map();
        for (const { name, scope } of this.toolClaims) {
            const tool = scope.tools.get(name);
            if (tool && !view.has(name))
                view.set(name, tool);
        }
        this.tools.clear();
        for (const [name, tool] of view)
            this.tools.set(name, tool);
    }
    /** api.plugin (P95): a child scope set up inside `parent`'s setup, published and disposed with it. */
    plugin(parent, entry, options) {
        parent.assertPreparing("plugin");
        const factory = (typeof entry === "function" ? entry : entry?.factory);
        if (typeof factory !== "function") {
            throw new TauError("invalid_extension", `api.plugin() in "${parent.name}" needs an extension function or { name, factory }`);
        }
        const name = `${parent.name}/${typeof entry === "function" ? `#${parent.childCount + 1}` : entry.name}`;
        for (let ancestor = parent; ancestor; ancestor = ancestor.parent) {
            if (ancestor.factory === factory) {
                throw new TauError("invalid_extension", `api.plugin() in "${parent.name}" would run its ancestor "${ancestor.name}" again`);
            }
        }
        const child = this.createScope(name, factory, parent, options?.optional === true);
        let settled;
        parent.adopt(child, new Promise((resolve) => {
            settled = resolve;
        }));
        const task = (async () => {
            try {
                await this.setUp(child, factory);
            }
            catch (cause) {
                const error = toError(cause);
                parent.childFailed(child, error);
                await this.discard(child);
                throw error;
            }
            finally {
                settled();
            }
        })();
        // The parent's load sees the failure (G1); a parent that does not await it gets no unhandled rejection.
        task.catch(() => undefined);
        return task;
    }
    /** The handler list of an event, created on first use (non-kernel names). */
    list(event) {
        let list = this.handlers[event];
        if (!list) {
            list = [];
            this.handlers[event] = list;
        }
        return list;
    }
    /**
     * The api one extension's setup receives (P95: bound to its record). It goes stale with a failed
     * setup, an unload or an invalidated registry. Event definitions and children belong to the
     * setup; handlers, tools, bus subscriptions, host registrations and resources may come later
     * (staged until publication, then at once); host actions wait until the extension is published.
     */
    createApi(scope) {
        const name = scope.name;
        const checkBinding = this.bindings.capture();
        const action = (key) => {
            scope.assertPublished(key);
            checkBinding();
            return this.requireHostActions(key);
        };
        const on = (event, handler) => {
            // P95: staged during setup; after publication a subscription joins at once (the end of the
            // list), owned by this extension and removed when it is unloaded.
            scope.assertLive();
            // Each registration is its own entry, so unsubscribing removes exactly this one (pi).
            // P71: any name may be subscribed; one nobody defines shows up in undefinedEvents().
            const registered = (...args) => {
                // P121: tasks a handler registers are this extension's (args[1] is the ctx).
                if (typeof args[1] === "object" && args[1] !== null)
                    args[1] = ownedContext(args[1], scope, this.tasks);
                return this.tracer ? this.invokeTraced(name, event, handler, args) : handler(...args);
            };
            return scope.contribute({
                apply: () => {
                    this.list(event).push(registered);
                },
                revert: () => {
                    const list = this.handlers[event];
                    const index = list ? list.indexOf(registered) : -1;
                    if (list && index >= 0)
                        list.splice(index, 1);
                },
            });
        };
        const api = {
            on: on,
            defineEvent: (event) => {
                scope.assertPreparing("defineEvent");
                const reserved = this.reservedEvents.get(event);
                const owner = this.eventOwners.get(event) ?? (reserved?.alive() ? reserved.name : undefined);
                if (isKernelEvent(event) || owner !== undefined) {
                    scope.warn(`Event "${event}" conflicts with ${owner ?? "the kernel"}`);
                    return undefined;
                }
                // Taken now (a later definition conflicts), visible only once published.
                this.reservedEvents.set(event, scope);
                scope.contribute({
                    apply: () => {
                        if (this.reservedEvents.get(event) === scope)
                            this.reservedEvents.delete(event);
                        this.eventOwners.set(event, name);
                        this.list(event);
                    },
                    revert: () => {
                        if (this.eventOwners.get(event) === name)
                            this.eventOwners.delete(event);
                    },
                });
                return scope.channel(this.channelOf(event));
            },
            events: scope.bus(this.events),
            provide: (key, value) => this.services.provide(scope, key, value),
            service: (key) => {
                scope.assertLive();
                return this.services.get(key);
            },
            registerTool: (tool) => {
                scope.assertLive();
                assertToolSchema(tool);
                // First claim of a name wins across extensions; a later one is reported, kept in reserve
                // (pi detectExtensionConflicts). The same extension registering the name again replaces
                // its tool (pi keeps tools per extension), e.g. to withdraw it as hidden.
                scope.tools.set(tool.name, tool);
                if (scope.toolClaims.has(tool.name)) {
                    if (scope.published)
                        this.rebuildTools();
                    return;
                }
                this.claimTool(scope, tool.name);
            },
            replaceTools: (tools) => {
                scope.assertLive();
                for (const tool of tools)
                    assertToolSchema(tool);
                const names = new Set(tools.map((tool) => tool.name));
                for (const toolName of [...scope.tools.keys()]) {
                    if (names.has(toolName))
                        continue;
                    scope.tools.delete(toolName);
                    scope.toolClaims.get(toolName)?.();
                    scope.toolClaims.delete(toolName);
                }
                for (const tool of tools) {
                    scope.tools.set(tool.name, tool);
                    this.claimTool(scope, tool.name);
                }
                if (scope.published)
                    this.rebuildTools();
            },
            plugin: (child, options) => this.plugin(scope, child, options),
            onDispose: (cleanup, label) => scope.onDispose(cleanup, label),
            sendMessage: (message, options) => action("sendMessage")(message, options),
            sendUserMessage: (content, options) => action("sendUserMessage")(content, options),
            appendEntry: (customType, data) => action("appendEntry")(customType, data),
            setSessionName: (sessionName) => {
                const written = action("setSessionName")(sessionName);
                // Report even when the caller does not await. The original promise still rejects.
                void written.catch((error) => this.reportError("setSessionName", error));
                return written;
            },
            getSessionName: () => action("getSessionName")(),
            setLabel: (entryId, label) => action("setLabel")(entryId, label),
            setModel: (model) => action("setModel")(model),
            getThinkingLevel: () => action("getThinkingLevel")(),
            setThinkingLevel: (level) => action("setThinkingLevel")(level),
            getActiveTools: () => action("getActiveTools")(),
            getAllTools: () => action("getAllTools")(),
            setActiveTools: (toolNames) => action("setActiveTools")(toolNames),
        };
        const members = api;
        // P71: the host's members join this extension's api; a clash with a kernel member is the host's bug.
        if (this.host) {
            const staging = {
                publish: (apply) => {
                    scope.assertLive();
                    let undo;
                    scope.contribute({
                        apply: () => {
                            undo = apply() ?? undefined;
                        },
                        revert: () => {
                            const taken = undo;
                            undo = undefined;
                            taken?.();
                        },
                    });
                },
                onRollback: (undo) => {
                    scope.contribute({ apply: () => undefined, revert: undo }, true);
                },
                warn: (message) => scope.warn(message),
            };
            const hostMembers = this.host.api(name, staging);
            for (const [key, value] of Object.entries(hostMembers)) {
                if (key in members) {
                    throw new TauError("invalid_extension", `Host extension point "${key}" clashes with a kernel api member`);
                }
                members[key] =
                    typeof value === "function"
                        ? (...args) => {
                            scope.assertLive();
                            return value(...args);
                        }
                        : value;
            }
        }
        return members;
    }
    /**
     * The channel of a non-kernel event that a host or an extension package defined (P71); the
     * owner runs its handlers with it. Undefined for kernel events and for names nobody defined.
     */
    channel(event) {
        if (isKernelEvent(event) || !this.eventOwners.has(event))
            return undefined;
        return this.channelOf(event);
    }
    /** A non-kernel event's channel, owned or not yet published (P95: a defining extension gets it during setup). */
    channelOf(event) {
        return {
            handlers: () => [...this.list(event)],
            guarded: (run) => this.guarded(event, run),
            notify: (payload, ctx) => this.dispatch(this.list(event), payload, ctx),
        };
    }
    /**
     * The service a published extension of this registry provides for `key` (P101), or undefined:
     * nobody provides it, its provider is still setting up or was unloaded, or the registry was
     * disposed. Never another registry's.
     */
    service(key) {
        return this.services.get(key);
    }
    /** Check the declared provider, not just the presence of a matching key. */
    hasProvider(key, name) {
        return this.services.hasProvider(key, name);
    }
    /** Who owns a non-kernel event: "host", or the extension that defined it (P71). */
    eventOwner(event) {
        return this.eventOwners.get(event);
    }
    /**
     * Names with subscribers that are neither kernel events nor defined by anyone (P71): an
     * extension written for another host, or a misspelt name. Hosts can surface them.
     */
    undefinedEvents() {
        return Object.keys(this.handlers).filter((event) => !isKernelEvent(event) && !this.eventOwners.has(event) && (this.handlers[event]?.length ?? 0) > 0);
    }
    /**
     * Back the extension action methods. Merges: the Agent attaches the core
     * actions on construction, and the host may attach more (submitPrompt,
     * resumeTurn, abort) before or after — later attachments override same-name
     * actions without clobbering the rest.
     */
    attachHostActions(actions) {
        this.bindings.attach(actions);
    }
    /** P107: only one agent may use a registry at a time. P121: `onReplaced` runs once a handover replaced it. */
    bindAgent(actions, owner, onReplaced) {
        return this.bindings.bind(actions, owner, onReplaced);
    }
    /** Flush the previous agent and synchronously construct its replacement. */
    handover(build) {
        return this.bindings.handover(build);
    }
    /** Look up a host action if any host attached it (Agent-internal helper). */
    hostAction(name) {
        return this.bindings.lookup(name);
    }
    requireHostActions(action) {
        const found = this.hostAction(action);
        if (!found) {
            throw new TauError("no_host", `${String(action)}() requires a host that provides this action`);
        }
        return found;
    }
    /**
     * Host-side, opt-in (P86): report runs, turns, requests, tools and every handler invocation to
     * `tracer` (createTracer). One tracer per registry, and one agent per traced registry. A tracer
     * that throws is ignored; undefined detaches it.
     */
    setTracer(tracer) {
        this.tracer = tracer;
    }
    /** Report to the tracer, if any; whatever it throws stays here. */
    trace(report) {
        if (!this.tracer)
            return;
        try {
            report(this.tracer);
        }
        catch {
            // Tracing never changes what the agent does.
        }
    }
    /** One handler invocation inside an extension span; the handler's result and errors pass through unchanged. */
    invokeTraced(extension, event, handler, args) {
        let end;
        this.trace((tracer) => {
            end = tracer.handler(extension, event, args[0]);
        });
        const finish = (failure) => {
            try {
                end?.(failure);
            }
            catch {
                // As in trace().
            }
        };
        let result;
        try {
            result = handler(...args);
        }
        catch (error) {
            finish({ error });
            throw error;
        }
        if (result && typeof result.then === "function") {
            return Promise.resolve(result).then((value) => {
                finish();
                return value;
            }, (error) => {
                finish({ error });
                throw error;
            });
        }
        finish();
        return result;
    }
    /**
     * Host-side: where isolated handler errors go (HF-12). P117: it only chooses the destination —
     * without one they are kept in `unhandledErrors`; what a run does is the same either way.
     */
    setErrorSink(sink) {
        this.errorSink = sink;
    }
    /**
     * A notification (P117, pi ExtensionRunner.emit): every handler runs; one that throws is reported
     * (reportError: the sink, else unhandledErrors) and changes nothing for the caller or the others.
     */
    async dispatch(handlers, event, ctx) {
        for (const handler of [...handlers]) {
            try {
                await handler(event, ctx);
            }
            catch (error) {
                this.reportError(event.type, error);
            }
        }
    }
    /** Run input handlers. Transforms chain; "handled" short-circuits. */
    async runInput(text, ctx, options = {}) {
        let current = text;
        let images = options.images;
        for (const handler of [...this.handlers.input]) {
            const result = await handler({
                type: "input",
                text: current,
                ...(images ? { images } : {}),
                source: options.source ?? "interactive",
                ...(options.streamingBehavior ? { streamingBehavior: options.streamingBehavior } : {}),
            }, ctx);
            if (!result || result.action === "continue")
                continue;
            if (result.action === "handled")
                return { handled: true, text: current, ...(images ? { images } : {}) };
            current = result.text;
            if (result.images !== undefined)
                images = result.images;
        }
        return { handled: false, text: current, ...(images ? { images } : {}) };
    }
    /** Run tool_call handlers. Handlers may mutate event.input; a block short-circuits. */
    async runToolCall(event, ctx) {
        const { toolCallId, toolName, parentToolCallId } = event;
        this.trace((tracer) => tracer.toolStart({ toolCallId, toolName, ...(parentToolCallId !== undefined ? { parentToolCallId } : {}) }));
        try {
            for (const handler of [...this.handlers.tool_call]) {
                const result = checkedVerdict("tool_call", await handler(event, ctx));
                if (result?.block) {
                    this.trace((tracer) => tracer.toolEnd(toolCallId, "error", { blocked: true }));
                    return { blocked: true, reason: result.reason, terminate: result.terminate === true };
                }
            }
        }
        catch (error) {
            this.trace((tracer) => tracer.toolEnd(toolCallId, "error", { error }));
            throw error;
        }
        return { blocked: false };
    }
    /**
     * Run before_tool_execution handlers in order (P75); the first block's reason, or undefined when
     * none blocks. P98: a handler that throws, rejects or returns something other than nothing or a
     * block makes this throw (the tool batch denies the call); a block without a reason still blocks.
     */
    async runBeforeToolExecution(event, ctx) {
        try {
            for (const handler of [...this.handlers.before_tool_execution]) {
                const result = checkedVerdict("before_tool_execution", await handler(event, ctx));
                if (result?.block) {
                    this.trace((tracer) => tracer.toolEnd(event.toolCallId, "error", { blocked: true }));
                    return result.reason ?? "Tool call blocked by extension";
                }
            }
        }
        catch (error) {
            this.trace((tracer) => tracer.toolEnd(event.toolCallId, "error", { error }));
            throw error;
        }
        return undefined;
    }
    /** Run tool_result handlers. Partial overrides chain onto the event. */
    async runToolResult(event, ctx) {
        try {
            for (const handler of [...this.handlers.tool_result]) {
                const result = await handler(event, ctx);
                if (!result)
                    continue;
                if (result.content !== undefined) {
                    event.content = result.content;
                    // New content without new structured content: the old one may no longer match (pi).
                    if (result.structuredContent === undefined)
                        delete event.structuredContent;
                }
                if (result.structuredContent !== undefined)
                    event.structuredContent = result.structuredContent;
                if (result.details !== undefined)
                    event.details = result.details;
                if (result.isError !== undefined)
                    event.isError = result.isError;
                if (result.usage !== undefined)
                    event.usage = result.usage;
            }
        }
        catch (error) {
            this.trace((tracer) => tracer.toolEnd(event.toolCallId, "error", { error }));
            throw error;
        }
        this.trace((tracer) => tracer.toolEnd(event.toolCallId, event.isError ? "error" : "ok"));
        return {
            content: event.content,
            details: event.details,
            isError: event.isError,
            usage: event.usage,
            ...(event.structuredContent !== undefined ? { structuredContent: event.structuredContent } : {}),
        };
    }
    /** Run model_select before handlers. Rewrites chain; cancel short-circuits. */
    async runModelSelectBefore(event, ctx) {
        const current = {
            type: "model_select",
            phase: "before",
            currentModel: event.currentModel,
            requestedModel: event.requestedModel,
            selectedModel: event.requestedModel,
        };
        for (const handler of [...this.handlers.model_select]) {
            const result = await handler(current, ctx);
            if (!result)
                continue;
            if (result.cancel)
                return { cancel: true, reason: result.reason, model: current.selectedModel };
            if (result.model !== undefined)
                current.selectedModel = result.model;
        }
        return { model: current.selectedModel };
    }
    /** The model was switched: a notification, so a handler that throws is reported and the switch stands. */
    async notifyModelSelected(event, ctx) {
        const after = {
            type: "model_select",
            phase: "after",
            currentModel: event.previousModel,
            requestedModel: event.requestedModel,
            selectedModel: event.selectedModel,
        };
        for (const handler of [...this.handlers.model_select]) {
            try {
                await handler(after, ctx);
            }
            catch (error) {
                this.reportError(after.type, error);
            }
        }
    }
    /**
     * Request-time transforms in two phases (pi ExtensionRunner.emitContext).
     * `context` handlers see the conversation only and the prompt/tool state is
     * restored after each (a changed list is re-headed with the replayed system
     * message); `context_with_system` handlers then see the full transcript and
     * their output is used as returned. Handlers edit fresh copies in place; with none, the request
     * shares only what is frozen through (P109, message-copy.ts). Neither reaches the log's projection.
     */
    async runContext(messages, ctx) {
        const { context, context_with_system } = this.handlers;
        if (context.length === 0 && context_with_system.length === 0)
            return requestMessages(messages);
        let current = copyMessages(messages);
        for (const handler of [...this.handlers.context]) {
            const visible = current.filter((message) => message.role !== "system");
            const snapshot = visible.slice();
            const result = await handler({ type: "context", messages: visible }, ctx);
            const returned = result?.messages ?? (sameMessages(visible, snapshot) ? undefined : visible);
            if (!returned || sameMessages(returned, snapshot))
                continue;
            const head = getCurrentSystemMessage(current);
            current = head ? [head, ...returned] : returned;
        }
        for (const handler of [...this.handlers.context_with_system]) {
            const hadLeadingSystemMessage = current[0]?.role === "system";
            const result = await handler({ type: "context_with_system", messages: current }, ctx);
            current = result?.messages ?? current;
            if (hadLeadingSystemMessage && current[0]?.role !== "system") {
                // pi reports this but honors the handler's output.
                this.reportError("context_with_system", "Handler removed the leading system message; the request has no prompt or initial tool declarations");
            }
        }
        return current;
    }
    /**
     * prepare_request (P76, pi prepareRequest): where this one request goes. Handlers apply in order,
     * each seeing the previous one's choice; a throwing handler fails the run like a context handler.
     */
    async runPrepareRequest(event, ctx) {
        let transport = event.transport;
        let model = event.model;
        for (const handler of [...this.handlers.prepare_request]) {
            const result = (await handler({
                type: "prepare_request",
                turnIndex: event.turnIndex,
                transport,
                model,
                ...(event.signal ? { signal: event.signal } : {}),
            }, ctx)) ?? undefined;
            if (result?.transport)
                transport = result.transport;
            if (result?.model !== undefined)
                model = result.model;
        }
        // P86: the request span wraps the transport the request really goes to, after every handler's choice.
        const routed = transport;
        this.trace((tracer) => {
            transport = tracer.request(routed, model, event.turnIndex);
        });
        return { transport, model };
    }
    /** Run before_agent_start handlers. systemPrompt replacements chain; injected messages accumulate. */
    async runBeforeAgentStart(prompt, systemPrompt, ctx) {
        let current = systemPrompt;
        const messages = [];
        for (const handler of [...this.handlers.before_agent_start]) {
            const result = await handler({ type: "before_agent_start", prompt, systemPrompt: current }, ctx);
            if (result?.systemPrompt !== undefined)
                current = result.systemPrompt;
            if (result?.message)
                messages.push(result.message);
        }
        return { systemPrompt: current, messages };
    }
    async notifyMessageStart(message, ctx) {
        await this.dispatch(this.handlers.message_start, { type: "message_start", message }, ctx);
    }
    async notifyMessageUpdate(message, event, ctx) {
        await this.dispatch(this.handlers.message_update, { type: "message_update", message, event }, ctx);
    }
    /** Run message_end handlers. Replacements chain; a replacement changing the role is ignored. */
    async runMessageEnd(message, ctx) {
        let current = message;
        for (const handler of [...this.handlers.message_end]) {
            const result = await handler({ type: "message_end", message: current }, ctx);
            if (result?.message && result.message.role === current.role)
                current = result.message;
        }
        return current;
    }
    async notifyToolExecutionStart(event, ctx) {
        await this.dispatch(this.handlers.tool_execution_start, { type: "tool_execution_start", ...event }, ctx);
    }
    async notifyToolExecutionUpdate(event, ctx) {
        await this.dispatch(this.handlers.tool_execution_update, { type: "tool_execution_update", ...event }, ctx);
    }
    async notifyToolExecutionEnd(event, ctx) {
        this.trace((tracer) => tracer.toolExecuted(event.toolCallId, event.durationMs));
        await this.dispatch(this.handlers.tool_execution_end, { type: "tool_execution_end", ...event }, ctx);
    }
    async notifySessionStart(reason, ctx) {
        await this.dispatch(this.handlers.session_start, { type: "session_start", reason }, ctx);
    }
    async notifySessionShutdown(reason, ctx) {
        try {
            await this.dispatch(this.handlers.session_shutdown, { type: "session_shutdown", reason }, ctx);
        }
        finally {
            this.trace((tracer) => tracer.shutdown());
        }
    }
    async notifySessionInfoChanged(name, ctx) {
        await this.dispatch(this.handlers.session_info_changed, { type: "session_info_changed", name }, ctx);
    }
    async notifyAgentStart(ctx) {
        this.trace((tracer) => tracer.agentStart());
        await this.dispatch(this.handlers.agent_start, { type: "agent_start" }, ctx);
    }
    async notifyAgentEnd(messages, ctx) {
        // Read before the handlers run: an abort during agent_end does not change how the run ended.
        const aborted = this.tracer ? ctx.signal?.aborted === true : false;
        try {
            await this.dispatch(this.handlers.agent_end, { type: "agent_end", messages }, ctx);
        }
        finally {
            this.trace((tracer) => tracer.agentEnd(aborted));
        }
    }
    async notifyTurnStart(turnIndex, ctx) {
        this.trace((tracer) => tracer.turnStart(turnIndex));
        const event = { type: "turn_start", turnIndex, timestamp: Date.now() };
        await this.dispatch(this.handlers.turn_start, event, ctx);
    }
    /** Failures the host did not receive, oldest first. */
    unhandledErrors = [];
    /** Keep the last 100 undelivered diagnostics, even if the host's sink itself fails. */
    reportError(event, cause) {
        const failure = { event, error: toError(cause) };
        const remember = () => {
            if (this.unhandledErrors.length >= 100)
                this.unhandledErrors.shift();
            this.unhandledErrors.push(failure);
        };
        if (!this.errorSink) {
            remember();
            return;
        }
        try {
            const pending = this.errorSink(failure);
            if (pending)
                void Promise.resolve(pending).catch(remember);
        }
        catch {
            remember();
        }
    }
    /**
     * Run an actionable boundary (pi emitBoundary): each handler sees the drafts
     * so far; a result's `entries` replaces them, its `continue` overrides the
     * request. A handler that throws is reported like a notification's (P117) and counts as no result.
     */
    async runBoundary(handlers, event, ctx) {
        let entries = [];
        let shouldContinue = false;
        for (const handler of [...handlers]) {
            const current = { ...event, entries: [...entries], continue: shouldContinue };
            let result;
            try {
                result = (await handler(current, ctx)) ?? undefined;
            }
            catch (error) {
                this.reportError(event.type, error);
                continue;
            }
            if (!result)
                continue;
            if (result.entries !== undefined)
                entries = [...result.entries];
            if (result.continue !== undefined)
                shouldContinue = result.continue;
        }
        return { entries, continue: shouldContinue };
    }
    async runTurnEnd(event, ctx) {
        try {
            return await this.runBoundary(this.handlers.turn_end, { type: "turn_end", entries: [], continue: false, ...event }, ctx);
        }
        finally {
            this.trace((tracer) => tracer.turnEnd(event));
        }
    }
    async runBeforeSettle(outcome, ctx) {
        this.trace((tracer) => tracer.beforeSettle(outcome));
        return this.runBoundary(this.handlers.agent_before_settle, { type: "agent_before_settle", entries: [], continue: false, outcome }, ctx);
    }
    async notifyAgentSettled(aborted, ctx) {
        try {
            await this.dispatch(this.handlers.agent_settled, { type: "agent_settled", aborted }, ctx);
        }
        finally {
            this.trace((tracer) => tracer.settled(aborted));
        }
    }
    /** Run one handler; its failure is reported (P117: with or without a sink) and counts as no result. */
    async guarded(event, run) {
        try {
            return await run();
        }
        catch (error) {
            this.reportError(event, error);
            return undefined;
        }
    }
}
/**
 * P98: what a tool_call or before_tool_execution handler returned, checked: nothing, or an object
 * whose `block` is a boolean, `reason` a string and `terminate` a boolean when present. Anything
 * else throws, and the tool batch fails that call instead of running it on a verdict it cannot read.
 */
function checkedVerdict(event, result) {
    if (result === undefined || result === null)
        return undefined;
    const verdict = result;
    const valid = typeof result === "object" &&
        !Array.isArray(result) &&
        (verdict.block === undefined || typeof verdict.block === "boolean") &&
        (verdict.reason === undefined || typeof verdict.reason === "string") &&
        (verdict.terminate === undefined || typeof verdict.terminate === "boolean");
    if (!valid)
        throw new TauError("invalid_extension", `A ${event} handler returned an invalid result`);
    return verdict;
}
