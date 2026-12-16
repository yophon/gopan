import type { AgentLog, ToolExecution } from "./agent-parts.js";
import type { ExtensionContext, ExtensionRegistry } from "./extensions.js";
import type { LoopCommitter } from "./loop-commit.js";
import type { LoopFactory, LoopModelPort, LoopPorts } from "./loop-contract.js";
import type { LoopInput } from "./loop-input.js";
import type { AgentMessage } from "./messages.js";
import type { NestedToolCallRunner } from "./nested-calls.js";
import type { RunLifecycle } from "./run-lifecycle.js";
import type { ToolState } from "./tool-state.js";
import { type Tool } from "./tools.js";
/** The agent's parts the ports forward to; `abort` and `context` are the agent's own. */
export interface LoopPortParts {
    readonly input: LoopInput;
    readonly log: AgentLog;
    readonly lifecycle: RunLifecycle;
    readonly toolState: ToolState;
    readonly committer: LoopCommitter;
    readonly toolExecution: ToolExecution;
    /** Whether requests declare tools (loopRunsTools). */
    readonly runsTools: boolean;
    readonly nestedCalls: NestedToolCallRunner | undefined;
    readonly model: LoopModelPort;
    readonly extensions: ExtensionRegistry | undefined;
    abort(): void;
    context(): ExtensionContext;
    /** P121: a message the loop committed is in the log (the queued object, before handlers changed it). */
    delivered(message: AgentMessage): void;
}
/**
 * Whether an agent declares tools (P97, P108): its tool execution runs them and its loop did not
 * declare it runs none. Tools in AgentOptions for an agent that declares none are refused with
 * TauError("unsupported") instead of staying registered and silently never declared; tools that
 * extensions register stay in the catalog, undeclared, as before.
 */
export declare function loopRunsTools(loop: LoopFactory, execution: ToolExecution, tools: readonly Tool[]): boolean;
export declare function buildLoopPorts(parts: LoopPortParts): LoopPorts;
