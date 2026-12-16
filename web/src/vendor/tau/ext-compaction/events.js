import { createServiceKey } from "@yophon/tau-kernel";
/** The channels defined in each registry, by its event bus. */
const CHANNELS = createServiceKey("compaction.channels");
/** Define the three compaction events in this registry (createCompaction's extension does it itself). */
export function defineCompactionEvents(api) {
    const known = api.service(CHANNELS);
    if (known)
        return known;
    const beforeCompact = api.defineEvent("session_before_compact");
    const compact = api.defineEvent("session_compact");
    const compactFailed = api.defineEvent("session_compact_failed");
    const channels = {
        ...(beforeCompact ? { beforeCompact } : {}),
        ...(compact ? { compact } : {}),
        ...(compactFailed ? { compactFailed } : {}),
    };
    api.provide(CHANNELS, channels);
    return channels;
}
/** An extension that only defines the three events (createCompaction's extension does it itself). */
export function compactionEvents() {
    return (api) => {
        defineCompactionEvents(api);
    };
}
/** The compaction events the registry of this event bus defined, if any. */
export function compactionChannels(events) {
    return events.service(CHANNELS);
}
/**
 * session_before_compact (was the kernel registry's runSessionBeforeCompact): handlers in order;
 * a cancel or a result short-circuits. A throwing handler fails the compaction (not guarded).
 */
export async function runSessionBeforeCompact(channel, event, ctx) {
    for (const handler of channel?.handlers() ?? []) {
        const result = await handler({ type: "session_before_compact", ...event }, ctx);
        if (result?.cancel || result?.result)
            return result;
    }
    return {};
}
/** session_compact: every handler, a notification (one failing does not stop the rest with an error sink). */
export async function notifySessionCompact(channel, event, ctx) {
    await channel?.notify({ type: "session_compact", ...event }, ctx);
}
/** session_compact_failed: every handler, a notification. */
export async function notifySessionCompactFailed(channel, event, ctx) {
    await channel?.notify({ type: "session_compact_failed", ...event }, ctx);
}
