// Tool calls that a tool makes while it runs (`ctx.executeTool()`), for example
// from codemode scripts (pi coding-agent core/nested-tool-calls.ts). The loop does
// not know about them: each runs through the agent's tool pipeline — tool_call
// hooks, validation, before_tool_execution hooks, tool_result hooks — with events that
// carry `parentToolCallId`, and the calls and their usage are recorded on the
// model-issued call's tool result message.
//
// Deviations from pi, written down (D7): durations use Date.now() (no monotonic
// clock in pure ES); UTF-8 sizes are computed in pure ES (no TextEncoder, D5);
// read/write/edit keep their `path` when their arguments are omitted for size
// (D29), so compaction still lists the files a script touched.
import { combineUsage, } from "./messages.js";
import { utf8ByteLength } from "./utf8.js";
/**
 * Limits of the nested-call record on a tool result: arguments over the per-call
 * or total size are omitted, calls beyond the count are dropped (they still run),
 * and the record is marked incomplete when any of that happens (pi).
 */
export const NESTED_CALL_LIMITS = {
    maxCalls: 256,
    maxArgumentBytesPerCall: 8192,
    maxArgumentBytesTotal: 32768,
    maxErrorChars: 500,
};
/** Longest path kept for calls whose arguments were omitted (D29). */
const MAX_KEPT_PATH_CHARS = 4096;
function textOf(result) {
    return result.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n");
}
/** Collects the nested calls of one model-issued tool call, including calls made by nested tools (pi). */
export class NestedCallRecorder {
    calls = [];
    startedAt = new Map();
    complete = true;
    argumentBytes = 0;
    usage;
    /** Record a call as it starts. Returns undefined when the call is dropped from the record. */
    start(toolCall) {
        if (this.calls.length >= NESTED_CALL_LIMITS.maxCalls) {
            this.complete = false;
            return undefined;
        }
        const record = { id: toolCall.id, name: toolCall.name, status: "unfinished" };
        const json = JSON.stringify(toolCall.arguments ?? {});
        const bytes = utf8ByteLength(json);
        if (bytes > NESTED_CALL_LIMITS.maxArgumentBytesPerCall ||
            this.argumentBytes + bytes > NESTED_CALL_LIMITS.maxArgumentBytesTotal) {
            record.argumentsBytes = bytes;
            this.complete = false;
            // D29: a big write must not lose its path, or compaction forgets the file. P67: kept for
            // any tool — which tools' paths count is the summarizer's call, not the kernel's.
            const path = toolCall.arguments?.path;
            if (typeof path === "string") {
                record.arguments = { path: path.slice(0, MAX_KEPT_PATH_CHARS) };
            }
        }
        else {
            record.arguments = JSON.parse(json);
            this.argumentBytes += bytes;
        }
        this.calls.push(record);
        this.startedAt.set(record, Date.now());
        return record;
    }
    finish(record, isError, errorText) {
        if (!record)
            return;
        record.status = isError ? "error" : "ok";
        record.durationMs = Math.max(0, Date.now() - (this.startedAt.get(record) ?? Date.now()));
        this.startedAt.delete(record);
        if (isError && errorText)
            record.error = errorText.slice(0, NESTED_CALL_LIMITS.maxErrorChars);
    }
    addUsage(usage) {
        this.usage = this.usage ? combineUsage(this.usage, usage) : usage;
    }
    get totalUsage() {
        return this.usage;
    }
    /** Copy of the record so far, or undefined when no nested call was made. */
    snapshot() {
        if (this.calls.length === 0 && this.complete)
            return undefined;
        const calls = this.calls.map((call) => ({ ...call }));
        return { calls, complete: this.complete && calls.every((call) => call.status !== "unfinished") };
    }
}
/**
 * The nested-call records of one agent, by the id of the calling tool call (P94). The runner writes
 * them, the commit of a model-issued call's result takes them: both get this store when the agent is
 * built, so neither needs the other.
 */
export class NestedCallRecords {
    /** Scopes by the id of the calling tool call. */
    scopes = new Map();
    /** Remove and return the record of the nested calls a model-issued call made. */
    take(toolCallId) {
        const scope = this.scopes.get(toolCallId);
        this.scopes.delete(toolCallId);
        if (!scope)
            return undefined;
        return { calls: scope.recorder.snapshot(), usage: scope.recorder.totalUsage };
    }
    clear() {
        this.scopes.clear();
    }
}
/** P110: only tool-capable executions bring the recorder and nested-call scheduler into the bundle. */
export function createNestedCalls(host) {
    return new NestedToolCallRunner(host);
}
/** Runs nested calls and keeps their record per model-issued call (pi NestedToolCallRunner). */
export class NestedToolCallRunner {
    host;
    records;
    /** Serializes nested calls that must not run concurrently. */
    queueTail = Promise.resolve();
    constructor(host, records = new NestedCallRecords()) {
        this.host = host;
        this.records = records;
    }
    /**
     * Run `name` on behalf of the call `callerId`; the nested call gets the id
     * `<callerId>/<n>`. Never rejects for tool failures: they come back as `isError`.
     */
    async execute(callerId, name, args, options = {}) {
        let scope = this.records.scopes.get(callerId);
        if (!scope) {
            scope = { recorder: new NestedCallRecorder(), nextId: 1, holdsQueue: false };
            this.records.scopes.set(callerId, scope);
        }
        const toolCall = {
            type: "toolCall",
            id: `${callerId}/${scope.nextId++}`,
            name,
            arguments: (args !== null && typeof args === "object" && !Array.isArray(args) ? args : {}),
        };
        const record = scope.recorder.start(toolCall);
        const tools = this.host.getTools();
        const exclusive = !scope.holdsQueue && (this.host.isSequential() || tools.get(name)?.executionMode === "sequential");
        let release;
        if (exclusive) {
            const previous = this.queueTail;
            this.queueTail = new Promise((resolve) => {
                release = resolve;
            });
            await previous;
        }
        this.records.scopes.set(toolCall.id, {
            recorder: scope.recorder,
            nextId: 1,
            holdsQueue: scope.holdsQueue || exclusive,
        });
        let outcome;
        try {
            outcome = await this.host.runToolCall(toolCall, tools, callerId, options.signal, options.onUpdate);
        }
        catch (cause) {
            outcome = {
                content: [{ type: "text", text: cause instanceof Error ? cause.message : String(cause) }],
                isError: true,
            };
        }
        finally {
            this.records.scopes.delete(toolCall.id);
            release?.();
        }
        const { durationMs, ...result } = outcome;
        const isError = result.isError === true;
        scope.recorder.finish(record, isError, textOf(result));
        // Nested results are not persisted, so their usage is only counted through the recorder.
        if (result.usage)
            scope.recorder.addUsage(result.usage);
        return { toolCall, result, isError, ...(durationMs !== undefined ? { durationMs } : {}) };
    }
    /** Remove and return the record of the nested calls a model-issued call made. */
    takeRecord(toolCallId) {
        return this.records.take(toolCallId);
    }
    clear() {
        this.records.clear();
    }
}
