const DELETE_OTP_COOLDOWN_MS = 30 * 1000;
const DELETE_OTP_EXPIRY_MS = 5 * 60 * 1000;
const DELETE_OTP_COOLDOWN_STORAGE_PREFIX = "mustmake_delete_account_otp_until";
const DELETE_OTP_CHALLENGE_STORAGE_PREFIX =
    "mustmake_delete_account_otp_challenge";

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
    const verifyStep = doc.getElementById("deleteVerifyStep");
    const verifyForm = doc.getElementById("deleteVerifyForm");
    const verifyError = doc.getElementById("deleteVerifyError");
    const verifyButton = doc.getElementById("deleteVerifyContinue");
    const farewellStep = doc.getElementById("deleteFarewellStep");
    const farewellMessage = doc.getElementById("deleteFarewellMessage");
    const deleteAccountError = doc.getElementById("deleteAccountError");
    const stayMustmakeButton = doc.getElementById("stayMustmakeButton");
    const leaveMustmakeButton = doc.getElementById("leaveMustmakeButton");
    const deletePasswordGroup = doc.getElementById("deletePasswordGroup");
    const deletePasswordFieldWrap = doc.getElementById(
        "deletePasswordFieldWrap"
    );
    const deleteGooglePasswordNotice = doc.getElementById(
        "deleteGooglePasswordNotice"
    );
    const deletePasswordInput = doc.getElementById("deletePasswordInput");
    const deleteOtpGroup = doc.getElementById("deleteOtpGroup");
    const deleteOtpStatus = doc.getElementById("deleteOtpStatus");
    const deleteOtpInput = doc.getElementById("deleteOtpInput");
    const deleteSendOtpButton = doc.getElementById("deleteSendOtpButton");
    const deleteMethodToggle = doc.getElementById("deleteMethodToggle");
    const deleteModePasswordButton = doc.getElementById(
        "deleteModePasswordButton"
    );
    const deleteModeOtpButton = doc.getElementById("deleteModeOtpButton");
    const defaultVerifyLabel = verifyButton?.textContent?.trim() || "Verify";
    const defaultLeaveLabel =
        leaveMustmakeButton?.textContent?.trim() || "Leave MUSTMAKE";

    let deleting = false;
    let verifying = false;
    let sendingOtp = false;
    let authMethod = null;
    let availableMethods = ["password", "otp"];
    let verifiedEmail = "";
    let verifiedDeletionToken = "";
    let verifiedDeletionExpiresAt = 0;
    let otpCooldownUntil = 0;
    let otpCooldownTimer = null;

    function getCurrentTimeMs() {
        return typeof win.now === "function" ? win.now() : Date.now();
    }

    function getUserStorageSuffix() {
        const user = win.MUSTMAKE?.readCachedUser?.();
        return user?.id || user?._id || user?.email || "active";
    }

    function getOtpCooldownStorageKey() {
        return `${DELETE_OTP_COOLDOWN_STORAGE_PREFIX}:${getUserStorageSuffix()}`;
    }

    function getOtpChallengeStorageKey() {
        return `${DELETE_OTP_CHALLENGE_STORAGE_PREFIX}:${getUserStorageSuffix()}`;
    }

    function readStoredOtpChallenge() {
        try {
            const key = getOtpChallengeStorageKey();
            const raw = win.sessionStorage?.getItem?.(key);
            if (!raw) return "";
            const parsed = JSON.parse(raw);
            if (
                !parsed ||
                typeof parsed.token !== "string" ||
                !parsed.token ||
                (Number(parsed.expiresAt) || 0) <= getCurrentTimeMs()
            ) {
                win.sessionStorage?.removeItem?.(key);
                return "";
            }
            return parsed.token;
        } catch {
            return "";
        }
    }

    function writeStoredOtpChallenge(token, expiresAt) {
        try {
            const key = getOtpChallengeStorageKey();
            if (token && expiresAt > getCurrentTimeMs()) {
                win.sessionStorage?.setItem?.(
                    key,
                    JSON.stringify({ token, expiresAt })
                );
            } else {
                win.sessionStorage?.removeItem?.(key);
            }
        } catch {
            // Ignore storage access failures.
        }
    }

    let otpChallengeToken = readStoredOtpChallenge();
    let otpHasBeenSent = Boolean(otpChallengeToken);

    function clearOtpChallenge() {
        otpChallengeToken = "";
        writeStoredOtpChallenge("", 0);
    }

    function readStoredCooldownUntil() {
        try {
            const raw = win.sessionStorage?.getItem?.(
                getOtpCooldownStorageKey()
            );
            const parsed = Number(raw);
            return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
        } catch {
            return 0;
        }
    }

    function writeStoredCooldownUntil(untilMs) {
        try {
            const key = getOtpCooldownStorageKey();
            if (untilMs > 0) {
                win.sessionStorage?.setItem?.(key, String(untilMs));
            } else {
                win.sessionStorage?.removeItem?.(key);
            }
        } catch {
            // Ignore storage access failures.
        }
    }

    function stopOtpCooldownTimer() {
        if (!otpCooldownTimer) return;
        const clearIntervalFn =
            typeof win.clearInterval === "function"
                ? win.clearInterval.bind(win)
                : clearInterval;
        clearIntervalFn(otpCooldownTimer);
        otpCooldownTimer = null;
    }

    function getRemainingOtpCooldownMs() {
        const effectiveUntil = Math.max(
            otpCooldownUntil,
            readStoredCooldownUntil()
        );
        return Math.max(0, effectiveUntil - getCurrentTimeMs());
    }

    function ensureOtpCooldownTimer() {
        if (otpCooldownTimer) return;
        const setIntervalFn =
            typeof win.setInterval === "function"
                ? win.setInterval.bind(win)
                : setInterval;
        otpCooldownTimer = setIntervalFn(syncOtpCooldownButton, 1000);
        if (typeof otpCooldownTimer?.unref === "function") {
            otpCooldownTimer.unref();
        }
    }

    function syncOtpCooldownButton() {
        if (sendingOtp) return;
        const remainingMs = getRemainingOtpCooldownMs();
        if (remainingMs > 0) {
            otpHasBeenSent = true;
            if (deleteSendOtpButton) {
                const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
                deleteSendOtpButton.disabled = true;
                deleteSendOtpButton.textContent = `Resend in ${seconds}s`;
            }
            ensureOtpCooldownTimer();
            return;
        }

        otpCooldownUntil = 0;
        writeStoredCooldownUntil(0);
        stopOtpCooldownTimer();
        if (deleteSendOtpButton) {
            deleteSendOtpButton.disabled = false;
            deleteSendOtpButton.textContent = otpHasBeenSent
                ? "Resend code"
                : "Send code";
        }
    }

    function startOtpCooldown(durationMs = DELETE_OTP_COOLDOWN_MS) {
        const safeDurationMs = Math.max(0, Number(durationMs) || 0);
        if (safeDurationMs <= 0) {
            syncOtpCooldownButton();
            return;
        }

        otpHasBeenSent = true;
        otpCooldownUntil = getCurrentTimeMs() + safeDurationMs;
        writeStoredCooldownUntil(otpCooldownUntil);
        stopOtpCooldownTimer();
        syncOtpCooldownButton();
    }

    function clearOtpCooldown() {
        otpCooldownUntil = 0;
        writeStoredCooldownUntil(0);
        stopOtpCooldownTimer();
    }

    function showVerifyError(message) {
        const target = verifyError || deleteAccountError;
        if (target) {
            target.textContent = message;
            target.hidden = !message;
        }
    }

    function showError(message) {
        if (deleteAccountError) {
            deleteAccountError.textContent = message;
            deleteAccountError.hidden = !message;
        }
    }

    function updateMethodToggle(activeMethod) {
        if (deleteMethodToggle) {
            deleteMethodToggle.hidden = false;
        }
        const isOtp = activeMethod === "otp";
        if (deleteModePasswordButton) {
            deleteModePasswordButton.classList?.toggle?.("is-active", !isOtp);
            deleteModePasswordButton.setAttribute?.(
                "aria-pressed",
                String(!isOtp)
            );
        }
        if (deleteModeOtpButton) {
            deleteModeOtpButton.classList?.toggle?.("is-active", isOtp);
            deleteModeOtpButton.setAttribute?.("aria-pressed", String(isOtp));
        }
    }

    function showVerificationMethod(method) {
        const showOtp = method === "otp";
        const passwordUnavailable =
            !showOtp && !availableMethods.includes("password");
        if (deletePasswordGroup) {
            deletePasswordGroup.hidden = showOtp;
        }
        if (deletePasswordFieldWrap) {
            deletePasswordFieldWrap.hidden = passwordUnavailable;
        }
        if (deleteGooglePasswordNotice) {
            deleteGooglePasswordNotice.hidden = !passwordUnavailable;
        }
        if (deleteOtpGroup) {
            deleteOtpGroup.hidden = !showOtp;
        }
        if (verifyButton && !verifying) {
            verifyButton.disabled = passwordUnavailable;
        }
        updateMethodToggle(showOtp ? "otp" : "password");
    }

    function setVerificationMethod(method) {
        const nextMethod = method === "otp" ? "otp" : "password";
        authMethod = nextMethod;
        showVerifyError("");
        showVerificationMethod(nextMethod);
        if (nextMethod === "otp") {
            if (deleteOtpStatus && verifiedEmail && !otpHasBeenSent) {
                deleteOtpStatus.textContent = `Send a 6-digit verification code to ${verifiedEmail}.`;
            }
            syncOtpCooldownButton();
        }
    }

    function applyAuthMethod(method, email, methods) {
        if (email) {
            verifiedEmail = email;
        }
        if (Array.isArray(methods) && methods.length > 0) {
            availableMethods = methods;
        } else {
            availableMethods = method === "otp" ? ["otp"] : ["password", "otp"];
        }
        setVerificationMethod(method === "otp" ? "otp" : "password");
    }

    async function loadDeleteChallenge() {
        const fetchFn =
            typeof win.fetch === "function" ? win.fetch.bind(win) : fetch;
        try {
            const response = await fetchFn(
                `${win.backend_url}/api/account/delete-challenge`
            );
            if (response.status === 401) {
                clearOtpCooldown();
                clearOtpChallenge();
                finalizeDeletedExit(win, null, false);
                return null;
            }
            const data = await response.json().catch(() => ({}));
            if (response.ok && data.authMethod) {
                if (!otpChallengeToken) {
                    otpChallengeToken = readStoredOtpChallenge();
                }
                if (data.hasActiveOtp === false) {
                    clearOtpChallenge();
                } else if (otpChallengeToken) {
                    otpHasBeenSent = true;
                    const serverExpiresAt = Number(data.otpExpiresAt);
                    if (
                        Number.isFinite(serverExpiresAt) &&
                        serverExpiresAt > getCurrentTimeMs()
                    ) {
                        writeStoredOtpChallenge(
                            otpChallengeToken,
                            serverExpiresAt
                        );
                    }
                }
                applyAuthMethod(
                    data.authMethod,
                    data.email,
                    data.availableMethods
                );
                const serverCooldownMs = Number(data.otpCooldownRemainingMs);
                if (Number.isFinite(serverCooldownMs) && serverCooldownMs > 0) {
                    startOtpCooldown(serverCooldownMs);
                } else {
                    syncOtpCooldownButton();
                }
                return data;
            }
        } catch {
            // Fall back to password confirmation visibility when challenge cannot load.
        }
        if (!authMethod) {
            showVerificationMethod("otp");
        }
        return null;
    }

    async function sendDeleteOtp() {
        if (sendingOtp) return null;
        const remainingMs = getRemainingOtpCooldownMs();
        if (remainingMs > 0) {
            const waitSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
            syncOtpCooldownButton();
            const message = `Please wait ${waitSeconds} seconds before requesting another code.`;
            showVerifyError(message);
            return {
                rateLimited: true,
                retryAfterMs: remainingMs,
                error: message
            };
        }

        sendingOtp = true;
        showVerifyError("");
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
                clearOtpCooldown();
                clearOtpChallenge();
                finalizeDeletedExit(win, null, false);
                return { status: 401 };
            }
            const data = await response.json().catch(() => ({}));
            if (response.status === 429) {
                const retryAfterHeader = Number(
                    response.headers?.get?.("Retry-After")
                );
                const retryAfterMs =
                    Number(data.retryAfterMs) ||
                    (Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
                        ? retryAfterHeader * 1000
                        : DELETE_OTP_COOLDOWN_MS);
                startOtpCooldown(retryAfterMs);
                throw new Error(
                    data.message ||
                        `Please wait ${Math.max(1, Math.ceil(retryAfterMs / 1000))} seconds before requesting another code.`
                );
            }
            if (!response.ok) {
                throw new Error(
                    data.message || "Could not send verification code."
                );
            }
            if (data.challengeToken) {
                otpChallengeToken = data.challengeToken;
                const expiresInMs =
                    Number(data.expiresInMs) || DELETE_OTP_EXPIRY_MS;
                writeStoredOtpChallenge(
                    data.challengeToken,
                    getCurrentTimeMs() + expiresInMs
                );
            }
            if (deleteOtpStatus) {
                deleteOtpStatus.textContent =
                    `Verification code sent to your email ${verifiedEmail}.`;
            }
            startOtpCooldown(Number(data.cooldownMs) || DELETE_OTP_COOLDOWN_MS);
            return data;
        } catch (error) {
            showVerifyError(
                error.message || "Could not send verification code."
            );
            return { error: error.message };
        } finally {
            sendingOtp = false;
            syncOtpCooldownButton();
        }
    }

    function showStep(activeStep) {
        if (feedbackStep) feedbackStep.hidden = activeStep !== feedbackStep;
        if (sorryStep) sorryStep.hidden = activeStep !== sorryStep;
        if (verifyStep) verifyStep.hidden = activeStep !== verifyStep;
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

    function goToVerifyStep() {
        verifiedDeletionToken = "";
        verifiedDeletionExpiresAt = 0;
        if (!otpChallengeToken) {
            otpChallengeToken = readStoredOtpChallenge();
            if (otpChallengeToken) {
                otpHasBeenSent = true;
            }
        }
        showVerifyError("");
        showError("");
        const initialMethod = authMethod || "otp";
        showVerificationMethod(initialMethod);
        syncOtpCooldownButton();
        showStep(verifyStep);
        void loadDeleteChallenge();
        (initialMethod === "password"
            ? deletePasswordInput || verifyButton
            : deleteOtpInput || deleteSendOtpButton
        )?.focus?.();
    }

    function goToFarewellStep() {
        const user = win.MUSTMAKE?.readCachedUser?.();
        const displayUsername = user?.username || user?.name || "";
        if (farewellMessage) {
            farewellMessage.textContent =
                formatFarewellMessage(displayUsername);
        }
        showVerifyError("");
        showError("");
        showStep(farewellStep);
        (stayMustmakeButton || leaveMustmakeButton)?.focus?.();
    }

    async function confirmVerification(event) {
        event?.preventDefault?.();
        if (verifying || deleting) return null;

        if (!authMethod) {
            await loadDeleteChallenge();
        }

        const confirmPayload = {};
        if (authMethod === "otp") {
            const otp = (deleteOtpInput?.value || "").trim();
            if (!/^\d{6}$/.test(otp) || !otpChallengeToken) {
                showVerifyError(
                    "Send code first"
                );
                deleteOtpInput?.focus?.();
                return null;
            }
            confirmPayload.otp = otp;
            confirmPayload.challengeToken = otpChallengeToken;
        } else {
            if (!availableMethods.includes("password")) {
                showVerifyError("You used Google sign-in for this account.");
                return null;
            }
            const password = deletePasswordInput?.value || "";
            if (!password) {
                showVerifyError(
                    "Please enter your password to confirm deletion."
                );
                deletePasswordInput?.focus?.();
                return null;
            }
            confirmPayload.password = password;
        }

        verifying = true;
        showVerifyError("");
        if (verifyButton) {
            verifyButton.disabled = true;
            verifyButton.textContent = "Verifying…";
        }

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
                clearOtpCooldown();
                clearOtpChallenge();
                finalizeDeletedExit(win, null, false);
                return { status: 401 };
            }

            if (!confirmResponse.ok || !confirmData.deletionToken) {
                throw new Error(
                    confirmData.message || "Could not verify your identity."
                );
            }

            verifiedDeletionToken = confirmData.deletionToken;
            verifiedDeletionExpiresAt =
                getCurrentTimeMs() +
                (Number(confirmData.expiresInMs) || 5 * 60 * 1000);
            if (deletePasswordInput) deletePasswordInput.value = "";
            if (deleteOtpInput) deleteOtpInput.value = "";
            clearOtpChallenge();
            stopOtpCooldownTimer();
            goToFarewellStep();
            return {
                success: true,
                verified: true,
                authMethod: confirmData.authMethod
            };
        } catch (error) {
            const message =
                error instanceof TypeError
                    ? "Could not reach the server. Please try again."
                    : error.message || "Could not verify your identity.";
            showVerifyError(message);
            return { error: message };
        } finally {
            verifying = false;
            if (verifyButton) {
                verifyButton.disabled = false;
                verifyButton.textContent = defaultVerifyLabel;
            }
        }
    }

    async function performDeleteAccount() {
        if (deleting) return null;

        if (
            !verifiedDeletionToken ||
            (verifiedDeletionExpiresAt > 0 &&
                getCurrentTimeMs() >= verifiedDeletionExpiresAt)
        ) {
            verifiedDeletionToken = "";
            verifiedDeletionExpiresAt = 0;
            goToVerifyStep();
            showVerifyError(
                "Please verify your identity before deleting your account."
            );
            return null;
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
            const response = await fetchFn(`${win.backend_url}/api/account`, {
                method: "DELETE",
                headers: {
                    "Content-Type": "application/json",
                    "X-Deletion-Token": verifiedDeletionToken
                },
                body: JSON.stringify({
                    deletionToken: verifiedDeletionToken
                })
            });
            const data = await response.json().catch(() => ({}));

            if (response.status === 401) {
                clearOtpCooldown();
                clearOtpChallenge();
                finalizeDeletedExit(win, deleteToast, false);
                return { status: 401 };
            }

            if (response.status === 403) {
                verifiedDeletionToken = "";
                verifiedDeletionExpiresAt = 0;
                deleting = false;
                const message =
                    data.message ||
                    "Verification expired. Please verify again.";
                deleteToast?.dismiss?.();
                if (leaveMustmakeButton) {
                    leaveMustmakeButton.disabled = false;
                    leaveMustmakeButton.textContent = defaultLeaveLabel;
                }
                goToVerifyStep();
                showVerifyError(message);
                return { status: 403, error: message };
            }

            if (!response.ok) {
                throw new Error(
                    data.message || "Could not delete your account."
                );
            }

            clearOtpCooldown();
            clearOtpChallenge();
            verifiedDeletionToken = "";
            verifiedDeletionExpiresAt = 0;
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
    sorryContinueButton?.addEventListener("click", goToVerifyStep);
    deleteModePasswordButton?.addEventListener("click", () => {
        setVerificationMethod("password");
        deletePasswordInput?.focus?.();
    });
    deleteModeOtpButton?.addEventListener("click", () => {
        setVerificationMethod("otp");
        (deleteOtpInput || deleteSendOtpButton)?.focus?.();
    });
    verifyForm?.addEventListener("submit", confirmVerification);
    deletePasswordInput?.addEventListener("input", () => showVerifyError(""));
    deleteOtpInput?.addEventListener("input", () => showVerifyError(""));
    deleteSendOtpButton?.addEventListener("click", () => sendDeleteOtp());
    leaveMustmakeButton?.addEventListener("click", () =>
        performDeleteAccount()
    );
    win.addEventListener?.("pageshow", () => {
        if (!enforceSignedIn(doc, win)) return;
        if (!otpChallengeToken) {
            otpChallengeToken = readStoredOtpChallenge();
            if (otpChallengeToken) {
                otpHasBeenSent = true;
            }
        }
        syncOtpCooldownButton();
    });
    win.addEventListener?.("pagehide", stopOtpCooldownTimer);

    return {
        handleFeedbackSubmit,
        goToVerifyStep,
        setVerificationMethod,
        confirmVerification,
        goToFarewellStep,
        sendDeleteOtp,
        performDeleteAccount,
        stopOtpCooldownTimer
    };
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
    initDeleteAccountFlow(document, window);
}
