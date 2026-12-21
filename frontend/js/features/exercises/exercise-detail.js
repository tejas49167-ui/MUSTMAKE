(() => {
    "use strict";

    const PENDING_WORKOUT_KEY = "mustmake_pending_workout";
    const root = document.getElementById("exerciseDetail");
    const slug = document.body.dataset.exerciseSlug;
    if (!root || !slug) return;

    function readPendingWorkout() {
        try {
            const pending = JSON.parse(sessionStorage.getItem(PENDING_WORKOUT_KEY) || "null");
            if (pending?.slug !== slug ||
                !["manual", "ai"].includes(pending.mode) ||
                !pending.payload || typeof pending.payload !== "object") {
                return null;
            }
            return pending;
        } catch (error) {
            console.warn("Could not read the pending workout.", error);
            return null;
        }
    }

    function storePendingWorkout(mode, payload) {
        try {
            sessionStorage.setItem(PENDING_WORKOUT_KEY, JSON.stringify({
                slug,
                mode,
                payload
            }));
            return true;
        } catch (error) {
            console.warn("Could not preserve the pending workout.", error);
            return false;
        }
    }

    function clearPendingWorkout() {
        try {
            const pending = readPendingWorkout();
            if (pending) sessionStorage.removeItem(PENDING_WORKOUT_KEY);
        } catch (error) {
            console.warn("Could not clear the pending workout.", error);
        }
    }

    const pendingWorkout = readPendingWorkout();

    const escapeHTML = window.MUSTMAKE.presentation.escapeHTML;

    function renderMedia(exercise) {
        const media = exercise.media;
        if (!media) return "";

        if (media.type === "image") {
            return `
                <img
                    class="exercise-media"
                    src="${escapeHTML(media.src)}"
                    alt="${escapeHTML(exercise.name)} demonstration"
                    loading="lazy"
                >
            `;
        }

        return `
            <video
                class="exercise-media exercise-demo"
                autoplay
                muted
                loop
                playsinline
                disablepictureinpicture
                controlslist="nodownload noplaybackrate noremoteplayback"
                preload="metadata"
                aria-label="${escapeHTML(exercise.name)} demonstration"
            >
                <source
                    src="${escapeHTML(media.src)}"
                    type="video/mp4"
                >
            </video>
        `;
    }

    function renderField(field) {
        const id = `workout-${field.name}`;
        return `
            <div class="exercise-form-field">
                <label for="${escapeHTML(id)}">${escapeHTML(field.label)}</label>
                <input
                    id="${escapeHTML(id)}"
                    name="${escapeHTML(field.name)}"
                    type="number"
                    min="${escapeHTML(field.min)}"
                    ${field.max == null ? "" : `max="${escapeHTML(field.max)}"`}
                    step="${escapeHTML(field.step)}"
                    inputmode="${field.step === 1 ? "numeric" : "decimal"}"
                    required
                >
            </div>
        `;
    }

    function renderVariantField(exercise) {
        if (!Array.isArray(exercise.variants) || exercise.variants.length === 0) {
            return "";
        }
        const id = "workout-variant";
        const label = exercise.variantLabel || "Type";
        return `
            <div class="exercise-form-field">
                <label for="${escapeHTML(id)}">${escapeHTML(label)}</label>
                <select id="${escapeHTML(id)}" name="variant" required>
                    ${exercise.variants.map((variant, index) => `
                        <option value="${escapeHTML(variant)}"${index === 0 ? " selected" : ""}>${escapeHTML(variant)}</option>
                    `).join("")}
                </select>
            </div>
        `;
    }

    function renderManualMode(exercise) {
        const signInPromptHidden = localStorage.getItem("user") ? "hidden" : "";
        return `
            <div class="exercise-mode-content">
                <form id="manualWorkoutForm" class="exercise-workout-form">
                    <div class="exercise-form-grid">
                        ${renderVariantField(exercise)}
                        ${exercise.fields.map(renderField).join("")}
                    </div>
                    <p id="manualSignInPrompt" class="exercise-form-message" role="status" ${signInPromptHidden}>
                        <span>Sign in to save this workout.</span>
                        <a href="/login">Sign in</a>
                    </p>
                    <button class="main-button exercise-done-button" type="submit">Done</button>
                </form>
            </div>
        `;
    }

    function renderAiMode(exercise) {
        const isPlank = exercise.slug === "plank";
        const weightField = exercise.fields.find(field => field.name === "weight");
        const maxReviewedValue = getMaxReviewedValue(exercise);

        const correctionField = getCorrectionField(exercise);

        return `
            <div class="exercise-monitor">

                <p id="monitorFeedback" aria-live="polite">Loading AI.</p>
                <p class="monitor-ai-disclaimer">For good count keep distance so you cover yourself fully in the frame</p>

                <div class="monitor-heading">
                    <span id="monitorStatus" class="monitor-status" role="status" aria-live="polite">Ready</span>
                </div>

                <div class="monitor-preview-slot">
                    <div class="monitor-preview">
                        <video id="monitorVideo" playsinline muted hidden aria-label="Live camera preview"></video>
                        <canvas id="monitorCanvas" width="640" height="480" aria-label="Detected body landmarks and skeleton overlay"></canvas>
                        <div class="monitor-preview-placeholder" role="status" aria-live="polite">
                            <strong id="monitorSmartScrollPrompt" hidden>Scroll ↓</strong>
                        </div>
                        <div class="monitor-smart-overlay"></div>
                    </div>
                </div>

                <p class="monitor-privacy-note">Video is not recorded or sent, processing happens within your device.</p>

                <p id="monitorCameraStatus" class="monitor-camera-status" hidden></p>

                <div class="monitor-controls" aria-label="Monitoring controls">
                    <button id="monitorFinish" class="secondary-button" type="button" disabled>Finish Session</button>
                </div>

                <div class="monitor-stats monitor-stats-single" aria-label="Live session statistics">
                    ${isPlank ? "" : `
                        <div class="monitor-stat monitor-stat-repetitions">
                            <strong id="monitorRepCount" aria-live="polite">0</strong>
                        </div>
                    `}

                    ${isPlank ? `
                        <div class="monitor-stat">
                            <span>Correct plank time</span>
                            <strong id="monitorSessionTime">00:00</strong>
                        </div>
                    ` : ""}
                </div>

                <dialog id="monitorSummary" class="monitor-summary" aria-labelledby="monitorSummaryTitle" aria-modal="true">
                    <div class="monitor-section-heading">
                        <div>
                            <h2 id="monitorSummaryTitle">Review</h2>
                            <p>${escapeHTML(exercise.name)}</p>
                        </div>
                    </div>

                    ${weightField ? `<div class="monitor-exercise-fields">${renderField(weightField)}</div>` : ""}

                    <div class="exercise-form-field monitor-exercise-fields">
                        <label for="monitorCorrection">${correctionField.label}</label>
                        <input
                            id="monitorCorrection"
                            name="${correctionField.name}"
                            type="number"
                            min="1"
                            max="${maxReviewedValue}"
                            step="1"
                            inputmode="numeric"
                            required
                            aria-describedby="monitorCorrectionError"
                        >
                        <p id="monitorCorrectionError" class="exercise-form-message" role="alert"></p>
                    </div>

                    <p id="monitorSignInPrompt" class="monitor-sign-in-prompt" role="status" hidden>
                        <span>Sign in to save this reviewed workout.</span>
                        <a href="/login">Sign in</a>
                    </p>

                    <div class="monitor-review-controls">
                        <button id="monitorSave" class="main-button monitor-save" type="button" disabled>Save Workout</button>
                        <button id="monitorDiscard" class="secondary-button monitor-discard" type="button" disabled>Discard Session</button>
                    </div>
                </dialog>
            </div>
        `;
    }

    function getCorrectionField(exercise) {
        if (exercise.slug === "plank") {
            return {
                label: "Plank time (seconds)",
                name: "reviewedDuration"
            };
        }

        if (exercise.slug === "skipping-rope") {
            return { label: "Jumps", name: "reviewedJumps" };
        }

        return { label: "Repetitions", name: "reviewedReps" };
    }

    function getReviewedField(exercise) {
        const fields = exercise?.fields;
        if (!Array.isArray(fields)) return null;

        if (exercise.slug === "plank") {
            return fields.find(field => field.name === "duration") || null;
        }
        if (exercise.slug === "skipping-rope") {
            return fields.find(field => field.name === "amount") || null;
        }
        return fields.find(field => field.name === "reps") || null;
    }

    function getMaxReviewedValue(exercise) {
        const field = getReviewedField(exercise);
        if (Number.isFinite(field?.max)) return field.max;

        return exercise.slug === "plank" ? 360 : 150;
    }

    function render(exercise) {
        const detectorSupported = [
            "squats",
            "push-ups",
            "plank",
            "pull-ups",
            "jumping-jacks",
            "skipping-rope",
            "biceps-curls",
            "shoulder-press",
            "lateral-raises",
            "triceps-extension"
        ].includes(exercise.slug);

        const supportedModes = Array.isArray(exercise.modes)
            ? exercise.modes.filter(mode => mode === "ai" || mode === "manual")
            : ["manual"];

        const availableModes = supportedModes.filter(
            mode => mode !== "ai" || detectorSupported
        );

        const selectedMode = selectInitialMode(availableModes, pendingWorkout);

        const modeLabels = { ai: "AI Mode", manual: "Manual Entry" };

        const modeButtons = availableModes.length > 1
            ? `
                <div class="exercise-mode-tabs" role="tablist" aria-label="Workout mode">
                    ${availableModes.map(mode => `
                        <button
                            type="button"
                            role="tab"
                            id="${mode}ModeTab"
                            tabindex="${mode === selectedMode ? "0" : "-1"}"
                            aria-selected="${mode === selectedMode}"
                            aria-controls="exerciseModeContent"
                            data-exercise-mode="${mode}"
                        >${modeLabels[mode]}</button>
                    `).join("")}
                </div>
            `
            : "";

        let monitorModulePromise = null;
        let currentMonitor = null;
        let savedMonitorSnapshot = null;
        let renderGeneration = 0;

        function loadAiMonitor() {
            const generation = ++renderGeneration;

            if (!monitorModulePromise) {
                monitorModulePromise = import("./ai-monitor.js");
            }

            modeContent.dataset.mode = "ai";
            modeContent.querySelector("#monitorStatus").textContent = "Loading AI monitor…";
            modeContent.querySelector("#monitorFeedback").textContent =
                "Loading AI…";

            monitorModulePromise
                .then(({ mountAiMonitor }) => {
                    if (
                        generation !== renderGeneration ||
                        modeContent.dataset.mode !== "ai"
                    ) {
                        return;
                    }

                    currentMonitor = mountAiMonitor(
                        modeContent,
                        exercise,
                        savedMonitorSnapshot,
                        pendingWorkout?.mode === "ai" ? pendingWorkout.payload : null,
                        payload => storePendingWorkout("ai", payload),
                        clearPendingWorkout
                    );

                    savedMonitorSnapshot = null;
                })
                .catch(error => {
                    console.error("Could not load the AI monitor:", error);

                    if (
                        generation !== renderGeneration ||
                        modeContent.dataset.mode !== "ai"
                    ) {
                        return;
                    }

                    modeContent.querySelector("#monitorStatus").textContent =
                        "AI monitor unavailable";

                    modeContent.querySelector("#monitorFeedback").textContent =
                        "AI unavailable.";
                });
        }

        function renderMode(mode) {
            if (
                currentMonitor?.canSwitch &&
                !currentMonitor.canSwitch()
            ) {
                return false;
            }

            if (currentMonitor) {
                savedMonitorSnapshot = currentMonitor.dispose();
                currentMonitor = null;
            }

            renderGeneration += 1;
            modeContent.dataset.mode = mode;

            modeContent.setAttribute(
                "aria-labelledby",
                mode === "ai" ? "aiModeTab" : "manualModeTab"
            );

            modeContent.innerHTML = mode === "ai"
                ? renderAiMode(exercise)
                : renderManualMode(exercise);

            if (mode === "ai") {
                loadAiMonitor();
            } else {
                bindManualForm(exercise);
            }

            return true;
        }

        const initialModeContent = renderModeContent(exercise, selectedMode);

        const panelAttributes = getPanelAttributes(availableModes, selectedMode);

        const unsupportedAiMessage =
            supportedModes.includes("ai") && !detectorSupported
                ? '<p class="monitor-unavailable-note" role="note">AI monitoring is not available for this exercise yet. Manual Entry is still available.</p>'
                : "";

        document.title = `${exercise.name} | MUSTMAKE`;

        root.innerHTML = `
            <header class="exercise-detail-heading">
                <h1>${escapeHTML(exercise.name)}</h1>
            </header>

            <div class="exercise-detail-layout">
                <section class="exercise-demo-panel" aria-labelledby="exerciseDemoHeading">
                    <h2 id="exerciseDemoHeading" class="visually-hidden">Exercise demonstration</h2>
                    <div class="exercise-detail-media-content">
                        ${renderMedia(exercise)}
                        <p class="exercise-growth-tagline">
                            It's your <span>growth,</span> keep it real
                        </p>
                    </div>
                </section>

                <section class="exercise-workout-panel" aria-labelledby="exerciseModesHeading">
                    <h2 id="exerciseModesHeading" class="visually-hidden">Workout modes</h2>
                    ${modeButtons}
                    ${unsupportedAiMessage}

                    <div
                        id="exerciseModeContent"
                        class="exercise-mode-panel"
                        ${panelAttributes}
                    >
                        ${initialModeContent}
                    </div>
                </section>
            </div>
        `;

        root.removeAttribute("aria-live");

        const modeContent = root.querySelector("#exerciseModeContent");
        modeContent.dataset.mode = selectedMode || "";

        const tabs = [...root.querySelectorAll("[data-exercise-mode]")];

        tabs.forEach(tab => {
            tab.addEventListener("click", () => {
                const mode = tab.dataset.exerciseMode;

                if (!renderMode(mode)) return;

                tabs.forEach(item => {
                    const selected = item === tab;
                    item.setAttribute("aria-selected", String(selected));
                    item.tabIndex = selected ? 0 : -1;
                });
            });

            tab.addEventListener("keydown", event => {
                if (!tabs.length) return;

                let nextIndex = tabs.indexOf(tab);

                if (event.key === "ArrowRight") {
                    nextIndex = (nextIndex + 1) % tabs.length;
                } else if (event.key === "ArrowLeft") {
                    nextIndex = (nextIndex - 1 + tabs.length) % tabs.length;
                } else if (event.key === "Home") {
                    nextIndex = 0;
                } else if (event.key === "End") {
                    nextIndex = tabs.length - 1;
                } else {
                    return;
                }

                event.preventDefault();
                tabs[nextIndex].focus();
                tabs[nextIndex].click();
            });
        });

        if (selectedMode === "manual") {
            bindManualForm(exercise);
        } else if (selectedMode === "ai") {
            loadAiMonitor();
        }
    }

    function selectInitialMode(availableModes, pendingWorkout) {
        if (pendingWorkout && availableModes.includes(pendingWorkout.mode)) {
            return pendingWorkout.mode;
        }

        if (availableModes.includes("ai")) return "ai";
        if (availableModes.includes("manual")) return "manual";
        return null;
    }

    function renderModeContent(exercise, mode) {
        if (mode === "ai") return renderAiMode(exercise);
        if (mode === "manual") return renderManualMode(exercise);

        return '<p class="no-workout">No workout modes are configured for this exercise.</p>';
    }

    function getPanelAttributes(availableModes, selectedMode) {
        if (!selectedMode) return "";

        if (availableModes.length > 1) {
            return `role="tabpanel" aria-labelledby="${selectedMode}ModeTab" tabindex="0"`;
        }

        const titleId = selectedMode === "ai" ? "aiModeTitle" : "exerciseModeTitle";
        return `aria-labelledby="${titleId}"`;
    }

    function isAlignedToStep(value, min, step) {
        if (!Number.isFinite(step) || step <= 0) return true;
        const steps = (value - min) / step;
        return Number.isFinite(steps) && Math.abs(steps - Math.round(steps)) < 1e-12;
    }

    function validateManualForm(exercise, form) {
        const values = new FormData(form);

        if (Array.isArray(exercise.variants) && exercise.variants.length > 0) {
            const selectedVariant = String(values.get("variant") ?? "").trim();
            if (!exercise.variants.includes(selectedVariant)) {
                return {
                    valid: false,
                    message: `Select a valid ${(exercise.variantLabel || "type").toLowerCase()}.`,
                    focusElement: form.elements.namedItem("variant")
                };
            }
        }

        for (const field of exercise.fields || []) {
            const raw = String(values.get(field.name) ?? "").trim();
            const number = raw === "" ? NaN : Number(raw);
            const input = form.elements.namedItem(field.name);
            const min = field.min ?? 0;
            const max = field.max ?? Infinity;

            if (!Number.isFinite(number) || number < min || number > max) {
                return {
                    valid: false,
                    message: `${field.label} must be between ${min} and ${max}.`,
                    focusElement: input
                };
            }

            if (field.step === 1 && !Number.isSafeInteger(number)) {
                return {
                    valid: false,
                    message: `${field.label} must be a whole number.`,
                    focusElement: input
                };
            }

            if (field.name === "weight" && !isAlignedToStep(number, min, field.step ?? 0.5)) {
                return {
                    valid: false,
                    message: `Weight must be between ${min} and ${max} kg in ${field.step ?? 0.5} kg increments.`,
                    focusElement: input
                };
            }
        }

        const payload = buildWorkoutPayload(exercise, form);

        if (
            exercise.manualType === "distance-duration" &&
            Number.isFinite(exercise.maxSpeedKmh) &&
            payload.duration > 0
        ) {
            const speedKmh = payload.amount / (payload.duration / 3600);
            if (speedKmh > exercise.maxSpeedKmh) {
                return {
                    valid: false,
                    message: `${exercise.name} speed cannot exceed ${exercise.maxSpeedKmh} km/h for the entered distance and duration.`,
                    focusElement: form.elements.namedItem("durationMinutes")
                };
            }
        }

        if (
            exercise.manualType === "jumps-duration" &&
            Number.isFinite(exercise.maxRatePerSecond) &&
            payload.duration > 0
        ) {
            const rate = payload.amount / payload.duration;
            if (rate > exercise.maxRatePerSecond) {
                return {
                    valid: false,
                    message: `${exercise.name} rate cannot exceed ${exercise.maxRatePerSecond} jumps per second.`,
                    focusElement: form.elements.namedItem("durationMinutes")
                };
            }
        }

        return { valid: true, payload };
    }

    function buildWorkoutPayload(exercise, form) {
        const values = new FormData(form);
        const payload = { exercise: exercise.name };

        if (Array.isArray(exercise.variants) && exercise.variants.length > 0) {
            payload.variant = String(values.get("variant") ?? "").trim();
        }

        exercise.fields.forEach(field => {
            const value = Number(values.get(field.name));

            if (field.name === "durationMinutes") {
                payload.duration = Math.round(value * 60);
            } else {
                payload[field.name] = value;
            }
        });

        if (exercise.manualType === "distance-duration") {
            payload.unit = "km";
        }

        if (exercise.manualType === "jumps-duration") {
            payload.unit = "jumps";
        }

        return payload;
    }

    function getManualFormValues(form) {
        return Object.fromEntries(new FormData(form).entries());
    }

    function bindManualForm(exercise) {
        const form = root.querySelector("#manualWorkoutForm");
        if (!form) return;
        const signInPrompt = form.querySelector("#manualSignInPrompt");
        const signInPromptMessage = signInPrompt?.querySelector("span");
        const signInLink = signInPrompt?.querySelector("a");

        if (pendingWorkout?.mode === "manual") {
            if (Array.isArray(exercise.variants) && exercise.variants.length > 0) {
                const variantInput = form.elements.namedItem("variant");
                if (
                    variantInput &&
                    typeof pendingWorkout.payload.variant === "string" &&
                    exercise.variants.includes(pendingWorkout.payload.variant)
                ) {
                    variantInput.value = pendingWorkout.payload.variant;
                }
            }
            exercise.fields.forEach(field => {
                const input = form.elements.namedItem(field.name);
                if (input && pendingWorkout.payload[field.name] != null) {
                    input.value = pendingWorkout.payload[field.name];
                }
            });
            window.showToast("You're signed in. Your workout is ready to save again.", { type: "info" });
        }

        signInLink?.addEventListener("click", event => {
            const values = getManualFormValues(form);
            if (!storePendingWorkout("manual", values)) {
                event.preventDefault();
                if (signInPromptMessage) {
                    signInPromptMessage.textContent =
                        "Could not preserve this workout. Please try again before signing in.";
                }
            }
        });

        form.addEventListener("submit", async event => {
            event.preventDefault();

            const validation = validateManualForm(exercise, form);
            if (!validation.valid) {
                window.showToast(validation.message, { type: "warning" });
                validation.focusElement?.focus?.();
                return;
            }

            const button = form.querySelector("button[type='submit']");
            const isSignedIn = Boolean(localStorage.getItem("user"));

            if (!isSignedIn) {
                const values = getManualFormValues(form);
                if (!storePendingWorkout("manual", values)) {
                    if (signInPromptMessage) {
                        signInPromptMessage.textContent =
                            "Could not preserve this workout. Please try again before signing in.";
                    }
                    return;
                }
                if (signInPrompt) signInPrompt.hidden = false;
                return;
            }

            button.disabled = true;
            const saveToast = window.showToast("Saving your workout…", { type: "loading" });

            try {
                const response = await fetch(
                    `${window.backend_url}/api/workouts`,
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify(validation.payload)
                    }
                );

                const data = await response.json().catch(() => ({}));

                if (response.status === 401) {
                    window.clearPrivateCaches();
                    localStorage.removeItem("user");

                    if (!storePendingWorkout("manual", getManualFormValues(form))) {
                        saveToast?.update("Your sign-in expired, and your workout could not be preserved. Please retry before signing in.", { type: "error" });
                        return;
                    }
                    saveToast?.update("Your session expired. Sign in again to save this workout.", {
                        type: "warning",
                        action: { label: "Sign in", href: "/login" }
                    });
                    return;
                }

                if (!response.ok) {
                    saveToast?.update(
                        data.message || "Could not save this workout. Check the values and try again.",
                        { type: "error" }
                    );
                    return;
                }

                clearPendingWorkout();
                window.clearPrivateCaches?.();
                form.reset();
                window.queueWorkoutCompletion?.();
                window.location.replace("/today");
            } catch (error) {
                console.error("Save workout error:", error);

                saveToast?.update("Could not connect to the server. Please try again.", { type: "error" });
            } finally {
                button.disabled = false;
            }
        });
    }

    async function loadExercise() {
        try {
            const exercises = await window.MUSTMAKE.loadExerciseCatalog();
            const exercise = exercises.find(item => item.slug === slug);

            if (!exercise) {
                throw new Error("This exercise could not be found.");
            }

            render(exercise);
        } catch (error) {
            console.error("Exercise detail error:", error);
            root.innerHTML = '<a class="exercise-back-link" href="/today">&larr; Back to exercises</a>';
            window.showToast(error.message || "This exercise could not be loaded.", {
                type: "error",
                action: { label: "Back to exercises", href: "/today" }
            });
        }
    }

    loadExercise();
})();
