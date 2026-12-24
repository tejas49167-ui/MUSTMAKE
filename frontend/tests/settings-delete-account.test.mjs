import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import {
    formatFarewellMessage,
    initDeleteAccountFlow
} from "../js/features/exercises/settings-delete-account.js";

function createFakeElement(attrs = {}) {
    const listeners = new Map();
    return {
        hidden: Boolean(attrs.hidden),
        disabled: Boolean(attrs.disabled),
        value: attrs.value || "",
        textContent: attrs.textContent || "",
        listeners,
        focused: false,
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        async emit(type, event = {}) {
            event.target ??= this;
            event.preventDefault ??= () => {
                event.defaultPrevented = true;
            };
            for (const fn of listeners.get(type) || []) {
                await fn(event);
            }
        },
        focus() {
            this.focused = true;
        }
    };
}

function createFakeDoc(elementsById) {
    const container = createFakeElement();
    return {
        querySelector: selector =>
            selector === "[data-delete-account-flow]" ? container : null,
        getElementById: id => elementsById[id] || null
    };
}

function createStepElements() {
    return {
        deleteFeedbackStep: createFakeElement({ hidden: false }),
        deleteFeedbackForm: createFakeElement(),
        deleteFeedbackInput: createFakeElement(),
        deleteFeedbackError: createFakeElement({ hidden: true }),
        deleteSorryStep: createFakeElement({ hidden: true }),
        deleteSorryContinue: createFakeElement(),
        deleteFarewellStep: createFakeElement({ hidden: true }),
        deleteFarewellMessage: createFakeElement(),
        deleteAccountError: createFakeElement({ hidden: true }),
        stayMustmakeButton: createFakeElement(),
        leaveMustmakeButton: createFakeElement({
            textContent: "Leave MUSTMAKE"
        }),
        deletePasswordGroup: createFakeElement({ hidden: true }),
        deletePasswordInput: createFakeElement(),
        deleteOtpGroup: createFakeElement({ hidden: true }),
        deleteOtpStatus: createFakeElement(),
        deleteOtpInput: createFakeElement(),
        deleteSendOtpButton: createFakeElement({ textContent: "Send code" })
    };
}

