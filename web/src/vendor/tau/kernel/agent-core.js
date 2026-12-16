import { labelEntry, logWith, noteChange, recordConfirmed, usageEntry } from "./agent-log.js";
import { SessionError, TauError } from "./errors.js";
import { LoopCommitter } from "./loop-commit.js";
import { LoopInput } from "./loop-input.js";
import { buildLoopPorts, loopRunsTools } from "./loop-ports.js";
import { requestMessages } from "./message-copy.js";
import { MessageDelivery } from "./message-delivery.js";
import { noToolExecution } from "./no-tools.js";
import { defaultPlatform } from "./platform.js";
import { getCurrentSystemPrompt, normalizeMessageContent } from "./projection.js";
import { RunLifecycle, startRun } from "./run-lifecycle.js";
import { createSessionLog } from "./session-coordinator.js";
import { ToolState, withoutHiddenDeclarations } from "./tool-state.js";
import { assertToolSchema, } from "./tools.js";
/** No cap unless the host sets one (pi, Claude Code and Codex do not cap a prompt; Esc stops a run). */
const DEFAULT_MAX_TURNS = Number.POSITIVE_INFINITY;
/**
 * The agent without a loop of its own (P94). Conversation state lives in the session log (P22):
 * every write is an append, `messages` is the log's projection, and each LLM request is built
 * from it.
 *
 * P88: the agent assembles its parts and keeps the public surface. The run handle, the
 * operation and settlement are run-lifecycle.ts's; the log, its projection and the session
 * view session-coordinator.ts's; tool batches tool-batch.ts's (scheduling primitives in
 * tool-scheduling.ts). P94: input state is loop-input.ts's, commits loop-commit.ts's, and runs
 * and turns the loop driver's the entry chose (loop-contract.ts) — built once, here.
 */
