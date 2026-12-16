// Opt-in in-process tracing (P86). The settled-span shape follows pi's telemetry StoredSpan
// (pi packages/telemetry/src/index.ts: id, traceId, parentId, name, start/end, attributes, status).
// Deviations: no startSpan(callback) context propagation — the registry reports lifecycle points to
// one tracer per agent, so there is no async or global context; only error codes/names are kept
// (pi records error.message, which can carry paths and arguments), and only codes/names from a fixed
// list (a code or name is a writable string too); no metrics, links or storage.
/** Create a tracer; attach it with `registry.setTracer(tracer)`. Nothing is traced until then. */
export function createTracer(options) {
    return new SpanTracer(options);
}
/** Every kernel error code; the Record type makes tsc flag a code added in errors.ts but missing here. */
const KERNEL_CODES = {
    platform_missing: true,
    http_error: true,
    network_error: true,
    stream_error: true,
    timeout: true,
    aborted: true,
    max_turns: true,
    no_host: true,
    no_session: true,
    busy: true,
    unsupported: true,
    cancelled: true,
    compaction_failed: true,
    invalid_response: true,
    invalid_tool: true,
    invalid_options: true,
    invalid_extension: true,
    stale_extension: true,
    invalid_state: true,
    not_found: true,
    permission_denied: true,
    is_directory: true,
    not_directory: true,
    invalid: true,
    unknown: true,
    invalid_session: true,
    invalid_entry: true,
    invalid_fork_target: true,
    shell_unavailable: true,
    spawn_error: true,
};
const SAFE_CODES = new Set(Object.keys(KERNEL_CODES));
const SAFE_NAMES = new Set([
    "Error",
    "TypeError",
    "RangeError",
    "SyntaxError",
    "ReferenceError",
    "EvalError",
    "URIError",
    "AggregateError",
    "AbortError",
    "TimeoutError",
    "TauError",
    "HttpError",
    "FileError",
    "SessionError",
    "ShellError",
]);
/** A recognized code or name, else "unknown": anything else may be a message, path or key. */
function errorCode(error) {
    try {
        if (!(error instanceof Error))
            return "unknown";
        const code = error.code;
        if (typeof code === "string" && SAFE_CODES.has(code))
            return code;
        const name = error.name;
        return typeof name === "string" && SAFE_NAMES.has(name) ? name : "unknown";
    }
    catch {
        // A throwing getter or proxy: the stream wrapper must not throw something else into the agent.
        return "unknown";
    }
}
function isAbort(error) {
    const code = errorCode(error);
    return code === "aborted" || code === "cancelled" || code === "AbortError";
}
function failureOutcome(error) {
    return isAbort(error) ? "cancelled" : "error";
}
function activityOutcome(outcome) {
    return outcome === "completed" ? "ok" : outcome === "aborted" ? "cancelled" : "error";
}
class SpanTracer {
    sink;
    now;
    newId;
    open = new Map();
    prompt;
    run;
    turn;
    modelRequest;
    /** Open tool spans by tool call id. */
    tools = new Map();
    /** Tool calls of the current turn that got a span, so turn_end only adds the ones nobody announced. */
    seenTools = new Set();
    runs = 0;
    runOutcome;
    promptOutcome;
    constructor(options) {
        this.sink = options.sink;
        // The host's clock and id source must not throw into the agent (the stream wrapper calls them).
        const clock = options.now ?? Date.now;
        this.now = () => {
            try {
                const time = clock();
                return typeof time === "number" ? time : 0;
            }
            catch {
                return 0;
            }
        };
        let next = 0;
        const fallbackId = () => `t${++next}`;
        const ids = options.newId ?? fallbackId;
        this.newId = () => {
            try {
                const id = ids();
                return typeof id === "string" ? id : fallbackId();
            }
            catch {
                return fallbackId();
            }
        };
    }
    start(kind, name, parent, attributes = {}) {
        const span = {
            traceId: parent?.traceId ?? this.newId(),
            spanId: this.newId(),
            ...(parent ? { parentSpanId: parent.spanId } : {}),
            kind,
            name,
            startTime: this.now(),
            attributes,
        };
        this.open.set(span.spanId, span);
        return span;
    }
    /** End a span once; its open descendants end first (incomplete, or cancelled under a cancelled parent). */
    end(span, outcome, code) {
        if (!span || !this.open.has(span.spanId))
            return;
        const cascade = outcome === "cancelled" ? "cancelled" : "incomplete";
        for (const child of [...this.open.values()]) {
            if (child.parentSpanId === span.spanId)
                this.end(child, cascade);
        }
        this.open.delete(span.spanId);
        if (this.prompt === span)
            this.prompt = undefined;
        if (this.run === span)
            this.run = undefined;
        if (this.turn === span)
            this.turn = undefined;
        if (this.modelRequest === span)
            this.modelRequest = undefined;
        if (span.kind === "tool" && this.tools.get(String(span.attributes.toolCallId)) === span) {
            this.tools.delete(String(span.attributes.toolCallId));
        }
        const endTime = this.now();
        this.emit({
            traceId: span.traceId,
            spanId: span.spanId,
            ...(span.parentSpanId !== undefined ? { parentSpanId: span.parentSpanId } : {}),
            kind: span.kind,
            name: span.name,
            startTime: span.startTime,
            endTime,
            durationMs: Math.max(0, endTime - span.startTime),
            outcome,
            ...(code !== undefined ? { errorCode: code } : {}),
            attributes: { ...span.attributes },
        });
    }
    emit(span) {
        try {
            const result = this.sink(span);
            if (result && typeof result.then === "function") {
                result.then(undefined, () => { });
            }
        }
        catch {
            // A failing sink loses its span, nothing else.
        }
    }
    innermost() {
        return this.turn ?? this.run ?? this.prompt;
    }
    agentStart() {
        // A run still open here never settled (its prompt was interrupted before agent_settled).
        if (this.run)
            this.end(this.prompt ?? this.run, "incomplete");
        if (!this.prompt) {
            this.prompt = this.start("prompt", "prompt", undefined);
            this.runs = 0;
            this.promptOutcome = undefined;
        }
        const index = this.runs++;
        this.run = this.start("run", "run", this.prompt, { index, continuation: index > 0 });
        this.runOutcome = undefined;
    }
    agentEnd(aborted = false) {
        if (!this.run)
            return;
        // Only an abort ends a run between turn_start and turn_end.
        if (this.turn) {
            this.end(this.turn, "cancelled");
            this.runOutcome = "cancelled";
        }
        // Aborted before its first turn or between turns: not what the last turn_end said.
        if (aborted)
            this.runOutcome = "cancelled";
        const outcome = this.runOutcome ?? "ok";
        this.promptOutcome = outcome;
        this.end(this.run, outcome);
    }
    beforeSettle(outcome) {
        this.promptOutcome = activityOutcome(outcome);
    }
    settled(aborted) {
        const outcome = aborted ? "cancelled" : this.run ? "incomplete" : (this.promptOutcome ?? "ok");
        this.end(this.prompt ?? this.run, outcome);
    }
    turnStart(turnIndex) {
        this.end(this.turn, "incomplete");
        this.seenTools.clear();
        this.turn = this.start("turn", "turn", this.run ?? this.prompt, { turnIndex });
    }
    turnEnd(event) {
        const turn = this.turn;
        for (const result of event.toolResults) {
            const outcome = result.isError ? "error" : "ok";
            const open = this.tools.get(result.toolCallId);
            if (open) {
                this.end(open, outcome);
            }
            else if (turn && !this.seenTools.has(result.toolCallId)) {
                // Never reached an extension point (unknown tool, unparsable arguments): a zero-length span.
                const { toolName, toolCallId } = result;
                this.end(this.start("tool", toolName, turn, { toolName, toolCallId, nested: false }), outcome);
            }
        }
        this.runOutcome = activityOutcome(event.outcome);
        this.end(turn, this.runOutcome, event.failure ? errorCode(event.failure) : undefined);
    }
    toolStart(call) {
        this.end(this.tools.get(call.toolCallId), "incomplete");
        const nested = call.parentToolCallId !== undefined;
        const parent = (nested ? this.tools.get(call.parentToolCallId) : undefined) ?? this.innermost();
        const span = this.start("tool", call.toolName, parent, {
            toolName: call.toolName,
            toolCallId: call.toolCallId,
            nested,
            ...(nested ? { parentToolCallId: call.parentToolCallId } : {}),
        });
        this.tools.set(call.toolCallId, span);
        this.seenTools.add(call.toolCallId);
    }
    toolExecuted(toolCallId, durationMs) {
        const span = this.tools.get(toolCallId);
        if (span && durationMs !== undefined)
            span.attributes.executeMs = durationMs;
    }
    toolEnd(toolCallId, outcome, options = {}) {
        const span = this.tools.get(toolCallId);
        if (!span)
            return;
        if (options.blocked)
            span.attributes.blocked = true;
        this.end(span, outcome, "error" in options ? errorCode(options.error) : undefined);
    }
    request(transport, model, turnIndex) {
        const traced = ((request) => {
            const span = this.start("model_request", "model_request", this.innermost(), {
                model,
                turnIndex,
                ...(transport.provider !== undefined ? { provider: transport.provider } : {}),
                ...(transport.api !== undefined ? { api: transport.api } : {}),
            });
            this.modelRequest = span;
            let source;
            try {
                source = transport(request);
            }
            catch (error) {
                this.end(span, failureOutcome(error), errorCode(error));
                throw error;
            }
            return this.consume(source, span);
        });
        if (transport.provider !== undefined)
            traced.provider = transport.provider;
        if (transport.api !== undefined)
            traced.api = transport.api;
        return traced;
    }
    /** Pass the stream through; the span ends with how its consumption ended. */
    async *consume(source, span) {
        let events = 0;
        let final;
        let drained = false;
        try {
            for await (const event of source) {
                events++;
                if (event.type === "response_end")
                    final = event.message;
                yield event;
            }
            drained = true;
        }
        catch (error) {
            span.attributes.events = events;
            this.end(span, failureOutcome(error), errorCode(error));
            throw error;
        }
        finally {
            span.attributes.events = events;
            // The agent stops pulling at response_end: once it arrived, the response is complete.
            if (!final) {
                if (drained)
                    this.end(span, "error", "stream_error");
                else
                    this.end(span, "cancelled");
            }
            else {
                span.attributes.stopReason = final.stopReason;
                if (typeof final.usage?.input === "number")
                    span.attributes.inputTokens = final.usage.input;
                if (typeof final.usage?.output === "number")
                    span.attributes.outputTokens = final.usage.output;
                const stop = final.stopReason;
                this.end(span, stop === "error" ? "error" : stop === "aborted" ? "cancelled" : "ok");
            }
        }
    }
    handler(extension, event, payload) {
        const toolCallId = payload?.toolCallId;
        const parent = (typeof toolCallId === "string" ? this.tools.get(toolCallId) : undefined) ??
            (event === "message_update" ? this.modelRequest : undefined) ??
            (event === "agent_start" || event === "agent_end" ? this.run : undefined) ??
            this.innermost();
        const span = this.start("extension", event, parent, { extension, event });
        return (failure) => {
            if (failure)
                this.end(span, failureOutcome(failure.error), errorCode(failure.error));
            else
                this.end(span, "ok");
        };
    }
    shutdown() {
        this.close();
    }
    close() {
        for (const span of [...this.open.values()]) {
            if (span.parentSpanId === undefined || !this.open.has(span.parentSpanId))
                this.end(span, "incomplete");
        }
    }
}
