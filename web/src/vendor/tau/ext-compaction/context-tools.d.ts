import { type Extension } from "@yophon/tau-kernel";
/**
 * Prefix of every placeholder this extension writes. Only a readable hint for the model and the
 * host: ownership is the structured record on the replacement, never this prefix.
 */
export declare const CONTEXT_EDIT_MARKER = "[tau:context ";
export interface ContextToolsOptions {
    /** Most characters one context_recall returns (default 8000; a call's maxChars can only lower it). */
    maxRecallChars?: number;
    /** Most characters of a context_compact summary (default 4000). */
    maxSummaryChars?: number;
    /** Most targets of one prune or compact (default 50). */
    maxTargets?: number;
    /**
     * The host's trust: outputs of these tools may be recalled even when this extension never
     * edited them (e.g. "read"). Default none: only entries it pruned or compacted.
     */
    recallableTools?: readonly string[];
}
export interface ContextTools {
    /** Registers context_inspect, context_prune, context_compact and context_recall. */
    extension: Extension;
}
/** The four context tools as one opt-in extension (P87). Stateless: every call reads the agent's log. */
export declare function createContextTools(options?: ContextToolsOptions): ContextTools;