test("settings page links Delete account to /settings/delete-account without inline deletion handlers", async () => {
    const [settingsHtml, settingsJs, deleteAccountHtml, settingsCss] =
        await Promise.all([
            readFile(
                new URL("../pages/settings.html", import.meta.url),
                "utf8"
            ),
            readFile(
                new URL(
                    "../js/features/exercises/settings.js",
                    import.meta.url
                ),
                "utf8"
            ),
            readFile(
                new URL(
                    "../pages/settings-delete-account.html",
                    import.meta.url
                ),
                "utf8"
            ),
            readFile(
                new URL("../assets/css/settings.css", import.meta.url),
                "utf8"
            )
        ]);

    assert.match(
        settingsHtml,
        /<a[^>]*id="deleteAccountButton"[^>]*href="\/settings\/delete-account"[^>]*>/
    );
    assert.doesNotMatch(settingsJs, /\/api\/account/);
    assert.doesNotMatch(settingsJs, /window\.confirm/);
    assert.match(deleteAccountHtml, /Why you did not like MUSTMAKE\?/);
    assert.match(deleteAccountHtml, /id="deleteFeedbackInput"/);
    assert.match(
        deleteAccountHtml,
        /id="deleteSorryHeading"[^>]*settings-delete-lead/
    );
    assert.match(deleteAccountHtml, /We are sorry that you felt that way\./);
    assert.match(deleteAccountHtml, /We will try to improve MUSTMAKE\./);
    assert.match(
        deleteAccountHtml,
        /id="deleteFarewellMessage"[^>]*settings-delete-lead/
    );
    assert.match(
        deleteAccountHtml,
        /Don't stop your growth, discipline is (?:the )?key\./
    );
    assert.match(deleteAccountHtml, /All the best for your life!/);
    const stayMatches =
        deleteAccountHtml.match(
            /class="settings-flow-button settings-stay-button"[^>]*href="\/index\.html"[^>]*>\s*Stay\s*<\/a>/g
        ) || [];
    assert.equal(stayMatches.length, 3);
    assert.match(
        deleteAccountHtml,
        /<a[^>]*id="stayMustmakeButton"[^>]*href="\/index\.html"[^>]*>\s*Stay\s*<\/a>/
    );
    assert.match(
        deleteAccountHtml,
        /id="leaveMustmakeButton"[^>]*class="settings-leave-button"[^>]*>\s*[^<\s][^<]*</
    );
    assert.doesNotMatch(
        deleteAccountHtml,
        /id="leaveMustmakeButton"[^>]*settings-delete-button/
    );
    assert.doesNotMatch(deleteAccountHtml, /\son[a-z]+\s*=/i);
    assert.match(
        settingsCss,
        /\.settings-delete-actions\s*\{[^}]*justify-content:\s*center;/s
    );
    assert.match(
        settingsCss,
        /\.settings-delete-lead\s*\{[^}]*margin-bottom:\s*1\.5rem;/s
    );
    assert.match(
        settingsCss,
        /\.settings-delete-form\s*\{[^}]*margin-top:\s*clamp\(4\.5rem,\s*15vh,\s*8\.5rem\);/s
    );
    assert.doesNotMatch(settingsCss, /settings-delete-followup/);
    assert.doesNotMatch(deleteAccountHtml, /settings-delete-followup/);
    assert.match(
        settingsCss,
        /textarea#deleteFeedbackInput[^}]*border:\s*0;[^}]*border-bottom:\s*1px solid var\(--glass-border\);[^}]*background:\s*transparent;/s
    );
    assert.match(
        settingsCss,
        /textarea#deleteFeedbackInput[^}]*resize:\s*none;/s
    );
    assert.match(
        settingsCss,
        /\.settings-delete-flow \.settings-flow-button:not\(\.settings-stay-button\)[^}]*border:\s*0;[^}]*background:\s*transparent;/s
    );
    assert.match(
        settingsCss,
        /\.settings-delete-flow a\.settings-flow-button\.settings-stay-button[^}]*display:\s*inline-block;[^}]*border:\s*0;[^}]*background:\s*linear-gradient\(135deg,\s*#ffe066 0%,\s*#d4af37 50%,\s*#aa771c 100%\);[^}]*background-clip:\s*text;/s
    );
    assert.match(
        settingsCss,
        /\.settings-leave-button[^}]*border:\s*0;[^}]*color:\s*#ef4444 !important;[^}]*background:\s*transparent;/s
    );
});

test("delete-account page redirects unauthenticated users to /login", () => {
    const elements = createStepElements();
    const replacements = [];
    const win = {
        location: { replace: url => replacements.push(url) },
        MUSTMAKE: { hasSignedInUser: () => false }
    };

    const controller = initDeleteAccountFlow(createFakeDoc(elements), win);
    assert.equal(controller, null);
    assert.deepEqual(replacements, ["/login"]);
});

test("formatFarewellMessage formats unquoted username greeting cleanly with fallback", () => {
    assert.equal(formatFarewellMessage("tejas"), "Bye tejas,");
    assert.equal(formatFarewellMessage("  "), "Bye,");
});

