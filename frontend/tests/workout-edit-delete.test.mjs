import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const sessionSource = await readFile(
    new URL("../js/shared/session.js", import.meta.url),
    "utf8"
);
const timeZoneConfigSource = await readFile(
    new URL("../js/shared/timezone-config.js", import.meta.url),
    "utf8"
);
const presentationSource = await readFile(
    new URL("../js/shared/workout-presentation.js", import.meta.url),
    "utf8"
);
const sessionCacheSource = await readFile(
    new URL("../js/shared/session-cache.js", import.meta.url),
    "utf8"
);
const workoutScriptSource = await readFile(
    new URL("../js/features/workouts/script.js", import.meta.url),
    "utf8"
);
const workoutEditingSource = await readFile(
    new URL("../js/features/workouts/editing.js", import.meta.url),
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
            if (!["input", "img", "br", "hr"].includes(tag)) {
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
        this.open = false;
        this.value = "";
        this.name = "";
        this.type = "";
        this.listeners = new Map();
        this.focused = false;
    }

    get className() {
        return this._className;
    }

    set className(value) {
        this._className = String(value || "");
        this.attributes.set("class", this._className);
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
        else if (name.startsWith("data-")) {
            const camel = name
                .slice(5)
                .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
            this.dataset[camel] = strValue;
        }
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    append(...nodes) {
        nodes.forEach(node => this.appendChild(node));
    }

    appendChild(node) {
        if (node.isFragment) {
            node.children.splice(0).forEach(child => this.appendChild(child));
            return node;
        }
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

    remove() {
        this.parentNode?.removeChild(this);
    }

    replaceChildren(...nodes) {
        this.children.forEach(child => {
            child.parentNode = null;
        });
        this.children = [];
        this._text = "";
        nodes.forEach(node => this.appendChild(node));
    }

    insertAdjacentHTML(_pos, html) {
        const parsed = parseFragment(String(html), this.ownerDocument);
        parsed.forEach(child => this.appendChild(child));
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

    select() {}

    showModal() {
        this.open = true;
    }

    close() {
        this.open = false;
    }

    contains(other) {
        let cur = other;
        while (cur) {
            if (cur === this) return true;
            cur = cur.parentNode;
        }
        return false;
    }

    matches(selector) {
        if (selector.includes(",")) {
            return selector.split(",").some(part => this.matches(part.trim()));
        }
        if (selector.startsWith(".")) {
            return this._className.split(/\s+/).includes(selector.slice(1));
        }
        if (selector.startsWith("#")) {
            return this.id === selector.slice(1);
        }
        if (selector === "button[data-action]") {
            return (
                this.tagName === "button" &&
                Object.hasOwn(this.dataset, "action")
            );
        }
        if (selector === "[data-workout-id]") {
            return Object.hasOwn(this.dataset, "workoutId");
        }
        const attrMatch = selector.match(/^\[([a-zA-Z0-9_-]+)="([^"]+)"\]$/);
        if (attrMatch) {
            return this.getAttribute(attrMatch[1]) === attrMatch[2];
        }
        return this.tagName === selector.toLowerCase();
    }

    closest(selector) {
        let cur = this;
        while (cur) {
            if (cur.matches(selector)) return cur;
            cur = cur.parentNode;
        }
        return null;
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

function createHarness({ page, fetchHandler }) {
    const doc = {
        body: null,
        elementsById: new Map(),
        createElement(tagName) {
            return new MockElement(tagName, doc);
        },
        createDocumentFragment() {
            const frag = new MockElement("fragment", doc);
            frag.isFragment = true;
            return frag;
        },
        getElementById(id) {
            return (
                doc.elementsById.get(id) ||
                doc.body?.querySelector(`#${id}`) ||
                null
            );
        }
    };
    doc.body = new MockElement("body", doc);

    const register = id => {
        const el = doc.createElement("div");
        el.setAttribute("id", id);
        doc.elementsById.set(id, el);
        doc.body.appendChild(el);
        return el;
    };

    const storageMap = new Map();
    const sessionStorageMock = {
        getItem: key => (storageMap.has(key) ? storageMap.get(key) : null),
        setItem: (key, val) => storageMap.set(key, String(val)),
        removeItem: key => storageMap.delete(key)
    };
    const localStorageMock = {
        getItem: key =>
            key === "user"
                ? JSON.stringify({ _id: "user-1", name: "Athlete" })
                : null,
        removeItem: () => {}
    };

    const toasts = [];
    let discardSoundCalls = 0;
    const windowMock = {
        backend_url: "https://api.example.test",
        location: {
            replace() {},
            href: "/"
        },
        showToast(message, opts) {
            toasts.push({ message, ...opts });
            return null;
        },
        playDiscardSound() {
            discardSoundCalls += 1;
        },
        MUSTMAKE: {
            loadExerciseCatalog: async () => exercisesConfig
        }
    };

    if (page === "today") {
        register("personalDashboard");
        register("userWorkouts");
        register("userStreak");
        register("userName");
        register("todayDate");
    } else if (page === "history") {
        register("history");
    }

    const context = vm.createContext({
        URLSearchParams,
        console,
        document: doc,
        window: windowMock,
        localStorage: localStorageMock,
        sessionStorage: sessionStorageMock,
        fetch: fetchHandler
    });

    vm.runInContext(sessionSource, context);
    vm.runInContext(timeZoneConfigSource, context);
    vm.runInContext(presentationSource, context);
    vm.runInContext(sessionCacheSource, context);
    vm.runInContext(workoutEditingSource, context);
    context.window.MUSTMAKE.loadExerciseCatalog = async () => exercisesConfig;

    return {
        context,
        doc,
        sessionStorageMock,
        toasts,
        getDiscardSoundCalls: () => discardSoundCalls
    };
}

test("Today page edits workouts and updates streak + caches on delete of first daily workout", async () => {
    const todayStr = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata"
    }).format(new Date());
    const fetchCalls = [];
    let currentWorkouts = [
        {
            _id: "w-1",
            exercise: "Biceps Curls",
            weight: 0,
            reps: 10,
            sets: 2,
            date: todayStr
        }
    ];
    let currentStreak = 1;

    const { context, doc, sessionStorageMock, toasts, getDiscardSoundCalls } =
        createHarness({
            page: "today",
            fetchHandler: async (url, init = {}) => {
                fetchCalls.push({
                    url,
                    method: init.method || "GET",
                    body: init.body
                });
                if (url.endsWith("/api/workouts/dashboard")) {
                    return {
                        status: 200,
                        ok: true,
                        json: async () => ({
                            workouts: currentWorkouts,
                            streak: currentStreak
                        })
                    };
                }
                if (
                    url.endsWith("/api/workouts/w-1") &&
                    init.method === "PUT"
                ) {
                    const payload = JSON.parse(init.body);
                    currentWorkouts = [
                        {
                            _id: "w-1",
                            exercise: payload.exercise,
                            weight: payload.weight,
                            reps: payload.reps,
                            sets: payload.sets,
                            date: todayStr
                        }
                    ];
                    return {
                        status: 200,
                        ok: true,
                        json: async () => ({
                            workout: currentWorkouts[0],
                            streak: currentStreak
                        })
                    };
                }
                if (
                    url.endsWith("/api/workouts/w-1") &&
                    init.method === "DELETE"
                ) {
                    currentWorkouts = [];
                    currentStreak = 0;
                    return {
                        status: 200,
                        ok: true,
                        json: async () => ({ success: true, streak: 0 })
                    };
                }
                throw new Error(
                    `Unexpected fetch: ${init.method || "GET"} ${url}`
                );
            }
        });

    vm.runInContext(workoutScriptSource, context);
    await new Promise(resolve => setTimeout(resolve, 20));

    const userWorkouts = doc.getElementById("userWorkouts");
    const streakEl = doc.getElementById("userStreak");
    assert.equal(streakEl.textContent, "1");
    assert.equal(userWorkouts.querySelectorAll(".workout-item").length, 1);

    // Edit workout (verify weight: 0 is prefilled and validation rejects invalid reps)
    const editBtn = userWorkouts.querySelector('[data-action="edit"]');
    assert.ok(editBtn);
    await editBtn.click();
    await new Promise(resolve => setTimeout(resolve, 10));

    const editDialog = doc.body.querySelector(".workout-edit-dialog");
    assert.ok(editDialog && editDialog.open);
    assert.equal(editDialog.querySelector(".workout-dialog-cancel"), null);
    assert.equal(
        editDialog.querySelector(".popup-cancel-hint")?.textContent,
        "Cancel"
    );
    const weightInput = editDialog.querySelector("#workoutEdit-weight");
    const repsInput = editDialog.querySelector("#workoutEdit-reps");
    const setsInput = editDialog.querySelector("#workoutEdit-sets");
    assert.equal(weightInput.value, "0");
    assert.equal(repsInput.value, "10");
    assert.equal(setsInput.value, "2");

    // Invalid input does not submit
    repsInput.value = "0";
    const form = editDialog.querySelector("form");
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.equal(editDialog.open, true);
    assert.equal(editDialog.querySelector("#workoutEditError").hidden, false);
    assert.equal(
        fetchCalls.some(call => call.method === "PUT"),
        false
    );

    // Valid edit submits PUT and updates DOM + cache
    weightInput.value = "5";
    repsInput.value = "12";
    setsInput.value = "3";
    await form.dispatchEvent({ type: "submit", bubbles: true });

    assert.equal(editDialog.open, false);
    assert.equal(
        userWorkouts.querySelector(".workout-details").textContent,
        "5 kg each hand · 12 reps × 3 sets = 36 reps"
    );
    const cachedAfterEdit = JSON.parse(
        sessionStorageMock.getItem("mustmake_today_workouts_user-1")
    );
    assert.equal(cachedAfterEdit[0].reps, 12);
    assert.equal(cachedAfterEdit[0].weight, 5);
    assert.equal(toasts.at(-1).message, "Workout updated.");

    // Delete the only workout today -> streak updates from 1 to 0 in DOM + sessionCache
    const deleteBtn = userWorkouts.querySelector('[data-action="delete"]');
    await deleteBtn.click();

    const deleteDialog = doc.body.querySelector(".workout-delete-dialog");
    assert.ok(deleteDialog && deleteDialog.open);
    assert.match(
        deleteDialog.querySelector("#workoutDeleteMessage").textContent,
        /Todays streak dont count/
    );

    await deleteDialog.querySelector(".workout-dialog-confirm-delete").click();
    assert.equal(deleteDialog.open, false);
    assert.equal(getDiscardSoundCalls(), 1);
    assert.equal(streakEl.textContent, "0");
    assert.equal(sessionStorageMock.getItem("mustmake_streak_user-1"), "0");
    assert.equal(
        sessionStorageMock.getItem("mustmake_today_workouts_user-1"),
        "[]"
    );
    assert.equal(userWorkouts.querySelectorAll(".workout-item").length, 0);
    assert.ok(userWorkouts.querySelector(".no-workout"));
    assert.equal(toasts.at(-1).message, "Workout deleted.");
});

test("History page allows edit and delete only on today's workouts, deletes empty day, and syncs cached streak & today workouts", async () => {
    const formatIstDate = offsetDays => {
        const d = new Date(Date.now() + offsetDays * 86_400_000);
        const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).formatToParts(d);
        const map = Object.fromEntries(
            parts.filter(p => p.type !== "literal").map(p => [p.type, p.value])
        );
        return `${map.year}-${map.month}-${map.day}`;
    };
    const todayStr = formatIstDate(0);
    const yesterdayStr = formatIstDate(-1);
    const dayBeforeYesterdayStr = formatIstDate(-2);

    const { context, doc, sessionStorageMock, getDiscardSoundCalls } =
        createHarness({
            page: "history",
            fetchHandler: async (url, init = {}) => {
                if (url.includes("/api/workouts/history")) {
                    return {
                        status: 200,
                        ok: true,
                        json: async () => ({
                            workouts: [
                                {
                                    _id: "h-1",
                                    exercise: "Plank",
                                    duration: 60,
                                    date: todayStr
                                },
                                {
                                    _id: "h-2",
                                    exercise: "Running",
                                    amount: 3,
                                    duration: 900,
                                    unit: "km",
                                    date: yesterdayStr
                                },
                                {
                                    _id: "h-3",
                                    exercise: "Squats",
                                    reps: 15,
                                    sets: 2,
                                    date: dayBeforeYesterdayStr
                                }
                            ],
                            nextCursor: null
                        })
                    };
                }
                if (
                    url.endsWith("/api/workouts/h-1") &&
                    init.method === "DELETE"
                ) {
                    return {
                        status: 200,
                        ok: true,
                        json: async () => ({ success: true, streak: 0 })
                    };
                }
                throw new Error(
                    `Unexpected fetch: ${init.method || "GET"} ${url}`
                );
            }
        });

    sessionStorageMock.setItem("mustmake_streak_user-1", "1");
    sessionStorageMock.setItem(
        "mustmake_today_workouts_user-1",
        JSON.stringify([
            { _id: "h-1", exercise: "Plank", duration: 60, date: todayStr }
        ])
    );

    vm.runInContext(workoutScriptSource, context);
    await new Promise(resolve => setTimeout(resolve, 20));

    const history = doc.getElementById("history");
    const days = history.querySelectorAll(".history-day");
    assert.equal(days.length, 3);
    // Today has Edit + Delete; yesterday and day-before-yesterday have neither Edit nor Delete
    assert.equal(days[0].querySelectorAll('[data-action="edit"]').length, 1);
    assert.equal(days[0].querySelectorAll('[data-action="delete"]').length, 1);
    assert.equal(days[1].querySelectorAll('[data-action="edit"]').length, 0);
    assert.equal(days[1].querySelectorAll('[data-action="delete"]').length, 0);
    assert.equal(days[2].querySelectorAll('[data-action="edit"]').length, 0);
    assert.equal(days[2].querySelectorAll('[data-action="delete"]').length, 0);

    const firstDeleteBtn = history.querySelector('[data-action="delete"]');
    await firstDeleteBtn.click();
    const deleteDialog = doc.body.querySelector(".workout-delete-dialog");
    assert.equal(deleteDialog.querySelector(".workout-dialog-cancel"), null);
    assert.equal(
        deleteDialog.querySelector(".popup-cancel-hint")?.textContent,
        "Cancel"
    );
    await deleteDialog.click();
    assert.equal(deleteDialog.open, false);
    assert.equal(getDiscardSoundCalls(), 0);

    await firstDeleteBtn.click();
    await deleteDialog.querySelector(".workout-dialog-confirm-delete").click();
    assert.equal(getDiscardSoundCalls(), 1);

    assert.equal(history.querySelectorAll(".history-day").length, 2);
    assert.equal(history.querySelectorAll(".history-workout").length, 2);
    assert.equal(sessionStorageMock.getItem("mustmake_streak_user-1"), "0");
    assert.equal(
        sessionStorageMock.getItem("mustmake_today_workouts_user-1"),
        "[]"
    );
});

test("Today page edit dialog enforces exercise-specific distance, jumps, duration, and speed limits", async () => {
    const fetchCalls = [];
    const todayStr = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata"
    }).format(new Date());
    const currentWorkouts = [
        {
            _id: "w-swim",
            exercise: "Swimming",
            amount: 2,
            duration: 3600,
            unit: "km",
            date: todayStr
        },
        {
            _id: "w-jump",
            exercise: "Skipping Rope",
            amount: 200,
            duration: 120,
            unit: "jumps",
            date: todayStr
        },
        {
            _id: "w-raise",
            exercise: "Lateral Raises",
            weight: 10,
            reps: 15,
            sets: 3,
            date: todayStr
        }
    ];

    const { context, doc } = createHarness({
        page: "today",
        fetchHandler: async (url, init = {}) => {
            fetchCalls.push({ url, method: init.method || "GET" });
            if (url.endsWith("/api/workouts/dashboard")) {
                return {
                    status: 200,
                    ok: true,
                    json: async () => ({ workouts: currentWorkouts, streak: 1 })
                };
            }
            throw new Error(`Unexpected fetch: ${init.method || "GET"} ${url}`);
        }
    });

    vm.runInContext(workoutScriptSource, context);
    await new Promise(resolve => setTimeout(resolve, 20));

    const userWorkouts = doc.getElementById("userWorkouts");
    const editButtons = userWorkouts.querySelectorAll('[data-action="edit"]');
    assert.equal(editButtons.length, 3);

    // 1. Swimming: rejects distance > 25 km, duration > 480 min, and speed > 15 km/h
    await editButtons[0].click();
    await new Promise(resolve => setTimeout(resolve, 10));
    let editDialog = doc.body.querySelector(".workout-edit-dialog");
    let form = editDialog.querySelector("form");
    editDialog.querySelector("#workoutEdit-amount").value = "26";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.match(
        editDialog.querySelector("#workoutEditError").textContent,
        /Distance must be between 0\.01 and 25 km/
    );

    editDialog.querySelector("#workoutEdit-amount").value = "10";
    editDialog.querySelector("#workoutEdit-durationMinutes").value = "481";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.match(
        editDialog.querySelector("#workoutEditError").textContent,
        /Duration must be up to 480 minutes/
    );

    editDialog.querySelector("#workoutEdit-amount").value = "10";
    editDialog.querySelector("#workoutEdit-durationMinutes").value = "10";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.match(
        editDialog.querySelector("#workoutEditError").textContent,
        /Swimming speed cannot exceed 15 km\/h/
    );
    await editDialog.click();

    // 2. Skipping Rope: rejects jumps > 10000 and rate > 8 jumps/sec
    await editButtons[1].click();
    await new Promise(resolve => setTimeout(resolve, 10));
    editDialog = doc.body.querySelector(".workout-edit-dialog");
    form = editDialog.querySelector("form");
    editDialog.querySelector("#workoutEdit-amount").value = "10001";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.match(
        editDialog.querySelector("#workoutEditError").textContent,
        /Jumps must be a whole number between 1 and 10000/
    );

    editDialog.querySelector("#workoutEdit-amount").value = "600";
    editDialog.querySelector("#workoutEdit-durationMinutes").value = "1";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.match(
        editDialog.querySelector("#workoutEditError").textContent,
        /Skipping Rope rate cannot exceed 8 jumps per second/
    );
    await editDialog.click();

    // 3. Lateral Raises: rejects weight > 30 kg
    await editButtons[2].click();
    await new Promise(resolve => setTimeout(resolve, 10));
    editDialog = doc.body.querySelector(".workout-edit-dialog");
    form = editDialog.querySelector("form");
    editDialog.querySelector("#workoutEdit-weight").value = "35";
    await form.dispatchEvent({ type: "submit", bubbles: true });
    assert.match(
        editDialog.querySelector("#workoutEditError").textContent,
        /Weight must be between 0 and 30 kg/
    );

    assert.equal(
        fetchCalls.some(call => call.method === "PUT"),
        false
    );
});

