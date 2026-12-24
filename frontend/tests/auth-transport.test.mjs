import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const transportScript = await readFile(
    new URL("../js/core/change-backend-url.js", import.meta.url),
    "utf8"
);
const toastScript = await readFile(
    new URL("../js/shared/toast.js", import.meta.url),
    "utf8"
);

test("API requests use cookies and drop bearer headers without changing static fetches", async () => {
    const calls = [];
    const removedKeys = [];
    const window = {
        location: {
            hostname: "mustmake.site",
            href: "https://mustmake.site/login",
            origin: "https://mustmake.site"
        },
        fetch: async (input, init) => {
            calls.push({ input, init });
            return new Response(null, { status: 204 });
        }
    };

    runInNewContext(transportScript, {
        window,
        localStorage: {
            removeItem: key => removedKeys.push(key)
        },
        URL,
        Request,
        Headers,
        console
    });

    await window.fetch("/api/workouts", {
        method: "POST",
        headers: {
            Authorization: "Bearer legacy-token",
            "Content-Type": "application/json"
        }
    });

    assert.equal(window.backend_url, "");
    assert.equal(window.frontend_url, "https://mustmake.site");
    assert.deepEqual(removedKeys, ["token"]);
    assert.equal(calls[0].init.credentials, "include");
    assert.equal(
        new Headers(calls[0].init.headers).has("Authorization"),
        false
    );
    assert.equal(
        new Headers(calls[0].init.headers).get("Content-Type"),
        "application/json"
    );

    await window.fetch("/data/exercises.json");
    assert.equal(calls[1].init.credentials, undefined);
});

test("local frontend uses the local backend URL", () => {
    const window = {
        location: {
            hostname: "localhost",
            href: "http://localhost:5500/login",
            origin: "http://localhost:5500"
        },
        fetch: async () => new Response(null, { status: 204 })
    };

    runInNewContext(transportScript, {
        window,
        localStorage: { removeItem() {} },
        URL,
        Request,
        Headers,
        console
    });

    assert.equal(window.backend_url, "http://localhost:4000");
    assert.equal(window.frontend_url, "http://localhost:5500");
});

test("slow API requests trigger beginSlowRequest/endSlowRequest after 1500ms while fast and static requests do not", async () => {
    const timers = new Map();
    let nextTimerId = 1;
    const events = [];

    function fakeSetTimeout(callback, delay) {
        const id = nextTimerId++;
        timers.set(id, { callback, delay });
        return id;
    }

    function fakeClearTimeout(id) {
        timers.delete(id);
    }

    let resolveFast;
    let resolveSlow;
    let rejectSlow;
    const window = {
        location: {
            hostname: "mustmake.site",
            href: "https://mustmake.site/today",
            origin: "https://mustmake.site"
        },
        MUSTMAKE: {
            networkToast: {
                beginSlowRequest: () => events.push("begin"),
                endSlowRequest: () => events.push("end")
            }
        },
        fetch: input => {
            if (input === "/api/fast") {
                return new Promise(resolve => {
                    resolveFast = resolve;
                });
            }
            if (input === "/api/slow-reject") {
                return new Promise((_, reject) => {
                    rejectSlow = reject;
                });
            }
            return new Promise(resolve => {
                resolveSlow = resolve;
            });
        }
    };

    runInNewContext(transportScript, {
        window,
        localStorage: { removeItem() {} },
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
        URL,
        Request,
        Headers,
        console
    });

    // 1. Fast /api/ request settles before the 1500ms timer fires
    const fastPromise = window.fetch("/api/fast");
    assert.equal(timers.size, 1);
    const [fastTimer] = timers.values();
    assert.equal(fastTimer.delay, 1500);
    resolveFast(new Response(null, { status: 200 }));
    await fastPromise;
    assert.equal(timers.size, 0);
    assert.deepEqual(events, []);

    // 2. Non-/api/ request never schedules a slow-request timer
    const staticPromise = window.fetch("/assets/nice_rep.mp3");
    assert.equal(timers.size, 0);
    resolveSlow(new Response(null, { status: 200 }));
    await staticPromise;
    assert.deepEqual(events, []);

    // 3. Slow /api/ request triggers beginSlowRequest at 1500ms and endSlowRequest when resolved
    const slowPromise = window.fetch("/api/slow");
    assert.equal(timers.size, 1);
    const [slowTimerEntry] = timers.entries();
    assert.equal(slowTimerEntry[1].delay, 1500);
    timers.delete(slowTimerEntry[0]);
    slowTimerEntry[1].callback();
    assert.deepEqual(events, ["begin"]);

    resolveSlow(new Response(null, { status: 200 }));
    await slowPromise;
    assert.deepEqual(events, ["begin", "end"]);

    // 4. Slow rejected /api/ request also calls endSlowRequest
    const failingPromise = window.fetch("/api/slow-reject");
    assert.equal(timers.size, 1);
    const [failTimerEntry] = timers.entries();
    timers.delete(failTimerEntry[0]);
    failTimerEntry[1].callback();
    assert.deepEqual(events, ["begin", "end", "begin"]);

    rejectSlow(new Error("Network error"));
    await assert.rejects(failingPromise, /Network error/);
    assert.deepEqual(events, ["begin", "end", "begin", "end"]);
});

