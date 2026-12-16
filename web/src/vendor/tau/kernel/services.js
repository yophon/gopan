/**
 * P101: typed services one extension provides to the others of the same registry. Borrowed: DSH's
 * typed keys whose lifetime follows the provider, pi's per-extension registrations (each extension
 * owns what it registered), OpenCode's prepared batch published at once (core/plugin.ts activate).
 * tau's choices: a key is an object compared by identity, its type parameter invariant; api.provide
 * only stages during the provider's setup and the value is visible from the moment its extension is
 * published until it is unloaded, its setup failed or the registry was disposed. A second provider of
 * a key is refused and its whole extension (with its children) rolled back, even if its setup caught
 * the error. Lookups see one registry's published values only: no global directory, no reflection,
 * no proxies, no restart of consumers. P108: hasProvider answers who provides a key now, so a plan
 * checks the provider a consumer named against the registry instead of trusting the declaration.
 */
import { TauError } from "./errors.js";
// A contract package may be bundled with its own copy of the kernel. The brand is
// shared across copies, while lookups still require the exact key object.
const brand = Symbol.for("@yophon/tau-kernel.service-key");
/** A new service key; share the key object between the provider and its consumers. */
export function createServiceKey(name) {
    if (typeof name !== "string" || name === "") {
        throw new TauError("invalid_options", "createServiceKey() needs a non-empty name");
    }
    return Object.freeze({ name, [brand]: true });
}
function assertKey(key, member) {
    if (typeof key !== "object" || key === null || key[brand] !== true) {
        throw new TauError("invalid_options", `${member}() needs a key made by createServiceKey()`);
    }
}
/** One registry's services: the published values and the keys claimed by setups still running. */
export class ServiceTable {
    published = new Map();
    /** Claimed by a setup in progress: a second claim conflicts even before the first is published. */
    reserved = new Map();
    /** Scopes refused for a duplicate provide: their setup fails even if it caught the error. */
    refused = new WeakMap();
    /** api.provide: staged now, visible once `scope` is published, withdrawn with it. */
    provide(scope, key, value) {
        scope.assertPreparing("provide");
        assertKey(key, "api.provide");
        if (value === undefined) {
            throw new TauError("invalid_extension", `api.provide() of "${scope.name}" needs a value for "${key.name}"`);
        }
        const owner = this.ownerOf(key);
        if (owner) {
            const error = new TauError("invalid_extension", `Service "${key.name}" provided by "${scope.name}" is already provided by "${owner.name}"`);
            if (!this.refused.has(scope))
                this.refused.set(scope, error);
            throw error;
        }
        this.reserved.set(key, scope);
        const entry = { scope, value };
        const clear = () => {
            if (this.reserved.get(key) === scope)
                this.reserved.delete(key);
            if (this.published.get(key) === entry)
                this.published.delete(key);
        };
        // Failed setups never apply a contribution. Registry disposal also skips revert.
        scope.onDispose(clear, key.name);
        scope.contribute({
            apply: () => {
                if (this.reserved.get(key) === scope)
                    this.reserved.delete(key);
                this.published.set(key, entry);
            },
            revert: clear,
        });
    }
    /** Why `scope`'s setup must fail (a refused duplicate), if it must. */
    refusal(scope) {
        return this.refused.get(scope);
    }
    /** The published value of `key`, or undefined (none, not yet published, withdrawn or stale). */
    get(key) {
        assertKey(key, "service");
        return this.live(key)?.value;
    }
    /**
     * P108: whether the extension named `name` provides `key` now. `name` is a top-level name, as in
     * `requires` and unload(): a service one of its api.plugin children provides is its own (it is
     * withdrawn with it), and a child's own name is no provider. False while the key is only claimed
     * by a setup in progress, once the provider left, and for an object that is not a key.
     */
    hasProvider(key, name) {
        let scope = this.live(key)?.scope;
        while (scope?.parent)
            scope = scope.parent;
        return scope !== undefined && scope.name === name;
    }
    /** `key`'s entry while its provider is published and live. */
    live(key) {
        const entry = this.published.get(key);
        return entry?.scope.published && entry.scope.alive() ? entry : undefined;
    }
    /** Who holds `key`: a live published provider or a live setup that claimed it (stale claims are dropped). */
    ownerOf(key) {
        const entry = this.published.get(key);
        if (entry?.scope.alive())
            return entry.scope;
        const claim = this.reserved.get(key);
        if (claim?.alive())
            return claim;
        if (claim)
            this.reserved.delete(key);
        return undefined;
    }
}
