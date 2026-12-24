(function () {
    "use strict";

    function isAlignedToStep(value, min, step) {
        if (!Number.isFinite(step) || step <= 0) return true;
        const steps = (value - min) / step;
        return (
            Number.isFinite(steps) &&
            Math.abs(steps - Math.round(steps)) < 1e-12
        );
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

            if (
                field.name === "weight" &&
                !isAlignedToStep(number, min, field.step ?? 0.5)
            ) {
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

    window.MUSTMAKE = window.MUSTMAKE || {};
    window.MUSTMAKE.exerciseForm = {
        validateManualForm,
        buildWorkoutPayload,
        getManualFormValues
    };
})();