test("workout editor infers compatible field ranges when the exercise catalog is unavailable", async () => {
    const { context } = createHarness({
        page: "today",
        fetchHandler: async () => {
            throw new Error(
                "No fetch should be needed to infer an existing workout."
            );
        }
    });
    context.window.MUSTMAKE.loadExerciseCatalog = async () => {
        throw new Error("catalog unavailable");
    };
    const inferredConfig =
        await context.window.MUSTMAKE.workoutEditing.resolveExerciseConfig({
            exercise: "Cycling",
            amount: 200,
            duration: 3600,
            unit: "km"
        });
    assert.equal(inferredConfig.manualType, "distance-duration");
    assert.equal(
        inferredConfig.fields.find(field => field.name === "amount").max,
        200
    );
    assert.equal(
        inferredConfig.fields.find(field => field.name === "durationMinutes")
            .max,
        720
    );
});

test("Today page edits Push-ups type (Normal, Incline, Decline) and preserves unspecified AI Push-ups type", async () => {
    const todayStr = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata"
    }).format(new Date());
    const putBodies = [];
    let currentWorkouts = [
        {
            _id: "w-push-manual",
            exercise: "Push-ups",
            variant: "Decline",
            reps: 15,
            sets: 3,
            date: todayStr
        },
        {
            _id: "w-push-ai",
            exercise: "Push-ups",
            variant: null,
            reps: 12,
            sets: 1,
            date: todayStr
        }
    ];

    const { context, doc, sessionStorageMock } = createHarness({
        page: "today",
        fetchHandler: async (url, init = {}) => {
            if (url.endsWith("/api/workouts/dashboard")) {
                return {
                    status: 200,
                    ok: true,
                    json: async () => ({ workouts: currentWorkouts, streak: 2 })
                };
            }
            if (init.method === "PUT") {
                const id = url.split("/").pop();
                const payload = JSON.parse(init.body);
                putBodies.push({ id, payload });
                currentWorkouts = currentWorkouts.map(item =>
                    item._id === id ? { ...item, ...payload } : item
                );
                return {
                    status: 200,
                    ok: true,
                    json: async () => ({
                        workout: currentWorkouts.find(item => item._id === id),
                        streak: 2
                    })
                };
            }
            throw new Error(`Unexpected fetch: ${init.method || "GET"} ${url}`);
        }
    });

    vm.runInContext(workoutScriptSource, context);
    await new Promise(resolve => setTimeout(resolve, 20));

    const userWorkouts = doc.getElementById("userWorkouts");
    const detailTexts = userWorkouts
        .querySelectorAll(".workout-details")
        .map(el => el.textContent);
    assert.deepEqual(detailTexts, [
        "Decline · 15 reps × 3 sets = 45 reps",
        "12 reps × 1 sets = 12 reps"
    ]);

    const editButtons = userWorkouts.querySelectorAll('[data-action="edit"]');
    assert.equal(editButtons.length, 2);

    // Edit manual Push-ups: pre-selects Decline, updates to Incline + 20 reps
    await editButtons[0].click();
    await new Promise(resolve => setTimeout(resolve, 10));
    let editDialog = doc.body.querySelector(".workout-edit-dialog");
    let variantSelect = editDialog.querySelector("#workoutEdit-variant");
    assert.ok(variantSelect);
    assert.equal(variantSelect.value, "Decline");
    assert.deepEqual(
        variantSelect.querySelectorAll("option").map(option => option.value),
        ["Normal", "Incline", "Decline"]
    );
    variantSelect.value = "Incline";
    editDialog.querySelector("#workoutEdit-reps").value = "20";
    await editDialog
        .querySelector("form")
        .dispatchEvent({ type: "submit", bubbles: true });

    assert.equal(editDialog.open, false);
    assert.deepEqual(putBodies[0], {
        id: "w-push-manual",
        payload: { exercise: "Push-ups", variant: "Incline", reps: 20, sets: 3 }
    });
    assert.equal(
        userWorkouts.querySelectorAll(".workout-details")[0].textContent,
        "Incline · 20 reps × 3 sets = 60 reps"
    );
    const cachedAfterManualEdit = JSON.parse(
        sessionStorageMock.getItem("mustmake_today_workouts_user-1")
    );
    assert.equal(cachedAfterManualEdit[0].variant, "Incline");

    // Edit AI Push-ups (variant: null): keeps Not specified selected and sends variant: null when only reps change
    await editButtons[1].click();
    await new Promise(resolve => setTimeout(resolve, 10));
    editDialog = doc.body.querySelector(".workout-edit-dialog");
    variantSelect = editDialog.querySelector("#workoutEdit-variant");
    assert.equal(variantSelect.value, "");
    assert.deepEqual(
        variantSelect.querySelectorAll("option").map(option => option.value),
        ["", "Normal", "Incline", "Decline"]
    );
    editDialog.querySelector("#workoutEdit-reps").value = "14";
    await editDialog
        .querySelector("form")
        .dispatchEvent({ type: "submit", bubbles: true });

    assert.deepEqual(putBodies[1], {
        id: "w-push-ai",
        payload: { exercise: "Push-ups", variant: null, reps: 14, sets: 1 }
    });
    assert.equal(
        userWorkouts.querySelectorAll(".workout-details")[1].textContent,
        "14 reps × 1 sets = 14 reps"
    );
});
