// P107: a registry may be handed over while idle. Retained actions belong to
// their original binding, including a plugin loaded before the first agent.
import { TauError } from "./errors.js";
import { staleBindingError } from "./extension-scope.js";
export class AgentBindings {
    owner;
    /** P121: the current owner's, called once a handover replaced it. */
    onReplaced;
    token = {};
    switching = false;
    accepting = false;
    actions = {};
    assertActive;
    constructor(assertActive) {
        this.assertActive = assertActive;
    }
    /** Whether the registry is still live (assertActive passes). */
    active() {
        try {
            this.assertActive();
            return true;
        }
        catch {
            return false;
        }
    }
    attach(actions) {
        this.actions = { ...this.actions, ...actions };
    }
    lookup(key) {
        return this.actions[key];
    }
    capture() {
        const token = this.token;
        return () => {
            this.assertActive();
            // The registry is live (assertActive passed): another agent holds it, or is taking it over.
            if (token !== this.token || this.switching)
                throw staleBindingError();
        };
    }
    bind(actions, owner, onReplaced) {
        this.assertActive();
        if (this.owner && !this.accepting)
            throw new TauError("busy", "Registry already bound. Use handover() while idle or create an independent registry.");
        this.accepting = false;
        if (this.owner)
            this.token = {};
        this.owner = owner;
        this.onReplaced = onReplaced;
        this.attach(actions);
        const token = this.token;
        const bindings = this;
        const check = this.capture();
        const hostAction = (name) => {
            check();
            return this.lookup(name);
        };
        const writer = {
            sendMessage: (...args) => hostAction("sendMessage")(...args),
            // P121: says, instead of throwing, that this writer was handed over or is being handed over.
            trySendMessage: (...args) => {
                if (!this.active() || token !== this.token)
                    return { status: "stale" };
                if (this.switching)
                    return { status: "switching" };
                return this.lookup("trySendMessage")(...args);
            },
            sendUserMessage: (...args) => hostAction("sendUserMessage")(...args),
            appendEntry: (...args) => hostAction("appendEntry")(...args),
            setSessionName: (...args) => hostAction("setSessionName")(...args),
            setLabel: (...args) => hostAction("setLabel")(...args),
            setModel: (...args) => hostAction("setModel")(...args),
            setThinkingLevel: (...args) => hostAction("setThinkingLevel")(...args),
            getAllTools: () => hostAction("getAllTools")(),
            getActiveTools: () => hostAction("getActiveTools")(),
            setActiveTools: (...args) => hostAction("setActiveTools")(...args),
        };
        return {
            check,
            writer: Object.freeze(writer),
            hostAction,
            get current() {
                return bindings.token === token && !bindings.switching;
            },
        };
    }
    async handover(build) {
        this.assertActive();
        const old = this.owner;
        if (!old?.isIdle || this.switching)
            throw new TauError("busy", "Handover requires an idle binding");
        const { token, actions, onReplaced } = this;
        this.switching = true;
        let next;
        try {
            await old.flush();
            this.assertActive();
            if (!old.isIdle)
                throw new TauError("busy", "Agent started during handover");
            this.accepting = true;
            next = build();
            if (this.owner !== next || next === old)
                throw new TauError("invalid_state", "Handover must build one agent on this registry");
        }
        catch (error) {
            this.owner = old;
            this.onReplaced = onReplaced;
            this.actions = actions;
            this.token = token;
            throw error;
        }
        finally {
            this.switching = false;
            this.accepting = false;
        }
        onReplaced?.();
        return next;
    }
}