test("delete-account flow completes feedback -> apology -> farewell before deleting account", async () => {
    const elements = createStepElements();
    const fetchCalls = [];
    const replacements = [];
    const queuedToasts = [];
    const cleared = [];
    const removedKeys = [];
    let dismissed = 0;

    const win = {
        backend_url: "https://api.example.test",
        location: { replace: url => replacements.push(url) },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ username: "tejas", name: "Tejas" })
        },
        clearPrivateCaches: () => cleared.push(true),
        localStorage: { removeItem: key => removedKeys.push(key) },
        queueToast: (message, type) => queuedToasts.push({ message, type }),
        showToast: () => ({
            dismiss: () => {
                dismissed += 1;
            },
            update: () => {}
        }),
        fetch: async (url, init = {}) => {
            fetchCalls.push({
                url,
                method: init.method || "GET",
                headers: init.headers
            });
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        authMethod: "password",
                        email: "tejas@example.test"
                    })
                };
            }
            if (url.endsWith("/api/account/delete-confirmation")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        deletionToken: "t".repeat(43)
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true })
            };
        }
    };

    initDeleteAccountFlow(createFakeDoc(elements), win);

    // Empty comment blocks advancing to apology step.
    await elements.deleteFeedbackForm.emit("submit");
    assert.equal(elements.deleteFeedbackStep.hidden, false);
    assert.equal(elements.deleteSorryStep.hidden, true);
    assert.equal(elements.deleteFeedbackError.hidden, false);
    assert.equal(elements.deleteFeedbackInput.focused, true);
    assert.equal(fetchCalls.length, 0);

    // Shift+Enter keeps the user on Step 1.
    elements.deleteFeedbackInput.value = "Too busy lately";
    await elements.deleteFeedbackInput.emit("keydown", {
        key: "Enter",
        shiftKey: true
    });
    assert.equal(elements.deleteSorryStep.hidden, true);

    // Plain Enter advances to Step 2 (apology).
    await elements.deleteFeedbackInput.emit("keydown", {
        key: "Enter",
        shiftKey: false
    });
    assert.equal(elements.deleteFeedbackStep.hidden, true);
    assert.equal(elements.deleteSorryStep.hidden, false);
    assert.equal(elements.deleteFarewellStep.hidden, true);
    assert.equal(fetchCalls.length, 0);

    // Continue from apology moves to final farewell step with username and loads challenge.
    await elements.deleteSorryContinue.emit("click");
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(elements.deleteSorryStep.hidden, true);
    assert.equal(elements.deleteFarewellStep.hidden, false);
    assert.equal(elements.deleteFarewellMessage.textContent, "Bye tejas,");
    assert.equal(elements.stayMustmakeButton.focused, true);
    assert.equal(elements.deletePasswordGroup.hidden, false);

    // Enter password and click Leave MUSTMAKE -> confirms password then deletes account.
    elements.deletePasswordInput.value = "my-secret-password";
    await elements.leaveMustmakeButton.emit("click");
    assert.deepEqual(
        fetchCalls.map(({ url, method }) => ({ url, method })),
        [
            {
                url: "https://api.example.test/api/account/delete-challenge",
                method: "GET"
            },
            {
                url: "https://api.example.test/api/account/delete-confirmation",
                method: "POST"
            },
            { url: "https://api.example.test/api/account", method: "DELETE" }
        ]
    );
    assert.equal(fetchCalls[2].headers["X-Deletion-Token"], "t".repeat(43));
    assert.equal(cleared.length, 1);
    assert.deepEqual(removedKeys, ["user"]);
    assert.equal(dismissed, 1);
    assert.deepEqual(queuedToasts, [
        { message: "Account deleted successfully.", type: "success" }
    ]);
    assert.deepEqual(replacements, ["/"]);
});

test("delete-account step surfaces errors cleanly and restores Leave MUSTMAKE button", async () => {
    const elements = createStepElements();
    const replacements = [];
    const removedKeys = [];
    const toastUpdates = [];

    const win = {
        backend_url: "https://api.example.test",
        location: { replace: url => replacements.push(url) },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ username: "tejas" })
        },
        localStorage: { removeItem: key => removedKeys.push(key) },
        showToast: () => ({
            dismiss: () => {},
            update: (message, opts) => toastUpdates.push({ message, ...opts })
        }),
        fetch: async url => {
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ authMethod: "password" })
                };
            }
            if (url.endsWith("/api/account/delete-confirmation")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        deletionToken: "t".repeat(43)
                    })
                };
            }
            return {
                ok: false,
                status: 500,
                json: async () => ({
                    message: "Database temporarily unavailable."
                })
            };
        }
    };

    const controller = initDeleteAccountFlow(createFakeDoc(elements), win);
    elements.deleteFeedbackInput.value = "Need a break";
    controller.handleFeedbackSubmit();
    controller.goToFarewellStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    elements.deletePasswordInput.value = "my-secret-password";

    await controller.performDeleteAccount();
    assert.equal(elements.deleteAccountError.hidden, false);
    assert.equal(
        elements.deleteAccountError.textContent,
        "Database temporarily unavailable."
    );
    assert.equal(elements.leaveMustmakeButton.disabled, false);
    assert.equal(elements.leaveMustmakeButton.textContent, "Leave MUSTMAKE");
    assert.deepEqual(removedKeys, []);
    assert.deepEqual(replacements, []);
    assert.deepEqual(toastUpdates, [
        { message: "Database temporarily unavailable.", type: "error" }
    ]);
});

