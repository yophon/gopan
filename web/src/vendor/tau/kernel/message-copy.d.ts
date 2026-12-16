import type { AgentMessage } from "./messages.js";
/**
 * Whether a value can be shared without an alias anyone could write through: a plain object or array
 * frozen all the way down. A Date, a Map or a class instance is never, since freezing them does not
 * stop their methods.
 */
export declare function isDeepFrozen(value: object): boolean;
/**
 * Freeze a JSON value and everything in it, in place (P114). Children first and without stopping at a
 * frozen node, so a value that came frozen only at the top ends up frozen all the way down.
 */
export declare function deepFreeze<T>(value: T): T;
/**
 * A fresh, mutable copy equal to JSON.parse(JSON.stringify(value)) — the same values, the same
 * omissions, the same errors — without the round trip through text: strings are shared (they are
 * immutable), only objects and arrays are made anew. Anything beyond plain JSON goes through JSON.
 */
export declare function copyJson<T>(value: T): T;
/** Every message copied (copyJson): what context handlers receive. */
export declare function copyMessages(messages: readonly AgentMessage[]): AgentMessage[];
/**
 * The messages of a request no handler transforms: a new list sharing each message that is frozen
 * all the way down (isDeepFrozen) and holding a copy (copyJson) of every other. Shared messages stay
 * frozen: a holder that edits them copies first, or registers a `context` handler.
 */
export declare function requestMessages(messages: readonly AgentMessage[]): AgentMessage[];
