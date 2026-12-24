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
    const classes = new Set(attrs.classes || []);
    const attributes = new Map();
    return {
        hidden: Boolean(attrs.hidden),
        disabled: Boolean(attrs.disabled),
        value: attrs.value || "",
        textContent: attrs.textContent || "",
        listeners,
        focused: false,
        classList: {
            toggle(name, force) {
                if (force === undefined) {
                    if (classes.has(name)) classes.delete(name);
                    else classes.add(name);
                    return classes.has(name);
                }
                if (force) classes.add(name);
                else classes.delete(name);
                return Boolean(force);
            },
            contains: name => classes.has(name)
        },
        setAttribute(name, value) {
            attributes.set(name, String(value));
        },
        getAttribute: name => attributes.get(name) ?? null,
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
        deleteVerifyStep: createFakeElement({ hidden: true }),
        deleteVerifyForm: createFakeElement(),
        deleteVerifyError: createFakeElement({ hidden: true }),
        deleteVerifyContinue: createFakeElement({ textContent: "Verify" }),
        stayVerifyButton: createFakeElement(),
        deleteFarewellStep: createFakeElement({ hidden: true }),
        deleteFarewellMessage: createFakeElement(),
        deleteAccountError: createFakeElement({ hidden: true }),
        stayMustmakeButton: createFakeElement(),
        leaveMustmakeButton: createFakeElement({
            textContent: "Leave MUSTMAKE"
        }),
        deletePasswordGroup: createFakeElement({ hidden: true }),
        deletePasswordFieldWrap: createFakeElement({ hidden: false }),
        deleteGooglePasswordNotice: createFakeElement({ hidden: true }),
        deletePasswordInput: createFakeElement(),
        deleteOtpGroup: createFakeElement({ hidden: true }),
        deleteOtpStatus: createFakeElement(),
        deleteOtpInput: createFakeElement(),
        deleteSendOtpButton: createFakeElement({ textContent: "Send code" }),
        deleteMethodToggle: createFakeElement({ hidden: false }),
        deleteModePasswordButton: createFakeElement(),
        deleteModeOtpButton: createFakeElement({ classes: ["is-active"] })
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
        /<button[^>]*id="deleteSorryContinue"[^>]*>\s*Verify its you\s*<\/button>/
    );
    assert.match(
        deleteAccountHtml,
        /<section[^>]*id="deleteVerifyStep"[\s\S]*?<form[^>]*id="deleteVerifyForm"[\s\S]*?<div[^>]*id="deleteVerifyBlock"[\s\S]*?<div[^>]*id="deleteMethodToggle"[^>]*login-method-toggle[\s\S]*?<button[^>]*id="deleteModeOtpButton"[^>]*>\s*Email code\s*<\/button>[\s\S]*?<button[^>]*id="deleteModePasswordButton"[^>]*>\s*Password\s*<\/button>[\s\S]*?<div id="deleteOtpGroup">[\s\S]*?<div id="deletePasswordGroup" hidden>[\s\S]*?<button[^>]*id="deleteVerifyContinue"[^>]*type="submit"[^>]*>\s*Verify\s*<\/button>[\s\S]*?<\/section>\s*<section[^>]*id="deleteFarewellStep"/
    );
    assert.doesNotMatch(
        deleteAccountHtml,
        /<section[^>]*id="deleteFarewellStep"[\s\S]*?id="deleteVerifyBlock"/
    );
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
    assert.equal(stayMatches.length, 4);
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
        /\.settings-delete-flow\s+\.settings-flow-button:not\(\.settings-stay-button\)[^}]*border:\s*0;[^}]*background:\s*transparent;/s
    );
    assert.match(
        settingsCss,
        /\.settings-delete-flow\s+a\.settings-flow-button\.settings-stay-button[^}]*display:\s*inline-block;[^}]*border:\s*0;[^}]*background:\s*linear-gradient\(135deg,\s*#ffe066 0%,\s*#d4af37 50%,\s*#aa771c 100%\);[^}]*background-clip:\s*text;/s
    );
    assert.match(
        settingsCss,
        /\.settings-delete-verify\s*\{[^}]*margin:\s*0 0 0\.25rem;/s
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

    // Clicking "Verify its you" opens the verification step (farewell stays hidden until verified).
    await elements.deleteSorryContinue.emit("click");
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(elements.deleteSorryStep.hidden, true);
    assert.equal(elements.deleteVerifyStep.hidden, false);
    assert.equal(elements.deleteFarewellStep.hidden, true);
    assert.equal(elements.deletePasswordGroup.hidden, false);

    // Enter password and submit Verify -> reveals farewell + delete message.
    elements.deletePasswordInput.value = "my-secret-password";
    await elements.deleteVerifyForm.emit("submit");
    assert.equal(elements.deleteVerifyStep.hidden, true);
    assert.equal(elements.deleteFarewellStep.hidden, false);
    assert.equal(elements.deleteFarewellMessage.textContent, "Bye tejas,");
    assert.equal(elements.stayMustmakeButton.focused, true);

    // Click Leave MUSTMAKE -> deletes account using the confirmed token.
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
    controller.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    elements.deletePasswordInput.value = "my-secret-password";
    await controller.confirmVerification();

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
    controller.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    elements.deletePasswordInput.value = "my-secret-password";
    await controller.confirmVerification();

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
    controller.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.equal(elements.deleteVerifyStep.hidden, false);
    assert.equal(elements.deleteFarewellStep.hidden, true);
    assert.equal(elements.deleteMethodToggle.hidden, false);
    assert.equal(elements.deleteOtpGroup.hidden, false);
    assert.equal(elements.deletePasswordGroup.hidden, true);
    assert.equal(elements.deleteSendOtpButton.disabled, false);
    assert.equal(elements.deleteSendOtpButton.textContent, "Send code");

    await elements.deleteSendOtpButton.emit("click");
    assert.equal(elements.deleteSendOtpButton.disabled, true);
    assert.equal(elements.deleteSendOtpButton.textContent, "Resend in 30s");

    // Switching to Password tab on a Google account shows the Google sign-in notice.
    await elements.deleteModePasswordButton.emit("click");
    assert.equal(elements.deletePasswordGroup.hidden, false);
    assert.equal(elements.deletePasswordFieldWrap.hidden, true);
    assert.equal(elements.deleteGooglePasswordNotice.hidden, false);
    assert.equal(elements.deleteVerifyContinue.disabled, true);
    assert.equal(await controller.confirmVerification(), null);

    // Switching back to Email code restores OTP verification.
    await elements.deleteModeOtpButton.emit("click");
    assert.equal(elements.deletePasswordGroup.hidden, true);
    assert.equal(elements.deleteOtpGroup.hidden, false);
    assert.equal(elements.deleteVerifyContinue.disabled, false);

    elements.deleteOtpInput.value = "123456";
    await controller.confirmVerification();

    assert.equal(elements.deleteVerifyStep.hidden, true);
    assert.equal(elements.deleteFarewellStep.hidden, false);
    assert.equal(elements.deleteFarewellMessage.textContent, "Bye googleuser,");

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
    controller.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    elements.deletePasswordInput.value = "my-secret-password";
    await controller.confirmVerification();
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

test("delete-account shows password verification immediately and keeps it visible if challenge fails", async () => {
    const elements = createStepElements();
    const win = {
        backend_url: "https://api.example.test",
        location: { replace: () => {} },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ username: "tejas" })
        },
        fetch: async () => {
            throw new Error("Network failure");
        }
    };

    const controller = initDeleteAccountFlow(createFakeDoc(elements), win);
    elements.deleteFeedbackInput.value = "Switching routines";
    controller.handleFeedbackSubmit();
    controller.goToVerifyStep();

    // Immediately visible synchronously before challenge fetch settles (Email code opens by default).
    assert.equal(elements.deleteVerifyStep.hidden, false);
    assert.equal(elements.deleteFarewellStep.hidden, true);
    assert.equal(elements.deleteOtpGroup.hidden, false);
    assert.equal(elements.deletePasswordGroup.hidden, true);

    await new Promise(resolve => setTimeout(resolve, 0));

    // Stays visible after failed challenge load instead of hiding both groups.
    assert.equal(elements.deleteOtpGroup.hidden, false);
    assert.equal(elements.deletePasswordGroup.hidden, true);
});

