import type { ProjectedEntry } from "@yophon/tau-kernel";
import { type ContextItem } from "./editable-items.js";
/** A copy as saved at an anchor; `good` (the last accepted copy) is null when nothing is pending. */
export interface SavedCopy {
    anchor: string;
    /** projectionHashes(...) at the anchor when it was saved; null: a P89 checkpoint, not yet checked. */
    hash: string | null;
    working: ContextItem[];
    good: ContextItem[] | null;
    /** Leading items of `working` from an edit or summary no request has gone through with. */
    pending: number | null;
}
type Part = "w" | "g";
/** The first `keep` items of record `of`'s copy `part` (none when null), then `add`. */
interface Delta {
    of: number | null;
    part: Part;
    keep: number;
    add: ContextItem[];
}
interface Rec {
    anchor: string;
    hash: string | null;
    w: Delta;
    g: Delta | null;
    pending: number | null;
}
/**
 * For each projected entry, a hash of the projection up to it: the ids of the entries whose messages
 * enter the copy (`enters`), each with the context edit applied to it. Entries are append-only, so the
 * hash at an anchor changes only when a later context edit or compaction on the path rewrites it.
 */
export declare function projectionHashes(entries: readonly ProjectedEntry[], enters: (entry: ProjectedEntry) => boolean): string[];
/** One session's checkpoint: the records, the one the current copy was last saved as, the meter's totals. */
export declare class CopyJournal {
    turns: number;
    startedAt: number;
    private records;
    private head;
    private headCopy;
    private byAnchor;
    readonly sessionId: string;
    constructor(sessionId: string, startedAt?: number);
    /** A checkpoint of this session (version 2, or P89's version 1), or undefined when missing, malformed or another session's. */
    static parse(text: string | undefined, sessionId: string): CopyJournal | undefined;
    toJSON(): {
        version: number;
        sessionId: string;
        turns: number;
        startedAt: number;
        head: number | null;
        records: Rec[];
    };
    /** The copy last saved (or restored), when there is one. */
    current(): SavedCopy | undefined;
    /** The newest record at `anchor`, materialized. */
    find(anchor: string): (SavedCopy & {
        index: number;
    }) | undefined;
    /** Make record `index` the one the next save builds on. */
    restore(index: number): void;
    /** Record the copy as saved; nothing when it is the current record's. */
    save(copy: SavedCopy): void;
    /**
     * Check the records whose anchors the projection holds (`at`: anchor → its hash there): a P89 record
     * that `legacy` accepts takes the hash; any other mismatch is a rewrite of what it holds, so it is
     * dropped (a host's redaction must not stay in the checkpoint) and records built on it — another
     * branch's, where the rewrite does not apply — become full copies.
     */
    check(at: (anchor: string) => string | undefined, legacy: (anchor: string) => boolean): void;
    private copy;
    /** Materialize a copy: walk its deltas back to one without a base, then apply them forward. */
    private items;
}
export {};
