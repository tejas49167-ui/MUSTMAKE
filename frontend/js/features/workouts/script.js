const { escapeHTML, formatWorkoutDetails, formatDate, getTodayDateString } =
    window.MUSTMAKE.presentation;
const sessionCache = window.MUSTMAKE.sessionCache || {
    read: () => null,
    write: () => {}
};

function getCurrentUser() {
    const user = localStorage.getItem("user");
    if (!user) return null;
    try {
        return JSON.parse(user);
    } catch {
        localStorage.removeItem("user");
        return null;
    }
}

function getUserId(user) {
    const id = user?._id ?? user?.id;
    return id == null ? null : String(id);
}

function getCacheKeys() {
    const userId = getUserId(getCurrentUser());
    if (!userId) return { todayWorkoutsKey: null, streakKey: null };
    const suffix = `_${encodeURIComponent(userId)}`;
    return {
        todayWorkoutsKey: `mustmake_today_workouts${suffix}`,
        streakKey: `mustmake_streak${suffix}`
    };
}

function getWorkoutId(workout) {
    const id = workout?._id ?? workout?.id;
    return id == null ? "" : String(id);
}

function isTodayWorkout(workout) {
    if (!getWorkoutId(workout)) return false;
    if (!workout.date) return true;
    return String(workout.date).slice(0, 10) === getTodayDateString();
}

const workoutsById = new Map();
const boundWorkoutContainers = new WeakSet();
let todayWorkoutsState = [];
let todayMutationVersion = 0;

function updateStreakDisplayAndCache(streak) {
    if (streak == null) return;
    const numericStreak = Number(streak);
    if (!Number.isFinite(numericStreak)) return;

    const streakElement = document.getElementById("userStreak");
    if (streakElement) {
        streakElement.textContent = String(numericStreak);
    }

    const { streakKey } = getCacheKeys();
    sessionCache.write(streakKey, numericStreak);
}

function syncCachedTodayWorkouts(mutator) {
    const { todayWorkoutsKey } = getCacheKeys();
    if (!todayWorkoutsKey) return;

    const cached = sessionCache.read(todayWorkoutsKey);
    if (!Array.isArray(cached)) return;

    const nextCached = mutator(cached);
    if (Array.isArray(nextCached)) {
        sessionCache.write(todayWorkoutsKey, nextCached);
    }
}

async function refreshStreakFallback() {
    try {
        const response = await fetch(`${window.backend_url}/api/workouts/streaks`);
        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }
        if (!response.ok) return;
        const data = await response.json().catch(() => null);
        if (data?.streak != null) {
            updateStreakDisplayAndCache(data.streak);
        }
    } catch (error) {
        console.warn("Could not refresh workout streak.", error);
    }
}

function buildWorkoutRowInnerHTML(workout, workoutId) {
    if (!workoutId || !isTodayWorkout(workout)) {
        return `<div class="workout-main"><div class="workout-name">${escapeHTML(workout.exercise)}</div><div class="workout-details">${escapeHTML(formatWorkoutDetails(workout))}</div></div>`;
    }

    const actionsHTML = `<div class="workout-actions"><button type="button" class="workout-edit-btn" data-action="edit" aria-label="Edit ${escapeHTML(workout.exercise)}">Edit</button><button type="button" class="workout-delete-btn" data-action="delete" aria-label="Delete ${escapeHTML(workout.exercise)}">Delete</button></div>`;
    return `<div class="workout-main"><div class="workout-name">${escapeHTML(workout.exercise)}</div><div class="workout-details">${escapeHTML(formatWorkoutDetails(workout))}</div></div>${actionsHTML}`;
}

function bindWorkoutActions(container) {
    if (!container || boundWorkoutContainers.has(container)) return;
    boundWorkoutContainers.add(container);

    container.addEventListener("click", event => {
        const target = event.target;
        const button = target?.closest?.("button[data-action]");
        if (!button || !container.contains(button)) return;

        const row = button.closest("[data-workout-id]");
        const workoutId = row?.dataset?.workoutId;
        if (!workoutId) return;

        const workout = workoutsById.get(workoutId);
        if (!workout) return;

        if (button.dataset.action === "edit") {
            if (!isTodayWorkout(workout)) {
                row.querySelector(".workout-actions")?.remove();
                window.showToast?.("Only today's workouts can be edited.", { type: "warning" });
                return;
            }
            void openEditWorkoutDialog(workout, row, container, button);
        } else if (button.dataset.action === "delete") {
            if (!isTodayWorkout(workout)) {
                row.querySelector(".workout-actions")?.remove();
                window.showToast?.("Only today's workouts can be deleted.", { type: "warning" });
                return;
            }
            openDeleteWorkoutDialog(workout, row, container, button);
        }
    });
}

