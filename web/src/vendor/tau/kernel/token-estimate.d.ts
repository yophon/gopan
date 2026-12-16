import type { AgentMessage, Usage } from "./messages.js";
export interface ContextUsageEstimate {
    tokens: number;
    usageTokens: number;
    trailingTokens: number;
    lastUsageIndex: number | null;
}
export declare function calculateContextTokens(usage: Usage): number;
/**
 * CJK-aware weighted token estimate. Deviation from pi's chars/4 heuristic (P14):
 * mainstream BPE tokenizers emit roughly one token per CJK character, so chars/4
 * undercounts Chinese/Japanese/Korean text 3-4x and delays compaction badly for
 * tau's primary audience. CJK-range characters count 1 token each; everything
 * else keeps pi's chars/4. Single pass, charCodeAt only (bare-engine friendly;
 * surrogate halves fall into the non-CJK bucket, which is fine for an estimate).
 */
export declare function estimateStringTokens(text: string): number;
/** Estimate token count for one message (weighted heuristic, see estimateStringTokens). */
export declare function estimateTokens(message: AgentMessage): number;
/** Estimate context tokens: last valid assistant usage + heuristic for trailing messages. */
export declare function estimateContextTokens(messages: readonly AgentMessage[]): ContextUsageEstimate;
