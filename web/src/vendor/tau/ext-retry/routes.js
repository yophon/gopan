import { FALLBACK_REASONS, fallbackReasonOf } from "@yophon/tau-providers";
/** The routes of one run: `primary`, then `options.routes`. Make one per run. */
export function createFallbackChain(primary, options) {
    const routes = [primary, ...options.routes];
    const switchOn = new Set(options.on ?? FALLBACK_REASONS);
    let index = 0;
    let answered = false;
    const transport = (request) => (async function* () {
        const route = routes[index];
        for await (const event of route.transport({ ...request, model: route.model })) {
            answered = true;
            yield event;
        }
    })();
    // P77a: the provider-event capabilities are the primary route's.
    transport.supportsHeaders = primary.transport.supportsHeaders;
    transport.supportsProviderEvents = primary.transport.supportsProviderEvents;
    if (primary.transport.provider !== undefined)
        transport.provider = primary.transport.provider;
    if (primary.transport.api !== undefined)
        transport.api = primary.transport.api;
    return {
        transport,
        fallBack(failure, reason = fallbackReasonOf(failure)) {
            const next = routes[index + 1];
            if (answered || !next || !reason || !switchOn.has(reason))
                return false;
            const message = failure instanceof Error ? failure.message : String(failure);
            options.onSwitch?.({ from: routes[index].label, to: next.label, reason, message });
            index++;
            return true;
        },
    };
}
