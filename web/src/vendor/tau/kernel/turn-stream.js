import { TauError, toError } from "./errors.js";
export async function* pullResponse(host, stream, partial, ctx, requestStart) {
    // Pull manually so only stream failures are converted to error messages; what the host's hook
    // throws inside the loop still propagates as a bug. (P117: the registry's notifyMessageUpdate
    // isolates its message_update handlers, so only a composition's own hook port can throw here.)
    const iterator = stream[Symbol.asyncIterator]();
    // P78a (pi's for-await): the iterator is closed when this generator leaves it unfinished — at the
    // final message, when the host stops iterating, when a hook throws — not after it failed or ran out.
    let open = true;
    try {
        while (true) {
            let iteration;
            try {
                iteration = await iterator.next();
            }
            catch (error) {
                open = false;
                return {
                    failure: error instanceof TauError ? error : new TauError("stream_error", toError(error).message, error),
                };
            }
            if (iteration.done) {
                open = false;
                return { failure: new TauError("stream_error", "Stream ended without a final message") };
            }
            const event = iteration.value;
            switch (event.type) {
                case "text_delta": {
                    const last = partial.content.at(-1);
                    if (last?.type === "text")
                        last.text += event.delta;
                    else
                        partial.content.push({ type: "text", text: event.delta });
                    await host.extensions?.notifyMessageUpdate(partial, event, ctx);
                    yield { type: "text_delta", delta: event.delta };
                    break;
                }
                case "reasoning_delta": {
                    const last = partial.content.at(-1);
                    if (last?.type === "thinking")
                        last.thinking += event.delta;
                    else
                        partial.content.push({ type: "thinking", thinking: event.delta });
                    await host.extensions?.notifyMessageUpdate(partial, event, ctx);
                    yield { type: "reasoning_delta", delta: event.delta };
                    break;
                }
                case "tool_call_delta":
                    await host.extensions?.notifyMessageUpdate(partial, event, ctx);
                    yield { type: "tool_call_delta", index: event.index, name: event.name, argumentsText: event.argumentsText };
                    break;
                case "tool_call":
                    partial.content.push(event.toolCall);
                    await host.extensions?.notifyMessageUpdate(partial, event, ctx);
                    break;
                case "response_end": {
                    // Measured by the agent for every transport alike (pi 1.1.0); Date.now()
                    // differences, where pi uses performance.now() (kernel purity).
                    const message = { ...event.message, durationMs: Math.max(0, Date.now() - requestStart) };
                    // The response is complete: nothing more is pulled, so nothing a transport does after
                    // its final message reaches extensions or the host, or replaces the message (P78a).
                    return { message };
                }
            }
        }
    }
    finally {
        if (open)
            await close(iterator);
    }
}
/** Close an unfinished stream (return()); its cleanup failing changes neither the result nor the error leaving. */
async function close(iterator) {
    try {
        await iterator.return?.();
    }
    catch {
        // The final message, or the hook error on its way out, stands.
    }
}
