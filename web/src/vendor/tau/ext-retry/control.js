import { classifyFailure, DEFAULT_MAX_AGENT_RETRY_DELAY_MS, DEFAULT_RETRY_SETTINGS, retryDelayMs, } from "@yophon/tau-providers";
import { createFallbackChain } from "./routes.js";
const RETRY_CANCELLED = "Retry cancelled";
/**
 * Retries and model fallback for one agent. `options` may be a function, read each time it is used
 * (a host whose settings change between runs) with the context of the agent it is read for (P77a: a
 * host wraps the fallback routes' transports in that agent's provider events).
 */
export function createRetry(options = {}) {
    const read = (ctx) => (typeof options === "function" ? options(ctx) : options);
    /** Retries of the current failure so far (pi _retryAttempt); 0 = no cycle open. */
    let attempt = 0;
    /** This run's routes, made at its first request when there are routes to switch to. */
    let chain;
    let chainMade = false;
    let channels = {};
    const emitStart = async (event, ctx) => {
        await channels.start?.notify({ type: "auto_retry_start", ...event }, ctx);
        read(ctx).onEvent?.({ type: "auto_retry_start", ...event });
    };
    const emitEnd = async (event, ctx) => {
        await channels.end?.notify({ type: "auto_retry_end", ...event }, ctx);
        read(ctx).onEvent?.({ type: "auto_retry_end", ...event });
    };
    /** Close an open cycle (pi _finishCancelledRetry when cancelled). */
    const closeCycle = async (ctx, success, finalError) => {
        if (attempt === 0)
            return;
        const closed = attempt;
        attempt = 0;
        await emitEnd({ success, attempt: closed, ...(finalError !== undefined ? { finalError } : {}) }, ctx);
    };
    const extension = (api) => {
        const start = api.defineEvent("auto_retry_start");
        const end = api.defineEvent("auto_retry_end");
        channels = { ...(start ? { start } : {}), ...(end ? { end } : {}) };
        api.on("session_start", () => {
            attempt = 0;
            chain = undefined;
            chainMade = false;
        });
        // Each run starts on the agent's own model with a fresh budget (P54c: a new chain per run).
        api.on("agent_start", () => {
            attempt = 0;
            chain = undefined;
            chainMade = false;
        });
        api.on("prepare_request", (event, ctx) => {
            if (!chainMade) {
                chainMade = true;
                const fallback = read(ctx).fallback;
                if (fallback && fallback.routes.length > 0) {
                    const provider = ctx.modelInfo?.provider ?? event.transport.provider ?? "unknown";
                    chain = createFallbackChain({ transport: event.transport, model: event.model, label: `${provider}/${event.model}` }, fallback);
                }
            }
            return chain ? { transport: chain.transport } : undefined;
        });
        // A clean response after retries closes the cycle (pi resets on success, at message_end).
        api.on("message_end", async (event, ctx) => {
            const message = event.message;
            if (message.role === "assistant" && message.stopReason !== "error" && message.stopReason !== "aborted") {
                await closeCycle(ctx, true);
            }
            return undefined;
        });
        // An abort that landed in turn_start handlers ends the run before the retried request.
        api.on("turn_start", async (_event, ctx) => {
            if (ctx.signal?.aborted)
                await closeCycle(ctx, false, RETRY_CANCELLED);
        });
        api.on("agent_end", async (_event, ctx) => {
            await closeCycle(ctx, false, ctx.signal?.aborted ? RETRY_CANCELLED : undefined);
        });
        api.on("turn_end", async (event, ctx) => {
            if (event.outcome === "aborted") {
                await closeCycle(ctx, false, RETRY_CANCELLED);
                return undefined;
            }
            if (event.outcome !== "error")
                return undefined;
            const message = event.message;
            // Only a thrown failure is retried (as the kernel did); a transport that handed back an
            // error message with response_end closes the cycle.
            if (!event.failure) {
                await closeCycle(ctx, false, message.errorMessage);
                return undefined;
            }
            // Another handler already runs the turn again (ext-compaction's overflow recovery).
            if (event.continue)
                return undefined;
            const current = read(ctx);
            const settings = { ...DEFAULT_RETRY_SETTINGS, ...current.retry };
            const maxDelay = settings.maxAgentDelayMs ?? DEFAULT_MAX_AGENT_RETRY_DELAY_MS;
            const verdict = classifyFailure(event.failure, message);
            const sleep = ctx.capabilities?.platform.sleep;
            const omit = ctx.appendContextEdit;
            let finalError = message.errorMessage;
            // D15: no sleep, no retry — never a busy loop. Without session writes the failed reply cannot
            // leave the context, so the turn cannot run again.
            if (verdict.retryable && settings.enabled && sleep && omit && attempt < settings.maxRetries) {
                // pi: a server asking for longer than the ceiling is not waited for.
                if (verdict.retryAfterMs !== undefined && maxDelay > 0 && verdict.retryAfterMs > maxDelay) {
                    finalError = `Server requested ${Math.ceil(verdict.retryAfterMs / 1000)}s retry delay (max: ${Math.ceil(maxDelay / 1000)}s)`;
                }
                else {
                    attempt++;
                    const delayMs = verdict.retryAfterMs ?? retryDelayMs(settings, attempt);
                    await emitStart({
                        attempt,
                        maxAttempts: settings.maxRetries,
                        delayMs,
                        errorMessage: message.errorMessage ?? "Unknown error",
                    }, ctx);
                    // The failed attempt stays in the log and leaves the context (pi _omitRecoveryAttempt).
                    await omit(event.messageEntryId, null);
                    try {
                        // An abort that came with auto_retry_start (a listener's) cancels before the wait.
                        if (ctx.signal?.aborted)
                            throw new Error(RETRY_CANCELLED);
                        await sleep(delayMs, ctx.signal);
                    }
                    catch {
                        // Aborted while waiting: the loop ends the run as aborted.
                        await closeCycle(ctx, false, RETRY_CANCELLED);
                    }
                    return { continue: true };
                }
            }
            await closeCycle(ctx, false, finalError);
            // P54c: retries spent (or none apply); a run nothing has answered may move to the next route.
            if (!verdict.overflow && omit && chain?.fallBack(event.failure, verdict.reason)) {
                await omit(event.messageEntryId, null);
                return { continue: true };
            }
            return undefined;
        });
    };
    return { extension };
}