export class AgentCore {
    /** The view of private state the split-out modules read (P51: agent-internals.ts). */
    internals = this.exposeInternals();
    /** The tool set (P50: tool-state.ts). */
    toolState = new ToolState(this.internals);
    /** The session log, its projection and the writer (P88: session-coordinator.ts; P97: AgentParts.session). */
    log;
    /** Whether requests declare tools: the tool execution runs them and the loop takes them (P97, P108). */
    runsTools;
    /** This agent's binding to its registry (P97): the host's actions, while no later agent bound it. */
    binding;
    /** The operation holding the agent and how runs settle (P88: run-lifecycle.ts). */
    lifecycle;
    /** Queues, held messages and hidden declarations (P94: loop-input.ts). */
    input;
    /** Runs and turns: the driver the entry's factory built (P94). */
    loop;
    platform;
    /** Replaced, not mutated, when setModel switches provider (P28; P70: AgentOptions.model). */
    currentModelInfo;
    currentTransport;
    baseTools;
    extensions;
    hostContext;
    capabilities;
    /** Model of this agent's requests (Agent.setModel; starts as AgentOptions.model.id). */
    currentModel;
    currentThinkingLevel;
    executionMode;
    /** Where extensions' custom messages go, and when a tracked one reached the log (P121: message-delivery.ts). */
    delivery;
    /** Calls tools make through ctx.executeTool(), and their record per model-issued call. */
    nestedCalls;
    /**
     * Build the agent from its parts (P94, P97), in order: the log and input state, the committer,
     * the tool execution with nested calls, the loop driver, then the binding to the extensions.
     * Each factory runs once; the agent keeps its parts for life.
     */
    constructor(options, parts) {
        this.platform = options.platform ?? defaultPlatform();
        // The types require both; a JS caller that leaves the transport out gets a plain message (P70).
        if (!options.transport) {
            throw new TauError("invalid_options", "AgentOptions.transport is required: the kernel speaks no protocol itself (use a transport from @yophon/tau-providers or your own)");
        }
        this.currentModelInfo = options.model;
        this.currentTransport = options.transport;
        this.baseTools = [...(options.tools ?? [])];
        for (const tool of this.baseTools)
            assertToolSchema(tool);
        this.extensions = options.extensions;
        this.hostContext = options.hostContext;
        this.capabilities = { ...options.capabilities, platform: this.platform };
        let early; // P113: a factory reported its branch before it returned the log
        this.log = (parts.session ?? createSessionLog)({
            session: options.session,
            seed: (options.initialMessages ?? []).map(normalizeMessageContent),
            platform: this.platform,
            onBranchLoaded: (initial) => {
                if (this.log)
                    this.toolState.restoreToolsFromTranscript({ initial });
                else
                    early = early || initial;
            },
        });
        if (early !== undefined)
            this.toolState.restoreToolsFromTranscript({ initial: early });
        this.lifecycle = new RunLifecycle({
            extensions: this.extensions,
            extensionContext: () => this.extensionContext(),
            released: () => this.delivery.land(),
        });
        this.currentModel = options.model.id;
        this.currentThinkingLevel = options.thinkingLevel;
        this.executionMode = options.toolExecution ?? "parallel";
        const steeringMode = options.steeringMode ?? "one-at-a-time";
        const followUpMode = options.followUpMode ?? "one-at-a-time";
        if (options.verifyTranscript)
            logWith(this.log, "assertTranscriptMatchesLog");
        this.input = new LoopInput({ extensions: this.extensions, extensionContext: () => this.extensionContext() }, { steeringMode, followUpMode, ...parts.loop.capabilities });
        this.delivery = new MessageDelivery({
            input: this.input,
            lifecycle: this.lifecycle,
            log: this.log,
            current: () => this.binding?.current,
            resumeTurn: () => this.hostAction("resumeTurn"),
            report: (event, error) => this.extensions?.reportError(event, error),
        });
        const committer = new LoopCommitter({
            extensions: this.extensions,
            log: { record: (message, onRecorded, ending) => recordConfirmed(this.log, message, onRecorded, ending) },
            nested: { take: (id) => this.nestedCalls?.takeRecord(id) },
        });
        const toolExecution = (parts.tools ?? noToolExecution)({
            platform: this.platform,
            extensions: this.extensions,
            scheduling: options.toolScheduling,
            preflightLock: options.preflightLock,
            toolContext: (ctx, toolCallId, signal, tool) => this.toolContext(ctx, toolCallId, signal, tool),
            commit: (toolCall, outcome, ctx, batch) => committer.commitToolResult(toolCall, outcome, ctx, batch),
        });
        this.runsTools = loopRunsTools(parts.loop, toolExecution, this.baseTools);
        if (toolExecution.runsTools && !toolExecution.createNestedCalls)
            throw new TauError("invalid_options", "Tool execution requires createNestedCalls");
        this.nestedCalls = toolExecution.createNestedCalls?.({
            getTools: () => this.toolState.callableTools(),
            isSequential: () => this.executionMode === "sequential",
            runToolCall: (call, tools, parentId, signal, onUpdate) => toolExecution.runNested(call, tools, this.extensionContext(), parentId, signal, onUpdate),
        });
        this.loop = parts.loop(this.loopPorts(committer, toolExecution), {
            systemPrompt: options.systemPrompt,
            maxTurnsPerPrompt: options.maxTurnsPerPrompt ?? DEFAULT_MAX_TURNS,
            continueAfterLength: Math.max(0, options.continueAfterLength ?? 0),
            toolExecution: this.executionMode,
            verifyTranscript: options.verifyTranscript ?? !!this.log.assertTranscriptMatchesLog,
            finishTurn: options.finishTurn,
            steeringMode,
            followUpMode,
        });
        // P97: bound last, so a constructor that fails above leaves the registry with its earlier agent.
        this.binding = options.extensions?.bindAgent({
            sendMessage: (input, sendOptions) => this.delivery.send(input, sendOptions),
            trySendMessage: (input, sendOptions) => this.delivery.trySend(input, sendOptions),
            sendUserMessage: (content, sendOptions) => {
                // pi semantics: always triggers a turn. Streaming → steer/followUp; idle →
                // the host submits a fresh prompt (no host action → the call is a no-op
                // beyond a queued message, so require it explicitly).
                if (this.lifecycle.looping) {
                    // Queued input from an extension passes the input handlers too (pi source "extension").
                    const behavior = sendOptions?.deliverAs === "followUp" ? "followUp" : "steer";
                    this.input.enqueueExtensionInput(content, behavior);
                    return;
                }
                // Between prompt() starting and the loop running (input, before_agent_start)
                // the agent is neither idle nor streaming: a host submitPrompt would be
                // refused and the message silently lost, so say so (HF-11).
                const operation = this.lifecycle.operation;
                if (operation === "prompt" || operation === "resume") {
                    throw new TauError("busy", "sendUserMessage() before the agent loop started; use sendMessage({ deliverAs })");
                }
                if (operation !== undefined) {
                    throw new TauError("busy", "sendUserMessage() while navigating; use sendMessage({ deliverAs })");
                }
                const submit = this.hostAction("submitPrompt");
                if (!submit) {
                    throw new TauError("no_host", "sendUserMessage() while idle requires a host that provides submitPrompt");
                }
                this.lifecycle.startOrDefer(() => submit(content));
            },
            appendEntry: (customType, data) => {
                const log = logWith(this.log, "appendEntry", "background");
                log.background(log.appendEntry({ type: "custom", customType, data }));
            },
            setSessionName: (name) => this.setSessionName(name),
            setLabel: (entryId, label) => {
                const log = logWith(this.log, "sessionManager", "appendEntry", "background");
                // pi throws for an unknown target; the check runs on the last refreshed log.
                if (!log.sessionManager().getEntry(entryId))
                    throw new SessionError("not_found", `Entry ${entryId} not found`);
                log.background(log.appendEntry({ type: "label", targetId: entryId, label }));
            },
            abort: () => {
                this.abort("Aborted by extension");
            },
            getActiveTools: () => this.toolState.getActiveTools(),
            getAllTools: () => this.toolState.getAllTools(),
            setActiveTools: (toolNames) => this.toolState.setActiveTools(toolNames),
            getSessionName: () => this.log.sessionManager?.().getSessionName(),
            setModel: (model) => this.switchModelForExtension(model),
            getThinkingLevel: () => this.currentThinkingLevel,
            setThinkingLevel: (level) => this.setThinkingLevel(level),
            // P78: host extension points that run extension code (host-ext's commands) take the context here.
            extensionContext: () => this.extensionContext(),
        }, this, () => this.delivery.dropAll());
    }
    /** Names of the active tools, the ones declared to the model (pi getActiveTools). */
    getActiveTools() {
        return this.toolState.getActiveTools();
    }
    /** Every registered tool, active or not (pi getAllTools). */
    getAllTools() {
        return this.toolState.getAllTools();
    }
    /** Tools callable through `ctx.executeTool()`, without `execute`. */
    getCallableTools() {
        return this.toolState.getCallableTools();
    }
    /**
     * Set the active tools by name (pi setActiveTools): unknown and `hidden` tools are
     * ignored, and the change applies from the next request. Only registered tools can
     * be activated, so a host that never registered a tool keeps it out
     * (D20). Deactivating any tool drops the names still pending from the transcript;
     * a change that only adds tools (tool_search loading some) keeps them (pi).
     */
    setActiveTools(toolNames) {
        this.toolState.setActiveTools(toolNames);
    }
    /**
     * Set the host's default tools (pi usesDefaultTools, 1.4 #10785): unlike setActiveTools, the
     * tools a resumed session recorded still win, with `modifiers` (`--tools +name`/`-name`)
     * applied to them. A session that recorded none keeps these.
     */
    setDefaultTools(toolNames, modifiers = []) {
        this.toolState.setDefaultTools(toolNames, modifiers);
    }
    /**
     * The tools the model sees in the next request: active, with loadout descriptions,
     * without hidden declarations. Hosts build their system prompt's tool list from it.
     */
    getDeclaredTools() {
        // P97, P108: an agent whose tool execution or loop runs no tools declares none, whatever is registered.
        if (!this.runsTools)
            return [];
        return this.toolState.getDeclaredTools();
    }
    /**
     * The context one tool call's execute receives (pi ExtensionToolContext): the
     * shared context plus executeTool/tools bound to this call. Only tools get it —
     * handlers keep the plain context, so a tool_call handler cannot recurse.
     */
    toolContext(ctx, toolCallId, signal, tool) {
        const toolCtx = Object.create(ctx);
        Object.defineProperty(toolCtx, "tools", { get: () => this.toolState.getCallableTools(), enumerable: true });
        Object.defineProperty(toolCtx, "executeTool", {
            value: (name, args, options = {}) => this.nestedCalls.execute(toolCallId, name, args, {
                signal: options.signal ?? signal,
                onUpdate: options.onUpdate,
            }),
            enumerable: true,
        });
        // P121: tasks the tool registers are its extension's (registry.unload cancels them).
        return tool && this.extensions ? this.extensions.toolContext(toolCtx, tool) : toolCtx;
    }
    /** The model-visible conversation: the session log's projection (read-only; P22). */
    get messages() {
        return this.log.messages;
    }
    /**
     * Append a message the host produced outside the loop (e.g. the TUI's `!`
     * user bash) to the log. Replaces pushing onto `messages`, which is now a
     * read-only projection. P121: also how a host writes back an extension's custom message that
     * clearQueue() returned (the same object), so its trySendMessage delivery resolves.
     */
    async appendMessage(message) {
        if (this.lifecycle.looping)
            throw new TauError("busy", "appendMessage() while the agent loop is running");
        await this.log.flushWrites();
        // P121: a message trySendMessage queued and clearQueue() returned settles its delivery here.
        await this.delivery.settle(message, (stored) => this.log.record(normalizeMessageContent(message), stored));
    }
    /** The read-only session view handed to extensions as ctx.sessionManager (pi ReadonlySessionManager). */
    sessionManager() {
        return logWith(this.log, "sessionManager").sessionManager();
    }
    /**
     * Wait until every queued log write has landed in `messages`. Extension
     * actions such as an idle `sendMessage` append asynchronously (the store is
     * async); a host that renders new messages after running an extension command
     * awaits this first. Rethrows a failed background write.
     */
    async flush() {
        await this.log.flushWrites();
    }
    /** Session entry id a projected message came from (undefined for messages not in `messages`, or a log without entry ids). */
    entryIdOf(message) {
        return this.log.entryIdOf?.(message);
    }
    /** Context handed to extension handlers; also usable by hosts to dispatch extension commands. */
    extensionContext() {
        const agent = this;
        const ctx = {
            ...(this.binding
                ? {
                    writer: this.binding.writer,
                    tasks: {
                        register: (label, cancel) => {
                            this.binding?.check();
                            return this.extensions.registerTask(label, cancel);
                        },
                    },
                }
                : {}),
            declaredTools: () => this.getDeclaredTools(),
            get messages() {
                return agent.messages;
            },
            capabilities: this.capabilities,
            // P73, P74: neutral reads and writes (the CLI's /btw, @yophon/tau-ext-compaction build on them).
            nextRequest: (options) => this.nextRequest(options),
            // P113: a write the log cannot take is absent, so an extension degrades before it spends a request.
            appendUsage: this.log.appendEntry &&
                ((entry) => {
                    this.binding?.check();
                    return this.appendUsage(entry);
                }),
            appendCompaction: this.log.appendCompaction &&
                ((result) => {
                    this.binding?.check();
                    return this.appendCompaction(result);
                }),
            appendContextEdit: this.log.appendContextEdit &&
                ((targetId, replacement) => {
                    this.binding?.check();
                    return this.appendContextEdit(targetId, replacement);
                }),
            get modelInfo() {
                return agent.modelInfo;
            },
            abort: () => {
                this.binding?.check();
                const hostAbort = this.hostAction("abort");
                if (hostAbort)
                    hostAbort();
                else
                    this.abort("Aborted by extension");
            },
            isIdle: () => this.isIdle,
            get signal() {
                return agent.signal;
            },
            hasPendingMessages: () => this.hasQueuedMessages(),
            shutdown: () => {
                this.binding?.check();
                this.hostAction("shutdown")?.();
            },
            cwd: this.capabilities.paths?.cwd ?? this.capabilities.fs?.cwd ?? "",
            get model() {
                return agent.currentModel;
            },
            get thinkingLevel() {
                return agent.currentThinkingLevel;
            },
            sessionManager: this.log.sessionManager?.(),
            getSystemPrompt: () => getCurrentSystemPrompt(this.messages),
        };
        // P77b (D77b): the host's members (the CLI's ui, isProjectTrusted), passed on as given.
        const members = this.hostContext?.(() => ctx);
        if (members) {
            for (const key of Object.keys(members)) {
                if (key in ctx) {
                    throw new TauError("invalid_options", `hostContext member "${key}" is named like a kernel member`);
                }
                Object.defineProperty(ctx, key, {
                    ...Object.getOwnPropertyDescriptor(members, key),
                    enumerable: true,
                    configurable: true,
                });
            }
        }
        return ctx;
    }
    /** Replace the host's context members (P77b; was setUi): the next extension context has them. */
    setHostContext(hostContext) {
        this.hostContext = hostContext;
    }
    /** The model this agent's requests use. */
    get model() {
        return this.currentModel;
    }
    /** The provider of that model, as assistant messages record it (P43: the shell tools' TAU_SESSION_PROVIDER). */
    get provider() {
        return this.labels().provider;
    }
    /**
     * What the host told this agent about its model (P73): AgentOptions.model, replaced by setModel
     * when it switches provider, transport, window or output limit. A plain setModel(id) changes
     * the model requests use (`model`), not this.
     */
    get modelInfo() {
        return this.currentModelInfo;
    }
    /** This agent's model channel (P73): AgentOptions.transport, replaced by setModel({ transport }). */
    get transport() {
        return this.currentTransport;
    }
    /** The provider and api labels messages carry (P70): AgentOptions.model's, else the transport's, else "unknown". */
    labels() {
        return {
            provider: this.currentModelInfo.provider ?? this.currentTransport.provider ?? "unknown",
            api: this.currentModelInfo.api ?? this.currentTransport.api ?? "unknown",
        };
    }
    /**
     * Use another model from the next request on and log a model_change entry
     * (pi). No events: hosts run model_select around it; the extension-facing
     * `api.setModel` does that itself.
     *
     * `options` switch the provider with it (P28, D21 addendum): another
     * transport (endpoint, key, wire protocol), the provider and api labels the
     * messages carry, and the model's context window. The switch takes effect
     * between requests; the transports turn earlier messages from another model
     * into what the new one accepts (pi transformMessages).
     */
    setModel(model, options = {}) {
        const switchesProvider = options.transport !== undefined ||
            (options.provider !== undefined && options.provider !== this.currentModelInfo.provider) ||
            (options.api !== undefined && options.api !== this.currentModelInfo.api) ||
            ("contextWindow" in options && options.contextWindow !== this.currentModelInfo.contextWindow) ||
            ("maxOutputTokens" in options && options.maxOutputTokens !== this.currentModelInfo.maxOutputTokens);
        if (model === this.currentModel && !switchesProvider)
            return;
        if (switchesProvider) {
            const next = { ...this.currentModelInfo, id: model };
            // P70: a new transport brings its own labels unless the options name them.
            if (options.transport) {
                delete next.provider;
                delete next.api;
            }
            if (options.provider !== undefined)
                next.provider = options.provider;
            if (options.api !== undefined)
                next.api = options.api;
            if ("contextWindow" in options) {
                if (options.contextWindow === undefined)
                    delete next.contextWindow;
                else
                    next.contextWindow = options.contextWindow;
            }
            if ("maxOutputTokens" in options) {
                if (options.maxOutputTokens === undefined)
                    delete next.maxOutputTokens;
                else
                    next.maxOutputTokens = options.maxOutputTokens;
            }
            this.currentModelInfo = next;
            if (options.transport)
                this.currentTransport = options.transport;
        }
        this.currentModel = model;
        const { provider } = this.labels();
        noteChange(this.log, { type: "model_change", provider, modelId: model });
    }
    /** The thinking level sent with requests; undefined = the endpoint's default. */
    get thinkingLevel() {
        return this.currentThinkingLevel;
    }
    /** Change the thinking level from the next request on; logs a thinking_level_change entry (pi words: "none" → "off"). */
    setThinkingLevel(level) {
        if (level === this.currentThinkingLevel)
            return;
        this.currentThinkingLevel = level;
        if (level === undefined)
            return;
        noteChange(this.log, { type: "thinking_level_change", thinkingLevel: level === "none" ? "off" : level });
    }
    /** The extension-facing model switch: model_select before, the switch, model_select after (pi setModel). */
    async switchModelForExtension(requested) {
        const ctx = this.extensionContext();
        const previous = this.currentModel;
        const decision = this.extensions
            ? await this.extensions.runModelSelectBefore({ currentModel: previous, requestedModel: requested }, ctx)
            : { model: requested };
        if ("cancel" in decision && decision.cancel)
            return false;
        this.setModel(decision.model);
        await this.extensions?.notifyModelSelected({ previousModel: previous, requestedModel: requested, selectedModel: decision.model }, ctx);
        return true;
    }
    /**
     * Everything this session was billed for, all branches, compaction-proof
     * (D19): assistant turns, summaries and tool-reported usage. Hosts show it as
     * the session cost; how full the context is is an extension's (P74: @yophon/tau-ext-compaction).
     */
    getSessionUsage() {
        return logWith(this.log, "sessionUsage").sessionUsage;
    }
    /**
     * The host's action through this agent's binding (P97): TauError("stale_extension") once another
     * agent bound the registry, so this agent's ctx never commands the host on that agent's behalf.
     */
    hostAction(name) {
        return this.binding?.hostAction(name);
    }
    /**
     * Name the session (pi setSessionName), in turn with the run's writes (P58: a host's recorder
     * beside them forked the log). P92: hosts and extensions share it. Once the entry is written and
     * the projection refreshed, session_info_changed runs outside the writer, so a listener may await
     * a write (another rename included). Rejects when the write fails; a failing listener is reported.
     */
    async setSessionName(name) {
        await logWith(this.log, "appendEntry").appendEntry({ type: "session_info", name });
        await this.extensions?.notifySessionInfoChanged(name, this.extensionContext());
    }
    /**
     * Label an entry of the session tree, or clear its label with an empty one (P39f, the
     * host's /tree; pi's setLabel through appendLabelChange). Throws for an unknown entry.
     */
    async setLabel(entryId, label) {
        await labelEntry(this.log, entryId, label);
    }
    /**
     * The next request as the loop would build it now (P73, D73): the committed messages through
     * the `context` hook with hidden tool declarations filtered out — the same prefix a request
     * sent now would carry, so a warm prompt cache serves a request that appends to it — the model,
     * thinking level and this agent's transport (P77a: whatever a request carries besides — headers,
     * provider callbacks, prices — the host's wrapped transport adds). `{ context: false }` leaves the
     * messages empty and runs no `context` handler: the channel only, for requests that bring their
     * own messages. `model` (P74): the request is for another model (a summary model on its own transport).
     * Sends nothing, records nothing; works while a run is in flight (it sees the committed messages,
     * not the reply being written). The messages are the caller's own (P109, message-copy.ts).
     */
    async nextRequest(options = {}) {
        this.binding?.check();
        const ctx = this.extensionContext();
        let messages = [];
        if (options.context !== false) {
            messages = await (this.extensions?.runContext(this.messages, ctx) ?? requestMessages(this.messages));
            messages = withoutHiddenDeclarations(messages, this.input.hiddenDeclarations);
        }
        const model = options.model ?? this.currentModel;
        return {
            transport: this.currentTransport,
            request: {
                messages,
                model,
                ...(this.currentThinkingLevel !== undefined ? { thinkingLevel: this.currentThinkingLevel } : {}),
            },
            labels: this.labels(),
        };
    }
    /**
     * Log a `usage` entry (P73, D73): a request made outside the conversation, counted in the
     * session totals and never in the context. The usage is written as given (P77a: its cost is what
     * the transport that answered filled — @yophon/tau-providers' withPricing). Written after every
     * queued write.
     */
    async appendUsage(entry) {
        await usageEntry(this.log, entry);
    }
    /**
     * Log a `compaction` entry after every queued write and rebuild the context (P74, D74): the
     * projection then starts from its summary, keeping history from `firstKeptEntryId`. Checks that
     * the entry is on the current branch (TauError("invalid_state") otherwise, nothing written),
     * checkpoints the current system message at the boundary (the system messages it summarizes
     * leave the context with it, pi CompactionEntry.systemMessage); the usage is written as given
     * (P77a: priced by the summary's transport). `fromHook` marks content an extension supplied (pi).
     * Returns the entry.
     */
    async appendCompaction(result) {
        return logWith(this.log, "appendCompaction").appendCompaction(result);
    }
    /**
     * Log a `context_edit` entry after every queued write and rebuild the context (P74, D74): null
     * omits the target from model context (the entry itself stays), a replacement changes only its
     * content (pi 0.87.0). Returns the entry.
     */
    async appendContextEdit(targetId, replacement) {
        return logWith(this.log, "appendContextEdit").appendContextEdit(targetId, replacement);
    }
    /**
     * Queue input for the running prompt: committed after the current turn, before
     * the next request. Input handlers see it first (pi 0.86.0, streamingBehavior
     * "steer") and may transform or consume it; the result says which (pi 0.99.0).
     */
    steer(content) {
        return this.input.queueInput(content, "steer", "interactive");
    }
    /** Queue input consumed when the prompt would otherwise end; the loop then continues. Same input rules as steer(). */
    followUp(content) {
        return this.input.queueInput(content, "followUp", "interactive");
    }
    hasQueuedMessages() {
        return this.input.hasQueuedMessages();
    }
    /**
     * Empty both queues and return what they held (pi AgentSession.clearQueue).
     * Queues survive an abort by design; hosts call this when a run ends to restore
     * the user's queued text to the editor instead of replaying it later. P121: `take` picks the
     * messages to take out (default all); the rest stay queued, in order. A custom message an extension
     * sent with trySendMessage counts as dropped unless the host writes it with appendMessage() before
     * the next prompt(), resume() or moveLeaf().
     */
    clearQueue(take) {
        const cleared = { steering: takeFrom(this.input.steering, take), followUp: takeFrom(this.input.followUp, take) };
        this.delivery.release([...cleared.steering, ...cleared.followUp]);
        return cleared;
    }
    /** True when no operation holds the agent (pi isIdle). */
    get isIdle() {
        return this.lifecycle.operation === undefined;
    }
    /** Abort signal of the operation in flight; undefined when idle (pi ctx.signal). */
    get signal() {
        return this.lifecycle.signal;
    }
    /**
     * Abort whatever holds the agent — a run (an extension waiting in it included), a navigation
     * with its branch summary (pi AgentSession.abort). No-op when idle.
     */
    abort(reason = "Aborted") {
        this.lifecycle.abort(reason);
    }
    clearSteeringQueue() {
        this.delivery.discard(this.input.steering.clear());
    }
    clearFollowUpQueue() {
        this.delivery.discard(this.input.followUp.clear());
    }
    /** Start immediately. Unsubscribing leaves the run active. */
    startPrompt(input, signal) {
        return startRun((local) => this.prompt(input, local), signal);
    }
    startResume(signal) {
        return startRun((local) => this.resume(local), signal);
    }
    /**
     * Commit `input` as the user's message and run the loop until it settles. Holds the agent's
     * "prompt" operation (a second prompt/resume/moveLeaf is busy); a turn the previous run left
     * without tool results gets them first (P85).
     */
    prompt(input, signal) {
        return this.lifecycle.run("prompt", signal, (local) => {
            this.binding?.check();
            this.delivery.dropReleased();
            return this.loop.prompt(input, local);
        });
    }
    /**
     * Run the agent loop without committing new user input — the continuation
     * behind sendMessage({triggerTurn:true}) while idle (pi's _runAgentPrompt
     * for app messages). The conversation must already end in something the
     * model should answer (a user/custom message).
     */
    resume(signal) {
        return this.lifecycle.run("resume", signal, (local) => {
            this.binding?.check();
            this.delivery.dropReleased();
            return this.loop.resume(local);
        });
    }
    /**
     * Move the session's leaf (P78, D78: the mechanism under /tree; navigateTo until P77b — the
     * policy is @yophon/tau-sessions' createTreeNavigation). Holds the agent's "navigate" operation
     * while `plan` runs and the move is written: prompt()/resume() and other moves are refused (busy),
     * messages extensions send meanwhile land on the new path, and `signal`/abort() cancel. `plan`
     * sees the leaf as it is under the lock (pending writes flushed) and returns the move, or
     * undefined to leave the leaf where it is. The move writes the branch_summary and the label it
     * carries, rebuilds the conversation from the new path and restores its tools. A plan that throws
     * fails the move; the operation is released either way. No events: the policy fires its own.
     */
    async moveLeaf(plan, options) {
        const log = logWith(this.log, "moveLeaf");
        const handle = this.lifecycle.claim("navigate", options?.signal);
        this.delivery.dropReleased();
        try {
            return await log.moveLeaf(plan, handle.signal);
        }
        finally {
            this.lifecycle.release();
        }
    }
    /**
     * The loop driver's ports (P94, loop-contract.ts): each one an object of its own with only the
     * operations listed there — never the agent, its log or its lifecycle themselves.
     */
    loopPorts(committer, toolExecution) {
        const agent = this;
        return buildLoopPorts({
            input: this.input,
            log: this.log,
            lifecycle: this.lifecycle,
            toolState: this.toolState,
            committer,
            toolExecution,
            runsTools: this.runsTools,
            nestedCalls: this.nestedCalls,
            model: {
                get model() {
                    return agent.currentModel;
                },
                get transport() {
                    return agent.currentTransport;
                },
                get thinkingLevel() {
                    return agent.currentThinkingLevel;
                },
                labels: () => this.labels(),
            },
            extensions: this.extensions,
            abort: () => this.abort(),
            context: () => this.extensionContext(),
            delivered: (message) => this.delivery.delivered(message),
        });
    }
    /** What the split-out modules read (P51: agent-internals.ts): getters read the current values. */
    exposeInternals() {
        const agent = this;
        return {
            get activePath() {
                return agent.log.activePath ?? [];
            },
            get baseTools() {
                return agent.baseTools;
            },
            get extensions() {
                return agent.extensions;
            },
        };
    }
}
/** P121: take what `take` accepts (all without it) out of `queue`; the rest stays, in order. */
function takeFrom(queue, take) {
    const all = queue.clear();
    if (!take)
        return all;
    const taken = all.filter((message) => take(message));
    queue.restore(all.filter((message) => !taken.includes(message)));
    return taken;
}
