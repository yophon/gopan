import { AbortHandle } from "./abort.js";
import type { AgentEvent, AgentOperation, AgentRun } from "./agent-core.js";
import type { ActivityOutcome, ExtensionContext, ExtensionRegistry } from "./extensions.js";
import type { TauAbortSignal } from "./platform.js";
/**
 * Keep consuming independently of observers, without buffering a second transcript (P83).
 * P85a: a listener that throws, or returns a promise that rejects, is removed and never stops
 * the run or reaches another listener; the run does not wait for listeners. `done` settles after
 * the run ended (also by throwing) and released its signal and listeners, and after every promise
 * a listener returned has settled: it rejects with the run's error, else the first listener failure.
 */
export declare function startRun(open: (signal: TauAbortSignal) => AsyncGenerator<AgentEvent>, signal?: TauAbortSignal): AgentRun;
/** What the lifecycle needs from its agent. */
export interface RunLifecycleHost {
    readonly extensions: ExtensionRegistry | undefined;
    extensionContext(): ExtensionContext;
    /** The agent was released: land what waited for it (messages held during a navigation). */
    released(): void;
}
/**
 * Who holds the agent and how its runs end. One operation at a time; a second one throws
 * TauError("busy") (D14: a programming error). A run that reached the turn loop settles —
 * also when it threw or its consumer stopped early — and runs started meanwhile from
 * agent_settled handlers start once those returned.
 */
export declare class RunLifecycle {
    private readonly host;
    private current;
    private active;
    private streaming;
    /** Whether the current run reached the turn loop (agent_settled fires only then). */
    private entered;
    /** True while agent_settled handlers run; runs they start wait until all returned (pi 0.87.1). */
    private settling;
    private readonly deferred;
    constructor(host: RunLifecycleHost);
    /** The operation holding the agent, if any. */
    get operation(): AgentOperation | undefined;
    /** Abort signal of the operation in flight; undefined when idle. */
    get signal(): TauAbortSignal | undefined;
    /**
     * True only while the LLM turn loop is in flight — pi's isStreaming. Hooks that fire
     * before the loop (input, before_agent_start) see false.
     */
    get looping(): boolean;
    /** Abort whatever holds the agent; no-op when idle. */
    abort(reason: string): void;
    /** Claim the agent for one operation; a second one throws busy. */
    claim(operation: AgentOperation, signal: TauAbortSignal | undefined): AbortHandle;
    /** Release the agent; the host lands what waited for it. No loop outlives its operation (P108). */
    release(): void;
    /** Start a run now, or once agent_settled handlers returned if they are running. */
    startOrDefer(start: () => void): void;
    /** The turn loop starts: the run will settle. P108: only a prompt or resume has a loop. */
    enterLoop(): void;
    exitLoop(): void;
    /**
     * One prompt or resume: hold the agent while `body` runs, release it, then settle when the
     * run reached the loop. A run that threw (max_turns, a hook bug) or whose consumer stopped
     * early still settles, without the consumer seeing agent_settled. P78a: a run that ended
     * aborted settles as aborted also when the signal never fired (the provider said so). P108: it
     * settles once, and leaves the loop on release also when the driver never called exitLoop().
     * P114: a consumer that drops the generator before the run ended (break, return(), throw()) cancels
     * the run first and closes the driver after — P83's early close, which so far cancelled only inside
     * a tool batch. A model channel or tool that lets go only once it is cancelled no longer holds the
     * consumer, and the run settles as aborted. A run that throws by itself is not cancelled, and a run
     * started with startPrompt()/startResume() has no consumer to drop it (unsubscribing is not one).
     */
    run(operation: "prompt" | "resume", signal: TauAbortSignal | undefined, body: (signal: TauAbortSignal) => AsyncGenerator<AgentEvent, ActivityOutcome | undefined>): AsyncGenerator<AgentEvent>;
    /** agent_settled once the agent is idle; runs started from its handlers go to the host afterwards. */
    private settle;
}
