import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const sessionSource = await readFile(
    new URL("../js/shared/session.js", import.meta.url),
    "utf8"
);
const editProfileSource = await readFile(
    new URL("../js/features/profile/edit-profile.js", import.meta.url),
    "utf8"
);
const editProfileHtml = await readFile(
    new URL("../pages/edit-profile.html", import.meta.url),
    "utf8"
);

class FakeInput {
    constructor(id, { value = "", disabled = false, checked = false } = {}) {
        this.id = id;
        this.value = value;
        this.disabled = disabled;
        this.checked = checked;
        this.listeners = new Map();
    }

    addEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
    }

    async dispatch(type, event = {}) {
        for (const fn of this.listeners.get(type) || []) {
            await fn({ preventDefault() {}, ...event });
        }
    }
}

function runEditProfileScript({
    isFirstSetup = false,
    pendingSignup = false,
    cachedUser = { _id: "user-1", name: "Alex", username: "alexfit" },
    fetchImpl
}) {
    const storage = new Map();
    if (cachedUser) storage.set("user", JSON.stringify(cachedUser));
    const session = new Map();
    if (pendingSignup) session.set("pendingSignup", "true");

    const nameInput = new FakeInput("name");
    const usernameInput = isFirstSetup ? null : new FakeInput("username");
    const ageInput = new FakeInput("age");
    const heightInput = new FakeInput("height");
    const weightInput = new FakeInput("weight");
    const consentInput = isFirstSetup ? new FakeInput("legalConsent") : null;
    const submitButton = new FakeInput("submit", { disabled: true });
    const profileForm = new FakeInput("profileForm");
    profileForm.querySelector = selector =>
        selector === 'button[type="submit"]' ? submitButton : null;

    const elements = {
        name: nameInput,
        username: usernameInput,
        age: ageInput,
        height: heightInput,
        weight: weightInput,
        legalConsent: consentInput,
        profileForm
    };

    const toasts = [];
    const queuedToasts = [];
    let clearedCaches = 0;
    const redirects = [];

    const window = {
        backend_url: "https://api.example.test",
        location: { href: isFirstSetup ? "/first-details" : "/edit-profile" },
        clearPrivateCaches: () => {
            clearedCaches += 1;
        },
        saveAuthenticatedSession: user => {
            storage.set("user", JSON.stringify(user));
        },
        showToast: (message, opts) => {
            const entry = { message, opts, dismissed: false };
            toasts.push(entry);
            return {
                dismiss: () => {
                    entry.dismissed = true;
                },
                update: (nextMessage, nextOpts) => {
                    entry.message = nextMessage;
                    entry.opts = nextOpts;
                }
            };
        },
        queueToast: (message, type) => {
            queuedToasts.push({ message, type });
        },
        redirectAfterFirstDetails: () => {
            redirects.push("first-details-redirect");
        }
    };

    const context = vm.createContext({
        window,
        document: {
            body: { id: isFirstSetup ? "firstSetupPage" : "" },
            getElementById: id => elements[id] || null,
            querySelector: () => null
        },
        localStorage: {
            getItem: key => (storage.has(key) ? storage.get(key) : null),
            setItem: (key, value) => storage.set(key, String(value)),
            removeItem: key => storage.delete(key)
        },
        sessionStorage: {
            getItem: key => (session.has(key) ? session.get(key) : null),
            removeItem: key => session.delete(key)
        },
        fetch: fetchImpl,
        setTimeout: fn => {
            fn();
            return 1;
        },
        console
    });

    vm.runInContext(sessionSource, context);
    vm.runInContext(editProfileSource, context);

    return {
        elements,
        submitButton,
        storage,
        toasts,
        queuedToasts,
        redirects,
        getClearedCaches: () => clearedCaches,
        window
    };
}

test("edit-profile page renders name and uneditable username fields", () => {
    assert.match(editProfileHtml, /id="name"[^>]*required/);
    assert.match(editProfileHtml, /id="username"[^>]*readonly/);
    assert.match(editProfileHtml, /aria-readonly="true"/);
});

test("edit-profile details flow loads name and readonly username, validates name, and updates /api/profile without username", async () => {
    const requests = [];
    const env = runEditProfileScript({
        isFirstSetup: false,
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            if (!init.method || init.method === "GET") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        user: {
                            _id: "user-1",
                            name: "Alex",
                            username: "alexfit",
                            age: 25,
                            height: 175.5,
                            weight: 70.2
                        }
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: {
                        _id: "user-1",
                        name: "Alex Mercer",
                        username: "alexfit",
                        age: 26,
                        height: 176,
                        weight: 71
                    }
                })
            };
        }
    });

    // Wait for initial loadProfile() promise
    await new Promise(resolve => {
        setTimeout(resolve, 0);
    });

    assert.equal(env.elements.name.value, "Alex");
    assert.equal(env.elements.username.value, "@alexfit");
    assert.equal(env.elements.age.value, 25);
    assert.equal(env.elements.height.value, 175.5);
    assert.equal(env.elements.weight.value, 70.2);
    assert.equal(env.submitButton.disabled, false);

    // Clearing name disables Save details
    env.elements.name.value = "   ";
    await env.elements.name.dispatch("input");
    assert.equal(env.submitButton.disabled, true);

    env.elements.name.value = "Alex Mercer";
    await env.elements.name.dispatch("input");
    assert.equal(env.submitButton.disabled, false);

    env.elements.age.value = "26";
    env.elements.height.value = "176";
    env.elements.weight.value = "71";
    await env.elements.profileForm.dispatch("submit");

    assert.equal(requests.length, 2);
    assert.equal(requests[1].url, "https://api.example.test/api/profile");
    assert.equal(requests[1].init.method, "PUT");
    const sentBody = JSON.parse(requests[1].init.body);
    assert.deepEqual(sentBody, {
        age: "26",
        height: "176",
        weight: "71",
        name: "Alex Mercer"
    });
    assert.equal("username" in sentBody, false);
    assert.equal(env.getClearedCaches(), 1);
    assert.equal(JSON.parse(env.storage.get("user")).name, "Alex Mercer");
    assert.deepEqual(env.queuedToasts, [
        { message: "Profile saved.", type: "success" }
    ]);
    assert.equal(env.window.location.href, "/today");
});

test("first-details setup flow still uses /api/profile/first-details and redirectAfterFirstDetails", async () => {
    const requests = [];
    const env = runEditProfileScript({
        isFirstSetup: true,
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            if (!init.method || init.method === "GET") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        user: {
                            _id: "user-2",
                            name: "newuser",
                            username: "newuser",
                            age: null,
                            height: null,
                            weight: null
                        }
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: {
                        _id: "user-2",
                        name: "Jordan",
                        username: "newuser",
                        age: 24,
                        height: 170,
                        weight: 65
                    }
                })
            };
        }
    });

    await new Promise(resolve => {
        setTimeout(resolve, 0);
    });

    assert.equal(env.elements.name.value, "");
    assert.equal(env.submitButton.disabled, true);

    env.elements.name.value = "Jordan";
    await env.elements.name.dispatch("input");
    assert.equal(env.submitButton.disabled, true);

    env.elements.legalConsent.checked = true;
    await env.elements.legalConsent.dispatch("change");
    assert.equal(env.submitButton.disabled, false);

    env.elements.age.value = "24";
    env.elements.height.value = "170";
    env.elements.weight.value = "65";
    await env.elements.profileForm.dispatch("submit");

    assert.equal(
        requests[1].url,
        "https://api.example.test/api/profile/first-details"
    );
    assert.deepEqual(env.redirects, ["first-details-redirect"]);
});
