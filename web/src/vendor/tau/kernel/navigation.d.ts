import type { Usage } from "./messages.js";
import type { TauAbortSignal } from "./platform.js";
import type { SessionEntry, SessionStore } from "./session.js";
/** A move of the session's leaf (P78): where it goes, and what is written with it. */
export interface LeafMove {
    /** The entry the leaf moves to; null = before the first entry. */
    leafId: string | null;
    /** Written at the new position as a branch_summary entry; the leaf then sits on it. */
    branchSummary?: {
        summary: string;
        details?: unknown;
        usage?: Usage;
        fromHook?: boolean;
    };
    /** A label written after the move: on `entryId`, or on the branch_summary entry this move writes when absent. */
    label?: {
        text: string;
        entryId?: string;
    };
}
export interface LeafMoveResult {
    /** False when the plan returned undefined or the operation was aborted before the move was written. */
    moved: boolean;
    oldLeafId: string | null;
    newLeafId: string | null;
    /** The branch_summary entry the move wrote. */
    summaryEntry?: SessionEntry;
}
/** What a plan sees: the leaf under the lock (pending writes flushed), the operation's signal, the log to read. */
export interface LeafMoveState {
    oldLeafId: string | null;
    signal: TauAbortSignal;
    store: Pick<SessionStore, "getEntry" | "getPathToRoot" | "getEntries">;
}