const FALLBACK_EXERCISE_CONFIGS = Object.freeze({
    "Push-ups": {
        name: "Push-ups",
        manualType: "sets-reps",
        variantLabel: "Push-up type",
        variants: ["Normal", "Incline", "Decline"],
        fields: [
            { name: "reps", label: "Reps", min: 1, max: 100, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 10, step: 1 }
        ]
    },
    "Pull-ups": {
        name: "Pull-ups",
        manualType: "sets-reps",
        fields: [
            { name: "reps", label: "Reps", min: 1, max: 50, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 10, step: 1 }
        ]
    },
    "Squats": {
        name: "Squats",
        manualType: "sets-reps",
        fields: [
            { name: "reps", label: "Reps", min: 1, max: 200, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 10, step: 1 }
        ]
    },
    "Plank": {
        name: "Plank",
        manualType: "duration",
        fields: [
            { name: "duration", label: "Duration (seconds)", min: 1, max: 360, step: 1 }
        ]
    },
    "Jumping Jacks": {
        name: "Jumping Jacks",
        manualType: "sets-reps",
        fields: [
            { name: "reps", label: "Reps", min: 1, max: 300, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 10, step: 1 }
        ]
    },
    "Skipping Rope": {
        name: "Skipping Rope",
        manualType: "jumps-duration",
        maxRatePerSecond: 8,
        fields: [
            { name: "amount", label: "Jumps", min: 1, max: 10000, step: 1 },
            { name: "durationMinutes", label: "Duration (minutes)", min: 0.1, max: 120, step: 0.1 }
        ]
    },
    "Running": {
        name: "Running",
        manualType: "distance-duration",
        maxSpeedKmh: 45,
        fields: [
            { name: "amount", label: "Distance (km)", min: 0.01, max: 100, step: 0.01 },
            { name: "durationMinutes", label: "Duration (minutes)", min: 0.1, max: 720, step: 0.1 }
        ]
    },
    "Walking": {
        name: "Walking",
        manualType: "distance-duration",
        maxSpeedKmh: 20,
        fields: [
            { name: "amount", label: "Distance (km)", min: 0.01, max: 50, step: 0.01 },
            { name: "durationMinutes", label: "Duration (minutes)", min: 0.1, max: 720, step: 0.1 }
        ]
    },
    "Cycling": {
        name: "Cycling",
        manualType: "distance-duration",
        maxSpeedKmh: 130,
        fields: [
            { name: "amount", label: "Distance (km)", min: 0.01, max: 250, step: 0.01 },
            { name: "durationMinutes", label: "Duration (minutes)", min: 0.1, max: 720, step: 0.1 }
        ]
    },
    "Swimming": {
        name: "Swimming",
        manualType: "distance-duration",
        maxSpeedKmh: 15,
        fields: [
            { name: "amount", label: "Distance (km)", min: 0.01, max: 25, step: 0.01 },
            { name: "durationMinutes", label: "Duration (minutes)", min: 0.1, max: 480, step: 0.1 }
        ]
    },
    "Biceps Curls": {
        name: "Biceps Curls",
        manualType: "weighted-sets-reps",
        fields: [
            { name: "weight", label: "Weight per hand (kg)", min: 0, max: 50, step: 0.5 },
            { name: "reps", label: "Reps", min: 1, max: 60, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 8, step: 1 }
        ]
    },
    "Shoulder Press": {
        name: "Shoulder Press",
        manualType: "weighted-sets-reps",
        fields: [
            { name: "weight", label: "Weight per hand (kg)", min: 0, max: 60, step: 0.5 },
            { name: "reps", label: "Reps", min: 1, max: 50, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 8, step: 1 }
        ]
    },
    "Lateral Raises": {
        name: "Lateral Raises",
        manualType: "weighted-sets-reps",
        fields: [
            { name: "weight", label: "Weight per hand (kg)", min: 0, max: 30, step: 0.5 },
            { name: "reps", label: "Reps", min: 1, max: 50, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 8, step: 1 }
        ]
    },
    "Triceps Extension": {
        name: "Triceps Extension",
        manualType: "weighted-sets-reps",
        fields: [
            { name: "weight", label: "Weight per hand (kg)", min: 0, max: 40, step: 0.5 },
            { name: "reps", label: "Reps", min: 1, max: 60, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 8, step: 1 }
        ]
    }
});

function inferExerciseConfig(workout) {
    if (FALLBACK_EXERCISE_CONFIGS[workout.exercise]) {
        return FALLBACK_EXERCISE_CONFIGS[workout.exercise];
    }

    if (workout.reps != null && workout.sets != null) {
        const fields = [
            { name: "reps", label: "Reps", min: 1, max: 100, step: 1 },
            { name: "sets", label: "Sets", min: 1, max: 10, step: 1 }
        ];
        if (workout.weight != null) {
            return {
                name: workout.exercise,
                manualType: "weighted-sets-reps",
                fields: [
                    { name: "weight", label: "Weight per hand (kg)", min: 0, max: 60, step: 0.5 },
                    ...fields
                ]
            };
        }
        return { name: workout.exercise, manualType: "sets-reps", fields };
    }

    if (workout.unit === "jumps") {
        return {
            name: workout.exercise,
            manualType: "jumps-duration",
            maxRatePerSecond: 8,
            fields: [
                { name: "amount", label: "Jumps", min: 1, max: 10000, step: 1 },
                { name: "durationMinutes", label: "Duration (minutes)", min: 0.1, max: 120, step: 0.1 }
            ]
        };
    }

    if (workout.unit === "km") {
        return {
            name: workout.exercise,
            manualType: "distance-duration",
            fields: [
                { name: "amount", label: "Distance (km)", min: 0.01, max: 100, step: 0.01 },
                { name: "durationMinutes", label: "Duration (minutes)", min: 0.1, max: 720, step: 0.1 }
            ]
        };
    }

    return {
        name: workout.exercise,
        manualType: "duration",
        fields: [
            { name: "duration", label: "Duration (seconds)", min: 1, max: 360, step: 1 }
        ]
    };
}

