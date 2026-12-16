// Where the editable working context lives (P89, D89): the working copy anyone may edit, and the
// extension's own checkpoint (anchor, last accepted copy, pending edit) kept apart from it. A file
// store follows tau-freehand's transcript.json + .state/transcript.last_good.json, with the
// checkpoint as one sibling file; the memory store serves hosts without a filesystem (the host edits
// the copy through write()). Pure ES.
import { FileError } from "@yophon/tau-kernel";
/** The working copy's text: what the model reads and edits. */
export function serializeItems(items) {
    return `${JSON.stringify({ items }, null, 1)}\n`;
}
/** The default store: per session, in memory, gone with the process. */
export function createMemoryStore() {
    const working = new Map();
    const checkpoints = new Map();
    return {
        read: async (sessionId) => working.get(sessionId),
        write: async (sessionId, text) => {
            working.set(sessionId, text);
        },
        readCheckpoint: async (sessionId) => checkpoints.get(sessionId),
        writeCheckpoint: async (sessionId, text) => {
            checkpoints.set(sessionId, text);
        },
    };
}
async function readOptional(fs, path) {
    try {
        return await fs.readTextFile(path);
    }
    catch (error) {
        if (error instanceof FileError && error.code === "not_found")
            return undefined;
        throw error;
    }
}
/** `transcript.json` → `transcript.checkpoint.json`; other names get the suffix appended. */
export function checkpointPathFor(path) {
    return /\.json$/i.test(path) ? path.replace(/\.json$/i, ".checkpoint.json") : `${path}.checkpoint.json`;
}
/**
 * One session's working copy as a file the model edits at `path` (give each session its own path,
 * absolute, so the model's file tools and `fs` agree on it), the checkpoint at `checkpointPath`
 * (default checkpointPathFor(path)). `fs` may be a getter, read at each access (a host's
 * ExtensionContext capabilities). Read failures other than a missing file are thrown.
 */
export function createFileStore(fs, path, checkpointPath = checkpointPathFor(path)) {
    if (typeof path !== "string" || path === "")
        throw new TypeError("createFileStore: path must be a non-empty string");
    if (checkpointPath === path)
        throw new TypeError("createFileStore: the checkpoint needs its own path");
    const files = typeof fs === "function" ? fs : () => fs;
    return {
        path,
        read: () => readOptional(files(), path),
        write: (_sessionId, text) => files().writeTextFile(path, text),
        readCheckpoint: () => readOptional(files(), checkpointPath),
        writeCheckpoint: (_sessionId, text) => files().writeTextFile(checkpointPath, text),
    };
}