test("delete-account clears session and redirects on 401 from DELETE /api/account", async () => {
    const elements = createStepElements();
    const replacements = [];
    const removedKeys = [];
    const cleared = [];
    let dismissed = 0;

    const win = {
        backend_url: "https://api.example.test",
        location: { replace: url => replacements.push(url) },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ username: "tejas" })
        },
        clearPrivateCaches: () => cleared.push(true),
        localStorage: { removeItem: key => removedKeys.push(key) },
        showToast: () => ({
            dismiss: () => {
                dismissed += 1;
            },
            update: () => {}
        }),
        fetch: async url => {
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ authMethod: "password" })
                };
            }
            if (url.endsWith("/api/account/delete-confirmation")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        deletionToken: "t".repeat(43)
                    })
                };
            }
            return {
                ok: false,
                status: 401,
                json: async () => ({ message: "Unauthorized" })
            };
        }
    };

    const controller = initDeleteAccountFlow(createFakeDoc(elements), win);
    elements.deleteFeedbackInput.value = "Testing expired session";
    controller.handleFeedbackSubmit();
    controller.goToFarewellStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    elements.deletePasswordInput.value = "my-secret-password";

    await controller.performDeleteAccount();
    assert.equal(cleared.length, 1);
    assert.deepEqual(removedKeys, ["user"]);
    assert.equal(dismissed, 1);
    assert.deepEqual(replacements, ["/"]);
});

test("delete-account supports OTP confirmation flow for Google accounts", async () => {
    const elements = createStepElements();
    const fetchCalls = [];
    const replacements = [];

    const win = {
        backend_url: "https://api.example.test",
        location: { replace: url => replacements.push(url) },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ username: "googleuser" })
        },
        clearPrivateCaches: () => {},
        localStorage: { removeItem: () => {} },
        queueToast: () => {},
        showToast: () => ({ dismiss: () => {}, update: () => {} }),
        fetch: async (url, init = {}) => {
            fetchCalls.push({
                url,
                method: init.method || "GET",
                body: init.body
            });
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        authMethod: "otp",
                        email: "google@example.test"
                    })
                };
            }
            if (url.endsWith("/api/account/delete-otp")) {
                return {
                    ok: true,
                    status: 202,
                    json: async () => ({
                        success: true,
                        challengeToken: "c".repeat(43)
                    })
                };
            }
            if (url.endsWith("/api/account/delete-confirmation")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        deletionToken: "d".repeat(43)
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true })
            };
        }
    };

    const controller = initDeleteAccountFlow(createFakeDoc(elements), win);
    elements.deleteFeedbackInput.value = "Leaving";
    controller.handleFeedbackSubmit();
    controller.goToFarewellStep();
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.equal(elements.deleteOtpGroup.hidden, false);
    assert.equal(elements.deletePasswordGroup.hidden, true);

    await elements.deleteSendOtpButton.emit("click");
    elements.deleteOtpInput.value = "123456";
    await controller.performDeleteAccount();

    assert.deepEqual(
        fetchCalls.map(c => c.url),
        [
            "https://api.example.test/api/account/delete-challenge",
            "https://api.example.test/api/account/delete-otp",
            "https://api.example.test/api/account/delete-confirmation",
            "https://api.example.test/api/account"
        ]
    );
    assert.deepEqual(replacements, ["/"]);
});

