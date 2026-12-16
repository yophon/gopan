// The provider events (P23d, P40d; P77a, D77a: bridged here, the kernel has no protocol callbacks):
// before_provider_headers, before_provider_request, after_provider_response and provider_stream_event,
// defined by this package with P71's defineEvent under the names they had as kernel events, and run
// by a wrapper around an agent's transport. Their fields — header changes, the request body, the
// response's status and headers, the raw stream events — are this package's ProviderRequest; the
// four protocols honor them. pi bridges the same events in its assembly layer (coding-agent sdk.ts
// createAgentSession, v1.4.0), its agent core only passing callbacks through; here the core does not
// see them at all. The dispatch rules are the kernel's until P76, unchanged: header handlers edit one
// object in turn, payload handlers chain, response handlers are awaited before the stream is read,
// stream handlers are not awaited and their errors go to the registry's error sink.
import { TauError, toError, } from "@yophon/tau-kernel";
import { annotateFailure } from "./shared/failure.js";
/**
 * Define one of the four events. Typed through `Channel` rather than the merged ExtensionEventMap:
 * the kernel's own test project compiles this package without seeing merges into the kernel.
 */
function define(api, event) {
    return api.defineEvent(event);
}
/** wrap()'s transports and what each wraps (unwrapProviderEvents). */
const wrappedBy = new WeakMap();
/** A handler's or the bridge's own failure: never retried or compacted for (the kernel threw it from prompt() until P76). */
function bridgeFailure(error) {
    const failure = error instanceof TauError ? error : new TauError("stream_error", toError(error).message, error);
    return annotateFailure(failure, { retryable: false, overflow: false });
}
/** The four provider events for one registry: load `extension` there, wrap the agent's transports. */
export function createProviderEvents() {
    let channels = {};
    let wrapped = false;
    const extension = (api) => {
        const headers = define(api, "before_provider_headers");
        const request = define(api, "before_provider_request");
        const response = define(api, "after_provider_response");
        const stream = define(api, "provider_stream_event");
        channels = {
            ...(headers ? { headers } : {}),
            ...(request ? { request } : {}),
            ...(response ? { response } : {}),
            ...(stream ? { stream } : {}),
        };
        // A host that loaded the events but never wrapped a transport would drop them silently.
        api.on("agent_start", async () => {
            if (wrapped)
                return;
            const subscribed = Object.values(channels).find((channel) => channel.handlers().length > 0);
            await subscribed
                ?.guarded(() => {
                throw new Error("provider event handlers are registered, but the host never wrapped the agent's transport (createProviderEvents().wrap)");
            })
                .catch(() => undefined);
        });
    };
    const wrap = (transport, context) => {
        wrapped = true;
        const inner = transport;
        const bridged = ((request) => (async function* () {
            const headerHandlers = channels.headers?.handlers() ?? [];
            const wanted = {
                request: (channels.request?.handlers().length ?? 0) > 0,
                response: (channels.response?.handlers().length ?? 0) > 0,
                stream: (channels.stream?.handlers().length ?? 0) > 0,
            };
            if (headerHandlers.length === 0 && !wanted.request && !wanted.response && !wanted.stream) {
                yield* transport(request);
                return;
            }
            const ctx = context();
            let headers;
            if (headerHandlers.length > 0) {
                // A transport that does not apply headers cannot honor them: an error, not a silent no-op (D15 supplement).
                if (!inner.supportsHeaders) {
                    throw bridgeFailure(new TauError("unsupported", "before_provider_headers handlers are registered, but the transport does not declare supportsHeaders"));
                }
                const event = { type: "before_provider_headers", headers: {} };
                try {
                    for (const handler of headerHandlers)
                        await handler(event, ctx);
                }
                catch (error) {
                    throw bridgeFailure(error);
                }
                if (Object.keys(event.headers).length > 0)
                    headers = event.headers;
            }
            const hooks = {};
            if (wanted.request || wanted.response || wanted.stream) {
                if (!inner.supportsProviderEvents) {
                    throw bridgeFailure(new TauError("unsupported", "before_provider_request / after_provider_response / provider_stream_event handlers are registered, but the transport does not declare supportsProviderEvents"));
                }
                const own = request;
                if (wanted.request) {
                    // P40d (pi): each handler sees the payload so far; a result that is not undefined
                    // replaces it. Errors propagate: they change what goes on the wire.
                    hooks.onPayload = async (payload) => {
                        let current = own.onPayload ? await own.onPayload(payload) : payload;
                        for (const handler of channels.request?.handlers() ?? []) {
                            const result = await handler({ type: "before_provider_request", payload: current }, ctx);
                            if (result !== undefined)
                                current = result;
                        }
                        return current;
                    };
                }
                if (wanted.response) {
                    hooks.onResponse = async (response) => {
                        await own.onResponse?.(response);
                        await channels.response?.notify({ type: "after_provider_response", ...response }, ctx);
                    };
                }
                if (wanted.stream) {
                    const provider = ctx.modelInfo?.provider ?? transport.provider ?? "unknown";
                    const api = ctx.modelInfo?.api ?? transport.api ?? "unknown";
                    const model = request.model ?? ctx.model ?? "unknown";
                    // Read-only and in stream order; not awaited, errors go to the error sink (P40d).
                    hooks.onStreamEvent = (data) => {
                        own.onStreamEvent?.(data);
                        const channel = channels.stream;
                        if (!channel)
                            return;
                        const event = { type: "provider_stream_event", provider, api, model, data };
                        for (const handler of channel.handlers()) {
                            void channel.guarded(() => handler(event, ctx)).catch(() => undefined);
                        }
                    };
                }
            }
            yield* transport({
                ...request,
                ...(headers ? { headers: { ...request.headers, ...headers } } : {}),
                ...hooks,
            });
        })());
        bridged.supportsHeaders = inner.supportsHeaders;
        bridged.supportsProviderEvents = inner.supportsProviderEvents;
        if (transport.provider !== undefined)
            bridged.provider = transport.provider;
        if (transport.api !== undefined)
            bridged.api = transport.api;
        wrappedBy.set(bridged, transport);
        return bridged;
    };
    return { extension, wrap };
}
/** The transport under a wrap() (or the transport itself): a child agent's requests skip the parent's handlers. */
export function unwrapProviderEvents(transport) {
    return wrappedBy.get(transport) ?? transport;
}