test("delete-account OTP sending enforces a 30-second countdown, persists across reload, and handles 429", async () => {
    const elements = createStepElements();
    let currentTimeMs = 1_700_000_000_000;
    const intervals = [];
    let sendCalls = 0;
    const sessionStore = new Map();
    const sessionStorage = {
        getItem: key => (sessionStore.has(key) ? sessionStore.get(key) : null),
        setItem: (key, val) => sessionStore.set(key, String(val)),
        removeItem: key => sessionStore.delete(key)
    };

    const win = {
        backend_url: "https://api.example.test",
        location: { replace: () => {} },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ id: "u-otp", username: "googleuser" })
        },
        sessionStorage,
        now: () => currentTimeMs,
        setInterval: fn => {
            const token = { fn, cleared: false };
            intervals.push(token);
            return token;
        },
        clearInterval: token => {
            if (token) token.cleared = true;
        },
        fetch: async url => {
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        authMethod: "otp",
                        email: "google@example.test",
                        otpCooldownMs: 30_000,
                        otpCooldownRemainingMs: 0
                    })
                };
            }
            sendCalls += 1;
            if (sendCalls === 2) {
                return {
                    ok: false,
                    status: 429,
                    headers: {
                        get: name => (name === "Retry-After" ? "18" : null)
                    },
                    json: async () => ({
                        message:
                            "Please wait 18 seconds before requesting another code.",
                        retryAfterMs: 18_000
                    })
                };
            }
            return {
                ok: true,
                status: 202,
                json: async () => ({
                    success: true,
                    challengeToken: "c".repeat(43),
                    cooldownMs: 30_000,
                    message: "Verification code sent."
                })
            };
        }
    };

    const controller = initDeleteAccountFlow(createFakeDoc(elements), win);
    elements.deleteFeedbackInput.value = "Leaving";
    controller.handleFeedbackSubmit();
    controller.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));

    // Send code stays ready until manually clicked, then starts the 30s rest timer.
    assert.equal(sendCalls, 0);
    assert.equal(elements.deleteSendOtpButton.disabled, false);
    assert.equal(elements.deleteSendOtpButton.textContent, "Send code");

    await elements.deleteSendOtpButton.emit("click");
    assert.equal(sendCalls, 1);
    assert.equal(elements.deleteSendOtpButton.disabled, true);
    assert.equal(elements.deleteSendOtpButton.textContent, "Resend in 30s");

    // Additional clicks during the 30s rest do not call the backend.
    const blockedResult = await controller.sendDeleteOtp();
    assert.equal(sendCalls, 1);
    assert.equal(blockedResult.rateLimited, true);
    assert.equal(elements.deleteVerifyError.hidden, false);

    // Ticks down cleanly over the 30s interval and re-enables at 30s.
    currentTimeMs += 15_000;
    intervals[intervals.length - 1].fn();
    assert.equal(elements.deleteSendOtpButton.disabled, true);
    assert.equal(elements.deleteSendOtpButton.textContent, "Resend in 15s");

    currentTimeMs += 15_000;
    intervals[intervals.length - 1].fn();
    assert.equal(elements.deleteSendOtpButton.disabled, false);
    assert.equal(elements.deleteSendOtpButton.textContent, "Resend code");
    assert.equal(intervals[intervals.length - 1].cleared, true);

    // Reloading while server still has active cooldown restores the countdown.
    const reloadedElements = createStepElements();
    const reloadController = initDeleteAccountFlow(
        createFakeDoc(reloadedElements),
        {
            ...win,
            fetch: async url => {
                if (url.endsWith("/api/account/delete-challenge")) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({
                            authMethod: "otp",
                            email: "google@example.test",
                            otpCooldownMs: 30_000,
                            otpCooldownRemainingMs: 12_000
                        })
                    };
                }
                return win.fetch(url);
            }
        }
    );
    reloadedElements.deleteFeedbackInput.value = "Leaving";
    reloadController.handleFeedbackSubmit();
    reloadController.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(reloadedElements.deleteSendOtpButton.disabled, true);
    assert.equal(
        reloadedElements.deleteSendOtpButton.textContent,
        "Resend in 12s"
    );
    reloadController.stopOtpCooldownTimer();

    // Advance past the restored cooldown, then test backend 429 enforcement.
    currentTimeMs += 12_000;
    await controller.sendDeleteOtp();
    assert.equal(sendCalls, 2);
    assert.equal(elements.deleteSendOtpButton.disabled, true);
    assert.equal(elements.deleteSendOtpButton.textContent, "Resend in 18s");
    assert.equal(elements.deleteVerifyError.hidden, false);
    controller.stopOtpCooldownTimer();
});

