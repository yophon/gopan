import type { AgentEvent } from "./agent-core.js";
import type { ExtensionContext, ExtensionRegistry, ExtensionToolContext } from "./extensions.js";
import type { ToolCall } from "./messages.js";
import type { Platform, TauAbortSignal } from "./platform.js";
import { type ToolBatch, type ToolOutcome } from "./tool-outcome.js";
import { type ToolScheduling } from "./tool-scheduling.js";
import { type Tool, type ToolUpdateStream } from "./tools.js";
export type { ToolBatch, ToolOutcome } from "./tool-outcome.js";
export type { ToolScheduling } from "./tool-scheduling.js";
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
export declare class PreflightLock {
    private tail;
    run<T>(work: () => Promise<T>): Promise<T>;
}
/** What the runner needs from its agent. */
export interface ToolBatchHost {
    readonly extensions: ExtensionRegistry | undefined;
    readonly preflightLock: PreflightLock;
    /** Host limits on execution (P84); validated when the runner is built. */
    readonly scheduling?: ToolScheduling;
    /** Platform.sleep backs scheduling.timeoutMs; the runner reads nothing else of the platform (P114). */
    readonly platform: Pick<Platform, "sleep">;
    /** The context a tool's execute receives: `ctx` plus executeTool/tools bound to this call (P121: and `tool`'s owner). */
    toolContext(ctx: ExtensionContext, toolCallId: string, signal: TauAbortSignal | undefined, tool?: Tool): ExtensionToolContext;
    /** Log one tool result and return its AgentEvent. */
    commit(toolCall: ToolCall, outcome: ToolOutcome, ctx: ExtensionContext, batch: ToolBatch): Promise<AgentEvent>;
}
export declare class ToolBatchRunner {
    private readonly host;
    private readonly scheduling;
    constructor(host: ToolBatchHost);
    /** Sequential batch: the pre-P18 behavior — full hook chain, execute, result, one tool at a time. */
    runSequential(toolCalls: ToolCall[], tools: ReadonlyMap<string, Tool>, ctx: ExtensionContext, signal: TauAbortSignal | undefined, batch: ToolBatch): AsyncGenerator<AgentEvent>;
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
    runParallel(toolCalls: ToolCall[], tools: ReadonlyMap<string, Tool>, ctx: ExtensionContext, signal: TauAbortSignal | undefined, batch: ToolBatch): AsyncGenerator<AgentEvent>;
    private executeToolCall;
    /**
     * A call another tool made (ctx.executeTool): the same preflight and execution as
     * a model-issued call, with `parentToolCallId` on its events.
     */
    runNested(toolCall: ToolCall, tools: ReadonlyMap<string, Tool>, ctx: ExtensionContext, parentToolCallId: string, signal: TauAbortSignal | undefined, onUpdate: ((partialOutput: string, stream?: ToolUpdateStream) => void) | undefined): Promise<ToolOutcome>;
    /**
     * Serial preflight of one tool call: tool_call hook (block/rewrite),
     * argument validation, before_tool_execution hook (block), and — for calls
     * that will execute — the tool_execution_start notification. Immediate outcomes
     * (unknown tool, block, invalid args) never see execution hooks.
     */
    private preflightToolCall;
    private preflightLocked;
    /** Execute a prepared tool call: updates stream, tool_execution_end, tool_result hook. */
    private executePreparedToolCall;
}
