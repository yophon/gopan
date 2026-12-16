import type { ActivityOutcome, TurnEndEvent } from "./extension-events.js";
import type { ChatTransport } from "./transport.js";
export type TraceSpanKind = "prompt" | "run" | "turn" | "model_request" | "tool" | "extension";
/**
 * How a span ended: `cancelled` covers aborts and consumers that stopped early; `incomplete` is a
 * span whose own end was never observed, closed by its parent's end or by close().
 */
export type TraceOutcome = "ok" | "error" | "cancelled" | "incomplete";
/** Low-cardinality values only: never arguments, prompts, results, credentials or error messages. */
export type TraceAttributes = Readonly<Record<string, string | number | boolean>>;
/** A finished span, handed to the sink once. */
export interface TraceSpan {
    traceId: string;
    spanId: string;
    parentSpanId?: string;
    kind: TraceSpanKind;
    name: string;
    startTime: number;
    endTime: number;
    durationMs: number;
    outcome: TraceOutcome;
    /**
     * The error's `code` if it is a kernel error code (TauError, FileError, SessionError, ShellError),
     * else its `name` if it is a built-in or kernel error class name, else "unknown"; never its message.
     */
    errorCode?: string;
    attributes: TraceAttributes;
}
/** Receives finished spans. Throwing or rejecting is swallowed: tracing never affects the agent. */
export type TraceSink = (span: TraceSpan) => void | PromiseLike<void>;
export interface TracerOptions {
    sink: TraceSink;
    /** Clock in milliseconds. Default: Date.now. */
    now?: () => number;
    /** Span and trace ids. Default: a per-tracer counter ("t1", "t2", …); pass e.g. uuidv7 for ids unique across tracers. */
    newId?: () => string;
}
/**
 * What ExtensionRegistry reports to an attached tracer (setTracer). The registry guards every call:
 * a tracer that throws is ignored.
 */
export interface RegistryTracer {
    agentStart(): void;
    /** `aborted`: the run's signal had fired, so the run is cancelled whatever its turns did. */
    agentEnd(aborted?: boolean): void;
    beforeSettle(outcome: ActivityOutcome): void;
    settled(aborted: boolean): void;
    turnStart(turnIndex: number): void;
    turnEnd(event: Pick<TurnEndEvent, "outcome" | "failure" | "toolResults">): void;
    toolStart(call: {
        toolCallId: string;
        toolName: string;
        parentToolCallId?: string;
    }): void;
    toolExecuted(toolCallId: string, durationMs?: number): void;
    toolEnd(toolCallId: string, outcome: TraceOutcome, options?: {
        blocked?: boolean;
        error?: unknown;
    }): void;
    /** Wrap one request's transport: the span lasts until its stream is consumed, fails or is returned. */
    request(transport: ChatTransport, model: string, turnIndex: number): ChatTransport;
    /** One handler invocation starts; call the result when it settled (with the failure, if any). */
    handler(extension: string, event: string, payload: unknown): (failure?: {
        error: unknown;
    }) => void;
    shutdown(): void;
}
export interface Tracer extends RegistryTracer {
    /** Hand every still-open span to the sink as incomplete (host teardown). */
    close(): void;
}
/** Create a tracer; attach it with `registry.setTracer(tracer)`. Nothing is traced until then. */
export declare function createTracer(options: TracerOptions): Tracer;