test("delete-account blocks farewell/delete until OTP verification succeeds", async () => {
    const elements = createStepElements();
    let deleteCalled = false;

    const win = {
        backend_url: "https://api.example.test",
        location: { replace: () => {} },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ username: "googleuser" })
        },
        fetch: async url => {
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
                    ok: false,
                    status: 403,
                    json: async () => ({
                        message: "Invalid or expired code."
                    })
                };
            }
            deleteCalled = true;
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
    controller.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));

    await controller.sendDeleteOtp();
    elements.deleteOtpInput.value = "000000";
    await controller.confirmVerification();

    // Invalid OTP stays on verify step and never reveals farewell step.
    assert.equal(elements.deleteVerifyStep.hidden, false);
    assert.equal(elements.deleteFarewellStep.hidden, true);
    assert.equal(elements.deleteVerifyError.hidden, false);
    assert.equal(
        elements.deleteVerifyError.textContent,
        "Invalid or expired code."
    );

    // Calling performDeleteAccount without a confirmed token bounces back cleanly.
    const skipped = await controller.performDeleteAccount();
    assert.equal(skipped, null);
    assert.equal(deleteCalled, false);
    assert.equal(elements.deleteVerifyStep.hidden, false);
    assert.equal(elements.deleteFarewellStep.hidden, true);
    controller.stopOtpCooldownTimer();
});

