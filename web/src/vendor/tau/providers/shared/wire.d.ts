import type { PlatformResponse } from "@yophon/tau-kernel";
/**
 * Removes unpaired UTF-16 surrogates, verbatim from pi utils/sanitize-unicode.ts:
 * they make many providers reject the JSON body. Paired surrogates (emoji) stay.
 */
export declare function sanitizeSurrogates(text: string): string;
/**
 * Tool call ids for Chat Completions replay, from pi's normalizeToolCallId:
 * Responses-style `call_id|item_id` ids are sanitized and held to 40 characters
 * (keeping calls that share a call_id distinct); OpenAI's own endpoint caps
 * plain ids at 40 too.
 */
export declare function normalizeToolCallId(id: string, provider: string): string;
/** Fast non-cryptographic hash, verbatim from pi utils/hash.ts. */
export declare function shortHash(str: string): string;
/**
 * Merge request-level header changes onto a header set (pi ProviderHeaders): a
 * string adds or replaces, null deletes; names compare case-insensitively.
 */
export declare function applyHeaderChanges(headers: Record<string, string>, changes: Record<string, string | null> | undefined): Record<string, string>;
/** A response's headers as a plain object (P40d), when the platform can list them; else empty. */
export declare function responseHeaders(response: PlatformResponse): Record<string, string>;
