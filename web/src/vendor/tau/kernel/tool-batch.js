import { toError } from "./errors.js";
import { normalizeToolOutcome } from "./tool-outcome.js";
import { CallTimeout, ProgressRelay, pushBounded, ToolSlots, validateScheduling, } from "./tool-scheduling.js";
import { errorResult, hasToolSchema, validateToolArgs, } from "./tools.js";
/**
 * Tool batch execution, split out of the agent loop (P23b). Structure mirrors
 * pi agent-loop.ts executeToolCalls: a serial preflight per call (tool_call
 * hook, argument validation, before_tool_execution hook, tool_execution_start), then
 * sequential or concurrent execution, then tool_result hooks; the agent commits
 * each result through `host.commit` in source order.
 *
 * P84 adds host scheduling (ToolScheduling) on top of that structure without moving
 * any hook: a concurrency cap and resource keys gate when a prepared call of a parallel
 * batch starts executing (pi starts them all at once), a cooperative timeout aborts a
 * call's own signal through Platform.sleep, and a cap bounds the unread progress backlog
 * (P85a: the progress hooks too). Nothing here can stop arbitrary JavaScript: a timed-out
 * or aborted call keeps its slot and key until its execute settles. The primitives live
 * in tool-scheduling.ts (P88).
 *
 * P98 (docs/archive/2026-12-15/microkernel.md §5; DSH dsh-tools pipeline.ts runs policy, then guards, then re-checks):
 * rewrite → validate and fix (a frozen JSON copy) → guards and the permission step → re-check
 * the abort → execute a copy → tool_result → commit in source order. A rewrite or guard that throws,
 * rejects or returns something invalid fails only its own call, as an error result it never ran
 * past; the execution notifications stay observational (reported, with or without an error sink).
 */
/**
 * FIFO lock held for a tool call's whole preflight — tool_call hooks, validation,
 * before_tool_execution hooks, tool_execution_start — never across execution. The hooks of
 * nested calls from a script's Promise.all never run at once (one that asks the user never
 * opens two prompts), nor do those of agents a host gives the same lock
 * (AgentOptions.preflightLock; D22-2, P75: the hooks run one call at a time).
 */
