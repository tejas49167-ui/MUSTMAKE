(function () {
    "use strict";

    function inferExerciseConfig(workout) {
        if (workout.reps != null && workout.sets != null) {
            const repsMax = Math.max(100, Number(workout.reps) || 0);
            const setsMax = Math.max(10, Number(workout.sets) || 0);
            const fields = [
                { name: "reps", label: "Reps", min: 1, max: repsMax, step: 1 },
                { name: "sets", label: "Sets", min: 1, max: setsMax, step: 1 }
            ];
            if (workout.weight != null) {
                return {
                    name: workout.exercise,
                    manualType: "weighted-sets-reps",
                    fields: [
                        {
                            name: "weight",
                            label: "Weight per hand (kg)",
                            min: 0,
                            max: Math.max(60, Number(workout.weight) || 0),
                            step: 0.5
                        },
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
                fields: [
                    {
                        name: "amount",
                        label: "Jumps",
                        min: 1,
                        max: Math.max(10000, Number(workout.amount) || 0),
                        step: 1
                    },
                    {
                        name: "durationMinutes",
                        label: "Duration (minutes)",
                        min: 0.1,
                        max: Math.max(120, Number(workout.duration) / 60 || 0),
                        step: 0.1
                    }
                ]
            };
        }

        if (workout.unit === "km") {
            return {
                name: workout.exercise,
                manualType: "distance-duration",
                fields: [
                    {
                        name: "amount",
                        label: "Distance (km)",
                        min: 0.01,
                        max: Math.max(100, Number(workout.amount) || 0),
                        step: 0.01
                    },
                    {
                        name: "durationMinutes",
                        label: "Duration (minutes)",
                        min: 0.1,
                        max: Math.max(720, Number(workout.duration) / 60 || 0),
                        step: 0.1
                    }
                ]
            };
        }

        return {
            name: workout.exercise,
            manualType: "duration",
            fields: [
                {
                    name: "duration",
                    label: "Duration (seconds)",
                    min: 1,
                    max: Math.max(360, Number(workout.duration) || 0),
                    step: 1
                }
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
                console.warn(
                    "Could not load exercise catalog for editing.",
                    error
                );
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

    function isAlignedToStep(value, min, step) {
        if (!Number.isFinite(step) || step <= 0) return true;
        const steps = (value - min) / step;
        return (
            Number.isFinite(steps) &&
            Math.abs(steps - Math.round(steps)) < 1e-12
        );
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
            const repsField = config.fields?.find(
                field => field.name === "reps"
            );
            const setsField = config.fields?.find(
                field => field.name === "sets"
            );
            const minReps = repsField?.min ?? 1;
            const maxReps = repsField?.max ?? 100;
            const minSets = setsField?.min ?? 1;
            const maxSets = setsField?.max ?? 10;

            const reps = Number(repsInput?.value?.trim());
            const sets = Number(setsInput?.value?.trim());
            if (
                !Number.isSafeInteger(reps) ||
                reps < minReps ||
                reps > maxReps
            ) {
                return {
                    valid: false,
                    message: `Reps must be a whole number between ${minReps} and ${maxReps}.`,
                    focusElement: repsInput
                };
            }
            if (
                !Number.isSafeInteger(sets) ||
                sets < minSets ||
                sets > maxSets
            ) {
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
                const weightField = config.fields?.find(
                    field => field.name === "weight"
                );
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
            const durationField = config.fields?.find(
                field => field.name === "duration"
            );
            const minDuration = durationField?.min ?? 1;
            const maxDuration = durationField?.max ?? 360;
            const duration = Number(durationInput?.value?.trim());

            if (
                !Number.isSafeInteger(duration) ||
                duration < minDuration ||
                duration > maxDuration
            ) {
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
            const distanceField = config.fields?.find(
                field => field.name === "amount"
            );
            const durationField = config.fields?.find(
                field => field.name === "durationMinutes"
            );
            const minDistance = distanceField?.min ?? 0.01;
            const maxDistance = distanceField?.max ?? 100;
            const maxDurationMinutes = durationField?.max ?? 720;
            const maxDurationSeconds = Math.round(maxDurationMinutes * 60);
            const rawAmount = amountInput?.value?.trim();
            const amount = rawAmount === "" ? NaN : Number(rawAmount);

            if (
                !Number.isFinite(amount) ||
                amount < minDistance ||
                amount > maxDistance
            ) {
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
            const jumpsField = config.fields?.find(
                field => field.name === "amount"
            );
            const durationField = config.fields?.find(
                field => field.name === "durationMinutes"
            );
            const minJumps = jumpsField?.min ?? 1;
            const maxJumps = jumpsField?.max ?? 10000;
            const maxDurationMinutes = durationField?.max ?? 120;
            const maxDurationSeconds = Math.round(maxDurationMinutes * 60);
            const jumps = Number(amountInput?.value?.trim());

            if (
                !Number.isSafeInteger(jumps) ||
                jumps < minJumps ||
                jumps > maxJumps
            ) {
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

        return {
            valid: false,
            message: "Editing this workout is not supported yet."
        };
    }

    window.MUSTMAKE = window.MUSTMAKE || {};
    window.MUSTMAKE.workoutEditing = {
        resolveExerciseConfig,
        formatDurationMinutesForInput,
        buildEditPayload
    };
})();
