import { SessionError } from "./errors.js";
import { buildSessionProjection } from "./projection.js";
import { uuidv7 } from "./uuid.js";
/**
 * Entry-id generation as in pi: 8 random hex digits (pi: randomUUID().slice(0, 8),
 * a v4 UUID), retried on collision, full UUID as the last resort. tau used to slice
 * a uuidv7, whose first 8 hex digits are the millisecond clock's high bits: every
 * entry after the first in a ~65 s window collided and fell back to a full UUID.
 */
function generateEntryId(randomBytes, has) {
    for (let i = 0; i < 100; i++) {
        const id = [...randomBytes(4)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        if (!has(id))
            return id;
    }
    return uuidv7(randomBytes);
}
/**
 * Shared tree state for both store implementations. The active leaf is the
 * last appended non-leaf entry unless an explicit leaf entry overrides it.
 */
/** Freeze a JSON value and everything inside it. */
function deepFreeze(value) {
    if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value))
            deepFreeze(child);
    }
    return value;
}
class EntryTree {
    entries = [];
    byId = new Map();
    leafId = null;
    /** P42c: what getMetadata reports, kept as entries are added instead of scanned each time. */
    messageCount = 0;
    firstMessage;
    /** The latest session_info entry's name; `named` says whether there was one (a name can be cleared). */
    name;
    named = false;
    /**
     * Entries are append-only and deep-frozen on the way in (P22): the agent's
     * projection shares their message objects, so an in-place edit of a logged
     * message throws instead of silently rewriting history.
     */
    add(entry) {
        deepFreeze(entry);
        this.entries.push(entry);
        this.byId.set(entry.id, entry);
        if (entry.type === "leaf")
            this.leafId = entry.leafId;
        else
            this.leafId = entry.id;
        if (entry.type === "session_info") {
            this.name = entry.name;
            this.named = true;
        }
        else if (entry.type === "message") {
            this.messageCount++;
            if (this.firstMessage === undefined && entry.message.role === "user") {
                const text = contentLine(entry.message.content);
                if (text !== "")
                    this.firstMessage = text.slice(0, 500);
            }
        }
    }
    /** messageCount and firstMessage, as messageSummary reported them. */
    summary() {
        return {
            ...(this.firstMessage !== undefined ? { firstMessage: this.firstMessage } : {}),
            messageCount: this.messageCount,
        };
    }
    pathToRoot(leafId) {
        const path = [];
        let currentId = leafId;
        while (currentId !== null) {
            if (path.length >= this.byId.size && this.byId.has(currentId)) {
                throw new SessionError("invalid_entry", `Cycle in session path: entry ${currentId} is its own ancestor`);
            }
            const entry = this.byId.get(currentId);
            if (!entry)
                throw new SessionError("invalid_entry", `Entry ${currentId} not found while walking to root`);
            path.push(entry);
            currentId = entry.parentId;
        }
        return path.reverse();
    }
}
export class InMemorySessionStore {
    metadata;
    tree = new EntryTree();
    randomBytes;
    constructor(metadata, randomBytes) {
        this.metadata = metadata;
        this.randomBytes = randomBytes;
    }
    async getMetadata() {
        return {
            ...this.metadata,
            name: (this.tree.named ? this.tree.name : undefined) ?? this.metadata.name,
            ...this.tree.summary(),
        };
    }
    async getLeafId() {
        return this.tree.leafId;
    }
    async setLeafId(leafId) {
        this.tree.add({
            type: "leaf",
            id: generateEntryId(this.randomBytes, (id) => this.tree.byId.has(id)),
            parentId: null,
            timestamp: new Date().toISOString(),
            leafId,
        });
    }
    async createEntryId() {
        return generateEntryId(this.randomBytes, (id) => this.tree.byId.has(id));
    }
    async appendEntry(entry) {
        this.tree.add(entry);
    }
    async getEntry(id) {
        return this.tree.byId.get(id);
    }
    async getPathToRoot(leafId) {
        return this.tree.pathToRoot(leafId);
    }
    async getEntries() {
        return [...this.tree.entries];
    }
}
/** The latest session_info entry's name on a path. */
function lastSessionName(entries) {
    for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i];
        if (entry.type === "session_info")
            return entry.name;
    }
    return undefined;
}
/**
 * A user message's text for the session list: its text parts joined, trimmed. @yophon/tau-sessions
 * keeps the same function for listing JSONL files without opening them (P69).
 */