async function resolveExerciseConfig(workout) {
    if (typeof window.MUSTMAKE?.loadExerciseCatalog === "function") {
        try {
            const catalog = await window.MUSTMAKE.loadExerciseCatalog();
            const match = Array.isArray(catalog)
                ? catalog.find(item => item.name === workout.exercise)
                : null;
            if (match && Array.isArray(match.fields) && match.manualType) {
                return match;
            }
        } catch (error) {
            console.warn("Could not load exercise catalog for editing.", error);
        }
    }
    return inferExerciseConfig(workout);
}

function formatDurationMinutesForInput(durationSeconds) {
    if (durationSeconds == null) return "";
    const seconds = Number(durationSeconds);
    if (!Number.isFinite(seconds) || seconds <= 0) return "";
    const minutes = seconds / 60;
    return seconds % 6 === 0
        ? String(Number(minutes.toFixed(1)))
        : String(Number(minutes.toFixed(2)));
}

let editDialogState = null;
let deleteDialogState = null;
let editDialogOpenSeq = 0;

function ensureEditDialog() {
    if (editDialogState) return editDialogState;

    const dialog = document.createElement("dialog");
    dialog.className = "workout-dialog workout-edit-dialog";
    dialog.setAttribute("aria-labelledby", "workoutEditTitle");
    dialog.setAttribute("aria-modal", "true");
    dialog.innerHTML = `
        <form class="workout-dialog-form" novalidate>
            <div class="workout-dialog-header">
                <h2 id="workoutEditTitle">Edit workout</h2>
                <p id="workoutEditSubtitle" class="workout-dialog-subtitle"></p>
            </div>
            <div id="workoutEditFields" class="workout-dialog-fields"></div>
            <p id="workoutEditError" class="workout-dialog-error" role="alert" hidden></p>
            <div class="workout-dialog-actions">
                <button type="submit" class="workout-dialog-submit">Save</button>
            </div>
        </form>
        <p class="popup-cancel-hint" aria-hidden="true">Cancel</p>
    `;
    document.body.append(dialog);

    const form = dialog.querySelector("form");
    const title = dialog.querySelector("#workoutEditTitle");
    const subtitle = dialog.querySelector("#workoutEditSubtitle");
    const fieldsContainer = dialog.querySelector("#workoutEditFields");
    const errorElement = dialog.querySelector("#workoutEditError");
    const submitButton = dialog.querySelector(".workout-dialog-submit");

    const state = {
        dialog,
        form,
        title,
        subtitle,
        fieldsContainer,
        errorElement,
        submitButton,
        busy: false,
        activeContext: null
    };

    function closeDialog(restoreFocus = true) {
        if (state.busy) return;
        const trigger = state.activeContext?.trigger;
        state.activeContext = null;
        if (dialog.open) dialog.close();
        if (restoreFocus) trigger?.focus?.();
    }

    dialog.addEventListener("cancel", event => {
        if (state.busy) {
            event.preventDefault();
            return;
        }
        event.preventDefault();
        closeDialog(true);
    });
    dialog.addEventListener("click", event => {
        if (event.target === dialog) {
            closeDialog(true);
        }
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (state.busy || !state.activeContext) return;

        const { workout, config, row, container } = state.activeContext;
        if (!isTodayWorkout(workout)) {
            row?.querySelector?.(".workout-actions")?.remove?.();
            errorElement.textContent = "Only today's workouts can be edited.";
            errorElement.hidden = false;
            return;
        }

        const workoutId = getWorkoutId(workout);
        errorElement.hidden = true;
        errorElement.textContent = "";

        const built = buildEditPayload(config, form);
        if (!built.valid) {
            errorElement.textContent = built.message;
            errorElement.hidden = false;
            built.focusElement?.focus?.();
            return;
        }

        state.busy = true;
        submitButton.disabled = true;
        submitButton.textContent = "Saving…";
        const inputs = Array.from(fieldsContainer.querySelectorAll("input, select"));
        inputs.forEach(input => {
            input.disabled = true;
        });

        try {
            const response = await fetch(
                `${window.backend_url}/api/workouts/${encodeURIComponent(workoutId)}`,
                {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(built.payload)
                }
            );

            if (response.status === 401) {
                state.busy = false;
                if (dialog.open) dialog.close();
                await window.MUSTMAKE.logout();
                return;
            }

            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data?.workout) {
                throw new Error(data.message || "Could not update workout.");
            }

            const updatedWorkout = data.workout;
            applyEditedWorkout(workoutId, updatedWorkout, row, container, data.streak);

            state.busy = false;
            const editTrigger = row?.querySelector?.('[data-action="edit"]');
            state.activeContext = null;
            if (dialog.open) dialog.close();
            editTrigger?.focus?.();
            window.showToast?.("Workout updated.", { type: "success" });
        } catch (error) {
            console.error("Update workout error:", error);
            errorElement.textContent = error.message || "Could not update workout.";
            errorElement.hidden = false;
        } finally {
            state.busy = false;
            submitButton.disabled = false;
            submitButton.textContent = "Save";
            inputs.forEach(input => {
                input.disabled = false;
            });
        }
    });

    editDialogState = state;
    return state;
}

function isAlignedToStep(value, min, step) {
    if (!Number.isFinite(step) || step <= 0) return true;
    const steps = (value - min) / step;
    return Number.isFinite(steps) && Math.abs(steps - Math.round(steps)) < 1e-12;
}

