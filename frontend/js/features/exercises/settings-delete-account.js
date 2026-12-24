export function formatFarewellMessage(username) {
    const cleanName = typeof username === "string" ? username.trim() : "";
    return cleanName ? `Bye ${cleanName},` : "Bye,";
}

function markAccountDeleted(win) {
    if (typeof win.MUSTMAKE?.markAccountDeleted === "function") {
        win.MUSTMAKE.markAccountDeleted();
        return;
    }
    try {
        win.sessionStorage?.setItem?.("mustmake_account_deleted", "true");
    } catch {
        // Ignore storage access failures.
    }
}

function finalizeDeletedExit(win, toast, showSuccessToast) {
    win.clearPrivateCaches?.();
    win.localStorage?.removeItem?.("user");
    markAccountDeleted(win);
    toast?.dismiss?.();
    if (showSuccessToast) {
        win.queueToast?.("Account deleted successfully.", "success");
    }
    win.location.replace("/");
}

function enforceSignedIn(doc, win) {
    if (win.MUSTMAKE?.hasSignedInUser?.()) return true;
    const isDeleted = Boolean(win.MUSTMAKE?.isAccountDeleted?.());
    if (doc.documentElement) {
        doc.documentElement.hidden = true;
    }
    win.location.replace(isDeleted ? "/" : "/login");
    return false;
}

export function initDeleteAccountFlow(doc = document, win = window) {
    const container = doc.querySelector("[data-delete-account-flow]");
    if (!container) return null;

    if (!enforceSignedIn(doc, win)) {
        return null;
    }

    const feedbackStep = doc.getElementById("deleteFeedbackStep");
    const feedbackForm = doc.getElementById("deleteFeedbackForm");
    const feedbackInput = doc.getElementById("deleteFeedbackInput");
    const feedbackError = doc.getElementById("deleteFeedbackError");
    const sorryStep = doc.getElementById("deleteSorryStep");
    const sorryContinueButton = doc.getElementById("deleteSorryContinue");
    const farewellStep = doc.getElementById("deleteFarewellStep");
    const farewellMessage = doc.getElementById("deleteFarewellMessage");
    const deleteAccountError = doc.getElementById("deleteAccountError");
    const stayMustmakeButton = doc.getElementById("stayMustmakeButton");
    const leaveMustmakeButton = doc.getElementById("leaveMustmakeButton");
    const defaultLeaveLabel =
        leaveMustmakeButton?.textContent?.trim() || "Leave MUSTMAKE";

    let deleting = false;

    function showStep(activeStep) {
        if (feedbackStep) feedbackStep.hidden = activeStep !== feedbackStep;
        if (sorryStep) sorryStep.hidden = activeStep !== sorryStep;
        if (farewellStep) farewellStep.hidden = activeStep !== farewellStep;
    }

    function clearFeedbackError() {
        if (feedbackError) {
            feedbackError.textContent = "";
            feedbackError.hidden = true;
        }
    }

    function handleFeedbackSubmit(event) {
        event?.preventDefault?.();
        const comment = (feedbackInput?.value || "").trim();
        if (!comment) {
            if (feedbackError) {
                feedbackError.textContent =
                    "Please share why you are leaving before continuing.";
                feedbackError.hidden = false;
            }
            feedbackInput?.focus?.();
            return false;
        }

        clearFeedbackError();
        showStep(sorryStep);
        sorryContinueButton?.focus?.();
        return true;
    }

    function goToFarewellStep() {
        const user = win.MUSTMAKE?.readCachedUser?.();
        const displayUsername = user?.username || user?.name || "";
        if (farewellMessage) {
            farewellMessage.textContent =
                formatFarewellMessage(displayUsername);
        }
        if (deleteAccountError) {
            deleteAccountError.textContent = "";
            deleteAccountError.hidden = true;
        }
        showStep(farewellStep);
        (stayMustmakeButton || leaveMustmakeButton)?.focus?.();
    }

    async function performDeleteAccount() {
        if (deleting) return null;
        deleting = true;

        if (leaveMustmakeButton) {
            leaveMustmakeButton.disabled = true;
            leaveMustmakeButton.textContent = "Leaving…";
        }
        if (deleteAccountError) {
            deleteAccountError.textContent = "";
            deleteAccountError.hidden = true;
        }

        const deleteToast = win.showToast?.("Deleting account…", {
            type: "loading"
        });

        try {
            const fetchFn =
                typeof win.fetch === "function" ? win.fetch.bind(win) : fetch;
            const response = await fetchFn(`${win.backend_url}/api/account`, {
                method: "DELETE"
            });
            const data = await response.json().catch(() => ({}));

            if (response.status === 401) {
                finalizeDeletedExit(win, deleteToast, false);
                return { status: 401 };
            }

            if (!response.ok) {
                throw new Error(
                    data.message || "Could not delete your account."
                );
            }

            finalizeDeletedExit(win, deleteToast, true);
            return { status: response.status, success: true };
        } catch (error) {
            deleting = false;
            const message =
                error instanceof TypeError
                    ? "Could not reach the server. Please try again."
                    : error.message || "Could not delete your account.";
            if (deleteAccountError) {
                deleteAccountError.textContent = message;
                deleteAccountError.hidden = false;
            }
            deleteToast?.update?.(message, { type: "error" });
            if (leaveMustmakeButton) {
                leaveMustmakeButton.disabled = false;
                leaveMustmakeButton.textContent = defaultLeaveLabel;
            }
            return { error: message };
        }
    }

    function autoResizeFeedbackInput() {
        if (!feedbackInput?.style || feedbackInput.scrollHeight == null) return;
        feedbackInput.style.height = "auto";
        feedbackInput.style.height = `${Math.min(feedbackInput.scrollHeight, 160)}px`;
    }

    feedbackInput?.addEventListener("input", () => {
        clearFeedbackError();
        autoResizeFeedbackInput();
    });
    feedbackInput?.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            handleFeedbackSubmit(event);
        }
    });
    feedbackForm?.addEventListener("submit", handleFeedbackSubmit);
    sorryContinueButton?.addEventListener("click", goToFarewellStep);
    leaveMustmakeButton?.addEventListener("click", () =>
        performDeleteAccount()
    );
    win.addEventListener?.("pageshow", () => {
        enforceSignedIn(doc, win);
    });

    return {
        handleFeedbackSubmit,
        goToFarewellStep,
        performDeleteAccount
    };
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
    initDeleteAccountFlow(document, window);
}
