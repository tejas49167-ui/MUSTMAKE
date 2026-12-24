import {
    getCameraMirrorPreference,
    setCameraMirrorPreference,
    getSmartCameraModePreference,
    setSmartCameraModePreference,
    getExerciseSoundPreference,
    setExerciseSoundPreference,
    getStrictAiPreference,
    setStrictAiPreference,
    getFrontViewPreference,
    setFrontViewPreference
} from "./camera-preference.js";

const LOCAL_SWITCH_BINDINGS = [
    {
        id: "cameraMirrorToggle",
        get: getCameraMirrorPreference,
        set: setCameraMirrorPreference,
        errorMessage: "Could not save camera preference."
    },
    {
        id: "smartCameraToggle",
        get: getSmartCameraModePreference,
        set: setSmartCameraModePreference,
        errorMessage: "Could not save smart camera preference."
    },
    {
        id: "exerciseSoundToggle",
        get: getExerciseSoundPreference,
        set: setExerciseSoundPreference,
        errorMessage: "Could not save exercise sound preference."
    },
    {
        id: "strictAiToggle",
        get: getStrictAiPreference,
        set: setStrictAiPreference,
        errorMessage: "Could not save Strict AI preference."
    },
    {
        id: "frontViewToggle",
        get: getFrontViewPreference,
        set: setFrontViewPreference,
        errorMessage: "Could not save Front View preference."
    }
];

function bindLocalSwitch(doc, win, { id, get, set, errorMessage }) {
    const input = doc.getElementById(id);
    if (!input) return;

    input.checked = get();
    input.addEventListener("change", () => {
        if (!set(input.checked)) {
            input.checked = get();
            win.showToast?.(errorMessage, { type: "error" });
        }
    });
}

async function requestJson(win, path, options = {}) {
    const fetchFn =
        typeof win.fetch === "function" ? win.fetch.bind(win) : fetch;
    const response = await fetchFn(`${win.backend_url}${path}`, options);
    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
        const error = new Error(data.message || "Authentication required.");
        error.status = 401;
        throw error;
    }

    if (!response.ok) {
        const error = new Error(data.message || "Request failed.");
        error.status = response.status;
        throw error;
    }

    return data;
}

function createExpandableSection({
    trigger,
    panel,
    loadingStatus,
    errorState,
    errorText,
    content
}) {
    function setExpanded(open) {
        if (panel) panel.hidden = !open;
        trigger?.setAttribute?.("aria-expanded", String(open));
    }

    return {
        isOpen: () => Boolean(panel && !panel.hidden),
        setExpanded,
        showLoading() {
            if (content) content.hidden = true;
            if (errorState) errorState.hidden = true;
            if (loadingStatus) loadingStatus.hidden = false;
        },
        showContent() {
            if (loadingStatus) loadingStatus.hidden = true;
            if (errorState) errorState.hidden = true;
            if (content) content.hidden = false;
        },
        showError(message) {
            if (content) content.hidden = true;
            if (loadingStatus) loadingStatus.hidden = true;
            if (errorText) errorText.textContent = message;
            if (errorState) errorState.hidden = false;
        }
    };
}