function buildEditPayload(config, form) {
    const manualType = config.manualType;
    const payload = { exercise: config.name };

    if (Array.isArray(config.variants) && config.variants.length > 0) {
        const variantInput = form.elements.namedItem("variant");
        const rawVariant = variantInput?.value?.trim() ?? "";
        if (rawVariant === "") {
            payload.variant = null;
        } else if (config.variants.includes(rawVariant)) {
            payload.variant = rawVariant;
        } else {
            return {
                valid: false,
                message: `Select a valid ${(config.variantLabel || "type").toLowerCase()}.`,
                focusElement: variantInput
            };
        }
    }

    if (manualType === "sets-reps" || manualType === "weighted-sets-reps") {
        const repsInput = form.elements.namedItem("reps");
        const setsInput = form.elements.namedItem("sets");
        const repsField = config.fields?.find(field => field.name === "reps");
        const setsField = config.fields?.find(field => field.name === "sets");
        const minReps = repsField?.min ?? 1;
        const maxReps = repsField?.max ?? 100;
        const minSets = setsField?.min ?? 1;
        const maxSets = setsField?.max ?? 10;

        const reps = Number(repsInput?.value?.trim());
        const sets = Number(setsInput?.value?.trim());
        if (!Number.isSafeInteger(reps) || reps < minReps || reps > maxReps) {
            return {
                valid: false,
                message: `Reps must be a whole number between ${minReps} and ${maxReps}.`,
                focusElement: repsInput
            };
        }
        if (!Number.isSafeInteger(sets) || sets < minSets || sets > maxSets) {
            return {
                valid: false,
                message: `Sets must be a whole number between ${minSets} and ${maxSets}.`,
                focusElement: setsInput
            };
        }
        payload.reps = reps;
        payload.sets = sets;

        if (manualType === "weighted-sets-reps") {
            const weightInput = form.elements.namedItem("weight");
            const weightField = config.fields?.find(field => field.name === "weight");
            const minWeight = weightField?.min ?? 0;
            const maxWeight = weightField?.max ?? 60;
            const stepWeight = weightField?.step ?? 0.5;
            const rawWeight = weightInput?.value?.trim();
            const weight = rawWeight === "" ? NaN : Number(rawWeight);

            if (
                !Number.isFinite(weight) ||
                weight < minWeight ||
                weight > maxWeight ||
                !isAlignedToStep(weight, minWeight, stepWeight)
            ) {
                return {
                    valid: false,
                    message: `Weight must be between ${minWeight} and ${maxWeight} kg in ${stepWeight} kg increments.`,
                    focusElement: weightInput
                };
            }
            payload.weight = weight;
        }
        return { valid: true, payload };
    }

    if (manualType === "duration") {
        const durationInput = form.elements.namedItem("duration");
        const durationField = config.fields?.find(field => field.name === "duration");
        const minDuration = durationField?.min ?? 1;
        const maxDuration = durationField?.max ?? 360;
        const duration = Number(durationInput?.value?.trim());

        if (!Number.isSafeInteger(duration) || duration < minDuration || duration > maxDuration) {
            return {
                valid: false,
                message: `Duration must be a whole number between ${minDuration} and ${maxDuration} seconds.`,
                focusElement: durationInput
            };
        }
        payload.duration = duration;
        return { valid: true, payload };
    }

    if (manualType === "distance-duration") {
        const amountInput = form.elements.namedItem("amount");
        const durationInput = form.elements.namedItem("durationMinutes");
        const distanceField = config.fields?.find(field => field.name === "amount");
        const durationField = config.fields?.find(field => field.name === "durationMinutes");
        const minDistance = distanceField?.min ?? 0.01;
        const maxDistance = distanceField?.max ?? 100;
        const maxDurationMinutes = durationField?.max ?? 720;
        const maxDurationSeconds = Math.round(maxDurationMinutes * 60);
        const rawAmount = amountInput?.value?.trim();
        const amount = rawAmount === "" ? NaN : Number(rawAmount);

        if (!Number.isFinite(amount) || amount < minDistance || amount > maxDistance) {
            return {
                valid: false,
                message: `Distance must be between ${minDistance} and ${maxDistance} km.`,
                focusElement: amountInput
            };
        }

        const rawDurationMinutes = durationInput?.value?.trim() || "";
        let duration = null;
        if (rawDurationMinutes !== "") {
            const minutes = Number(rawDurationMinutes);
            const seconds = Math.round(minutes * 60);
            if (
                !Number.isFinite(minutes) ||
                minutes <= 0 ||
                !Number.isSafeInteger(seconds) ||
                seconds < 1 ||
                seconds > maxDurationSeconds
            ) {
                return {
                    valid: false,
                    message: `Duration must be up to ${maxDurationMinutes} minutes, or leave it blank.`,
                    focusElement: durationInput
                };
            }
            if (Number.isFinite(config.maxSpeedKmh)) {
                const speedKmh = amount / (seconds / 3600);
                if (speedKmh > config.maxSpeedKmh) {
                    return {
                        valid: false,
                        message: `${config.name} speed cannot exceed ${config.maxSpeedKmh} km/h for the entered distance and duration.`,
                        focusElement: durationInput
                    };
                }
            }
            duration = seconds;
        }

        payload.amount = amount;
        payload.duration = duration;
        payload.unit = "km";
        return { valid: true, payload };
    }

    if (manualType === "jumps-duration") {
        const amountInput = form.elements.namedItem("amount");
        const durationInput = form.elements.namedItem("durationMinutes");
        const jumpsField = config.fields?.find(field => field.name === "amount");
        const durationField = config.fields?.find(field => field.name === "durationMinutes");
        const minJumps = jumpsField?.min ?? 1;
        const maxJumps = jumpsField?.max ?? 10000;
        const maxDurationMinutes = durationField?.max ?? 120;
        const maxDurationSeconds = Math.round(maxDurationMinutes * 60);
        const jumps = Number(amountInput?.value?.trim());

        if (!Number.isSafeInteger(jumps) || jumps < minJumps || jumps > maxJumps) {
            return {
                valid: false,
                message: `Jumps must be a whole number between ${minJumps} and ${maxJumps}.`,
                focusElement: amountInput
            };
        }

        const rawDurationMinutes = durationInput?.value?.trim() || "";
        let duration = null;
        if (rawDurationMinutes !== "") {
            const minutes = Number(rawDurationMinutes);
            const seconds = Math.round(minutes * 60);
            if (
                !Number.isFinite(minutes) ||
                minutes <= 0 ||
                !Number.isSafeInteger(seconds) ||
                seconds < 1 ||
                seconds > maxDurationSeconds
            ) {
                return {
                    valid: false,
                    message: `Duration must be up to ${maxDurationMinutes} minutes, or leave it blank.`,
                    focusElement: durationInput
                };
            }
            if (Number.isFinite(config.maxRatePerSecond)) {
                const rate = jumps / seconds;
                if (rate > config.maxRatePerSecond) {
                    return {
                        valid: false,
                        message: `${config.name} rate cannot exceed ${config.maxRatePerSecond} jumps per second.`,
                        focusElement: durationInput
                    };
                }
            }
            duration = seconds;
        }

        payload.amount = jumps;
        payload.duration = duration;
        payload.unit = "jumps";
        return { valid: true, payload };
    }

    return { valid: false, message: "Editing this workout is not supported yet." };
}

