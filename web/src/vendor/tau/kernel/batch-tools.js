import { createNestedCalls } from "./nested-calls.js";
import { PreflightLock, ToolBatchRunner } from "./tool-batch.js";
export const batchToolExecution = (host) => {
    const runner = new ToolBatchRunner({
        platform: host.platform,
        scheduling: host.scheduling,
        extensions: host.extensions,
        preflightLock: host.preflightLock ?? new PreflightLock(),
        toolContext: (ctx, toolCallId, signal, tool) => host.toolContext(ctx, toolCallId, signal, tool),
        commit: (toolCall, outcome, ctx, batch) => host.commit(toolCall, outcome, ctx, batch),
    });
    return {
        runsTools: true,
        createNestedCalls,
        runSequential: (calls, tools, ctx, signal, batch) => runner.runSequential(calls, tools, ctx, signal, batch),
        runParallel: (calls, tools, ctx, signal, batch) => runner.runParallel(calls, tools, ctx, signal, batch),
        runNested: (call, tools, ctx, parentToolCallId, signal, onUpdate) => runner.runNested(call, tools, ctx, parentToolCallId, signal, onUpdate),
    };
};