export class PreflightLock {
    tail = Promise.resolve();
    async run(work) {
        const previous = this.tail;
        let release = () => { };
        this.tail = new Promise((resolve) => {
            release = resolve;
        });
        await previous;
        try {
            return await work();
        }
        finally {
            release();
        }
    }
}
export class ToolBatchRunner {
    host;
    scheduling;
    constructor(host) {
        this.host = host;
        this.scheduling = validateScheduling(host.scheduling, host.platform);
    }
    /** Sequential batch: the pre-P18 behavior — full hook chain, execute, result, one tool at a time. */
    async *runSequential(toolCalls, tools, ctx, signal, batch) {
        for (const toolCall of toolCalls) {
            yield { type: "tool_start", toolCall };
            const updates = [];
            let wakeUpdate;
            let executionDone = false;
            const wake = () => {
                wakeUpdate?.();
                wakeUpdate = undefined;
            };
            const execution = this.executeToolCall(toolCall, tools, ctx, signal, (update) => {
                pushBounded(updates, update, this.scheduling?.maxPendingUpdates);
                wake();
            });
            const done = () => {
                executionDone = true;
                wake();
            };
            execution.then(done, done);
            while (!executionDone || updates.length > 0) {
                const update = updates.shift();
                if (update) {
                    yield { type: "tool_update", toolCall, partialOutput: update.partialOutput, stream: update.stream };
                    continue;
                }
                await new Promise((resolve) => {
                    wakeUpdate = resolve;
                });
            }
            const { result } = await execution;
            yield await this.host.commit(toolCall, result, ctx, batch);
        }
    }
    /**
     * Parallel batch (P18, structure mirrors pi executeToolCallsParallel):
     * phase 1 — preflight serially in source order (tool_call hook, validation,
     * before_tool_execution, tool_execution_start; immediate outcomes settle here);
     * phase 2 — execute prepared tools concurrently, tool_execution_end and
     * tool_update stream in completion/arrival order; phase 3 — tool results
     * commit to messages/session in assistant source order (stable wire order).
     * Deviation from pi: no break on abort mid-preflight — every tool call gets
     * a result (existing tau sequential semantics; tools observe the signal and
     * settle fast), keeping the wire's call/result pairing always complete.
     * P84: with maxConcurrency or resourceKey, prepared calls start through ToolSlots;
     * calls still waiting when the run aborts settle as aborted without executing.
     */
    async *runParallel(toolCalls, tools, ctx, signal, batch) {
        const preps = [];
        for (const toolCall of toolCalls) {
            yield { type: "tool_start", toolCall };
            preps.push(await this.preflightToolCall(toolCall, tools, ctx, signal, undefined, true));
        }
        const pending = [];
        const maxPendingUpdates = this.scheduling?.maxPendingUpdates;
        let wake;
        const wakeUp = () => {
            wake?.();
            wake = undefined;
        };
        const outcomes = new Array(preps.length);
        let running = 0;
        const scheduled = this.scheduling?.maxConcurrency !== undefined || this.scheduling?.resourceKey !== undefined;
        const slots = scheduled
            ? new ToolSlots(this.scheduling?.maxConcurrency ?? Number.POSITIVE_INFINITY, signal)
            : undefined;
        preps.forEach((prep, index) => {
            if (prep.kind === "immediate") {
                outcomes[index] = prep.result;
                return;
            }
            running++;
            const execute = (release) => {
                const finish = (outcome) => {
                    outcomes[index] = outcome;
                    // Released only after execute settled: a timed-out call keeps its slot and key until it exits.
                    release?.();
                    running--;
                    // Not tied to the generator: an early-exited consumer still gets the listener released.
                    if (running === 0)
                        slots?.dispose();
                    wakeUp();
                };
                this.executePreparedToolCall(prep, ctx, signal, (update) => {
                    pushBounded(pending, { toolCall: prep.toolCall, update }, maxPendingUpdates);
                    wakeUp();
                }).then(finish, (cause) => finish(errorResult(toError(cause).message)));
            };
            if (slots)
                slots.enqueue({ key: prep.resourceKey, start: execute, cancel: () => execute() });
            else
                execute();
        });
        if (running === 0)
            slots?.dispose();
        while (running > 0 || pending.length > 0) {
            const item = pending.shift();
            if (item) {
                yield {
                    type: "tool_update",
                    toolCall: item.toolCall,
                    partialOutput: item.update.partialOutput,
                    stream: item.update.stream,
                };
                continue;
            }
            await new Promise((resolve) => {
                wake = resolve;
            });
        }
        for (let index = 0; index < preps.length; index++) {
            yield await this.host.commit(preps[index].toolCall, outcomes[index], ctx, batch);
        }
    }
    async executeToolCall(toolCall, tools, ctx, signal, onUpdate) {
        const prep = await this.preflightToolCall(toolCall, tools, ctx, signal);
        if (prep.kind === "immediate")
            return { result: prep.result };
        return { result: await this.executePreparedToolCall(prep, ctx, signal, onUpdate) };
    }
    /**
     * A call another tool made (ctx.executeTool): the same preflight and execution as
     * a model-issued call, with `parentToolCallId` on its events.
     */
    async runNested(toolCall, tools, ctx, parentToolCallId, signal, onUpdate) {
        const prep = await this.preflightToolCall(toolCall, tools, ctx, signal, parentToolCallId);
        if (prep.kind === "immediate")
            return prep.result;
        return this.executePreparedToolCall(prep, ctx, signal, onUpdate ? (update) => onUpdate(update.partialOutput, update.stream) : undefined);
    }
    /**
     * Serial preflight of one tool call: tool_call hook (block/rewrite),
     * argument validation, before_tool_execution hook (block), and — for calls
     * that will execute — the tool_execution_start notification. Immediate outcomes
     * (unknown tool, block, invalid args) never see execution hooks.
     */
    preflightToolCall(toolCall, tools, ctx, signal, parentToolCallId, keyed = false) {
        return this.host.preflightLock.run(async () => {
            try {
                return await this.preflightLocked(toolCall, tools, ctx, signal, parentToolCallId, keyed);
            }
            catch (cause) {
                // P98: a preflight that fails fails its call, never the batch or the run, and never lets it run.
                this.host.extensions?.reportError("tool_preflight", cause);
                return {
                    kind: "immediate",
                    toolCall,
                    result: errorResult(`Tool call failed before it ran: ${toError(cause).message}`),
                };
            }
        });
    }
    async preflightLocked(toolCall, tools, ctx, signal, parentToolCallId, keyed) {
        const parent = parentToolCallId !== undefined ? { parentToolCallId } : {};
        const tool = tools.get(toolCall.name);
        if (!tool) {
            return { kind: "immediate", toolCall, result: errorResult(`Unknown tool: ${toolCall.name}`) };
        }
        // Arguments that did not parse fail before hooks see `{}` (pi 1.3 validateToolArguments).
        if (toolCall.argumentsError) {
            return {
                kind: "immediate",
                toolCall,
                result: errorResult(`Invalid arguments for tool "${toolCall.name}": ${toolCall.argumentsError}`),
            };
        }
        // Execution works on a copy so tool_call handlers can rewrite arguments
        // without mutating the stored assistant message.
        // Deep copy: a handler rewriting nested arguments in place must not reach the
        // logged assistant message (P22: the log is what the model saw).
        let args = JSON.parse(JSON.stringify(toolCall.arguments));
        let call;
        if (this.host.extensions) {
            call = {
                type: "tool_call",
                toolCallId: toolCall.id,
                toolName: toolCall.name,
                input: args,
                ...parent,
            };
            let decision;
            try {
                decision = await this.host.extensions.runToolCall(call, ctx);
            }
            catch (cause) {
                // P98: a rewrite or guard that throws, rejects or returns something invalid blocks its call.
                this.host.extensions.reportError("tool_call", cause);
                return {
                    kind: "immediate",
                    toolCall,
                    result: errorResult(`Tool call blocked: a tool_call handler failed (${toError(cause).message})`),
                };
            }
            if (decision.blocked) {
                const blocked = errorResult(`Tool call blocked: ${decision.reason ?? "blocked by extension"}`);
                return { kind: "immediate", toolCall, result: decision.terminate ? { ...blocked, terminate: true } : blocked };
            }
            // P98: the rewritten arguments are fixed here — a plain JSON object, copied away from anything a
            // handler still holds, so what the guards approve is what validation saw and the tool gets.
            const rewritten = fixedArguments(call.input);
            if (typeof rewritten === "string") {
                this.host.extensions.reportError("tool_call", rewritten);
                return { kind: "immediate", toolCall, result: errorResult(`Tool call blocked: ${rewritten}`) };
            }
            args = rewritten;
        }
        // Abort check (pi v0.80.3 prepareToolCall): once the run is aborted, no further
        // call is validated or started. The call still gets a result so the
        // wire's call/result pairing stays complete.
        if (signal?.aborted)
            return { kind: "immediate", toolCall, result: abortedResult() };
        // Argument validation before before_tool_execution (P15): malformed calls fail fast
        // so the model can self-correct, and those hooks never see junk.
        // Preflight guard for schemaless tools that slipped past registration (a host
        // mutating extensions.tools directly): an error result keeps call/result paired.
        if (!hasToolSchema(tool)) {
            return {
                kind: "immediate",
                toolCall,
                result: errorResult(`Tool ${toolCall.name} has no parameters schema and cannot be called`),
            };
        }
        const problems = validateToolArgs(tool.parameters, args);
        if (problems.length > 0) {
            return {
                kind: "immediate",
                toolCall,
                result: errorResult(`Invalid arguments for ${toolCall.name}: ${problems.join("; ")}`),
            };
        }
        // P98: frozen from here on — guards, approval, the execution events, the resource key and the
        // tool_result handlers all read this one value; the tool gets a copy of it (executePreparedToolCall).
        args = deepFreeze(args);
        // P75 (D75): the last word before a call runs, on its final, valid arguments — what a
        // permission package decides on (pi's beforeToolCall). A block is a normal error tool
        // result: the loop continues and the model can change course; tool_execution_start never
        // fires for it, and it never carries terminate (D20).
        if (this.host.extensions && call) {
            let reason;
            try {
                reason = await this.host.extensions.runBeforeToolExecution({
                    type: "before_tool_execution",
                    toolCallId: toolCall.id,
                    toolName: toolCall.name,
                    input: args,
                    tool,
                    call,
                    ...parent,
                    ...(signal ? { signal } : {}),
                }, ctx);
            }
            catch (cause) {
                // P98: guards and the permission step only ever restrict: a failing one denies its call.
                this.host.extensions.reportError("before_tool_execution", cause);
                reason = `Tool call blocked: a before_tool_execution handler failed (${toError(cause).message})`;
            }
            if (reason !== undefined)
                return { kind: "immediate", toolCall, result: errorResult(reason) };
            // P98: re-checked after the guards — an approval that resolved after the run was aborted does not start it.
            if (signal?.aborted)
                return { kind: "immediate", toolCall, result: abortedResult() };
        }
        // P84: the resource key comes from the final arguments; a failing key function fails
        // this call like any other preflight rejection, before tool_execution_start.
        let resourceKey;
        const keyOf = keyed ? this.scheduling?.resourceKey : undefined;
        if (keyOf) {
            let key;
            try {
                key = keyOf(toolCall.name, args);
            }
            catch (cause) {
                return {
                    kind: "immediate",
                    toolCall,
                    result: errorResult(`resourceKey failed for ${toolCall.name}: ${toError(cause).message}`),
                };
            }
            if (key !== undefined && key !== null && typeof key !== "string") {
                return {
                    kind: "immediate",
                    toolCall,
                    result: errorResult(`resourceKey for ${toolCall.name} returned ${typeof key}; expected a string or undefined`),
                };
            }
            resourceKey = key ?? undefined;
        }
        await this.host.extensions?.notifyToolExecutionStart({ toolCallId: toolCall.id, toolName: toolCall.name, args, ...parent }, ctx);
        return { kind: "prepared", toolCall, tool, args, ...parent, ...(resourceKey !== undefined ? { resourceKey } : {}) };
    }
    /** Execute a prepared tool call: updates stream, tool_execution_end, tool_result hook. */
    async executePreparedToolCall(prep, ctx, signal, onUpdate) {
        const { toolCall, tool, args } = prep;
        const parent = prep.parentToolCallId !== undefined ? { parentToolCallId: prep.parentToolCallId } : {};
        const extensions = this.host.extensions;
        // P85a: hooks first, then the event; bounded by maxPendingUpdates. Closed once execute settled,
        // so no update lands after tool_execution_end (pi acceptingUpdates).
        const progress = new ProgressRelay(extensions
            ? ({ partialOutput, stream }) => extensions.notifyToolExecutionUpdate({ toolCallId: toolCall.id, toolName: toolCall.name, args, partialOutput, stream, ...parent }, ctx)
            : undefined, onUpdate, this.scheduling?.maxPendingUpdates);
        const emitUpdate = (partialOutput, stream) => {
            progress.push({ partialOutput, stream });
        };
        let result;
        let durationMs;
        if (signal?.aborted) {
            // Prepared before the abort (e.g. while a later call of the parallel batch was
            // waiting in a hook): never start it, report it like any aborted call.
            result = abortedResult();
        }
        else {
            // P84: with a timeout the tool runs on its own signal, which follows the run's.
            const timeoutMs = this.scheduling?.timeoutMs;
            const timeoutMessage = `Tool ${toolCall.name} timed out after ${timeoutMs} ms`;
            const timeout = timeoutMs !== undefined && typeof this.host.platform?.sleep === "function"
                ? new CallTimeout(timeoutMs, timeoutMessage, signal, this.host.platform)
                : undefined;
            const callSignal = timeout ? timeout.signal : signal;
            // durationMs covers tool.execute only: the preflight ran before (pi 1.1.0).
            const startedAt = Date.now();
            try {
                // P98: a copy of the fixed arguments: a tool that edits its own args cannot change what the hooks saw.
                const own = JSON.parse(JSON.stringify(args));
                result = await tool.execute(own, callSignal, emitUpdate, this.host.toolContext(ctx, toolCall.id, callSignal, tool));
            }
            catch (cause) {
                result = errorResult(cause instanceof Error ? cause.message : String(cause));
            }
            durationMs = Math.max(0, Date.now() - startedAt);
            // The tool exited; a timed-out call reports the timeout, whatever it returned afterwards.
            if (timeout?.finish())
                result = errorResult(timeoutMessage);
        }
        try {
            await progress.close();
        }
        catch (error) {
            // P92: a failing progress consumer (a nested caller's onUpdate) is reported; the result stands.
            extensions?.reportError("tool_execution_update", error);
        }
        await extensions?.notifyToolExecutionEnd({
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            result,
            ...(durationMs !== undefined ? { durationMs } : {}),
            ...parent,
        }, ctx);
        if (extensions) {
            result = normalizeToolOutcome(toolCall.name, result);
            try {
                const finalResult = await extensions.runToolResult({
                    type: "tool_result",
                    toolCallId: toolCall.id,
                    toolName: toolCall.name,
                    ...parent,
                    input: args,
                    content: result.content,
                    ...(result.details !== undefined ? { details: result.details } : {}),
                    isError: result.isError === true,
                    ...(result.usage ? { usage: result.usage } : {}),
                    ...(result.structuredContent !== undefined ? { structuredContent: result.structuredContent } : {}),
                }, ctx);
                // terminate rides through the tool_result chain untouched (pi AfterToolCallResult keeps it).
                result = {
                    content: finalResult.content,
                    ...(finalResult.details !== undefined ? { details: finalResult.details } : {}),
                    isError: finalResult.isError,
                    ...(finalResult.usage ? { usage: finalResult.usage } : {}),
                    ...(finalResult.structuredContent !== undefined ? { structuredContent: finalResult.structuredContent } : {}),
                    ...(result.terminate ? { terminate: true } : {}),
                };
            }
            catch (error) {
                // P92: same in every mode and with or without an error sink — report, never retry, and
                // never show the model the unprocessed output or the thrown text. A call that never ran
                // keeps the kernel's own (aborted) result.
                extensions.reportError("tool_result", error);
                if (durationMs !== undefined)
                    result = outputProcessingFailed(toolCall.name, result);
            }
        }
        return durationMs !== undefined ? { ...result, durationMs } : result;
    }
}
/**
 * P92: what the model sees when a tool_result transformer threw after the tool ran. Only the
 * outcome kind, usage and terminate survive; content, details and structured content are
 * withheld (they may be what the transformer was meant to redact).
 */