test("delete-account lets password users switch between Password and Email code tabs", async () => {
    const elements = createStepElements();
    const sentBodies = [];

    const win = {
        backend_url: "https://api.example.test",
        location: { replace: () => {} },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ username: "tejas" })
        },
        fetch: async (url, init = {}) => {
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        authMethod: "otp",
                        availableMethods: ["otp", "password"],
                        email: "tejas@example.test"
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
                sentBodies.push(JSON.parse(init.body));
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        authMethod: "otp",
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
    elements.deleteFeedbackInput.value = "Switching to Email code";
    controller.handleFeedbackSubmit();
    controller.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));

    // Opens Email code by default with toggle visible; user can switch to Password.
    assert.equal(elements.deleteMethodToggle.hidden, false);
    assert.equal(elements.deleteOtpGroup.hidden, false);
    assert.equal(elements.deletePasswordGroup.hidden, true);
    assert.equal(
        elements.deleteModeOtpButton.classList.contains("is-active"),
        true
    );
    assert.equal(
        elements.deleteModePasswordButton.classList.contains("is-active"),
        false
    );

    // Clicking "Password" switches to Password tab cleanly.
    await elements.deleteModePasswordButton.emit("click");
    assert.equal(elements.deletePasswordGroup.hidden, false);
    assert.equal(elements.deleteOtpGroup.hidden, true);
    assert.equal(
        elements.deleteModePasswordButton.classList.contains("is-active"),
        true
    );
    assert.equal(
        elements.deleteModePasswordButton.getAttribute("aria-pressed"),
        "true"
    );

    // Can switch back to Email code, request OTP, and confirm deletion.
    await elements.deleteModeOtpButton.emit("click");
    await elements.deleteSendOtpButton.emit("click");
    elements.deleteOtpInput.value = "654321";
    await controller.confirmVerification();

    assert.deepEqual(sentBodies, [
        { otp: "654321", challengeToken: "c".repeat(43) }
    ]);
    assert.equal(elements.deleteVerifyStep.hidden, true);
    assert.equal(elements.deleteFarewellStep.hidden, false);
    controller.stopOtpCooldownTimer();
});

