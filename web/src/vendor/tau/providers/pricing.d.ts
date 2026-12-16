import type { ChatTransport, Usage, UsageCost } from "@yophon/tau-kernel";
/**
 * Host-supplied unit prices, USD per million tokens. tau never fabricates
 * prices: without them the cost stays zero ("unknown"). Cache prices default to
 * not counted at all (undercounting beats guessing — P14 user ruling).
 */
export interface ModelPricing {
    inputPerMTok: number;
    outputPerMTok: number;
    cacheReadPerMTok?: number;
    cacheWritePerMTok?: number;
}
export declare function computeUsageCost(usage: Usage, pricing: ModelPricing): UsageCost;
/**
 * The transport with `usage.cost` filled on each reply's response_end, from the prices of the model
 * that answered (`message.model`). A function prices each model separately; undefined leaves the cost
 * as the protocol reported it, zero ("unknown", D19-3). Everything else passes through.
 */
export declare function withPricing(transport: ChatTransport, pricing: ModelPricing | ((model: string) => ModelPricing | undefined)): ChatTransport;
