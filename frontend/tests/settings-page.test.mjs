import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initSettingsPage } from "../js/features/exercises/settings.js";

function createFakeElement(attrs = {}) {
    const listeners = new Map();
    const attributes = new Map();
    return {
        hidden: Boolean(attrs.hidden),
        disabled: Boolean(attrs.disabled),
        checked: Boolean(attrs.checked),
        value: attrs.value || "",
        textContent: attrs.textContent || "",
        listeners,
        attributes,
        focused: false,
        setAttribute(name, val) {
            attributes.set(name, String(val));
        },
        getAttribute(name) {
            return attributes.get(name) ?? null;
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        async emit(type, event = {}) {
            event.target ??= this;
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
    const docListeners = new Map();
    return {
        getElementById: id => elementsById[id] || null,
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        async emit(type, event = {}) {
            for (const fn of docListeners.get(type) || []) {
                await fn(event);
            }
        }
    };
}

function createSettingsElements() {
    return {
        cameraMirrorToggle: createFakeElement({ checked: true }),
        smartCameraToggle: createFakeElement({ checked: false }),
        frontViewToggle: createFakeElement({ checked: false }),
        strictAiToggle: createFakeElement({ checked: true }),
        exerciseSoundToggle: createFakeElement({ checked: true }),
        notificationsPrivacyGroup: createFakeElement({ hidden: true }),
        dangerZone: createFakeElement({ hidden: true }),
        reminderExpandButton: createFakeElement(),
        reminderInlinePanel: createFakeElement({ hidden: true }),
        reminderLoadingStatus: createFakeElement({ hidden: false, textContent: "Wait" }),
        reminderLoadError: createFakeElement({ hidden: true }),
        reminderLoadErrorText: createFakeElement(),
        retryReminderLoad: createFakeElement(),
        reminderControlWrap: createFakeElement({ hidden: true }),
        dailyReminderActionButton: createFakeElement({ disabled: true }),
        reminderStatusText: createFakeElement(),
        privacyExpandButton: createFakeElement(),
        privacyInlinePanel: createFakeElement({ hidden: true }),
        privacyLoadingStatus: createFakeElement({ hidden: false, textContent: "Wait" }),
        privacyLoadError: createFakeElement({ hidden: true }),
        privacyLoadErrorText: createFakeElement(),
        retryPrivacyLoad: createFakeElement(),
        privacyControlWrap: createFakeElement({ hidden: true }),
        privacyToggle: createFakeElement({ disabled: true, checked: false }),
        privacyStatusText: createFakeElement(),
        privacyConfirmOverlay: createFakeElement({ hidden: true }),
        privacyConfirmMessage: createFakeElement(),
        privacyConfirmButton: createFakeElement()
    };
}

test("settings page groups items with plain monochrome left icons and keeps only Delete account as a separate page", async () => {
    const [settingsHtml, profileHtml, userProfileHtml] = await Promise.all([
        readFile(new URL("../pages/settings.html", import.meta.url), "utf8"),
        readFile(new URL("../pages/profile.html", import.meta.url), "utf8"),
        readFile(new URL("../pages/user-profile.html", import.meta.url), "utf8")
    ]);

    assert.match(settingsHtml, /class="settings-group-title">Camera</);
    assert.match(settingsHtml, /class="settings-group-title">AI &amp; Audio</);
    assert.match(settingsHtml, /class="settings-group-title">Notifications &amp; Privacy</);
    assert.match(settingsHtml, /class="settings-group-title">Account</);

    const iconMatches = settingsHtml.match(/class="settings-row-icon/g) || [];
    assert.equal(iconMatches.length, 8);

    assert.doesNotMatch(settingsHtml, /reminderExpandCue|privacyExpandCue|settings-more-button|>more/);
    assert.doesNotMatch(settingsHtml, /href="\/settings\/reminder"/);
    assert.doesNotMatch(settingsHtml, /href="\/settings\/privacy"/);
    assert.match(settingsHtml, /href="\/settings\/delete-account"/);
    assert.doesNotMatch(settingsHtml, /<select[^>]*id="dailyReminderPreference"/);
    assert.match(settingsHtml, /<button[^>]*id="dailyReminderActionButton"/);
    assert.match(settingsHtml, /id="reminderLoadingStatus"[^>]*>Wait<\/p>/);
    assert.match(settingsHtml, /id="privacyLoadingStatus"[^>]*>Wait<\/p>/);
    assert.match(settingsHtml, /id="reminderInlinePanel"/);
    assert.match(settingsHtml, /id="privacyInlinePanel"/);
    assert.match(settingsHtml, /class="popup-cancel-hint"[^>]*>Cancel<\/p>/);
    assert.equal((profileHtml.match(/class="popup-cancel-hint"[^>]*>Cancel<\/p>/g) || []).length, 3);
    assert.match(userProfileHtml, /class="popup-cancel-hint"[^>]*>Cancel<\/p>/);
});

test("settings page keeps account sections hidden and does not fetch when signed out", () => {
    const elements = createSettingsElements();
    const fetchCalls = [];
    const win = {
        MUSTMAKE: { hasSignedInUser: () => false },
        fetch: async url => {
            fetchCalls.push(url);
            return { ok: true, status: 200, json: async () => ({}) };
        }
    };

    const result = initSettingsPage(createFakeDoc(elements), win);
    assert.equal(elements.notificationsPrivacyGroup.hidden, true);
    assert.equal(elements.dangerZone.hidden, true);
    assert.equal(result.reminder, null);
    assert.equal(result.privacy, null);
    assert.equal(fetchCalls.length, 0);
});

test("inline reminder loads in background on visit, shows Wait if still loading on click, and updates button", async () => {
    const elements = createSettingsElements();
    const fetchCalls = [];
    const toasts = [];
    let resolveReminderGet;

    const win = {
        backend_url: "https://api.example.test",
        MUSTMAKE: { hasSignedInUser: () => true },
        showToast: (message, opts) => toasts.push({ message, ...opts }),
        fetch: async (url, init = {}) => {
            fetchCalls.push({ url, method: init.method || "GET", body: init.body });
            if (url.endsWith("/api/profile")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ user: { isPrivate: false } })
                };
            }
            if ((init.method || "GET") === "GET") {
                return await new Promise(resolve => {
                    resolveReminderGet = resolve;
                });
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    preferences: { enabled: false, dailyExerciseReminder: false }
                })
            };
        }
    };

    initSettingsPage(createFakeDoc(elements), win);

    assert.equal(elements.notificationsPrivacyGroup.hidden, false);
    assert.equal(elements.dangerZone.hidden, false);
    assert.equal(elements.reminderInlinePanel.hidden, true);
    assert.equal(fetchCalls.length, 2);
    assert.equal(fetchCalls[0].url, "https://api.example.test/api/settings/email-notifications");
    assert.equal(fetchCalls[1].url, "https://api.example.test/api/profile");

    // Expanding while background prefetch is still pending reveals "Wait" without refetching.
    const expandPromise = elements.reminderExpandButton.emit("click");
    assert.equal(elements.reminderInlinePanel.hidden, false);
    assert.equal(elements.reminderExpandButton.getAttribute("aria-expanded"), "true");
    assert.equal(elements.reminderLoadingStatus.hidden, false);
    assert.equal(elements.reminderLoadingStatus.textContent, "Wait");
    assert.equal(elements.reminderControlWrap.hidden, true);
    assert.equal(elements.dailyReminderActionButton.disabled, true);
    assert.equal(fetchCalls.length, 2);

    resolveReminderGet({
        ok: true,
        status: 200,
        json: async () => ({
            preferences: { enabled: true, dailyExerciseReminder: true }
        })
    });
    await expandPromise;

    assert.equal(elements.reminderLoadingStatus.hidden, true);
    assert.equal(elements.reminderControlWrap.hidden, false);
    assert.equal(elements.dailyReminderActionButton.disabled, false);
    assert.equal(elements.dailyReminderActionButton.textContent, "Don't remind me");
    assert.equal(elements.reminderStatusText.textContent, "Current status: Remind me");

    // Collapsing and re-expanding opens immediately with cached state.
    await elements.reminderExpandButton.emit("click");
    assert.equal(elements.reminderInlinePanel.hidden, true);
    assert.equal(elements.reminderExpandButton.getAttribute("aria-expanded"), "false");
    await elements.reminderExpandButton.emit("click");
    assert.equal(elements.reminderInlinePanel.hidden, false);
    assert.equal(elements.reminderLoadingStatus.hidden, true);
    assert.equal(fetchCalls.length, 2);

    // Clicking opposite-action button updates preference and flips button text.
    await elements.dailyReminderActionButton.emit("click");
    assert.equal(fetchCalls[2].method, "PUT");
    assert.deepEqual(JSON.parse(fetchCalls[2].body), {
        enabled: false,
        dailyExerciseReminder: false
    });
    assert.equal(elements.dailyReminderActionButton.disabled, false);
    assert.equal(elements.dailyReminderActionButton.textContent, "Remind me");
    assert.equal(elements.reminderStatusText.textContent, "Current status: Don't remind me");
    assert.deepEqual(toasts, []);
});

