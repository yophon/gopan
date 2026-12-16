import type { AgentMessage, AssistantMessage, CustomMessage, ImageContent, SystemMessage, TextContent, ToolResultMessage, Usage, UserMessage } from "./messages.js";
import type { Platform } from "./platform.js";
/**
 * Session entries: a tree linked via id/parentId, in the shapes of pi's v3
 * session format (coding-agent/docs/session-format.md, pi 1.2.0) plus tau's
 * `leaf` entries. The kernel keeps one SessionStore per agent: the in-memory
 * store, recording and restoring. Which sessions a place has and the JSONL files
 * they live in are the host's: @yophon/tau-sessions (P69, D69).
 */
export interface SessionEntryBase {
    id: string;
    parentId: string | null;
    timestamp: string;
}
/**
 * A `usage` entry to log (P73, Agent.appendUsage): what a request outside the conversation used.
 * Counted in session totals, never in context.
 */
export interface UsageEntryInput {
    /** Arbitrary usage category, e.g. "side_question". */
    kind: string;
    provider: string;
    model: string;
    usage: Usage;
    note?: string;
}
/**
 * What a `compaction` entry says (P74: Agent.appendCompaction):
 * the summary that replaces the history before `firstKeptEntryId` in future context.
 */
export interface CompactionResult {
    /** Summary text that replaces compacted history in future context. */
    summary: string;
    /** Entry id where retained history starts; must be on the current branch. */
    firstKeptEntryId: string;
    /** Estimated context tokens before compaction. */
    tokensBefore: number;
    /** Usage of the summarization call(s) (pi 0.81.0). */
    usage?: Usage;
    details?: unknown;
}
/** Content an append-only context edit may replace without changing message metadata (pi). */
export type ContextEditableContent = UserMessage["content"] | AssistantMessage["content"] | ToolResultMessage["content"] | CustomMessage["content"];
export type SessionEntry = (SessionEntryBase & {
    type: "message";
    message: AgentMessage;
}) | (SessionEntryBase & {
    type: "custom";
    customType: string;
    data: unknown;
}) | (SessionEntryBase & {
    type: "thinking_level_change";
    thinkingLevel: string;
}) | (SessionEntryBase & {
    type: "model_change";
    provider: string;
    modelId: string;
}) | (SessionEntryBase & {
    type: "usage";
    /** Arbitrary usage category, e.g. "cache_warm". Counted in session totals, never in context. */
    kind: string;
    provider: string;
    model: string;
    usage: Usage;
    note?: string;
}) | (SessionEntryBase & {
    type: "context_edit";
    targetId: string;
    /** Null omits the target from model context; a value replaces only its content. */
    replacement: {
        content: ContextEditableContent;
    } | null;
}) | (SessionEntryBase & {
    type: "label";
    targetId: string;
    label: string | undefined;
}) | (SessionEntryBase & {
    type: "custom_message";
    customType: string;
    content: string | (TextContent | ImageContent)[];
    display: boolean;
    details?: unknown;
}) | (SessionEntryBase & {
    type: "session_info";
    name?: string;
}) | (SessionEntryBase & {
    type: "compaction";
    summary: string;
    firstKeptEntryId: string;
    tokensBefore: number;
    details?: unknown;
    /** Usage of the summarization call(s). */
    usage?: Usage;
    fromHook?: boolean;
    /** Complete prompt and tool state at this boundary; replaces the system messages it summarizes. */
    systemMessage?: SystemMessage;
}) | (SessionEntryBase & {
    type: "branch_summary";
    /** Old leaf of the abandoned branch (see SessionRecorder.moveTo for the pi deviation). */
    fromId: string;
    summary: string;
    details?: unknown;
    usage?: Usage;
    fromHook?: boolean;
}) | (SessionEntryBase & {
    type: "leaf";
    leafId: string | null;
});
/** Omit that distributes over unions (plain Omit collapses SessionEntry to its common fields). */
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
/** A session entry before the recorder assigns id, parentId and timestamp. */
export type SessionEntryDraft = DistributiveOmit<SessionEntry, "id" | "parentId" | "timestamp">;
export interface SessionMetadata {
    id: string;
    cwd: string;
    timestamp: string;
    /** Last activity: the newest entry's timestamp (the header's when empty). --continue sorts by it. */
    modified?: string;
    filePath?: string;
    name?: string;
    /** Fork lineage: source file path (JSONL) or source session id (in-memory). */
    parentSession?: string;
    /** Text of the first user message, at most 500 characters (pi SessionInfo.firstMessage); absent when there is none. */
    firstMessage?: string;
    /** Message entries in the file, every branch included (pi SessionInfo.messageCount). */
    messageCount?: number;
}
/**
 * Mirrors pi's SessionStorage (harness/types.ts), minus find/label (P5). Entries are append-only and
 * the agent's projection shares their messages, so a store does not change an entry it handed out
 * (InMemorySessionStore deep-freezes them). A store that keeps them mutable stays correct, only slower:
 * every request then copies them (P109, message-copy.ts).
 */