async function openEditWorkoutDialog(workout, row, container, trigger) {
    if (!isTodayWorkout(workout)) {
        row?.querySelector?.(".workout-actions")?.remove?.();
        window.showToast?.("Only today's workouts can be edited.", { type: "warning" });
        return;
    }

    const state = ensureEditDialog();
    if (state.busy) return;

    const openSeq = ++editDialogOpenSeq;
    const config = await resolveExerciseConfig(workout);
    if (openSeq !== editDialogOpenSeq || state.busy) return;

    state.activeContext = { workout, config, row, container, trigger };

    state.title.textContent = `Edit ${workout.exercise}`;
    state.subtitle.textContent = workout.date
        ? formatDate(workout.date, { day: "numeric", month: "short", year: "numeric" })
        : "";
    state.errorElement.hidden = true;
    state.errorElement.textContent = "";

    const isOptionalDurationType =
        config.manualType === "jumps-duration" || config.manualType === "distance-duration";
    const hasVariants = Array.isArray(config.variants) && config.variants.length > 0;
    const variantHTML = hasVariants
        ? (() => {
              const currentVariant = typeof workout.variant === "string" &&
                  config.variants.includes(workout.variant)
                  ? workout.variant
                  : "";
              const variantLabel = config.variantLabel || "Type";
              const options = [
                  ...(currentVariant === ""
                      ? ['<option value="" selected>Not specified</option>']
                      : []),
                  ...config.variants.map(variant => `
                      <option value="${escapeHTML(variant)}"${currentVariant === variant ? " selected" : ""}>${escapeHTML(variant)}</option>
                  `)
              ].join("");
              return `
                  <div class="workout-dialog-field">
                      <label for="workoutEdit-variant">${escapeHTML(variantLabel)}</label>
                      <select id="workoutEdit-variant" name="variant">
                          ${options}
                      </select>
                  </div>
              `;
          })()
        : "";

    state.fieldsContainer.innerHTML = variantHTML + (config.fields || []).map(field => {
        const inputId = `workoutEdit-${field.name}`;
        let currentValue = "";
        let minAttr = field.min == null ? "" : `min="${escapeHTML(field.min)}"`;
        let maxAttr = field.max == null ? "" : `max="${escapeHTML(field.max)}"`;
        let stepAttr = field.step == null ? "" : `step="${escapeHTML(field.step)}"`;
        let requiredAttr = "required";
        let placeholderAttr = "";

        if (field.name === "durationMinutes") {
            currentValue = formatDurationMinutesForInput(workout.duration);
            minAttr = 'min="0.02"';
            stepAttr = 'step="any"';
            if (isOptionalDurationType) {
                requiredAttr = "";
                placeholderAttr = 'placeholder="Optional"';
            }
        } else if (workout[field.name] != null) {
            currentValue = String(workout[field.name]);
        }

        return `
            <div class="workout-dialog-field">
                <label for="${escapeHTML(inputId)}">${escapeHTML(field.label)}</label>
                <input
                    id="${escapeHTML(inputId)}"
                    name="${escapeHTML(field.name)}"
                    type="number"
                    value="${escapeHTML(currentValue)}"
                    ${minAttr}
                    ${maxAttr}
                    ${stepAttr}
                    ${placeholderAttr}
                    inputmode="${field.step === 1 ? "numeric" : "decimal"}"
                    ${requiredAttr}
                >
            </div>
        `;
    }).join("");

    if (!state.dialog.open) {
        state.dialog.showModal();
    }
    const firstInput = state.fieldsContainer.querySelector("input, select");
    firstInput?.focus?.();
    firstInput?.select?.();
}