test("inline privacy preloads silently on error without toast, retries when opened, and confirms toggle", async () => {
    const elements = createSettingsElements();
    let shouldFail = true;
    const toasts = [];
    const errorToasts = [];

    const win = {
        backend_url: "https://api.example.test",
        MUSTMAKE: { hasSignedInUser: () => true },
        showToast: (message, opts = {}) => {
            toasts.push({ message, ...opts });
            if (opts.type === "error") errorToasts.push(message);
            return { update() {}, dismiss() {} };
        },
        fetch: async (url, init = {}) => {
            if (url.endsWith("/api/settings/email-notifications")) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ preferences: { enabled: true, dailyExerciseReminder: true } })
                };
            }
            if ((init.method || "GET") === "GET") {
                if (shouldFail) {
                    return {
                        ok: false,
                        status: 500,
                        json: async () => ({ message: "Server unavailable." })
                    };
                }
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ user: { isPrivate: true } })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true, isPrivate: false })
            };
        }
    };

    const page = initSettingsPage(createFakeDoc(elements), win);
    await page.privacy.getReady();
    assert.equal(elements.privacyInlinePanel.hidden, true);
    assert.deepEqual(errorToasts, []);

    await elements.privacyExpandButton.emit("click");
    assert.equal(elements.privacyInlinePanel.hidden, false);
    assert.equal(elements.privacyControlWrap.hidden, true);
    assert.equal(elements.privacyLoadError.hidden, false);
    assert.equal(elements.privacyLoadErrorText.textContent, "Server unavailable.");
    assert.deepEqual(errorToasts, ["Server unavailable."]);

    shouldFail = false;
    await elements.retryPrivacyLoad.emit("click");

    assert.equal(elements.privacyLoadError.hidden, true);
    assert.equal(elements.privacyControlWrap.hidden, false);
    assert.equal(elements.privacyToggle.disabled, false);
    assert.equal(elements.privacyToggle.checked, true);
    assert.equal(elements.privacyStatusText.textContent, "Current status: Private");

    elements.privacyToggle.checked = false;
    await elements.privacyToggle.emit("change");
    assert.equal(elements.privacyConfirmOverlay.hidden, false);
    assert.equal(elements.privacyToggle.checked, true);

    toasts.length = 0;
    await elements.privacyConfirmButton.emit("click");
    assert.equal(elements.privacyConfirmOverlay.hidden, true);
    assert.equal(elements.privacyToggle.checked, false);
    assert.equal(elements.privacyStatusText.textContent, "Current status: Public");
    assert.deepEqual(toasts, []);
});
