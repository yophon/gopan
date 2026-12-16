import { type FileSystem } from "@yophon/tau-kernel";
import type { ContextItem } from "./editable-items.js";
/**
 * Storage of the working copy, keyed by session id. Texts are opaque to the store: the working copy
 * is `{"items": [...]}` JSON (serializeItems) the model or host may rewrite; the checkpoint is the
 * extension's own JSON and must not be edited. A store that holds one session only (the file store)
 * may ignore the key: the checkpoint records its session, and another session's copy is replaced,
 * never adopted.
 */
export interface EditableContextStore {
    /** Where the model edits the working copy with the host's file tools; undefined: only the host edits it. */
    readonly path?: string;
    /** The working copy's text as anyone last left it; undefined when there is none. */
    read(sessionId: string): Promise<string | undefined>;
    write(sessionId: string, text: string): Promise<void>;
    /** The checkpoint as last written; undefined when there is none. */
    readCheckpoint(sessionId: string): Promise<string | undefined>;
    writeCheckpoint(sessionId: string, text: string): Promise<void>;
}
/** The working copy's text: what the model reads and edits. */
export declare function serializeItems(items: readonly ContextItem[]): string;
/** The default store: per session, in memory, gone with the process. */
export declare function createMemoryStore(): EditableContextStore;
/** `transcript.json` → `transcript.checkpoint.json`; other names get the suffix appended. */
export declare function checkpointPathFor(path: string): string;
/**
 * One session's working copy as a file the model edits at `path` (give each session its own path,
 * absolute, so the model's file tools and `fs` agree on it), the checkpoint at `checkpointPath`
 * (default checkpointPathFor(path)). `fs` may be a getter, read at each access (a host's
 * ExtensionContext capabilities). Read failures other than a missing file are thrown.
 */
export declare function createFileStore(fs: FileSystem | (() => FileSystem), path: string, checkpointPath?: string): EditableContextStore;