function setupInlineReminder(doc, win, onUnauthorized) {
    const trigger = doc.getElementById("reminderExpandButton");
    if (!trigger) return null;

    const panel = doc.getElementById("reminderInlinePanel");
    const loadingStatus = doc.getElementById("reminderLoadingStatus");
    const errorState = doc.getElementById("reminderLoadError");
    const errorText = doc.getElementById("reminderLoadErrorText");
    const retryButton = doc.getElementById("retryReminderLoad");
    const content = doc.getElementById("reminderControlWrap");
    const actionButton = doc.getElementById("dailyReminderActionButton");
    const statusText = doc.getElementById("reminderStatusText");

    const section = createExpandableSection({
        trigger,
        panel,
        loadingStatus,
        errorState,
        errorText,
        content
    });

    let emailPreferences = null;
    let saving = false;
    let pendingLoad = null;

    function isReminderEnabled() {
        return Boolean(
            emailPreferences &&
            emailPreferences.enabled === true &&
            emailPreferences.dailyExerciseReminder === true
        );
    }

    function syncReminderUI() {
        const loading = !emailPreferences;
        const locked = loading || saving;

        if (emailPreferences) {
            const reminderEnabled = isReminderEnabled();
            if (statusText) {
                statusText.textContent = reminderEnabled
                    ? "Current status: Remind me"
                    : "Current status: Don't remind me";
            }
            if (actionButton) {
                actionButton.textContent = saving
                    ? "Saving…"
                    : reminderEnabled
                      ? "Don't remind me"
                      : "Remind me";
            }
        }

        if (actionButton) actionButton.disabled = locked;
    }

    function load() {
        if (pendingLoad) return pendingLoad;

        section.showLoading();
        if (actionButton) {
            actionButton.disabled = true;
            actionButton.textContent = "";
        }

        pendingLoad = (async () => {
            try {
                const data = await requestJson(
                    win,
                    "/api/settings/email-notifications"
                );
                emailPreferences = data.preferences;
                syncReminderUI();
                section.showContent();
            } catch (error) {
                if (error.status === 401) {
                    await onUnauthorized();
                    return;
                }
                emailPreferences = null;
                const message =
                    error.message || "Could not load reminder setting.";
                section.showError(message);
                if (section.isOpen()) {
                    win.showToast?.(message, { type: "error" });
                }
            } finally {
                pendingLoad = null;
            }
        })();

        return pendingLoad;
    }

    async function savePreference(shouldRemind) {
        if (!emailPreferences || saving) return;

        const updatedPreferences = {
            enabled: shouldRemind,
            dailyExerciseReminder: shouldRemind
        };
        saving = true;
        syncReminderUI();

        try {
            const data = await requestJson(
                win,
                "/api/settings/email-notifications",
                {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(updatedPreferences)
                }
            );
            emailPreferences = data.preferences;
        } catch (error) {
            if (error.status === 401) {
                await onUnauthorized();
                return;
            }
            win.showToast?.(error.message || "Could not save preferences.", {
                type: "error"
            });
        } finally {
            saving = false;
            syncReminderUI();
        }
    }

    trigger.addEventListener("click", () => {
        const nextOpen = !section.isOpen();
        section.setExpanded(nextOpen);
        if (nextOpen && !emailPreferences) {
            return pendingLoad || load();
        }
        return undefined;
    });

    actionButton?.addEventListener("click", () =>
        savePreference(!isReminderEnabled())
    );

    retryButton?.addEventListener("click", () => load());

    void load();

    return {
        load,
        getReady: () => pendingLoad
    };
}

function setupInlinePrivacy(doc, win, onUnauthorized) {
    const trigger = doc.getElementById("privacyExpandButton");
    if (!trigger) return null;

    const panel = doc.getElementById("privacyInlinePanel");
    const loadingStatus = doc.getElementById("privacyLoadingStatus");
    const errorState = doc.getElementById("privacyLoadError");
    const errorText = doc.getElementById("privacyLoadErrorText");
    const retryButton = doc.getElementById("retryPrivacyLoad");
    const content = doc.getElementById("privacyControlWrap");
    const privacyToggle = doc.getElementById("privacyToggle");
    const statusText = doc.getElementById("privacyStatusText");
    const confirmOverlay = doc.getElementById("privacyConfirmOverlay");
    const confirmMessage = doc.getElementById("privacyConfirmMessage");
    const confirmButton = doc.getElementById("privacyConfirmButton");

    const section = createExpandableSection({
        trigger,
        panel,
        loadingStatus,
        errorState,
        errorText,
        content
    });

    let isPrivate = null;
    let pendingPrivacyValue = null;
    let saving = false;
    let pendingLoad = null;

    function syncPrivacyUI() {
        if (typeof isPrivate !== "boolean") return;
        if (privacyToggle) {
            privacyToggle.checked = isPrivate;
            privacyToggle.disabled = saving;
        }
        if (statusText) {
            statusText.textContent = isPrivate
                ? "Current status: Private"
                : "Current status: Public";
        }
    }

    function closeConfirmation() {
        if (saving) return;
        pendingPrivacyValue = null;
        if (confirmOverlay) confirmOverlay.hidden = true;
        if (privacyToggle && typeof isPrivate === "boolean") {
            privacyToggle.checked = isPrivate;
            privacyToggle.focus?.();
        }
    }

    function load() {
        if (pendingLoad) return pendingLoad;

        section.showLoading();
        if (privacyToggle) privacyToggle.disabled = true;

        pendingLoad = (async () => {
            try {
                const data = await requestJson(win, "/api/profile");
                isPrivate = data.user?.isPrivate === true;
                syncPrivacyUI();
                section.showContent();
            } catch (error) {
                if (error.status === 401) {
                    await onUnauthorized();
                    return;
                }
                isPrivate = null;
                const message =
                    error.message || "Could not load privacy setting.";
                section.showError(message);
                if (section.isOpen()) {
                    win.showToast?.(message, { type: "error" });
                }
            } finally {
                pendingLoad = null;
            }
        })();

        return pendingLoad;
    }

    trigger.addEventListener("click", () => {
        const nextOpen = !section.isOpen();
        section.setExpanded(nextOpen);
        if (nextOpen && typeof isPrivate !== "boolean") {
            return pendingLoad || load();
        }
        return undefined;
    });

    privacyToggle?.addEventListener("change", () => {
        if (typeof isPrivate !== "boolean" || saving) return;
        pendingPrivacyValue = privacyToggle.checked;
        privacyToggle.checked = isPrivate;
        if (confirmMessage) {
            confirmMessage.textContent = pendingPrivacyValue
                ? "Other members will no longer be able to find your profile, view your workouts, or see your competition activity. Make your account private?"
                : "Other authenticated members will be able to find your profile and view your workouts and competition activity. Make your account public?";
        }
        if (confirmOverlay) confirmOverlay.hidden = false;
        confirmButton?.focus?.();
    });

    confirmOverlay?.addEventListener("click", event => {
        if (event.target === confirmOverlay) closeConfirmation();
    });

    doc.addEventListener("keydown", event => {
        if (
            event.key === "Escape" &&
            confirmOverlay &&
            !confirmOverlay.hidden
        ) {
            closeConfirmation();
        }
    });

    confirmButton?.addEventListener("click", async () => {
        if (pendingPrivacyValue === null || saving) return;
        const nextValue = pendingPrivacyValue;
        const defaultConfirmLabel = confirmButton.textContent || "Confirm";
        saving = true;
        confirmButton.disabled = true;
        confirmButton.textContent = "Saving…";
        if (privacyToggle) privacyToggle.disabled = true;

        try {
            await requestJson(win, "/api/settings/privacy", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ isPrivate: nextValue })
            });
            isPrivate = nextValue;
            pendingPrivacyValue = null;
            if (confirmOverlay) confirmOverlay.hidden = true;
            syncPrivacyUI();
            privacyToggle?.focus?.();
        } catch (error) {
            if (error.status === 401) {
                await onUnauthorized();
                return;
            }
            saving = false;
            closeConfirmation();
            win.showToast?.(
                error.message || "Could not update account privacy.",
                { type: "error" }
            );
        } finally {
            saving = false;
            confirmButton.disabled = false;
            confirmButton.textContent = defaultConfirmLabel;
            if (privacyToggle && typeof isPrivate === "boolean") {
                privacyToggle.disabled = false;
            }
        }
    });

    retryButton?.addEventListener("click", () => load());

    void load();

    return {
        load,
        getReady: () => pendingLoad
    };
}

