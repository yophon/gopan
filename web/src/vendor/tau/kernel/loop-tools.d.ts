import type { LoopTools } from "./loop.js";
import type { Platform } from "./platform.js";
import { type Tool } from "./tools.js";
/**
 * `timeoutMs` is ToolScheduling.timeoutMs: a cooperative timeout of each execution, which needs
 * `sleep` (Platform.sleep). Without a timeout the scheduler uses no timer and nothing of a platform.
 * Throws for a tool without a schema, a repeated name, or a tool that is not active and direct.
 */
export declare function fixedTools(tools: readonly Tool[], options?: {
    timeoutMs?: number;
    sleep?: Platform["sleep"];
}): LoopTools;