function applyEditedWorkout(workoutId, updatedWorkout, row, container, streak) {
    todayMutationVersion += 1;
    workoutsById.set(workoutId, updatedWorkout);

    if (row) {
        const nameEl = row.querySelector(".workout-name");
        const detailsEl = row.querySelector(".workout-details");
        const editBtn = row.querySelector('[data-action="edit"]');
        const deleteBtn = row.querySelector('[data-action="delete"]');
        if (nameEl) nameEl.textContent = updatedWorkout.exercise;
        if (detailsEl) detailsEl.textContent = formatWorkoutDetails(updatedWorkout);
        if (editBtn) editBtn.setAttribute("aria-label", `Edit ${updatedWorkout.exercise}`);
        if (deleteBtn) deleteBtn.setAttribute("aria-label", `Delete ${updatedWorkout.exercise}`);
    }

    if (container?.id === "userWorkouts") {
        todayWorkoutsState = todayWorkoutsState.map(item =>
            getWorkoutId(item) === workoutId ? updatedWorkout : item
        );
        const { todayWorkoutsKey } = getCacheKeys();
        sessionCache.write(todayWorkoutsKey, todayWorkoutsState);
    } else {
        syncCachedTodayWorkouts(cached =>
            cached.map(item => (getWorkoutId(item) === workoutId ? updatedWorkout : item))
        );
    }

    if (streak != null) {
        updateStreakDisplayAndCache(streak);
    }
}

function ensureDeleteDialog() {
    if (deleteDialogState) return deleteDialogState;

    const dialog = document.createElement("dialog");
    dialog.className = "workout-dialog workout-delete-dialog";
    dialog.setAttribute("aria-labelledby", "workoutDeleteTitle");
    dialog.setAttribute("aria-describedby", "workoutDeleteMessage");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("tabindex", "-1");
    dialog.innerHTML = `
        <div class="workout-dialog-form">
            <div class="workout-dialog-header">
                <h2 id="workoutDeleteTitle">Delete workout?</h2>
                <p id="workoutDeleteMessage" class="workout-dialog-subtitle"></p>
            </div>
            <p id="workoutDeleteError" class="workout-dialog-error" role="alert" hidden></p>
            <div class="workout-dialog-actions">
                <button type="button" class="workout-dialog-confirm-delete">Delete</button>
            </div>
        </div>
        <p class="popup-cancel-hint" aria-hidden="true">Cancel</p>
    `;
    document.body.append(dialog);

    const messageElement = dialog.querySelector("#workoutDeleteMessage");
    const errorElement = dialog.querySelector("#workoutDeleteError");
    const confirmButton = dialog.querySelector(".workout-dialog-confirm-delete");

    const state = {
        dialog,
        messageElement,
        errorElement,
        confirmButton,
        busy: false,
        activeContext: null
    };

    function closeDialog(restoreFocus = true) {
        if (state.busy) return;
        const trigger = state.activeContext?.trigger;
        state.activeContext = null;
        if (dialog.open) dialog.close();
        if (restoreFocus) trigger?.focus?.();
    }

    dialog.addEventListener("cancel", event => {
        if (state.busy) {
            event.preventDefault();
            return;
        }
        event.preventDefault();
        closeDialog(true);
    });
    dialog.addEventListener("click", event => {
        if (event.target === dialog) {
            closeDialog(true);
        }
    });

    confirmButton.addEventListener("click", async () => {
        if (state.busy || !state.activeContext) return;

        const { workout, row, container } = state.activeContext;
        if (!isTodayWorkout(workout)) {
            row?.querySelector?.(".workout-actions")?.remove?.();
            errorElement.textContent = "Only today's workouts can be deleted.";
            errorElement.hidden = false;
            return;
        }

        const workoutId = getWorkoutId(workout);
        errorElement.hidden = true;
        errorElement.textContent = "";

        state.busy = true;
        confirmButton.disabled = true;
        confirmButton.textContent = "Deleting…";

        try {
            const response = await fetch(
                `${window.backend_url}/api/workouts/${encodeURIComponent(workoutId)}`,
                { method: "DELETE" }
            );

            if (response.status === 401) {
                state.busy = false;
                if (dialog.open) dialog.close();
                await window.MUSTMAKE.logout();
                return;
            }

            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.message || "Could not delete workout.");
            }

            await applyDeletedWorkout(workoutId, workout, row, container, data.streak);

            state.busy = false;
            state.activeContext = null;
            if (dialog.open) dialog.close();
            window.playDiscardSound?.();
            window.showToast?.("Workout deleted.", { type: "success" });
        } catch (error) {
            console.error("Delete workout error:", error);
            errorElement.textContent = error.message || "Could not delete workout.";
            errorElement.hidden = false;
        } finally {
            state.busy = false;
            confirmButton.disabled = false;
            confirmButton.textContent = "Delete";
        }
    });

    deleteDialogState = state;
    return state;
}

