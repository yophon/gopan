// @yophon/tau-kernel/loop (P114): the standard turn loop for a host that keeps its own messages. One
// call answers an input or resumes an unanswered history, with no AgentCore, session log or extension
// registry: this entry has no value path to them or to the tool batch (loop-entry.test.ts checks
// the metafile). Tools come from @yophon/tau-kernel/loop/tools.
// From pi 1.4.0 packages/agent/src/agent-loop.ts (agentLoop, agentLoopContinue): the caller passes the
// history and the model stream on every call. tau deviates: one function (an omitted `input` resumes),
// and a history with a missing tool result is refused, never repaired. From pi
// coding-agent/src/core/session-manager.ts: messages are appended one at a time; here the append also
// says whether the message ends the run, so a host stores both in one write.
// Only assembly: turn control, stream reading, commits and input state are the standard TurnLoop
// (what createTurnLoop builds; taken directly, since no agent reads the factory's capabilities),
// LoopCommitter and LoopInput, as in the default Agent (standalone-loop.test.ts compares the two).
import { AbortHandle } from "./abort.js";
import { TauError } from "./errors.js";
import { LoopCommitter } from "./loop-commit.js";
import { LoopInput } from "./loop-input.js";
import { copyJson, deepFreeze, isDeepFrozen } from "./message-copy.js";
import { toolCallsOf } from "./messages.js";
import { refuseToolCalls } from "./no-tools.js";
import { TurnLoop } from "./turn-loop.js";
const invalid = (message) => new TauError("invalid_state", message);
const MISSING_RESULT = "Missing tool result";
/**
 * What a host reads back from its store: the last message that is not a system message, and the tool
 * calls still missing a result, in call order. A run takes a history only when `pending` is empty.
 * Throws TauError("invalid_state") for a result without its call or a call id used twice at once.
 */
export function inspectHistory(history) {
    const pending = new Map();
    let last;
    for (const message of history) {
        if (message.role === "system")
            continue;
        if (message.role === "toolResult") {
            if (pending.get(message.toolCallId)?.name !== message.toolName || !pending.delete(message.toolCallId))
                throw invalid("Unpaired tool result");
        }
        else {
            if (pending.size)
                throw invalid(MISSING_RESULT);
            // A failed or cancelled reply runs none of its calls, so they wait for no result.
            if (message.role === "assistant" && message.stopReason !== "error" && message.stopReason !== "aborted")
                for (const call of toolCallsOf(message)) {
                    if (pending.has(call.id))
                        throw invalid("Duplicate tool call");
                    pending.set(call.id, call);
                }
        }
        last = message;
    }
    return { last, pending: [...pending.values()] };
}
function withoutTools(commit) {
    const refuse = refuseToolCalls({ commit });
    return {
        clearPending() { },
        clearNested() { },
        computeLoadout: () => ({ declared: [], hidden: new Set() }),
        requestTools: () => ({ has: () => false, executionMode: () => undefined }),
        runSequential: refuse,
        runParallel: refuse,
    };
}
/**
 * Run the standard loop over a private copy of `history`. Events are the default Agent's, ending with
 * agent_end (the whole history, frozen) and agent_settled. A run that throws or whose consumer leaves
 * has no agent_end: `append` is where a host sees every message either way.
 */
export async function* runLoop(options) {
    const { model, transport, input, maxTurns = Infinity } = options;
    const tools = (options.tools ?? withoutTools);
    if (typeof maxTurns !== "number" || !(maxTurns >= 1) || typeof tools !== "function")
        throw new TauError("invalid_options", "Invalid maxTurns or tools");
    const messages = (options.history ?? []).map((message) => isDeepFrozen(message) ? message : deepFreeze(copyJson(message)));
    const { last, pending } = inspectHistory(messages);
    if (pending.length)
        throw invalid(MISSING_RESULT);
    if (input === undefined && (!last || last.role === "assistant"))
        throw invalid("Nothing to resume");
    let snapshot;
    const current = () => (snapshot ??= Object.freeze([...messages]));
    const abort = new AbortHandle();
    const ctx = {
        model,
        signal: abort.signal,
        get messages() {
            return current();
        },
    };
    const unavailable = async () => {
        throw new TauError("unsupported", "No session log");
    };
    // Calls of the last reply whose results are not committed yet.
    let open = 0;
    const session = {
        get messages() {
            return current();
        },
        async record(message, onRecorded, ending) {
            // No queue, hook or continuation feeds this loop, so the turn loop requests again only for
            // tool results, and not when the whole batch asked to end (`ending`, from the committer).
            let entry = message;
            let final = false;
            if (message.role === "assistant") {
                // The committer froze the reply (loop-commit.ts): the turn loop publishes this object and
                // runs its calls from it, so it is stored as it is, and an event's consumer cannot add or
                // edit a call. A call id used twice is refused here, before the reply is stored or a tool starts.
                open = inspectHistory([message]).pending.length;
                final = !open;
            }
            else if (message.role === "toolResult") {
                // Also the committer's own, frozen: a copy that shares nothing with what the tool returned.
                final = !--open && ending === true;
            }
            else {
                // Anything else is stored as a frozen copy; the caller's own object stays theirs.
                entry = deepFreeze(copyJson(message));
            }
            if (options.append)
                await options.append(entry, { final });
            messages.push(entry);
            snapshot = undefined;
            onRecorded?.();
            return String(messages.length);
        },
        async flushWrites() { },
        async recoverInterruptedBatch() { },
        assertTranscriptMatchesLog: unavailable,
        appendCustom: unavailable,
    };
    const commit = new LoopCommitter({ extensions: undefined, log: session, nested: { take: () => undefined } });
    const queues = { steeringMode: "one-at-a-time", followUpMode: "one-at-a-time" };
    const driver = new TurnLoop({
        input: new LoopInput({ extensions: undefined, extensionContext: () => ctx }, queues),
        session,
        commit,
        tools: tools((call, outcome, context, batch) => commit.commitToolResult(call, outcome, context, batch)),
        run: { enterLoop() { }, exitLoop() { }, abort: () => abort.abort() },
        model: {
            model,
            transport,
            thinkingLevel: options.thinkingLevel,
            labels: () => ({ api: transport.api ?? "unknown", provider: transport.provider ?? "unknown" }),
        },
        hooks: { extensions: undefined, context: () => ctx },
    }, {
        ...queues,
        systemPrompt: options.systemPrompt,
        maxTurnsPerPrompt: maxTurns,
        verifyTranscript: false,
        toolExecution: "parallel",
        continueAfterLength: 0,
        finishTurn: undefined,
    });
    abort.follow(options.signal);
    const run = input === undefined ? driver.resume(abort.signal) : driver.prompt(input, abort.signal);
    let step;
    try {
        // Not yield*: that would close the driver first when the consumer leaves, and a transport or
        // tool that waits for the cancellation before it lets go would hold the consumer forever.
        for (step = await run.next(); !step.done; step = await run.next())
            yield step.value;
        yield { type: "agent_settled", aborted: abort.signal.aborted || step.value === "aborted" };
    }
    finally {
        try {
            // The consumer left or the run failed before the driver finished: cancel, then close it.
            if (!step?.done)
                abort.abort();
        }
        finally {
            // Closing records the batch in flight, whatever cancelling threw; a finished driver ignores it.
            await run.return(undefined);
            abort.unfollow();
        }
    }
}
