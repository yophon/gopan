import type { AgentEvent } from "./agent-core.js";
import type { ToolExecution, ToolExecutionHost } from "./agent-parts.js";
import type { ExtensionContext } from "./extensions.js";
import type { ToolCall } from "./messages.js";
import type { ToolBatch } from "./tool-outcome.js";
/** The error text every call gets from an agent composed with noToolExecution. */
export declare const NO_TOOLS_TEXT = "This agent runs no tools";
/** A batch that runs nothing: every call gets tool_start and a paired error result through `host.commit`. */
export declare const refuseToolCalls: (host: Pick<ToolExecutionHost, "commit">) => (toolCalls: ToolCall[], _tools: unknown, ctx: ExtensionContext, _signal: unknown, batch: ToolBatch) => AsyncGenerator<AgentEvent>;
export declare const noToolExecution: (host: ToolExecutionHost) => ToolExecution & {
    readonly runsTools: false;
};
