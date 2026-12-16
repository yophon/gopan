import { type FileSystem, type Platform, type SessionMetadata, type SessionStore } from "@yophon/tau-kernel";
import { type CreateSessionOptions, type ForkOptions, type SessionRepo } from "./repo.js";
/**
 * Session persistence in pi's v3 JSONL format (coding-agent/docs/
 * session-format.md): a header line followed by tree entries linked via
 * id/parentId. Entry shapes follow pi 1.2.0. tau reads every pi entry type it
 * knows (model_change and thinking_level_change are kept as chain links but
 * not produced until P23) and skips unknown ones. Compatibility is one-way
 * (D13 addendum ②): tau reads pi sessions; pi need not resume tau's, which may
 * contain tau's `leaf` entries.
 */
export interface SessionHeader {
    type: "session";
    version: 3;
    id: string;
    timestamp: string;
    cwd: string;
    parentSession?: string;
}
/** Session directory naming mirrors pi: `--<cwd with / replaced by ->--`. */
export declare function sessionDirSlug(cwd: string): string;
export declare class JsonlSessionRepo implements SessionRepo {
    private readonly fs;
    private readonly platform;
    private readonly sessionsDir;
    private readonly cwd;
    /** sessionsDir is the per-cwd directory (host composes root + sessionDirSlug(cwd)). */
    constructor(fs: FileSystem, platform: Platform, sessionsDir: string, cwd: string);
    private loadStore;
    /**
     * The store a file's text describes, as if it lived at `filePath`. Opening only reads (P85): a
     * torn last line stays until the first append starts after it on a fresh line. Fails on what
     * would make the next turn continue a broken history: a duplicate id, an active path whose
     * parent links are missing or circular (SessionError invalid_session), an entry line that is
     * not an entry (invalid_entry).
     */
    private parseStore;
    create(options?: CreateSessionOptions): Promise<SessionStore>;
    open(metadata: SessionMetadata): Promise<SessionStore>;
    list(): Promise<SessionMetadata[]>;
    delete(metadata: SessionMetadata): Promise<void>;
    /**
     * Copy a session file into this directory and open the copy (pi importFromJsonl):
     * a taken file name gets `-1`, `-2`, …; a file already in this directory opens in place.
     */
    importFile(sourcePath: string): Promise<SessionStore>;
    fork(source: SessionMetadata, options?: ForkOptions): Promise<SessionStore>;
}