function outputProcessingFailed(toolName, executed) {
    const ran = executed.isError === true ? "ran and reported an error" : "ran and completed";
    return {
        ...errorResult(`Tool ${toolName} already ${ran}, but processing its output failed, so the output is withheld. ` +
            "Do not call it again just to see the output: its effects, if any, already happened."),
        ...(executed.usage ? { usage: executed.usage } : {}),
        ...(executed.terminate ? { terminate: true } : {}),
    };
}
/**
 * P98: the arguments a tool_call chain left, as a fresh plain JSON object, or why they are not
 * one (a handler that replaced `input` with something else, or made it unserializable).
 */
function fixedArguments(input) {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
        return `a tool_call handler replaced the arguments with ${Array.isArray(input) ? "an array" : String(input === null ? "null" : typeof input)}`;
    }
    let copy;
    try {
        copy = JSON.parse(JSON.stringify(input));
    }
    catch (cause) {
        return `a tool_call handler left arguments that are not JSON (${toError(cause).message})`;
    }
    return copy;
}
/** P98: freeze a JSON value and everything in it. */
function deepFreeze(value) {
    if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const nested of Object.values(value))
            deepFreeze(nested);
    }
    return value;
}
/** Result for a tool call that was never started because its run was aborted. */
function abortedResult() {
    return errorResult("Operation aborted");
}