function openDeleteWorkoutDialog(workout, row, container, trigger) {
    if (!isTodayWorkout(workout)) {
        row?.querySelector?.(".workout-actions")?.remove?.();
        window.showToast?.("Only today's workouts can be deleted.", { type: "warning" });
        return;
    }

    editDialogOpenSeq += 1;
    const state = ensureDeleteDialog();
    if (state.busy) return;

    state.activeContext = { workout, row, container, trigger };
    const details = formatWorkoutDetails(workout);
    const summary = details ? `${workout.exercise} (${details})` : workout.exercise;
    const isOnlyTodayWorkout =
        container?.id === "userWorkouts" && todayWorkoutsState.length === 1;
    const isOnlyVisibleDayWorkout =
        container?.id === "history" &&
        row?.parentNode?.querySelectorAll?.(".history-workout")?.length === 1;

    if (isOnlyTodayWorkout) {
        state.messageElement.textContent =
            `Delete ${summary}? Todays streak dont count`;
    } else if (isOnlyVisibleDayWorkout) {
        state.messageElement.textContent =
            `Delete ${summary} `;
    } else {
        state.messageElement.textContent = `Delete ${summary}?`;
    }
    state.errorElement.hidden = true;
    state.errorElement.textContent = "";

    if (!state.dialog.open) {
        state.dialog.showModal();
    }
    state.dialog.focus?.();
}

async function applyDeletedWorkout(workoutId, workout, row, container, streak) {
    todayMutationVersion += 1;
    workoutsById.delete(workoutId);

    if (container?.id === "userWorkouts") {
        row?.remove();
        todayWorkoutsState = todayWorkoutsState.filter(
            item => getWorkoutId(item) !== workoutId
        );
        if (todayWorkoutsState.length === 0) {
            container.innerHTML = `<p class="no-workout">Another day , please grow </p>`;
        }

        const { todayWorkoutsKey } = getCacheKeys();
        sessionCache.write(todayWorkoutsKey, todayWorkoutsState);

        if (streak != null) {
            updateStreakDisplayAndCache(streak);
        } else {
            await refreshStreakFallback();
        }
        return;
    }

    if (container?.id === "history") {
        const dayEl = row?.parentNode;
        row?.remove();
        historyWorkoutCount = Math.max(0, historyWorkoutCount - 1);

        if (dayEl && dayEl.className === "history-day" && !dayEl.querySelector(".history-workout")) {
            const dateKey = dayEl.dataset?.date || String(workout.date || "");
            dayEl.remove();
            if (dateKey) historyDays.delete(dateKey);
        }

        syncCachedTodayWorkouts(cached =>
            cached.filter(item => getWorkoutId(item) !== workoutId)
        );

        if (streak != null) {
            updateStreakDisplayAndCache(streak);
        } else {
            await refreshStreakFallback();
        }

        if (historyDays.size === 0) {
            if (historyCursor) {
                void loadHistory(historyCursor);
            } else {
                container.innerHTML = `<p class="no-workout">No workouts recorded yet.</p>`;
            }
        }
    }
}