function contentLine(content) {
    return (typeof content === "string"
        ? content
        : content
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join(" ")).trim();
}
// ---------------------------------------------------------------------------
// Recording and restoring conversations.
// ---------------------------------------------------------------------------
/**
 * Appends to a SessionStore, maintaining the parentId chain. Every entry is
 * JSON-cloned on the way in: the log holds exactly what a JSONL file would
 * replay, and later mutation of the caller's objects cannot reach it (P22).
 */
export class SessionRecorder {
    store;
    leafId;
    writes = Promise.resolve();
    constructor(store, leafId) {
        this.store = store;
        this.leafId = leafId;
    }
    static async open(store) {
        return new SessionRecorder(store, await store.getLeafId());
    }
    /** Recorder over a store whose leaf is already known (a fresh store: null). */
    static attach(store, leafId) {
        return new SessionRecorder(store, leafId);
    }
    get currentLeafId() {
        return this.leafId;
    }
    /** Reserve the parent, write and advance the leaf as one operation per recorder. */
    enqueue(write) {
        const result = this.writes.then(write);
        this.writes = result.then(() => undefined, () => undefined);
        return result;
    }
    /** Append an entry at the current leaf and return it as stored. */
    append(draft) {
        return this.enqueue(() => this.appendAtLeaf(draft));
    }
    async appendAtLeaf(draft) {
        if (draft.type === "leaf" && draft.leafId !== null && !(await this.store.getEntry(draft.leafId))) {
            throw new SessionError("not_found", `Entry ${draft.leafId} not found`);
        }
        const id = await this.store.createEntryId();
        const entry = JSON.parse(JSON.stringify({
            ...draft,
            id,
            parentId: draft.type === "leaf" ? null : this.leafId,
            timestamp: new Date().toISOString(),
        }));
        await this.store.appendEntry(entry);
        this.leafId = entry.type === "leaf" ? entry.leafId : id;
        return entry;
    }
    async recordCompaction(result) {
        return this.append({ type: "compaction", ...result });
    }
    /** Record a message; custom messages become custom_message entries (pi). Returns the entry. */
    async recordMessage(message) {
        if (message.role === "custom") {
            return this.append({
                type: "custom_message",
                customType: message.customType,
                content: message.content,
                display: message.display,
                details: message.details,
            });
        }
        return this.append({ type: "message", message });
    }
    /** Omit (null) or replace the content of an entry in future context; the entry itself stays (pi 0.87.0). */
    async appendContextEdit(targetId, replacement) {
        return this.append({ type: "context_edit", targetId, replacement });
    }
    /** Bookmark an entry; an undefined label clears it (pi LabelEntry). */
    async appendLabel(targetId, label) {
        return this.append({ type: "label", targetId, label });
    }
    async appendCustom(customType, data) {
        return this.append({ type: "custom", customType, data });
    }
    async setName(name) {
        return this.append({ type: "session_info", name });
    }
    /**
     * Move the active leaf to another entry (session-tree navigation),
     * optionally recording a branch_summary of the abandoned branch at the new
     * position. Mirrors pi's Session.moveTo. Deviation: pi's implementation
     * writes fromId = destination id (redundant with parentId); tau records the
     * abandoned branch's old leaf, matching pi's session-format.md ("Entry we
     * branched from") whose example has fromId ≠ parentId.
     */
    moveTo(entryId, summary) {
        return this.enqueue(async () => {
            if (entryId !== null && !(await this.store.getEntry(entryId))) {
                throw new SessionError("not_found", `Entry ${entryId} not found`);
            }
            const fromId = this.leafId ?? "root";
            await this.store.setLeafId(entryId);
            this.leafId = entryId;
            if (!summary)
                return undefined;
            return this.appendAtLeaf({
                type: "branch_summary",
                fromId,
                summary: summary.summary,
                details: summary.details,
                usage: summary.usage,
                fromHook: summary.fromHook,
            });
        });
    }
}
/**
 * Model context of a path — the session projection (projection.ts, pi
 * buildSessionContext) — plus the session name from the full path.
 */
export function messagesFromPath(path) {
    return { messages: buildSessionProjection(path).messages, name: lastSessionName(path) };
}
/** Rebuild conversation state from the store's active path (leaf → root). */
export async function restoreSession(store) {
    return messagesFromPath(await store.getPathToRoot(await store.getLeafId()));
}