export interface SessionStore {
    getMetadata(): Promise<SessionMetadata>;
    getLeafId(): Promise<string | null>;
    setLeafId(leafId: string | null): Promise<void>;
    createEntryId(): Promise<string>;
    appendEntry(entry: SessionEntry): Promise<void>;
    getEntry(id: string): Promise<SessionEntry | undefined>;
    getPathToRoot(leafId: string | null): Promise<SessionEntry[]>;
    getEntries(): Promise<SessionEntry[]>;
}
export declare class InMemorySessionStore implements SessionStore {
    private readonly metadata;
    private readonly tree;
    private readonly randomBytes;
    constructor(metadata: SessionMetadata, randomBytes: Platform["randomBytes"]);
    getMetadata(): Promise<SessionMetadata>;
    getLeafId(): Promise<string | null>;
    setLeafId(leafId: string | null): Promise<void>;
    createEntryId(): Promise<string>;
    appendEntry(entry: SessionEntry): Promise<void>;
    getEntry(id: string): Promise<SessionEntry | undefined>;
    getPathToRoot(leafId: string | null): Promise<SessionEntry[]>;
    getEntries(): Promise<SessionEntry[]>;
}
/**
 * Appends to a SessionStore, maintaining the parentId chain. Every entry is
 * JSON-cloned on the way in: the log holds exactly what a JSONL file would
 * replay, and later mutation of the caller's objects cannot reach it (P22).
 */
export declare class SessionRecorder {
    readonly store: SessionStore;
    private leafId;
    private writes;
    private constructor();
    static open(store: SessionStore): Promise<SessionRecorder>;
    /** Recorder over a store whose leaf is already known (a fresh store: null). */
    static attach(store: SessionStore, leafId: string | null): SessionRecorder;
    get currentLeafId(): string | null;
    /** Reserve the parent, write and advance the leaf as one operation per recorder. */
    private enqueue;
    /** Append an entry at the current leaf and return it as stored. */
    append(draft: SessionEntryDraft): Promise<SessionEntry>;
    private appendAtLeaf;
    recordCompaction(result: {
        summary: string;
        firstKeptEntryId: string;
        tokensBefore: number;
        details?: unknown;
        usage?: Usage;
        fromHook?: boolean;
        systemMessage?: SystemMessage;
    }): Promise<SessionEntry>;
    /** Record a message; custom messages become custom_message entries (pi). Returns the entry. */
    recordMessage(message: AgentMessage): Promise<SessionEntry>;
    /** Omit (null) or replace the content of an entry in future context; the entry itself stays (pi 0.87.0). */
    appendContextEdit(targetId: string, replacement: {
        content: ContextEditableContent;
    } | null): Promise<SessionEntry>;
    /** Bookmark an entry; an undefined label clears it (pi LabelEntry). */
    appendLabel(targetId: string, label: string | undefined): Promise<SessionEntry>;
    appendCustom(customType: string, data: unknown): Promise<SessionEntry>;
    setName(name: string): Promise<SessionEntry>;
    /**
     * Move the active leaf to another entry (session-tree navigation),
     * optionally recording a branch_summary of the abandoned branch at the new
     * position. Mirrors pi's Session.moveTo. Deviation: pi's implementation
     * writes fromId = destination id (redundant with parentId); tau records the
     * abandoned branch's old leaf, matching pi's session-format.md ("Entry we
     * branched from") whose example has fromId ≠ parentId.
     */
    moveTo(entryId: string | null, summary?: {
        summary: string;
        details?: unknown;
        usage?: Usage;
        fromHook?: boolean;
    }): Promise<SessionEntry | undefined>;
}
export interface RestoredSession {
    messages: AgentMessage[];
    name?: string;
}
/**
 * Model context of a path — the session projection (projection.ts, pi
 * buildSessionContext) — plus the session name from the full path.
 */
export declare function messagesFromPath(path: SessionEntry[]): RestoredSession;
/** Rebuild conversation state from the store's active path (leaf → root). */
export declare function restoreSession(store: SessionStore): Promise<RestoredSession>;
export {};
