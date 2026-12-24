import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const timeZoneConfigSource = await readFile(
    new URL("../js/shared/timezone-config.js", import.meta.url),
    "utf8"
);
const presentationSource = await readFile(
    new URL("../js/shared/workout-presentation.js", import.meta.url),
    "utf8"
);
const exerciseDetailSource = await readFile(
    new URL("../js/features/exercises/exercise-detail.js", import.meta.url),
    "utf8"
);
const exerciseFormSource = await readFile(
    new URL("../js/features/exercises/exercise-form.js", import.meta.url),
    "utf8"
);
const exercisesConfig = JSON.parse(
    await readFile(
        new URL("../../backend/config/exercises.json", import.meta.url),
        "utf8"
    )
);

function parseAttributes(attrString) {
    const attrs = {};
    const regex = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
    let match;
    while ((match = regex.exec(attrString))) {
        attrs[match[1]] = match[2] ?? "";
    }
    return attrs;
}

function parseFragment(html, doc) {
    const root = doc.createElement("div");
    const stack = [root];
    const tokenRegex = /<\/([a-zA-Z0-9]+)>|<([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
    let match;

    while ((match = tokenRegex.exec(html))) {
        if (match[1]) {
            if (stack.length > 1) {
                const closed = stack.pop();
                if (
                    closed.tagName === "option" &&
                    closed.parentNode?.tagName === "select" &&
                    closed.attributes.has("selected")
                ) {
                    closed.parentNode.value = closed.value;
                }
            }
            continue;
        }
        if (match[2]) {
            const tag = match[2].toLowerCase();
            const el = doc.createElement(tag);
            const attrs = parseAttributes(match[3] || "");
            Object.entries(attrs).forEach(([key, value]) => {
                el.setAttribute(key, value);
            });
            stack[stack.length - 1].appendChild(el);
            if (!["input", "img", "br", "hr", "source"].includes(tag)) {
                stack.push(el);
            }
            continue;
        }
        const text = match[4];
        if (text) {
            stack[stack.length - 1]._text += text;
        }
    }

    return [...root.children];
}

class MockElement {
    constructor(tagName, ownerDocument) {
        this.tagName = tagName.toLowerCase();
        this.ownerDocument = ownerDocument;
        this.children = [];
        this.parentNode = null;
        this.attributes = new Map();
        this.dataset = {};
        this._className = "";
        this._text = "";
        this.id = "";
        this.hidden = false;
        this.disabled = false;
        this.value = "";
        this.name = "";
        this.type = "";
        this.tabIndex = 0;
        this.listeners = new Map();
        this.focused = false;
    }

    get textContent() {
        if (this.children.length === 0) return this._text;
        return (
            this._text + this.children.map(child => child.textContent).join("")
        );
    }

    set textContent(value) {
        this.children.forEach(child => {
            child.parentNode = null;
        });
        this.children = [];
        this._text = String(value ?? "");
    }

    get innerHTML() {
        return this._innerHTML || "";
    }

    set innerHTML(value) {
        this._innerHTML = String(value || "");
        this.children.forEach(child => {
            child.parentNode = null;
        });
        this.children = [];
        this._text = "";
        const parsed = parseFragment(this._innerHTML, this.ownerDocument);
        parsed.forEach(child => this.appendChild(child));
    }

    setAttribute(name, value) {
        const strValue = String(value);
        this.attributes.set(name, strValue);
        if (name === "id") this.id = strValue;
        else if (name === "class") this._className = strValue;
        else if (name === "name") this.name = strValue;
        else if (name === "type") this.type = strValue;
        else if (name === "value") this.value = strValue;
        else if (name === "hidden") this.hidden = true;
        else if (name.startsWith("data-")) {
            const camel = name
                .slice(5)
                .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            this.dataset[camel] = strValue;
        }
    }

    removeAttribute(name) {
        this.attributes.delete(name);
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    appendChild(node) {
        node.parentNode?.removeChild(node);
        node.parentNode = this;
        this.children.push(node);
        return node;
    }

    removeChild(node) {
        const idx = this.children.indexOf(node);
        if (idx >= 0) this.children.splice(idx, 1);
        node.parentNode = null;
    }

    replaceChildren(...nodes) {
        this.children.forEach(child => {
            child.parentNode = null;
        });
        this.children = [];
        this._text = "";
        nodes.forEach(node => this.appendChild(node));
    }

    addEventListener(type, handler) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(handler);
    }

    async dispatchEvent(event) {
        event.target ??= this;
        event.currentTarget = this;
        event.preventDefault ??= () => {
            event.defaultPrevented = true;
        };

        let node = this;
        while (node) {
            event.currentTarget = node;
            const handlers = node.listeners.get(event.type) || [];
            for (const handler of handlers) {
                await handler(event);
            }
            node = event.bubbles === false ? null : node.parentNode;
        }
    }

    async click() {
        await this.dispatchEvent({ type: "click", bubbles: true });
    }

    focus() {
        this.focused = true;
    }

    reset() {
        this.querySelectorAll("input, select").forEach(control => {
            if (control.tagName === "select") {
                const options = control.querySelectorAll("option");
                const defaultOption =
                    options.find(opt => opt.attributes.has("selected")) ||
                    options[0];
                control.value = defaultOption ? defaultOption.value : "";
            } else {
                control.value = "";
            }
        });
    }

    matches(selector) {
        if (selector.includes(",")) {
            return selector.split(",").some(part => this.matches(part.trim()));
        }
        if (selector.startsWith("#")) return this.id === selector.slice(1);
        if (selector.startsWith("."))
            return this._className.split(/\s+/).includes(selector.slice(1));
        if (selector === "[data-exercise-mode]")
            return Object.hasOwn(this.dataset, "exerciseMode");
        if (selector === "button[type='submit']") {
            return this.tagName === "button" && this.type === "submit";
        }
        return this.tagName === selector.toLowerCase();
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
        const results = [];
        const visit = node => {
            for (const child of node.children) {
                if (child.matches(selector)) results.push(child);
                visit(child);
            }
        };
        visit(this);
        return results;
    }

    get elements() {
        const controls = this.querySelectorAll("input, select");
        return {
            namedItem: name =>
                controls.find(control => control.name === name) || null
        };
    }
}

class FakeFormData {
    constructor(form) {
        this._entries = new Map();
        form.querySelectorAll("input, select").forEach(control => {
            if (control.name) {
                this._entries.set(control.name, control.value);
            }
        });
    }

    get(name) {
        return this._entries.has(name) ? this._entries.get(name) : null;
    }

    entries() {
        return this._entries.entries();
    }
}

function createDetailHarness({
    slug = "push-ups",
    signedIn = true,
    storageMap = new Map(),
    fetchHandler
}) {
    const doc = {
        title: "",
        body: null,
        createElement: tagName => new MockElement(tagName, doc),
        getElementById: id => doc.body?.querySelector(`#${id}`) || null
    };
    doc.body = new MockElement("body", doc);
    doc.body.dataset.exerciseSlug = slug;

    const root = doc.createElement("section");
    root.setAttribute("id", "exerciseDetail");
    doc.body.appendChild(root);

    const sessionStorageMock = {
        getItem: key => (storageMap.has(key) ? storageMap.get(key) : null),
        setItem: (key, val) => storageMap.set(key, String(val)),
        removeItem: key => storageMap.delete(key)
    };
    const localStorageMock = {
        getItem: key =>
            key === "user" && signedIn
                ? JSON.stringify({ _id: "user-1", name: "Athlete" })
                : null,
        removeItem: () => {}
    };

    const toasts = [];
    const redirects = [];
    let completionQueued = 0;

    const windowMock = {
        backend_url: "https://api.example.test",
        location: {
            replace: url => redirects.push(url)
        },
        showToast: (message, opts) => {
            toasts.push({ message, ...opts });
            return { update() {} };
        },
        clearPrivateCaches: () => {},
        queueWorkoutCompletion: () => {
            completionQueued += 1;
        }
    };

    const context = vm.createContext({
        console,
        document: doc,
        window: windowMock,
        localStorage: localStorageMock,
        sessionStorage: sessionStorageMock,
        FormData: FakeFormData,
        fetch: fetchHandler
    });

    vm.runInContext(timeZoneConfigSource, context);
    vm.runInContext(presentationSource, context);
    vm.runInContext(exerciseFormSource, context);
    context.window.MUSTMAKE.loadExerciseCatalog = async () => exercisesConfig;

    return {
        context,
        doc,
        root,
        sessionStorageMock,
        toasts,
        redirects,
        getCompletionQueued: () => completionQueued
    };
}

test("Push-ups manual entry offers Normal, Incline, and Decline types and submits the selected type", async () => {
    const fetchCalls = [];
    const { context, root, toasts, redirects, getCompletionQueued } =
        createDetailHarness({
            slug: "push-ups",
            signedIn: true,
            fetchHandler: async (url, init = {}) => {
                fetchCalls.push({
                    url,
                    method: init.method,
                    body: JSON.parse(init.body)
                });
                return {
                    status: 201,
                    ok: true,
                    json: async () => ({ _id: "w-1", ...JSON.parse(init.body) })
                };
            }
        });

    vm.runInContext(exerciseDetailSource, context);
    await new Promise(resolve => setTimeout(resolve, 20));

    // AI mode is active initially and should not include a manual form or variant selector
    assert.equal(root.querySelector("#manualWorkoutForm"), null);

    // Switch to Manual Entry tab
    const manualTab = root.querySelector("#manualModeTab");
    assert.ok(manualTab);
    await manualTab.click();

    const form = root.querySelector("#manualWorkoutForm");
    assert.ok(form);
    const variantSelect = form.elements.namedItem("variant");
    assert.ok(variantSelect);
    assert.equal(variantSelect.value, "Normal");
    assert.deepEqual(
        variantSelect.querySelectorAll("option").map(option => option.value),
        ["Normal", "Incline", "Decline"]
    );

    // Invalid variant is blocked client-side
    variantSelect.value = "InvalidMode";
    form.elements.namedItem("reps").value = "15";
    form.elements.namedItem("sets").value = "3";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.equal(fetchCalls.length, 0);
    assert.match(toasts.at(-1).message, /Select a valid push-up type/);

    // Selecting Decline submits variant: "Decline"
    variantSelect.value = "Decline";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, "https://api.example.test/api/workouts");
    assert.equal(fetchCalls[0].method, "POST");
    assert.deepEqual(fetchCalls[0].body, {
        exercise: "Push-ups",
        variant: "Decline",
        reps: 15,
        sets: 3
    });
    assert.equal(getCompletionQueued(), 1);
    assert.deepEqual(redirects, ["/today"]);
});

test("Push-ups manual entry preserves selected type across sign-in and non-variant exercises omit variant", async () => {
    const storageMap = new Map();

    // 1. Signed-out user enters Incline push-ups -> saved as pending workout
    const signedOutHarness = createDetailHarness({
        slug: "push-ups",
        signedIn: false,
        storageMap,
        fetchHandler: async () => {
            throw new Error("Should not fetch while signed out");
        }
    });
    vm.runInContext(exerciseDetailSource, signedOutHarness.context);
    await new Promise(resolve => setTimeout(resolve, 20));

    await signedOutHarness.root.querySelector("#manualModeTab").click();
    const outForm = signedOutHarness.root.querySelector("#manualWorkoutForm");
    outForm.elements.namedItem("variant").value = "Incline";
    outForm.elements.namedItem("reps").value = "12";
    outForm.elements.namedItem("sets").value = "3";
    await outForm.dispatchEvent({ type: "submit", bubbles: true });

    const pending = JSON.parse(storageMap.get("mustmake_pending_workout"));
    assert.equal(pending.slug, "push-ups");
    assert.equal(pending.mode, "manual");
    assert.deepEqual(pending.payload, {
        variant: "Incline",
        reps: "12",
        sets: "3"
    });

    // 2. After sign-in, page opens directly in Manual Entry with Incline restored
    const signedInHarness = createDetailHarness({
        slug: "push-ups",
        signedIn: true,
        storageMap,
        fetchHandler: async () => ({
            status: 201,
            ok: true,
            json: async () => ({})
        })
    });
    vm.runInContext(exerciseDetailSource, signedInHarness.context);
    await new Promise(resolve => setTimeout(resolve, 20));

    const restoredForm =
        signedInHarness.root.querySelector("#manualWorkoutForm");
    assert.ok(restoredForm);
    assert.equal(restoredForm.elements.namedItem("variant").value, "Incline");
    assert.equal(restoredForm.elements.namedItem("reps").value, "12");
    assert.equal(restoredForm.elements.namedItem("sets").value, "3");

    // 3. Other exercises like Squats do not render a variant select
    const squatsHarness = createDetailHarness({
        slug: "squats",
        signedIn: true,
        fetchHandler: async () => ({
            status: 201,
            ok: true,
            json: async () => ({})
        })
    });
    vm.runInContext(exerciseDetailSource, squatsHarness.context);
    await new Promise(resolve => setTimeout(resolve, 20));

    await squatsHarness.root.querySelector("#manualModeTab").click();
    const squatsForm = squatsHarness.root.querySelector("#manualWorkoutForm");
    assert.equal(squatsForm.elements.namedItem("variant"), null);
});
