import type { ReadonlySessionManager } from "./extensions.js";
import { type AgentMessage, type Usage } from "./messages.js";
import type { LeafMove, LeafMoveResult, LeafMoveState } from "./navigation.js";
import type { Platform, TauAbortSignal } from "./platform.js";
import { type CompactionResult, type ContextEditableContent, type SessionEntry, type SessionEntryDraft, SessionRecorder } from "./session.js";
export interface SessionCoordinatorOptions {
    /** The host's session; absent = a private InMemorySessionStore, so there is one code path. */
    session: SessionRecorder | undefined;
    /** Normalized seed messages: logged into a private store, or the view until a host's session loads. */
    seed: readonly AgentMessage[];
    platform: Platform;
    /**
     * A refresh reloaded the branch (the initial load, a move): restore the tools it recorded. A log
     * calls it once `activePath` holds the loaded branch: any time after the factory returned, or inside
     * the factory (P113) — the agent then restores as soon as it has the log the factory returns.
     */
    onBranchLoaded(initial: boolean): void;
}
export declare class SessionCoordinator {
    readonly session: SessionRecorder;
    private readonly onBranchLoaded;
    /**
     * Projection of the session log (frozen; replaced after every write). Only this class
     * writes it; the kernel-bug drills in transcript.test.ts and incremental-projection.test.ts forge it (and
     * `activeProjection`) on the coordinator to prove verifyTranscript catches a divergence.
     */
    private projection;
    /** The active path's projection as of the last refresh (for sync estimates). */
    private activeProjection;
    /** Source entry of each projected message (pi _entryIdsByMessage). */
    private entryIds;
    /** The active path as of the last refresh. */
    private path;
    /** Session-wide billed usage as of the last refresh (sumSessionUsage). */
    private usage;
    /** Every entry and the store metadata as of the last refresh (backs sessionManager()). */
    private allEntries;
    private entriesById;
    private sessionMetadata;
    private readonlySessionManager;
    /**
     * The single writer: every log append (and the projection refresh after it) runs here in
     * order. Sync extension actions enqueue without awaiting; their failure is held in
     * `writeFailure` and rethrown at the next flushWrites().
     */
    private writes;
    private writeFailure;
    private pendingRefresh;
    private readonly messageJsonCache;
    /** P121: the first load (the host's session read, or the seed written to the private one); backs ready(). */
    private readonly loaded;
    constructor(options: SessionCoordinatorOptions);
    /** The model-visible conversation: the log's projection (read-only; P22). */
    get messages(): readonly AgentMessage[];
    /** The branch's entries as of the last refresh. */
    get activePath(): readonly SessionEntry[];
    get sessionUsage(): Usage;
    /** Session entry id a projected message came from. */
    entryIdOf(message: AgentMessage): string | undefined;
    /** Run a log write after every earlier one; its failure goes to the caller. */
    private enqueueWrite;
    /** Adopt a write nobody awaits (sync extension actions); a failure surfaces at the next flushWrites(). */
    background(write: Promise<unknown>): void;
    private enqueueBackground;
    /**
     * P121 (ReadonlySessionManager.ready): once the first load is done, the session's id. A load that
     * failed is tried again here (as the next write would), and its failure rejects. The private
     * store's id is known from the start, though getSessionId() reads it only after a write.
     */
    ready(): Promise<{
        id: string;
    }>;
    /** Wait for every queued write; rethrow a background write's failure. */
    flushWrites(): Promise<void>;
    /** Retry only the read after a failed refresh. The write is already durable. */
    private refresh;
    /** Log a message after every queued write and refresh the projection; returns its entry id. */
    record(message: AgentMessage, onRecorded?: () => void): Promise<string>;
    /** Append an entry draft (custom, label, name, model or thinking change, usage) in the writer and refresh. */
    appendEntry(draft: SessionEntryDraft): Promise<void>;
    /** Rebuild `messages` from the log's active path (pi _refreshFinalizedContext). */
    private reloadProjection;
    /**
     * P42b (tech debt #17): when the log only grew by entries that continue the active path
     * (the usual write), extend the path, projection, entry index and usage in place instead
     * of rebuilding them. A compaction or context edit (they change earlier context), a move
     * (the new entries do not hang under the old leaf) or anything else falls back to the full
     * rebuild. Returns whether it applied.
     */
    private appendInPlace;
    /**
     * The verifyTranscript check: the projection rebuilt from the logged path equals
     * `messages`. Logged entries are deep-frozen (P22), so the messages they hold are the very
     * objects the projection uses: those compare by identity; a message a projection derives
     * anew (a summary, an edited one) compares by its JSON, worked out once per object (P42b:
     * this used to serialize the whole log on every request).
     */
    assertTranscriptMatchesLog(): Promise<void>;
    /** A message's JSON, once per message object (they do not change once made). */
    private messageJson;
    /** The read-only session view handed to extensions as ctx.sessionManager (pi ReadonlySessionManager). */
    sessionManager(): ReadonlySessionManager;
    /**
     * Only the final batch on this branch can be interrupted (P85). Use the raw log so
     * context edits hiding a result never cause it to be written a second time.
     */
    recoverInterruptedBatch(): Promise<void>;
    /** The branch's messages from its end back to the last compaction or branch summary. */
    private branchTail;
    /**
     * Agent.moveLeaf's work, inside the operation the agent holds (P78; abort cancels through `signal`).
     * P113: the log's own, so the recorder and the writer stay inside it (navigation.ts has the types).
     */
    moveLeaf(plan: (state: LeafMoveState) => LeafMove | undefined | Promise<LeafMove | undefined>, signal: TauAbortSignal): Promise<LeafMoveResult>;
    /** A `compaction` entry on the current branch, checkpointing the current system message (P74, D74). */
    appendCompaction(result: CompactionResult & {
        fromHook?: boolean;
    }): Promise<SessionEntry>;
    /** A `context_edit` entry (P74, D74): null omits the target from context, a replacement changes its content. */
    appendContextEdit(targetId: string, replacement: {
        content: ContextEditableContent;
    } | null): Promise<SessionEntry>;
}
/** The standard session log (P97: AgentParts.session); one per agent, over its own or the host's recorder. */
export declare function createSessionLog(options: SessionCoordinatorOptions): SessionCoordinator;
