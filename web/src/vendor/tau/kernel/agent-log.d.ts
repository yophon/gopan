import type { AgentLog } from "./agent-parts.js";
import { TauError } from "./errors.js";
import type { LoopCommitLog } from "./loop-commit.js";
import { type AgentMessage, type ToolResultMessage } from "./messages.js";
import type { UsageEntryInput } from "./session.js";
/** What an entry gets when the agent's session log lacks the optional member behind it. */
export declare function unsupportedByLog(member: keyof AgentLog): TauError;
/** The log with the optional members an entry needs, or TauError("unsupported") naming the one it lacks. */
export declare function logWith<K extends keyof AgentLog>(log: AgentLog, ...members: K[]): AgentLog & Required<Pick<AgentLog, K>>;
/**
 * record() with its confirmation guaranteed: `onRecorded` runs exactly once for a stored message. A log
 * calls it itself when what follows the write can still fail (the standard log refreshes its projection:
 * stored, though record() rejects, P82); for a log that resolved without calling it, the agent does.
 */
export declare function recordConfirmed(log: LoopCommitLog, message: AgentMessage, onRecorded?: () => void, ending?: boolean): Promise<string>;
/**
 * A model or thinking-level change as the log's own note, written without waiting. A log without
 * entries or background writes keeps none: the switch is the caller's request, and it took effect.
 */
export declare function noteChange(log: AgentLog, draft: Parameters<NonNullable<AgentLog["appendEntry"]>>[0]): void;
/** Agent.setLabel: the target is looked up once every queued write landed; an empty label clears it. */
export declare function labelEntry(log: AgentLog, entryId: string, label: string | undefined): Promise<void>;
/** Agent.appendUsage: a `usage` entry (P73, D73), written as given after every queued write. */
export declare function usageEntry(log: AgentLog, entry: UsageEntryInput): Promise<void>;
/**
 * Error results for the tool calls of the branch's last assistant turn that have none. `newestFirst`
 * walks the branch from its end: only the final batch can be interrupted, so the walk ends at that turn.
 */
export declare function missingToolResults(newestFirst: Iterable<AgentMessage>): ToolResultMessage[];
/** Recovery over a log without recoverInterruptedBatch: the results the last batch in `messages` lacks. */
export declare function recoverFromMessages(log: AgentLog): Promise<void>;
