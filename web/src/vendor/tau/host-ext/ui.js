/**
 * The members that wait for the user, the ui_prompt kind each is reported as, and its title. pi's
 * kinds: tau's selectMany counts as select (P40d), its form as input (P78b; MCP elicitation asks
 * for input, and askFormStepByStep asks the same fields through input and select).
 */
const DIALOGS = new Map([
    ["confirm", { kind: "confirm", title: (args) => args[0] }],
    ["input", { kind: "input", title: (args) => args[0] }],
    ["select", { kind: "select", title: (args) => args[0] }],
    ["editor", { kind: "editor", title: (args) => args[0] }],
    ["selectMany", { kind: "select", title: (args) => args[0] }],
    ["form", { kind: "input", title: (args) => args[0]?.title }],
]);
/** Every member of `ui`, own or inherited (a class's methods), but not Object's; the nearest one wins. */
function members(ui) {
    const found = new Map();
    for (let source = ui; source !== null && source !== Object.prototype;) {
        for (const key of Reflect.ownKeys(source)) {
            if (key === "constructor" || found.has(key))
                continue;
            const descriptor = Object.getOwnPropertyDescriptor(source, key);
            if (descriptor)
                found.set(key, descriptor);
        }
        source = Object.getPrototypeOf(source);
    }
    return found;
}
/**
 * `ui` with its dialogs run through `around` (P78b, debt #43; P40d's decorateUi kept six members).
 * Every member the ui has is there: the dialogs bracketed, other methods forwarded, other members
 * read and written through, all with `ui` as `this` and looked up when used. A member the ui lacks
 * stays absent, so `"form" in` still tells whether the host has a form dialog.
 */
export function bracketDialogs(ui, around) {
    const target = ui;
    const call = (key, args) => Reflect.apply(target[key], ui, args);
    const wrapped = {};
    for (const [key, descriptor] of members(ui)) {
        if (typeof descriptor.value === "function") {
            const dialog = DIALOGS.get(key);
            wrapped[key] = dialog
                ? (...args) => around(dialog.kind, dialog.title(args), async () => call(key, args))
                : (...args) => call(key, args);
            continue;
        }
        Object.defineProperty(wrapped, key, {
            get: () => target[key],
            set: (value) => {
                target[key] = value;
            },
            enumerable: true,
            configurable: true,
        });
    }
    return wrapped;
}
