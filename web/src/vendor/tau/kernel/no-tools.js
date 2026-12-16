import { errorResult } from "./tools.js";
/** The error text every call gets from an agent composed with noToolExecution. */
export const NO_TOOLS_TEXT = "This agent runs no tools";
const refusal = (toolCall) => errorResult(`${NO_TOOLS_TEXT}: ${toolCall.name}`);
/** A batch that runs nothing: every call gets tool_start and a paired error result through `host.commit`. */
export const refuseToolCalls = (host) => async function* (toolCalls, _tools, ctx, _signal, batch) {
    for (const toolCall of toolCalls) {
        yield { type: "tool_start", toolCall };
        yield await host.commit(toolCall, refusal(toolCall), ctx, batch);
    }
};
export const noToolExecution = (host) => {
    const refuse = refuseToolCalls(host);
    return {
        runsTools: false,
        runSequential: refuse,
        runParallel: refuse,
        runNested: async (toolCall) => refusal(toolCall),
    };
};
