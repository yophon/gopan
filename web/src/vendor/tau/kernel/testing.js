// @yophon/tau-kernel/testing (P117): a scripted model channel for tests of hosts and extensions. An
// entry of its own: no other kernel module imports it, so it adds nothing to the other entries'
// bundles (testing-transport.test.ts checks). Pure ECMAScript, as the rest of the kernel.
// The kernel's own tests wrote this by hand, one variant per file (test/p114-loop-entry.test.ts
// `script`, test/loop-steps.test.ts, test-fixtures/scenarios): one reply per request, in order, as the
// stream events a ChatTransport owes (transport.ts) with the message's required fields filled in.
import { throwIfAborted } from "./abort.js";
import { TauError } from "./errors.js";
import { copyJson } from "./message-copy.js";
import { emptyUsage } from "./messages.js";
const LABEL = "scripted";
const ABORTED = "Request aborted";
function build(reply, model, nextId) {
    const base = { role: "assistant", api: LABEL, provider: LABEL, model, usage: emptyUsage() };
    const timestamp = Date.now();
    if (typeof reply === "string") {
        return { ...base, content: reply ? [{ type: "text", text: reply }] : [], stopReason: "stop", timestamp };
    }
    if ("error" in reply)
        return { ...base, content: [], stopReason: "error", errorMessage: reply.error, timestamp };
    const calls = (reply.toolCalls ?? []).map((call) => ({
        type: "toolCall",
        id: call.id ?? nextId(),
        name: call.name,
        // A copy: the kernel freezes a committed reply in place, and the script's objects stay the caller's.
        arguments: copyJson(call.arguments ?? {}),
    }));
    return {
        ...base,
        content: [...(reply.text ? [{ type: "text", text: reply.text }] : []), ...calls],
        stopReason: calls.length > 0 ? "toolUse" : "stop",
        timestamp,
    };
}
function counter() {
    let count = 0;
    return () => `call_${++count}`;
}
/**
 * The AssistantMessage a written-out reply stands for, required fields filled in (api and provider
 * "scripted", empty usage). A failed request is the message the loop records for it: stopReason
 * "error" with the text as errorMessage.
 */
export function assistantMessage(reply) {
    return build(reply, LABEL, counter());
}
/**
 * A ChatTransport that answers the n-th request with the n-th reply. A text is streamed as
 * text_delta events, tool calls as tool_call events, then response_end with the whole message;
 * `{ error }` fails the request with TauError("stream_error"), which the loop records as a reply with
 * stopReason "error". The request's signal is checked between two events: once it fired the request
 * fails with TauError("aborted"), and the loop records what was streamed with stopReason "aborted".
 *
 * A request past the end of the script throws TauError("invalid_state") from the call itself, not
 * from the stream: the script is wrong, so the run rejects instead of recording a failed reply.
 */
export function scriptedTransport(replies, options = {}) {
    const { chunkSize } = options;
    if (chunkSize !== undefined && !(Number.isInteger(chunkSize) && chunkSize >= 1)) {
        throw new TauError("invalid_options", "scriptedTransport: chunkSize must be a positive integer");
    }
    const script = [...replies];
    const requests = [];
    const nextId = counter();
    async function* answer(scripted, request) {
        const { signal } = request;
        throwIfAborted(signal, ABORTED);
        let reply = scripted;
        while (typeof reply === "function")
            reply = await reply(request);
        throwIfAborted(signal, ABORTED);
        if (typeof reply !== "string" && (typeof reply !== "object" || reply === null)) {
            throw new TauError("invalid_options", `scriptedTransport: reply ${requests.indexOf(request) + 1} is not a reply`);
        }
        if (typeof reply !== "string" && "error" in reply)
            throw new TauError("stream_error", reply.error);
        const message = build(reply, request.model ?? LABEL, nextId);
        for (const block of message.content) {
            if (block.type === "toolCall") {
                throwIfAborted(signal, ABORTED);
                yield { type: "tool_call", toolCall: block };
            }
            else if (block.type === "text") {
                const points = Array.from(block.text);
                const size = chunkSize ?? points.length;
                for (let start = 0; start < points.length; start += size) {
                    throwIfAborted(signal, ABORTED);
                    yield { type: "text_delta", delta: points.slice(start, start + size).join("") };
                }
            }
        }
        throwIfAborted(signal, ABORTED);
        yield { type: "response_end", message };
    }
    const transport = (request) => {
        requests.push(request);
        if (requests.length > script.length) {
            throw new TauError("invalid_state", `scriptedTransport: request ${requests.length} has no scripted reply (the script has ${script.length})`);
        }
        return answer(script[requests.length - 1], request);
    };
    return Object.defineProperties(transport, {
        provider: { value: LABEL, writable: true, enumerable: true },
        api: { value: LABEL, writable: true, enumerable: true },
        requests: { value: requests, enumerable: true },
        remaining: { get: () => Math.max(0, script.length - requests.length), enumerable: true },
    });
}
