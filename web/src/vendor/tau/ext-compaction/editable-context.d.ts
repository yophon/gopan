import { type Extension, type FileSystem } from "@yophon/tau-kernel";
import { type EditableBudget } from "./editable-budget.js";
import { type EditableResultsOptions } from "./editable-results.js";
import { type EditableContextStore } from "./editable-store.js";
export interface EditableContextOptions {
    /** With `path`: the filesystem holding the working copy (default the agent's capabilities.fs). */
    fs?: FileSystem;
    /**
     * Where the model edits its working copy (absolute; one per session). Its instructions name it,
     * and the checkpoint is written next to it (createFileStore). Without `path` and `store` the copy
     * lives in memory and only the host edits it, through `store`.
     */
    path?: string;
    /** Another storage (not with `fs`/`path`): a database, a browser's storage, a store per session. */
    store?: EditableContextStore;
    /** A meter line on the last tool result of each tool turn (default true). */
    meter?: boolean;
    /** The window fallback on the working copy (default {}: only when the known window is nearly used up or overflowed); false: none. */
    budget?: EditableBudget | false;
    /** Preview oversized tool text and register read_tool_result. Disabled by results:false or budget:false. */
    results?: EditableResultsOptions | false;
}
export interface EditableContext {
    /** Register it in the agent's registry. Not together with createCompaction: one owns the context. */
    extension: Extension;
    /** Where the working copy lives: read or rewrite it between runs; edits apply from the next request. */
    store: EditableContextStore;
}
/**
 * The editable working context as one opt-in extension (P89). Before each request (`context`) the
 * copy takes the log's new messages, adopts an edit, gets its notes, has its tool pairs repaired and
 * — when due — its older part summarized, is saved, and is sent in place of the conversation (the
 * kernel keeps the current system message in front). At turn_end it takes the turn's messages and an
 * edit made during the turn, gets the meter; after a refused request built from a pending edit it is
 * restored to the last accepted copy and the turn runs once more (the failed reply is omitted from
 * the log's context with a context_edit entry, which turn_end continuation needs); after an overflow
 * it is summarized and the turn runs once more. A network failure or an abort changes nothing.
 * Without a session manager (no agent) every handler leaves the request as it is.
 */
export declare function createEditableContext(options?: EditableContextOptions): EditableContext;
