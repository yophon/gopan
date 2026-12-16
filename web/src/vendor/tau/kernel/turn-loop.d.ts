import type { AgentEvent } from "./agent-core.js";
import type { ActivityOutcome } from "./extensions.js";
import type { LoopDriver, LoopFactory, LoopPorts, TurnLoopSettings } from "./loop-contract.js";
import { type UserContent } from "./messages.js";
import type { TauAbortSignal } from "./platform.js";
export declare class TurnLoop implements LoopDriver {
    private readonly ports;
    private readonly settings;
    /** Custom messages boundary handlers appended, for the run loop to announce as user_message events. */
    private readonly boundaryMessages;
    constructor(ports: LoopPorts, settings: TurnLoopSettings);
    /** A prompt's body: recover an interrupted batch, input hooks, the user message, the runs. */
    prompt(input: UserContent, signal: TauAbortSignal): AsyncGenerator<AgentEvent, ActivityOutcome | undefined>;
    /**
     * A resume's body: the loop without new user input — the continuation behind
     * sendMessage({triggerTurn:true}) while idle (pi's _runAgentPrompt for app messages).
     */
    resume(signal: TauAbortSignal): AsyncGenerator<AgentEvent, ActivityOutcome>;
    /**
     * before_agent_start for a run: extensions rewrite the system prompt and may
     * inject custom messages. Shared by prompt() and resume() — resume() used the
     * base prompt, dropping e.g. injected skills and the provider's prompt cache (HF-10).
     */
    private applyBeforeAgentStart;
    /**
     * Log a system message when the prompt or the tool set differs from what the
     * transcript replays to (pi _preparePromptAndToolLoadout + declareToolChanges).
     * The kernel has one section, `prompt`, holding the effective prompt text, so
     * the folded wire prompt equals the plain prompt byte for byte.
     */
    private declareLoadout;
    /**
     * Commit the custom messages held for after a turn (triggerTurn:false; pi 0.84.4). P114: as the ones
     * held for the next turn (P113) — each leaves `held` when the log confirms it, and what a failed
     * write left goes back to the front of its queue, for the run's last landing or the next run's turn.
     */
    private landAfterTurn;
    /**
     * A prompt's runs (pi _runAgentPrompt). The turn loop ends with agent_end;
     * messages queued meanwhile — e.g. by agent_end handlers — start a
     * continuation run in the same generator (pi _handlePostAgentRun, no timers);
     * then agent_before_settle may append drafts and ask for one more run. The
     * turn budget spans all runs of the prompt. Returns how the last run ended.
     */
    private runLoop;
    /** Whether a request now has something to answer: the context does not end with the assistant, or messages are queued. */
    private canContinue;
    private hasRunnableContext;
    /** The last message of the context that is not a system message. */
    private lastContextMessage;
    /** Append a boundary handler's drafts in order (custom entries and custom messages). */
    private commitBoundaryDrafts;
    /**
     * One run's turns, in pi runLoop order: steering is polled at the start;
     * each turn polls steering again if none was pending → turn_start (P74: where
     * @yophon/tau-ext-compaction compacts) → commits pending messages → requests → runs the tool batch →
     * finishTurn → turn_end; steering is polled after turn_end, follow-ups when
     * the run would stop. Returns how the run ended; agent_end has fired.
     */
    private runTurns;
    /**
     * Run the actionable turn_end boundary: drafts land in order, and a continue
     * request is honored for a completed turn with runnable context, or (P74) for an
     * errored turn whose failed reply has left the context (the last non-system message
     * is not the assistant's).
     */
    private runTurnEndBoundary;
    /** agent_end after every queued write landed. */
    private announceEnd;
    /** End an aborted run or one whose queued input was withdrawn before the first turn. */
    private endRun;
    /** Closing a consumer must not close the producer before it records the batch. */
    private publishBatch;
    private cancelUnstarted;
    private truncatedBatch;
}
/** The standard loop's factory: the default entry (agent.ts) passes it, nothing else imports it. */
export declare const createTurnLoop: LoopFactory;
