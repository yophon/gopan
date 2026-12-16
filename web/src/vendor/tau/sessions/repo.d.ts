import { type Platform, type SessionEntry, type SessionMetadata, type SessionStore } from "@yophon/tau-kernel";
/** Options for a new session: an id, and the session it continues from (pi newSession's parentSession, P37b /handoff). */
export interface CreateSessionOptions {
    id?: string;
    /** Source file path (JSONL) or source session id (in-memory), as fork() records it. */
    parentSession?: string;
}
/** Mirrors pi's SessionRepo. */
export interface SessionRepo {
    create(options?: CreateSessionOptions): Promise<SessionStore>;
    open(metadata: SessionMetadata): Promise<SessionStore>;
    list(): Promise<SessionMetadata[]>;
    delete(metadata: SessionMetadata): Promise<void>;
    /** Copy a session (or a prefix of it) into a new independent session. */
    fork(source: SessionMetadata, options?: ForkOptions): Promise<SessionStore>;
}
export interface ForkOptions {
    /** Fork point; omitted = copy the whole session including all branches. */
    entryId?: string;
    /** "at" includes the target entry; "before" (default) requires a user message and cuts above it. */
    position?: "before" | "at";
    id?: string;
}
/** Entries a fork copies, verbatim from pi's getEntriesToFork (session/repo-utils.ts). */
export declare function getEntriesToFork(store: SessionStore, options: ForkOptions): Promise<SessionEntry[]>;
export declare class InMemorySessionRepo implements SessionRepo {
    private readonly platform;
    private readonly cwd;
    private readonly stores;
    private readonly metadataById;
    constructor(platform: Platform, cwd?: string);
    create(options?: CreateSessionOptions): Promise<SessionStore>;
    open(metadata: SessionMetadata): Promise<SessionStore>;
    list(): Promise<SessionMetadata[]>;
    delete(metadata: SessionMetadata): Promise<void>;
    fork(source: SessionMetadata, options?: ForkOptions): Promise<SessionStore>;
}
