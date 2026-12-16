import { errorResult } from "./tools.js";
/**
 * Validate what a tool (or a tool_result handler) returned. A result without a
 * `content` array — e.g. an extension still returning the pre-P23 `{ output }`
 * — becomes an error result the model can see, instead of an empty success.
 */
export function normalizeToolOutcome(toolName, outcome) {
    if (Array.isArray(outcome?.content))
        return outcome;
    const legacy = typeof outcome?.output === "string";
    return {
        ...errorResult(legacy
            ? `Tool ${toolName} returned { output }; a tool returns { content: [{ type: "text", text }] }`
            : `Tool ${toolName} returned an invalid result (expected { content })`),
        ...(outcome?.durationMs !== undefined ? { durationMs: outcome.durationMs } : {}),
    };
}
