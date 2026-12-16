import type { ExtensionRegistry } from "./extensions.js";
import type { SessionEntry } from "./session.js";
import type { Tool } from "./tools.js";
/** Agent state and methods the split-out modules use, read live. */
export interface AgentInternals {
    /** The branch's entries: the transcript a restore reads (none from a log without activePath, P113). */
    readonly activePath: readonly SessionEntry[];
    /** Tools the agent was created with; extension tools override them by name (pi). */
    readonly baseTools: Tool[];
    readonly extensions: ExtensionRegistry | undefined;
}
