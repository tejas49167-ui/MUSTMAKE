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
    const deletePasswordGroup = doc.getElementById("deletePasswordGroup");
    const deletePasswordInput = doc.getElementById("deletePasswordInput");
    const deleteOtpGroup = doc.getElementById("deleteOtpGroup");
    const deleteOtpStatus = doc.getElementById("deleteOtpStatus");
    const deleteOtpInput = doc.getElementById("deleteOtpInput");
    const deleteSendOtpButton = doc.getElementById("deleteSendOtpButton");
    const defaultLeaveLabel =
        leaveMustmakeButton?.textContent?.trim() || "Leave MUSTMAKE";

    let deleting = false;
    let sendingOtp = false;
    let authMethod = null;
    let otpChallengeToken = "";

    function showError(message) {
        if (deleteAccountError) {
            deleteAccountError.textContent = message;
            deleteAccountError.hidden = !message;
        }
    }

    function applyAuthMethod(method, email) {
        authMethod = method === "otp" ? "otp" : "password";
        if (deletePasswordGroup) {
            deletePasswordGroup.hidden = authMethod !== "password";
        }
        if (deleteOtpGroup) {
            deleteOtpGroup.hidden = authMethod !== "otp";
        }
        if (authMethod === "otp" && deleteOtpStatus && email) {
            deleteOtpStatus.textContent = `Send a 6-digit verification code to ${email}.`;
        }
    }

    async function loadDeleteChallenge() {
        const fetchFn =
            typeof win.fetch === "function" ? win.fetch.bind(win) : fetch;
        try {
            const response = await fetchFn(
                `${win.backend_url}/api/account/delete-challenge`
            );
            if (response.status === 401) {
                finalizeDeletedExit(win, null, false);
                return null;
            }
            const data = await response.json().catch(() => ({}));
            if (response.ok && data.authMethod) {
                applyAuthMethod(data.authMethod, data.email);
                return data;
            }
        } catch {
            // Keep default verification method hidden until user retries or confirms.
        }
        return null;
    }

    async function sendDeleteOtp() {
        if (sendingOtp) return null;
        sendingOtp = true;
        showError("");
        if (deleteSendOtpButton) {
            deleteSendOtpButton.disabled = true;
            deleteSendOtpButton.textContent = "Sending…";
        }

        try {
            const fetchFn =
                typeof win.fetch === "function" ? win.fetch.bind(win) : fetch;
            const response = await fetchFn(
                `${win.backend_url}/api/account/delete-otp`,
                { method: "POST" }
            );
            if (response.status === 401) {
                finalizeDeletedExit(win, null, false);
                return { status: 401 };
            }
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(
                    data.message || "Could not send verification code."
                );
            }
            if (data.challengeToken) {
                otpChallengeToken = data.challengeToken;
            }
            if (deleteOtpStatus) {
                deleteOtpStatus.textContent =
                    data.message || "Verification code sent to your email.";
            }
            return data;
        } catch (error) {
            showError(error.message || "Could not send verification code.");
            return { error: error.message };
        } finally {
            sendingOtp = false;
            if (deleteSendOtpButton) {
                deleteSendOtpButton.disabled = false;
                deleteSendOtpButton.textContent = "Resend code";
            }
        }
    }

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
        showError("");
        showStep(farewellStep);
        void loadDeleteChallenge();
        (stayMustmakeButton || leaveMustmakeButton)?.focus?.();
    }

    async function performDeleteAccount() {
        if (deleting) return null;

        if (!authMethod) {
            await loadDeleteChallenge();
        }

        const confirmPayload = {};
        if (authMethod === "otp") {
            const otp = (deleteOtpInput?.value || "").trim();
            if (!/^\d{6}$/.test(otp) || !otpChallengeToken) {
                showError(
                    "Please request and enter the 6-digit verification code sent to your email."
                );
                deleteOtpInput?.focus?.();
                return null;
            }
            confirmPayload.otp = otp;
            confirmPayload.challengeToken = otpChallengeToken;
        } else {
            const password = deletePasswordInput?.value || "";
            if (!password) {
                showError("Please enter your password to confirm deletion.");
                deletePasswordInput?.focus?.();
                return null;
            }
            confirmPayload.password = password;
        }

        deleting = true;

        if (leaveMustmakeButton) {
            leaveMustmakeButton.disabled = true;
            leaveMustmakeButton.textContent = "Leaving…";
        }
        showError("");

        const deleteToast = win.showToast?.("Deleting account…", {
            type: "loading"
        });

        try {
            const fetchFn =
                typeof win.fetch === "function" ? win.fetch.bind(win) : fetch;
            const confirmResponse = await fetchFn(
                `${win.backend_url}/api/account/delete-confirmation`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(confirmPayload)
                }
            );
            const confirmData = await confirmResponse.json().catch(() => ({}));

            if (confirmResponse.status === 401) {
                finalizeDeletedExit(win, deleteToast, false);
                return { status: 401 };
            }

            if (!confirmResponse.ok || !confirmData.deletionToken) {
                throw new Error(
                    confirmData.message || "Could not confirm account deletion."
                );
            }

            const response = await fetchFn(`${win.backend_url}/api/account`, {
                method: "DELETE",
                headers: {
                    "Content-Type": "application/json",
                    "X-Deletion-Token": confirmData.deletionToken
                },
                body: JSON.stringify({
                    deletionToken: confirmData.deletionToken
                })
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
            showError(message);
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
    deleteSendOtpButton?.addEventListener("click", () => sendDeleteOtp());
    leaveMustmakeButton?.addEventListener("click", () =>
        performDeleteAccount()
    );
    win.addEventListener?.("pageshow", () => {
        enforceSignedIn(doc, win);
    });

    return {
        handleFeedbackSubmit,
        goToFarewellStep,
        sendDeleteOtp,
        performDeleteAccount
    };
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
    initDeleteAccountFlow(document, window);
}