test("post-delete account guard marks session, blocks pageshow BFCache, and holds home on back", async () => {
    const sessionSource = await readFile(
        new URL("../js/shared/session.js", import.meta.url),
        "utf8"
    );

    const makeStorage = (initial = {}) => {
        const map = new Map(Object.entries(initial));
        return {
            getItem: key => map.get(key) ?? null,
            setItem: (key, val) => map.set(key, String(val)),
            removeItem: key => map.delete(key)
        };
    };

    // 1. Delete flow marks account deleted and pageshow after deletion redirects to /
    const elements = createStepElements();
    const doc = {
        ...createFakeDoc(elements),
        documentElement: { hidden: false }
    };
    const stepSessionStorage = makeStorage();
    let signedIn = true;
    const stepListeners = new Map();
    const stepReplacements = [];
    const stepWin = {
        backend_url: "https://api.example.test",
        location: { replace: url => stepReplacements.push(url) },
        sessionStorage: stepSessionStorage,
        localStorage: makeStorage({ user: JSON.stringify({ id: "u1" }) }),
        MUSTMAKE: {
            hasSignedInUser: () => signedIn,
            readCachedUser: () => ({ username: "tejas" }),
            isAccountDeleted: () =>
                stepSessionStorage.getItem("mustmake_account_deleted") ===
                "true"
        },
        clearPrivateCaches: () => {},
        queueToast: () => {},
        showToast: () => ({ dismiss: () => {}, update: () => {} }),
        addEventListener: (type, fn) => {
            if (!stepListeners.has(type)) stepListeners.set(type, []);
            stepListeners.get(type).push(fn);
        },
        fetch: async url => {
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ authMethod: "password" })
                };
            }
            if (url.endsWith("/api/account/delete-confirmation")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        deletionToken: "t".repeat(43)
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true })
            };
        }
    };

    const controller = initDeleteAccountFlow(doc, stepWin);
    controller.goToFarewellStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    elements.deletePasswordInput.value = "my-secret-password";
    await controller.performDeleteAccount();
    assert.equal(
        stepSessionStorage.getItem("mustmake_account_deleted"),
        "true"
    );
    assert.deepEqual(stepReplacements, ["/"]);

    // Simulating BFCache pageshow on /settings/delete-account bounces cleanly to /
    signedIn = false;
    for (const fn of stepListeners.get("pageshow") || []) {
        fn({ persisted: true });
    }
    assert.equal(doc.documentElement.hidden, true);
    assert.deepEqual(stepReplacements, ["/", "/"]);

    // 2. session.js on / pushes guard state and re-pushes on popstate when post-delete flag is set
    const homeSessionStorage = makeStorage({
        mustmake_account_deleted: "true"
    });
    const homeLocalStorage = makeStorage();
    const pushCalls = [];
    const homeListeners = new Map();
    const homeWindow = {
        location: {
            pathname: "/",
            href: "https://mustmake.site/",
            replace: () => {}
        },
        sessionStorage: homeSessionStorage,
        history: {
            state: null,
            pushState(state, title, url) {
                this.state = state;
                pushCalls.push({ state, url });
            }
        },
        addEventListener(type, fn) {
            if (!homeListeners.has(type)) homeListeners.set(type, []);
            homeListeners.get(type).push(fn);
        }
    };
    vm.runInNewContext(sessionSource, {
        window: homeWindow,
        localStorage: homeLocalStorage,
        sessionStorage: homeSessionStorage,
        document: { documentElement: { hidden: false } },
        console
    });
    assert.equal(pushCalls.length, 1);
    assert.equal(pushCalls[0].state.mustmakePostDeleteGuard, true);

    homeWindow.history.state = null;
    for (const fn of homeListeners.get("popstate") || []) fn();
    assert.equal(pushCalls.length, 2);
    assert.equal(pushCalls[1].state.mustmakePostDeleteGuard, true);

    // 3. shared/session.js blocks protected pages and allows pending signup
    const protectedDoc = { documentElement: { hidden: false } };
    const protectedReplacements = [];
    const protectedStorage = makeStorage({
        mustmake_account_deleted: "true"
    });
    vm.runInNewContext(sessionSource, {
        window: {
            location: {
                pathname: "/settings",
                replace: url => protectedReplacements.push(url)
            },
            sessionStorage: protectedStorage,
            history: { state: null },
            addEventListener: () => {}
        },
        document: protectedDoc,
        localStorage: makeStorage(),
        sessionStorage: protectedStorage,
        console
    });
    assert.equal(protectedDoc.documentElement.hidden, true);
    assert.deepEqual(protectedReplacements, ["/"]);

    const signupStorage = makeStorage({
        mustmake_account_deleted: "true",
        pendingSignup: "true"
    });
    const signupReplacements = [];
    vm.runInNewContext(sessionSource, {
        window: {
            location: {
                pathname: "/first-details",
                replace: url => signupReplacements.push(url)
            },
            sessionStorage: signupStorage,
            history: { state: null },
            addEventListener: () => {}
        },
        document: { documentElement: { hidden: false } },
        localStorage: makeStorage(),
        sessionStorage: signupStorage,
        console
    });
    assert.deepEqual(signupReplacements, []);
    assert.equal(signupStorage.getItem("mustmake_account_deleted"), null);
});
