import type { ToolExecution, ToolExecutionHost } from "./agent-parts.js";
export declare const batchToolExecution: (host: ToolExecutionHost) => ToolExecution & {
    readonly runsTools: true;
};