test("toast network controller deduplicates slow requests, handles offline/online, and clears slow link navigation", () => {
    const timers = new Map();
    let nextTimerId = 1;
    const windowListeners = new Map();
    const documentListeners = new Map();

    class FakeClassList {
        constructor(element) {
            this.element = element;
            this.values = new Set();
        }
        add(name) {
            this.values.add(name);
        }
        contains(name) {
            return this.values.has(name);
        }
    }

    class FakeElement {
        constructor(tagName) {
            this.tagName = tagName;
            this.children = [];
            this.parentNode = null;
            this.dataset = {};
            this.attributes = new Map();
            this.className = "";
            this.classList = new FakeClassList(this);
            this.textContent = "";
            this.listeners = new Map();
        }
        get isConnected() {
            let current = this;
            while (current) {
                if (current === document.body) return true;
                current = current.parentNode;
            }
            return false;
        }
        append(...nodes) {
            nodes.forEach(node => this.appendChild(node));
        }
        appendChild(node) {
            node.parentNode = this;
            this.children.push(node);
            return node;
        }
        replaceChildren() {
            this.children.forEach(child => {
                child.parentNode = null;
            });
            this.children = [];
        }
        remove() {
            if (!this.parentNode) return;
            this.parentNode.children = this.parentNode.children.filter(
                child => child !== this
            );
            this.parentNode = null;
        }
        setAttribute(name, value) {
            this.attributes.set(name, String(value));
        }
        getAttribute(name) {
            return this.attributes.has(name) ? this.attributes.get(name) : null;
        }
        hasAttribute(name) {
            return this.attributes.has(name);
        }
        addEventListener(type, listener) {
            this.listeners.set(type, listener);
        }
        closest() {
            return null;
        }
    }

    const body = new FakeElement("body");
    const viewport = new FakeElement("div");
    viewport.className = "toast-viewport";
    body.appendChild(viewport);

    const document = {
        body,
        readyState: "complete",
        querySelector: selector =>
            selector === ".toast-viewport" ? viewport : null,
        createElement: tag => new FakeElement(tag),
        addEventListener: (type, fn) => {
            const list = documentListeners.get(type) || [];
            list.push(fn);
            documentListeners.set(type, list);
        },
        removeEventListener() {}
    };

    const window = {
        location: {
            origin: "https://mustmake.site",
            href: "https://mustmake.site/today",
            pathname: "/today",
            search: ""
        },
        setTimeout: (callback, delay) => {
            const id = nextTimerId++;
            timers.set(id, { callback, delay });
            return id;
        },
        clearTimeout: id => {
            timers.delete(id);
        },
        addEventListener: (type, fn) => {
            const list = windowListeners.get(type) || [];
            list.push(fn);
            windowListeners.set(type, list);
        }
    };

    function FakeAudio() {
        return { preload: "", src: "", currentTime: 0, play: async () => {} };
    }

    runInNewContext(toastScript, {
        window,
        document,
        Element: FakeElement,
        Audio: FakeAudio,
        navigator: { onLine: true },
        localStorage: { getItem: () => null },
        sessionStorage: { getItem: () => null, removeItem() {} },
        URL,
        Date,
        console
    });

    const activeToastTexts = () =>
        viewport.children
            .filter(el => !el.classList.contains("is-leaving"))
            .map(el => el.children[0].children[0].textContent);

    const activeHandle = window.showToast("Initial message");
    assert.equal(
        window.MUSTMAKE.updateOrShowToast(activeHandle, "Updated message"),
        activeHandle
    );
    assert.deepEqual(activeToastTexts(), ["Updated message"]);
    const disconnectedHandle = {
        element: { isConnected: false },
        update() {
            assert.fail("A disconnected toast should not be updated.");
        }
    };
    const disconnectedReplacement = window.MUSTMAKE.updateOrShowToast(
        disconnectedHandle,
        "Recreated message"
    );
    assert.notEqual(disconnectedReplacement, disconnectedHandle);
    assert.equal(viewport.children.length, 1);
    assert.deepEqual(activeToastTexts(), ["Recreated message"]);

    // Showing any new toast immediately replaces an existing active or leaving toast so only 1 renders.
    const loadingHandle = window.showToast("Loading step…", {
        type: "loading"
    });
    assert.equal(viewport.children.length, 1);
    assert.deepEqual(activeToastTexts(), ["Loading step…"]);

    loadingHandle.dismiss();
    const freshAfterLeaving = window.showToast("Done");
    assert.equal(viewport.children.length, 1);
    assert.deepEqual(activeToastTexts(), ["Done"]);

    freshAfterLeaving.element.classList.add("is-leaving");
    const replacementHandle = window.MUSTMAKE.updateOrShowToast(
        freshAfterLeaving,
        "Replacement message"
    );
    assert.notEqual(replacementHandle, freshAfterLeaving);
    assert.equal(viewport.children.length, 1);
    assert.deepEqual(activeToastTexts(), ["Replacement message"]);
    replacementHandle.dismiss();
    // Simulate 220ms exit timer completion cleanly before offline tests
    Array.from(timers.entries())
        .filter(([, entry]) => entry.delay === 220)
        .forEach(([id, entry]) => {
            timers.delete(id);
            entry.callback();
        });

    // Concurrent slow requests render only one toast until count returns to 0
    window.MUSTMAKE.networkToast.beginSlowRequest();
    window.MUSTMAKE.networkToast.beginSlowRequest();
    assert.deepEqual(activeToastTexts(), ["Wait your internet is slow"]);

    window.MUSTMAKE.networkToast.endSlowRequest();
    assert.deepEqual(activeToastTexts(), ["Wait your internet is slow"]);

    // Going offline overrides message on the single active toast; coming back online restores slow toast
    windowListeners.get("offline").forEach(fn => fn());
    assert.deepEqual(activeToastTexts(), ["No internet connection."]);

    windowListeners.get("online").forEach(fn => fn());
    assert.deepEqual(activeToastTexts(), ["Wait your internet is slow"]);

    window.MUSTMAKE.networkToast.endSlowRequest();
    assert.deepEqual(activeToastTexts(), []);

    // Floor at 0 if endSlowRequest is called extra times
    window.MUSTMAKE.networkToast.endSlowRequest();
    assert.deepEqual(activeToastTexts(), []);

    // Slow internal link click starts a 1500ms timer and clears on pagehide
    const link = new FakeElement("a");
    link.setAttribute("href", "/history");
    link.href = "https://mustmake.site/history";
    link.closest = selector => (selector === 'a[href^="/"]' ? link : null);

    documentListeners.get("click").forEach(fn =>
        fn({
            defaultPrevented: false,
            button: 0,
            ctrlKey: false,
            metaKey: false,
            shiftKey: false,
            altKey: false,
            target: link
        })
    );

    const navEntries = Array.from(timers.entries()).filter(
        ([, entry]) => entry.delay === 1500
    );
    assert.equal(navEntries.length, 1);
    const [navId, navTimer] = navEntries[0];
    timers.delete(navId);
    navTimer.callback();
    assert.deepEqual(activeToastTexts(), ["Wait your internet is slow"]);

    windowListeners.get("pagehide").forEach(fn => fn());
    assert.deepEqual(activeToastTexts(), []);
});
