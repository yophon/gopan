import { SessionError, TauError } from "./errors.js";
import { toolCallsOf } from "./messages.js";
/** What an entry gets when the agent's session log lacks the optional member behind it. */
export function unsupportedByLog(member) {
    return new TauError("unsupported", `This agent's session log has no ${member} (AgentLog)`);
}
/** The log with the optional members an entry needs, or TauError("unsupported") naming the one it lacks. */
export function logWith(log, ...members) {
    for (const member of members)
        if (!log[member])
            throw unsupportedByLog(member);
    return log;
}
/**
 * record() with its confirmation guaranteed: `onRecorded` runs exactly once for a stored message. A log
 * calls it itself when what follows the write can still fail (the standard log refreshes its projection:
 * stored, though record() rejects, P82); for a log that resolved without calling it, the agent does.
 */
export function recordConfirmed(log, message, onRecorded, ending) {
    if (!onRecorded)
        return log.record(message, undefined, ending);
    let confirmed = false;
    const confirm = () => {
        if (confirmed)
            return;
        confirmed = true;
        onRecorded();
    };
    return log.record(message, confirm, ending).then((entryId) => {
        confirm();
        return entryId;
    });
}
/**
 * A model or thinking-level change as the log's own note, written without waiting. A log without
 * entries or background writes keeps none: the switch is the caller's request, and it took effect.
 */
export function noteChange(log, draft) {
    if (log.appendEntry && log.background)
        log.background(log.appendEntry(draft));
}
/** Agent.setLabel: the target is looked up once every queued write landed; an empty label clears it. */
export async function labelEntry(log, entryId, label) {
    const target = logWith(log, "sessionManager", "appendEntry");
    await target.flushWrites();
    if (!target.sessionManager().getEntry(entryId))
        throw new SessionError("not_found", `Entry ${entryId} not found`);
    await target.appendEntry({ type: "label", targetId: entryId, label: label?.trim() || undefined });
}
/** Agent.appendUsage: a `usage` entry (P73, D73), written as given after every queued write. */
export async function usageEntry(log, entry) {
    const { kind, provider, model, usage, note } = entry;
    await logWith(log, "appendEntry").appendEntry({
        type: "usage",
        kind,
        provider,
        model,
        usage,
        ...(note !== undefined ? { note } : {}),
    });
}
/**
 * Error results for the tool calls of the branch's last assistant turn that have none. `newestFirst`
 * walks the branch from its end: only the final batch can be interrupted, so the walk ends at that turn.
 */
export function missingToolResults(newestFirst) {
    const seen = new Set();
    const missing = [];
    for (const message of newestFirst) {
        if (message.role === "toolResult") {
            seen.add(message.toolCallId);
            continue;
        }
        if (message.role === "system" || message.role === "custom")
            continue;
        if (message.role !== "assistant" || message.stopReason === "error" || message.stopReason === "aborted")
            break;
        for (const call of toolCallsOf(message)) {
            if (seen.has(call.id))
                continue;
            seen.add(call.id);
            missing.push({
                role: "toolResult",
                toolCallId: call.id,
                toolName: call.name,
                content: [
                    {
                        type: "text",
                        text: "Execution status unknown after interruption. Check for side effects before retrying.",
                    },
                ],
                isError: true,
                timestamp: Date.now(),
            });
        }
        break;
    }
    return missing;
}
/** Recovery over a log without recoverInterruptedBatch: the results the last batch in `messages` lacks. */
export async function recoverFromMessages(log) {
    await log.flushWrites();
    for (const message of missingToolResults([...log.messages].reverse()))
        await log.record(message);
}
