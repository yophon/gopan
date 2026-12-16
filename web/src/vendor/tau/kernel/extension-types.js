// The extension API, the context handlers get, and what extensions register (P62: split out of
// extensions.ts; pi coding-agent core/extensions/types.ts). The events are in extension-events.ts.
/**
 * Holds everything a set of extensions registered, and runs their handlers
 * with pi's chaining semantics: registration order, transforms chain, blocks
 * short-circuit.
 */