async function loadToday() {
    const userContainer = document.getElementById("userWorkouts");
    const personalDashboard = document.getElementById("personalDashboard");
    const guestCta = document.getElementById("guestCta");
    if (!personalDashboard || !userContainer) return;

    const user = getCurrentUser();
    if (!user) {
        window.location.replace("/");
        return;
    }
    const userId = getUserId(user);
    const cacheSuffix = userId ? `_${encodeURIComponent(userId)}` : null;
    const mutationVersionAtStart = todayMutationVersion;

    personalDashboard.hidden = false;
    if (guestCta) guestCta.hidden = true;

    const dateElement = document.getElementById("todayDate");
    const nameElement = document.getElementById("userName");
    if (dateElement) {
        dateElement.textContent = formatDate(getTodayDateString(), {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    }
    if (nameElement) {
        const greeting = "Hello";
        nameElement.textContent = `${greeting}, ${user.name || "athlete"}`;
    }

    const cachedWorkouts = sessionCache.read(
        cacheSuffix ? `mustmake_today_workouts${cacheSuffix}` : null
    );
    if (Array.isArray(cachedWorkouts)) {
        displayTodayWorkouts(userContainer, cachedWorkouts);
    }
    const cachedStreak = sessionCache.read(
        cacheSuffix ? `mustmake_streak${cacheSuffix}` : null
    );
    const streakElement = document.getElementById("userStreak");
    if (streakElement && Number.isFinite(cachedStreak)) {
        streakElement.textContent = cachedStreak;
    }

    try {
        const response = await fetch(`${window.backend_url}/api/workouts/dashboard`);
        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }
        if (!response.ok) throw new Error("Failed to load workouts");

        const data = await response.json();
        if (mutationVersionAtStart !== todayMutationVersion) return;

        const workouts = Array.isArray(data.workouts) ? data.workouts : [];
        const streak = Number(data.streak) || 0;

        sessionCache.write(
            cacheSuffix ? `mustmake_today_workouts${cacheSuffix}` : null,
            workouts
        );
        sessionCache.write(
            cacheSuffix ? `mustmake_streak${cacheSuffix}` : null,
            streak
        );

        displayTodayWorkouts(userContainer, workouts);
        if (streakElement) {
            streakElement.textContent = streak;
        }
    } catch (error) {
        console.error("Today's workouts error:", error);
        if (!Array.isArray(cachedWorkouts)) {
            userContainer.replaceChildren();
            window.showToast("Your workout data could not be loaded.", {
                type: "error",
                action: { label: "Browse exercises", href: "/doit" }
            });
        } else {
            window.showToast("Could not refresh your workout data. Showing saved data.", { type: "warning" });
        }
    }
}

function displayTodayWorkouts(container, workouts) {
    bindWorkoutActions(container);
    const safeWorkouts = Array.isArray(workouts) ? workouts : [];
    todayWorkoutsState = safeWorkouts.slice();

    if (safeWorkouts.length === 0) {
        container.innerHTML = `<p class="no-workout">Another day , please grow </p>`;
        return;
    }

    container.innerHTML = "";
    safeWorkouts.forEach(workout => {
        const workoutId = getWorkoutId(workout);
        const mutable = Boolean(workoutId && isTodayWorkout(workout));
        if (mutable) workoutsById.set(workoutId, workout);

        const item = document.createElement("div");
        item.className = "workout-item";
        if (mutable) item.dataset.workoutId = workoutId;
        item.innerHTML = buildWorkoutRowInnerHTML(workout, workoutId);
        container.appendChild(item);
    });
}

const historyDays = new Map();
let historyWorkoutCount = 0;
let historyCursor = null;
let historyLoading = false;
let historyLoadMoreButton = null;

function renderHistory(historyContainer, workouts) {
    if (historyWorkoutCount === 0 && workouts.length === 0) {
        historyContainer.innerHTML = `<p class="no-workout">No workouts recorded yet.</p>`;
        return;
    }

    if (historyWorkoutCount === 0) historyContainer.replaceChildren();

    const grouped = new Map();
    workouts.forEach(workout => {
        const date = String(workout.date || "");
        if (!grouped.has(date)) grouped.set(date, []);
        grouped.get(date).push(workout);
    });

    historyLoadMoreButton?.remove();
    historyLoadMoreButton = null;

    const newDays = document.createDocumentFragment();
    grouped.forEach((dayWorkouts, date) => {
        let workoutsHTML = "";
        dayWorkouts.forEach(workout => {
            const workoutId = getWorkoutId(workout);
            const mutable = Boolean(workoutId && isTodayWorkout(workout));
            if (mutable) workoutsById.set(workoutId, workout);
            const idAttr = mutable ? ` data-workout-id="${escapeHTML(workoutId)}"` : "";
            workoutsHTML += `<div class="history-workout"${idAttr}>${buildWorkoutRowInnerHTML(workout, workoutId)}</div>`;
        });

        const existingDay = historyDays.get(date);
        if (existingDay) {
            existingDay.insertAdjacentHTML("beforeend", workoutsHTML);
            return;
        }

        const day = document.createElement("div");
        day.className = "history-day";
        day.dataset.date = date;
        day.innerHTML =
            `<div class="history-date">${escapeHTML(formatDate(date))}</div>` +
            workoutsHTML;
        historyDays.set(date, day);
        newDays.appendChild(day);
    });

    historyContainer.appendChild(newDays);
    historyWorkoutCount += workouts.length;

    if (historyCursor) {
        historyLoadMoreButton = document.createElement("button");
        historyLoadMoreButton.type = "button";
        historyLoadMoreButton.className = "main-button history-load-more";
        historyLoadMoreButton.textContent = "Load older workouts";
        historyLoadMoreButton.addEventListener("click", () => loadHistory(historyCursor));
        historyContainer.appendChild(historyLoadMoreButton);
    }
}

async function loadHistory(cursor = null) {
    const historyContainer = document.getElementById("history");
    if (!historyContainer || historyLoading) return;

    if (!window.MUSTMAKE.hasSignedInUser()) {
        window.location.href = "/login";
        return;
    }

    bindWorkoutActions(historyContainer);
    historyLoading = true;
    const loadToast = cursor
        ? window.showToast("Loading older workouts…", { type: "loading" })
        : null;
    const query = new URLSearchParams({ limit: "25" });
    if (cursor) query.set("cursor", cursor);

    try {
        const response = await fetch(`${window.backend_url}/api/workouts/history?${query}`);

        if (response.status === 401) {
            loadToast?.dismiss();
            await window.MUSTMAKE.logout();
            return;
        }

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.message || `Could not load history (HTTP ${response.status}).`);
        }

        // Support the previous backend response while frontend/backend deploys
        // are rolling out independently.
        const page = Array.isArray(data)
            ? { workouts: data, nextCursor: null }
            : data;
        if (!Array.isArray(page.workouts)) {
            throw new Error("History response was invalid. Please update the backend and try again.");
        }

        historyCursor = page.nextCursor || null;
        renderHistory(historyContainer, page.workouts);
        loadToast?.dismiss();
    } catch (error) {
        console.error(error);
        if (historyWorkoutCount === 0) {
            historyContainer.replaceChildren();
            if (loadToast?.element.isConnected) {
                loadToast.update(error.message || "Could not load workout history.", { type: "error" });
            } else {
                window.showToast(error.message || "Could not load workout history.", { type: "error" });
            }
        } else {
            if (loadToast?.element.isConnected) {
                loadToast.update(error.message || "Could not load older workouts.", { type: "error" });
            } else {
                window.showToast(error.message || "Could not load older workouts.", { type: "error" });
            }
        }
    } finally {
        historyLoading = false;
    }
}

if (document.getElementById("personalDashboard")) loadToday();
if (document.getElementById("history")) loadHistory();