test("delete-account preserves unexpired OTP when user goes back and returns before expiry", async () => {
    let currentTimeMs = 1_700_000_000_000;
    const sessionStore = new Map();
    const sessionStorage = {
        getItem: key => (sessionStore.has(key) ? sessionStore.get(key) : null),
        setItem: (key, val) => sessionStore.set(key, String(val)),
        removeItem: key => sessionStore.delete(key)
    };
    let sendCalls = 0;
    let hasActiveOtp = false;
    let otpExpiresAt = null;
    const confirmedPayloads = [];

    const makeWin = () => ({
        backend_url: "https://api.example.test",
        location: { replace: () => {} },
        MUSTMAKE: {
            hasSignedInUser: () => true,
            readCachedUser: () => ({ id: "u-back", username: "googleuser" })
        },
        sessionStorage,
        now: () => currentTimeMs,
        setInterval: () => ({}),
        clearInterval: () => {},
        fetch: async (url, init = {}) => {
            if (url.endsWith("/api/account/delete-challenge")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        authMethod: "otp",
                        availableMethods: ["otp"],
                        email: "google@example.test",
                        otpCooldownMs: 30_000,
                        otpCooldownRemainingMs: 0,
                        hasActiveOtp,
                        ...(otpExpiresAt ? { otpExpiresAt } : {})
                    })
                };
            }
            if (url.endsWith("/api/account/delete-otp")) {
                sendCalls += 1;
                hasActiveOtp = true;
                otpExpiresAt = currentTimeMs + 5 * 60 * 1000;
                return {
                    ok: true,
                    status: 202,
                    json: async () => ({
                        success: true,
                        challengeToken: `challenge-${sendCalls}`,
                        cooldownMs: 30_000,
                        expiresInMs: 5 * 60 * 1000
                    })
                };
            }
            if (url.endsWith("/api/account/delete-confirmation")) {
                confirmedPayloads.push(JSON.parse(init.body));
                hasActiveOtp = false;
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        authMethod: "otp",
                        deletionToken: "d".repeat(43)
                    })
                };
            }
            return { ok: true, status: 200, json: async () => ({}) };
        }
    });

    // 1. First visit explicitly sends challenge-1.
    const firstElements = createStepElements();
    const firstController = initDeleteAccountFlow(
        createFakeDoc(firstElements),
        makeWin()
    );
    firstElements.deleteFeedbackInput.value = "Stepped back briefly";
    firstController.handleFeedbackSubmit();
    firstController.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    await firstElements.deleteSendOtpButton.emit("click");
    assert.equal(sendCalls, 1);
    firstController.stopOtpCooldownTimer();

    // 2. User presses Back and returns 60s later (past 30s cooldown, well before 5m expiry).
    currentTimeMs += 60_000;
    const secondElements = createStepElements();
    const secondController = initDeleteAccountFlow(
        createFakeDoc(secondElements),
        makeWin()
    );
    secondElements.deleteFeedbackInput.value = "Returned before OTP expired";
    secondController.handleFeedbackSubmit();
    secondController.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));

    // Must NOT overwrite existing OTP with a new send, and existing code still works!
    assert.equal(sendCalls, 1);
    assert.equal(secondElements.deleteSendOtpButton.disabled, false);
    assert.equal(secondElements.deleteSendOtpButton.textContent, "Resend code");

    secondElements.deleteOtpInput.value = "123456";
    await secondController.confirmVerification();
    assert.deepEqual(confirmedPayloads, [
        { otp: "123456", challengeToken: "challenge-1" }
    ]);
    assert.equal(secondElements.deleteFarewellStep.hidden, false);
    secondController.stopOtpCooldownTimer();

    // 3. Returning after 5m expiry clears the expired token so user can request a fresh OTP.
    hasActiveOtp = false;
    otpExpiresAt = null;
    sessionStore.set(
        "mustmake_delete_account_otp_challenge:u-back",
        JSON.stringify({
            token: "expired-challenge",
            expiresAt: currentTimeMs + 1000
        })
    );
    currentTimeMs += 6 * 60 * 1000;
    const thirdElements = createStepElements();
    const thirdController = initDeleteAccountFlow(
        createFakeDoc(thirdElements),
        makeWin()
    );
    thirdElements.deleteFeedbackInput.value = "Expired visit";
    thirdController.handleFeedbackSubmit();
    thirdController.goToVerifyStep();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(thirdElements.deleteSendOtpButton.textContent, "Send code");
    assert.equal(sendCalls, 1);
    await thirdElements.deleteSendOtpButton.emit("click");
    assert.equal(sendCalls, 2);
    thirdController.stopOtpCooldownTimer();
});
