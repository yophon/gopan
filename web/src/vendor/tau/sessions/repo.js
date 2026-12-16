// Session repositories (P69, D69): the sessions of one place, listed, created, opened, deleted and
// forked. Moved verbatim from the kernel's session.ts; the kernel itself only knows one
// SessionStore per agent and never used SessionRepo. Shapes mirror pi's SessionRepo (D13).
import { InMemorySessionStore, SessionError, uuidv7, } from "@yophon/tau-kernel";
/** Entries a fork copies, verbatim from pi's getEntriesToFork (session/repo-utils.ts). */
export async function getEntriesToFork(store, options) {
    if (!options.entryId)
        return store.getEntries();
    const target = await store.getEntry(options.entryId);
    if (!target)
        throw new SessionError("invalid_fork_target", `Entry ${options.entryId} not found`);
    let effectiveLeafId;
    if ((options.position ?? "before") === "at") {
        effectiveLeafId = target.id;
    }
    else {
        if (target.type !== "message" || target.message.role !== "user") {
            throw new SessionError("invalid_fork_target", `Entry ${options.entryId} is not a user message`);
        }
        effectiveLeafId = target.parentId;
    }
    return store.getPathToRoot(effectiveLeafId);
}
export class InMemorySessionRepo {
    platform;
    cwd;
    stores = new Map();
    metadataById = new Map();
    constructor(platform, cwd = "/") {
        this.platform = platform;
        this.cwd = cwd;
    }
    async create(options) {
        const metadata = {
            id: options?.id ?? uuidv7(this.platform.randomBytes),
            cwd: this.cwd,
            timestamp: new Date().toISOString(),
            ...(options?.parentSession ? { parentSession: options.parentSession } : {}),
        };
        const store = new InMemorySessionStore(metadata, this.platform.randomBytes);
        this.stores.set(metadata.id, store);
        this.metadataById.set(metadata.id, metadata);
        return store;
    }
    async open(metadata) {
        const store = this.stores.get(metadata.id);
        if (!store)
            throw new SessionError("not_found", `Session ${metadata.id} not found`);
        return store;
    }
    async list() {
        return Promise.all([...this.stores.values()].map((store) => store.getMetadata()));
    }
    async delete(metadata) {
        this.stores.delete(metadata.id);
        this.metadataById.delete(metadata.id);
    }
    async fork(source, options) {
        const sourceStore = await this.open(source);
        const entries = await getEntriesToFork(sourceStore, options ?? {});
        const metadata = {
            id: options?.id ?? uuidv7(this.platform.randomBytes),
            cwd: this.cwd,
            timestamp: new Date().toISOString(),
            parentSession: source.id,
        };
        const store = new InMemorySessionStore(metadata, this.platform.randomBytes);
        for (const entry of entries)
            await store.appendEntry(entry);
        this.stores.set(metadata.id, store);
        this.metadataById.set(metadata.id, metadata);
        return store;
    }
}
