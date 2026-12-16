import type { ActivityOutcome, BeforeToolExecutionEvent, BoundaryDraft, CustomMessageInput, EventBus, EventChannel, EventName, ExtensionErrorSink, InputSource, ModelSelectEventResult, SessionShutdownEvent, SessionStartEvent, ToolCallEvent, ToolExecutionEndEvent, ToolExecutionStartEvent, ToolExecutionUpdateEvent, ToolResultEvent, TurnEndEvent } from "./extension-events.js";
import { type ExtensionTasksCloseOptions } from "./extension-tasks.js";
import type { Extension, ExtensionContext, ExtensionHostActions, ExtensionLoadError, HostExtensionPoints, InlineExtension, NoHostApi } from "./extension-types.js";
import type { AgentMessage, AssistantMessage, ImageContent } from "./messages.js";
import type { TauAbortSignal } from "./platform.js";
import { type ServiceKey } from "./services.js";
import { type Tool, type ToolInfo } from "./tools.js";
import type { RegistryTracer } from "./tracing.js";
import type { ChatStreamEvent, ChatTransport } from "./transport.js";
export * from "./extension-events.js";
export * from "./extension-types.js";
export * from "./tracing.js";
export type { ToolInfo };
/** Whether `name` is one of the kernel's own events (P71). */
export declare function isKernelEvent(name: string): boolean;
export declare class ExtensionRegistry<H extends object = NoHostApi> {
    /** The published tools (P95: rebuilt from the live extensions' catalogs; the first claim of a name wins). */
    readonly tools: Map<string, Tool>;
    /** Every extension that failed to load so far (never published; see add()). */
    readonly loadErrors: ExtensionLoadError[];
    /** Registration conflicts so far (first registration kept). */
    readonly warnings: string[];
    /** P95: who claimed each tool name, in claim order; `tools` is rebuilt from it. */
    private readonly toolClaims;
    /** P71: who owns each non-kernel event ("host", or the extension that defined it). */
    private readonly eventOwners;
    /** P95: event names defined by an extension still setting up (taken, not yet visible). */
    private readonly reservedEvents;
    /** P95: the published extensions, in load order. */
    private readonly records;
    private readonly requirements;
    /** P95: extensions whose setup is running; disposed with the registry. */
    private readonly pending;
    /** P71: the host's extension points, when the host gave some to load(). */
    private host;
    private extensionCount;
    private invalidated;
    private readonly tasks;
    private readonly releaseErrors;
    private readonly bindings;
    private errorSink;
    /** P86: the opt-in tracer; undefined (the default) traces nothing and wraps nothing. */
    private tracer;
    /** P95: the top-level write (add or unload) in progress; another one is refused as busy, not queued (G5). */
    private writing;
    /** P95: dispose() once. */
    private disposal;
    /**
     * The host's view of the bus (pi EventBus). Extensions get a view scoped to their record (P93,
     * P95): it goes stale with a failed setup, an unload or an invalidated registry; this one does not.
     */
    readonly events: EventBus;
    /** P101: the services the published extensions provide. */
    private readonly services;
    private readonly handlers;
    /**
     * Load extensions into a new registry. `host` (P71) adds the host's extension points: its
     * members join every extension's api, its events are defined before any extension loads.
     * Extensions written for a host's points (Extension<H>) need that host's points: without
     * them they do not type-check.
     *
     * An extension that fails to load is recorded in `loadErrors` and the others still load (add()).
     * `strict` (P117) makes that a failed load instead: once every extension was tried, the ones that
     * loaded are released (dispose()) and load() throws TauError("invalid_extension") naming each
     * failed extension and why, with the first failure as its cause. An optional api.plugin child
     * that failed does not count: its parent loaded, and the failure stays in `loadErrors`.
     */
    static load(extensions: (Extension | InlineExtension)[], options?: {
        host?: undefined;
        strict?: boolean;
    }): Promise<ExtensionRegistry>;
    static load<H extends object>(extensions: (Extension<H> | InlineExtension<H>)[], options: {
        host: HostExtensionPoints<H>;
        strict?: boolean;
    }): Promise<ExtensionRegistry<H>>;
    private useHost;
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
    add(extensions: (Extension<H> | InlineExtension<H>)[]): Promise<{
        errors: ExtensionLoadError[];
        warnings: string[];
    }>;
    /** One top-level write; the flag is set before `run` starts, so a setup calling add() sees it. */
    private write;
    /** `failed` collects the extensions of this call that did not load (not their optional children). */
    private addNow;
    private createScope;
    /**
     * Run one setup and wait for the children it started, awaited or not. A required child's
     * failure fails it even if the setup caught that failure (G1).
     */
    private setUp;
    /** Publish a prepared tree in one synchronous step; a host apply that throws takes it all back. */
    private publish;
    /** A setup failed: stale, its children settled, anything applied taken back, its resources released. */
    private discard;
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
    unload(name: string, options?: Pick<ExtensionTasksCloseOptions, "drainDeadline">): Promise<void>;
    /**
     * Mark this registry stale (pi runtime invalidate): every api and ctx it handed out throws
     * from now on. Hosts call it after a replacement registry took over. P95: also starts releasing
     * every extension's resources, as dispose() does; await dispose() to know when that finished.
     */
    invalidate(): void;
    /**
     * Invalidate and release every extension's resources (P95): the setups still running, then the
     * loaded extensions latest first, each extension's children before its own, latest first, each
     * at most once. Failures are reported (extension_dispose), never thrown. Idempotent. The views
     * (tools, handlers) are left as they were: the registry is stale.
     */
    dispose(): Promise<void>;
    /** P121: the ctx `tool`'s execute gets, its tasks owned by the extension that registered the tool. */
    toolContext<C extends ExtensionContext>(ctx: C, tool: Tool): C;
    registerTask(label: string, cancel?: () => void): import("./extension-tasks.js").ExtensionTaskHandle;
    /** P107: stop accepting writes synchronously. Cancellation alone does not release resources. */
    close(options?: ExtensionTasksCloseOptions): Promise<import("./extension-tasks.js").ExtensionTasksCloseReport>;
    private disposeAll;
    /** Throw when this registry was invalidated; the Agent checks it before acting on a ctx call. */
    assertActive(): void;
    /** Claim a tool name for `scope` (P95): published with it; a name another extension provides is a warning. */
    private claimTool;
    /** Rebuild the published tools from the claims (in place: the Agent reads this map). */
    private rebuildTools;
    /** api.plugin (P95): a child scope set up inside `parent`'s setup, published and disposed with it. */
    private plugin;
    /** The handler list of an event, created on first use (non-kernel names). */
    private list;
    /**
     * The api one extension's setup receives (P95: bound to its record). It goes stale with a failed
     * setup, an unload or an invalidated registry. Event definitions and children belong to the
     * setup; handlers, tools, bus subscriptions, host registrations and resources may come later
     * (staged until publication, then at once); host actions wait until the extension is published.
     */
    private createApi;
    /**
     * The channel of a non-kernel event that a host or an extension package defined (P71); the
     * owner runs its handlers with it. Undefined for kernel events and for names nobody defined.
     */
    channel<K extends EventName>(event: K): EventChannel<K> | undefined;
    /** A non-kernel event's channel, owned or not yet published (P95: a defining extension gets it during setup). */
    private channelOf;
    /**
     * The service a published extension of this registry provides for `key` (P101), or undefined:
     * nobody provides it, its provider is still setting up or was unloaded, or the registry was
     * disposed. Never another registry's.
     */
    service<T>(key: ServiceKey<T>): T | undefined;
    /** Check the declared provider, not just the presence of a matching key. */
    hasProvider(key: object, name: string): boolean;
    /** Who owns a non-kernel event: "host", or the extension that defined it (P71). */
    eventOwner(event: string): string | undefined;
    /**
     * Names with subscribers that are neither kernel events nor defined by anyone (P71): an
     * extension written for another host, or a misspelt name. Hosts can surface them.
     */
    undefinedEvents(): string[];
    /**
     * Back the extension action methods. Merges: the Agent attaches the core
     * actions on construction, and the host may attach more (submitPrompt,
     * resumeTurn, abort) before or after — later attachments override same-name
     * actions without clobbering the rest.
     */
    attachHostActions(actions: ExtensionHostActions): void;
    /** P107: only one agent may use a registry at a time. P121: `onReplaced` runs once a handover replaced it. */
    bindAgent(actions: ExtensionHostActions, owner: {
        readonly isIdle: boolean;
        flush(): Promise<void>;
    }, onReplaced?: () => void): {
        check: () => void;
        writer: Readonly<Required<Pick<ExtensionHostActions, "sendMessage" | "trySendMessage" | "sendUserMessage" | "appendEntry" | "setSessionName" | "setLabel" | "setModel" | "setThinkingLevel" | "getAllTools" | "getActiveTools" | "setActiveTools">>>;
        hostAction: <K extends keyof ExtensionHostActions>(name: K) => ExtensionHostActions[K];
        readonly current: boolean;
    };
    /** Flush the previous agent and synchronously construct its replacement. */
    handover<T extends {
        readonly isIdle: boolean;
        flush(): Promise<void>;
    }>(build: () => T): Promise<T>;
    /** Look up a host action if any host attached it (Agent-internal helper). */
    hostAction<K extends keyof ExtensionHostActions>(name: K): ExtensionHostActions[K];
    private requireHostActions;
    /**
     * Host-side, opt-in (P86): report runs, turns, requests, tools and every handler invocation to
     * `tracer` (createTracer). One tracer per registry, and one agent per traced registry. A tracer
     * that throws is ignored; undefined detaches it.
     */
    setTracer(tracer: RegistryTracer | undefined): void;
    /** Report to the tracer, if any; whatever it throws stays here. */
    private trace;
    /** One handler invocation inside an extension span; the handler's result and errors pass through unchanged. */
    private invokeTraced;
    /**
     * Host-side: where isolated handler errors go (HF-12). P117: it only chooses the destination —
     * without one they are kept in `unhandledErrors`; what a run does is the same either way.
     */
    setErrorSink(sink: ExtensionErrorSink | undefined): void;
    /**
     * A notification (P117, pi ExtensionRunner.emit): every handler runs; one that throws is reported
     * (reportError: the sink, else unhandledErrors) and changes nothing for the caller or the others.
     */
    private dispatch;
    /** Run input handlers. Transforms chain; "handled" short-circuits. */
    runInput(text: string, ctx: ExtensionContext, options?: {
        source?: InputSource;
        streamingBehavior?: "steer" | "followUp";
        images?: ImageContent[];
    }): Promise<{
        handled: boolean;
        text: string;
        images?: ImageContent[];
    }>;
    /** Run tool_call handlers. Handlers may mutate event.input; a block short-circuits. */
    runToolCall(event: ToolCallEvent, ctx: ExtensionContext): Promise<{
        blocked: boolean;
        reason?: string;
        terminate?: boolean;
    }>;
    /**
     * Run before_tool_execution handlers in order (P75); the first block's reason, or undefined when
     * none blocks. P98: a handler that throws, rejects or returns something other than nothing or a
     * block makes this throw (the tool batch denies the call); a block without a reason still blocks.
     */
    runBeforeToolExecution(event: BeforeToolExecutionEvent, ctx: ExtensionContext): Promise<string | undefined>;
    /** Run tool_result handlers. Partial overrides chain onto the event. */
    runToolResult(event: ToolResultEvent, ctx: ExtensionContext): Promise<Pick<ToolResultEvent, "content" | "details" | "isError" | "usage" | "structuredContent">>;
    /** Run model_select before handlers. Rewrites chain; cancel short-circuits. */
    runModelSelectBefore(event: {
        currentModel: string;
        requestedModel: string;
    }, ctx: ExtensionContext): Promise<NonNullable<ModelSelectEventResult> & {
        model: string;
    }>;
    /** The model was switched: a notification, so a handler that throws is reported and the switch stands. */
    notifyModelSelected(event: {
        previousModel: string;
        requestedModel: string;
        selectedModel: string;
    }, ctx: ExtensionContext): Promise<void>;
    /**
     * Request-time transforms in two phases (pi ExtensionRunner.emitContext).
     * `context` handlers see the conversation only and the prompt/tool state is
     * restored after each (a changed list is re-headed with the replayed system
     * message); `context_with_system` handlers then see the full transcript and
     * their output is used as returned. Handlers edit fresh copies in place; with none, the request
     * shares only what is frozen through (P109, message-copy.ts). Neither reaches the log's projection.
     */
    runContext(messages: readonly AgentMessage[], ctx: ExtensionContext): Promise<AgentMessage[]>;
    /**
     * prepare_request (P76, pi prepareRequest): where this one request goes. Handlers apply in order,
     * each seeing the previous one's choice; a throwing handler fails the run like a context handler.
     */
    runPrepareRequest(event: {
        turnIndex: number;
        transport: ChatTransport;
        model: string;
        signal?: TauAbortSignal;
    }, ctx: ExtensionContext): Promise<{
        transport: ChatTransport;
        model: string;
    }>;
    /** Run before_agent_start handlers. systemPrompt replacements chain; injected messages accumulate. */
    runBeforeAgentStart(prompt: string, systemPrompt: string, ctx: ExtensionContext): Promise<{
        systemPrompt: string;
        messages: CustomMessageInput[];
    }>;
    notifyMessageStart(message: AgentMessage, ctx: ExtensionContext): Promise<void>;
    notifyMessageUpdate(message: AssistantMessage, event: ChatStreamEvent, ctx: ExtensionContext): Promise<void>;
    /** Run message_end handlers. Replacements chain; a replacement changing the role is ignored. */
    runMessageEnd(message: AgentMessage, ctx: ExtensionContext): Promise<AgentMessage>;
    notifyToolExecutionStart(event: Omit<ToolExecutionStartEvent, "type">, ctx: ExtensionContext): Promise<void>;
    notifyToolExecutionUpdate(event: Omit<ToolExecutionUpdateEvent, "type">, ctx: ExtensionContext): Promise<void>;
    notifyToolExecutionEnd(event: Omit<ToolExecutionEndEvent, "type">, ctx: ExtensionContext): Promise<void>;
    notifySessionStart(reason: SessionStartEvent["reason"], ctx: ExtensionContext): Promise<void>;
    notifySessionShutdown(reason: SessionShutdownEvent["reason"], ctx: ExtensionContext): Promise<void>;
    notifySessionInfoChanged(name: string | undefined, ctx: ExtensionContext): Promise<void>;
    notifyAgentStart(ctx: ExtensionContext): Promise<void>;
    notifyAgentEnd(messages: readonly AgentMessage[], ctx: ExtensionContext): Promise<void>;
    notifyTurnStart(turnIndex: number, ctx: ExtensionContext): Promise<void>;
    /** Failures the host did not receive, oldest first. */
    readonly unhandledErrors: {
        event: string;
        error: Error;
    }[];
    /** Keep the last 100 undelivered diagnostics, even if the host's sink itself fails. */
    reportError(event: string, cause: unknown): void;
    /**
     * Run an actionable boundary (pi emitBoundary): each handler sees the drafts
     * so far; a result's `entries` replaces them, its `continue` overrides the
     * request. A handler that throws is reported like a notification's (P117) and counts as no result.
     */
    private runBoundary;
    runTurnEnd(event: Omit<TurnEndEvent, "type" | "entries" | "continue">, ctx: ExtensionContext): Promise<{
        entries: BoundaryDraft[];
        continue: boolean;
    }>;
    runBeforeSettle(outcome: ActivityOutcome, ctx: ExtensionContext): Promise<{
        entries: BoundaryDraft[];
        continue: boolean;
    }>;
    notifyAgentSettled(aborted: boolean, ctx: ExtensionContext): Promise<void>;
    /** Run one handler; its failure is reported (P117: with or without a sink) and counts as no result. */
    private guarded;
}