function syncSettingsAuthVisibility(doc, win) {
    const notificationsPrivacyGroup = doc.getElementById(
        "notificationsPrivacyGroup"
    );
    const dangerZone = doc.getElementById("dangerZone");
    const signedIn = Boolean(win.MUSTMAKE?.hasSignedInUser?.());

    if (!signedIn && win.MUSTMAKE?.isAccountDeleted?.()) {
        if (doc.documentElement) doc.documentElement.hidden = true;
        win.location?.replace?.("/");
        return false;
    }

    if (notificationsPrivacyGroup) notificationsPrivacyGroup.hidden = !signedIn;
    if (dangerZone) dangerZone.hidden = !signedIn;

    if (!signedIn) {
        const confirmOverlay = doc.getElementById("privacyConfirmOverlay");
        if (confirmOverlay) confirmOverlay.hidden = true;
        for (const [panelId, buttonId] of [
            ["reminderInlinePanel", "reminderExpandButton"],
            ["privacyInlinePanel", "privacyExpandButton"]
        ]) {
            const panel = doc.getElementById(panelId);
            const button = doc.getElementById(buttonId);
            if (panel) panel.hidden = true;
            button?.setAttribute?.("aria-expanded", "false");
        }
    }

    return signedIn;
}

export function initSettingsPage(doc = document, win = window) {
    const signedIn = syncSettingsAuthVisibility(doc, win);

    win.addEventListener?.("pageshow", () => {
        syncSettingsAuthVisibility(doc, win);
    });

    for (const binding of LOCAL_SWITCH_BINDINGS) {
        bindLocalSwitch(doc, win, binding);
    }

    if (!signedIn) {
        return { reminder: null, privacy: null };
    }

    let unauthorizedLogoutPromise = null;
    function handleUnauthorized() {
        if (!unauthorizedLogoutPromise) {
            unauthorizedLogoutPromise = Promise.resolve(
                win.MUSTMAKE?.logout?.()
            );
        }
        return unauthorizedLogoutPromise;
    }

    return {
        reminder: setupInlineReminder(doc, win, handleUnauthorized),
        privacy: setupInlinePrivacy(doc, win, handleUnauthorized)
    };
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
    initSettingsPage(document, window);
}
