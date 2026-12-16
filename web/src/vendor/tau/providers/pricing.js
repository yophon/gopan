export function computeUsageCost(usage, pricing) {
    const input = (usage.input / 1_000_000) * pricing.inputPerMTok;
    const output = (usage.output / 1_000_000) * pricing.outputPerMTok;
    const cacheRead = pricing.cacheReadPerMTok === undefined ? 0 : (usage.cacheRead / 1_000_000) * pricing.cacheReadPerMTok;
    const cacheWrite = pricing.cacheWritePerMTok === undefined ? 0 : (usage.cacheWrite / 1_000_000) * pricing.cacheWritePerMTok;
    return { input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite };
}
/**
 * The transport with `usage.cost` filled on each reply's response_end, from the prices of the model
 * that answered (`message.model`). A function prices each model separately; undefined leaves the cost
 * as the protocol reported it, zero ("unknown", D19-3). Everything else passes through.
 */
export function withPricing(transport, pricing) {
    const inner = transport;
    const priced = ((request) => (async function* () {
        for await (const event of transport(request)) {
            if (event.type === "response_end") {
                const prices = typeof pricing === "function" ? pricing(event.message.model) : pricing;
                if (prices)
                    event.message.usage.cost = computeUsageCost(event.message.usage, prices);
            }
            yield event;
        }
    })());
    priced.supportsHeaders = inner.supportsHeaders;
    priced.supportsProviderEvents = inner.supportsProviderEvents;
    if (transport.provider !== undefined)
        priced.provider = transport.provider;
    if (transport.api !== undefined)
        priced.api = transport.api;
    return priced;
}
