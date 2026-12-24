const {
    isAlignedToStep,
    isPlainObject,
    parseWorkoutNumber
} = require("../utils/validation");
const { getDateString, isValidDateString } = require("../utils/date");
const exercises = require("../config/exercises.json");

const exercisesByName = new Map(
    exercises.map(exercise => [exercise.name, exercise])
);

function invalid(message) {
    return { valid: false, status: 400, message };
}

function parseOptionalDuration(duration, maxDurationSeconds = Infinity) {
    return duration == null || duration === ""
        ? { valid: true, value: null }
        : parseWorkoutNumber(duration, {
              integer: true,
              min: 1,
              max: maxDurationSeconds
          });
}

function getMaxDurationSeconds(config) {
    const durationMinutesField = config.fields?.find(
        field => field.name === "durationMinutes"
    );
    return durationMinutesField?.max != null
        ? Math.round(durationMinutesField.max * 60)
        : Infinity;
}

function parseExerciseVariant(config, variant) {
    const variants = Array.isArray(config?.variants) ? config.variants : [];
    if (variants.length === 0 || variant === undefined || variant === null) {
        return { valid: true, value: null };
    }
    if (typeof variant !== "string") {
        const label = config.variantLabel || "Type";
        return invalid(`${label} must be one of: ${variants.join(", ")}.`);
    }
    const trimmed = variant.trim();
    const matched = variants.find(
        option => option.toLowerCase() === trimmed.toLowerCase()
    );
    if (!matched) {
        const label = config.variantLabel || "Type";
        return invalid(`${label} must be one of: ${variants.join(", ")}.`);
    }
    return { valid: true, value: matched };
}

function parseWorkoutFields(exercise, rawValues) {
    const { reps, sets, weight, amount, duration, variant } = rawValues;
    const config = exercisesByName.get(exercise);
    const manualType = config?.manualType;

    if (typeof exercise !== "string" || !manualType) {
        return invalid("Select a supported exercise.");
    }

    const parsedVariant = parseExerciseVariant(config, variant);
    if (!parsedVariant.valid) {
        return parsedVariant;
    }

    const workoutValues = {
        reps: null,
        sets: null,
        weight: null,
        amount: null,
        duration: null,
        unit: null,
        variant: parsedVariant.value
    };

    if (manualType === "sets-reps" || manualType === "weighted-sets-reps") {
        const repsField = config.fields?.find(field => field.name === "reps");
        const setsField = config.fields?.find(field => field.name === "sets");
        const parsedReps = parseWorkoutNumber(reps, {
            integer: repsField?.step === 1,
            min: repsField?.min,
            max: repsField?.max
        });
        const parsedSets = parseWorkoutNumber(sets, {
            integer: setsField?.step === 1,
            min: setsField?.min,
            max: setsField?.max
        });
        if (
            !parsedReps.valid ||
            !parsedSets.valid ||
            !Number.isSafeInteger(parsedReps.value * parsedSets.value)
        ) {
            return invalid(
                `Reps must be between ${repsField?.min} and ${repsField?.max}, and sets between ${setsField?.min} and ${setsField?.max}.`
            );
        }

        workoutValues.reps = parsedReps.value;
        workoutValues.sets = parsedSets.value;

        if (manualType === "weighted-sets-reps") {
            const weightField = config.fields?.find(
                field => field.name === "weight"
            );
            const minWeight = weightField?.min ?? 0;
            const maxWeight = weightField?.max ?? 60;
            const weightStep = weightField?.step ?? 0.5;
            const parsedWeight = parseWorkoutNumber(weight, {
                min: minWeight,
                max: maxWeight
            });

            if (
                !parsedWeight.valid ||
                !isAlignedToStep(parsedWeight.value, minWeight, weightStep)
            ) {
                return invalid(
                    `Weight must be between ${minWeight} and ${maxWeight} kg in ${weightStep} kg increments.`
                );
            }
            workoutValues.weight = parsedWeight.value;
        }
    } else if (manualType === "duration") {
        const durationField = config.fields?.find(
            field => field.name === "duration"
        );
        const minDuration = durationField?.min ?? 1;
        const maxDuration = durationField?.max ?? 360;
        const parsedDuration = parseWorkoutNumber(duration, {
            integer: true,
            min: minDuration,
            max: maxDuration
        });

        if (!parsedDuration.valid) {
            return invalid(
                `Duration must be between ${minDuration} and ${maxDuration} seconds.`
            );
        }
        workoutValues.duration = parsedDuration.value;
    } else if (manualType === "distance-duration") {
        const distanceField = config.fields?.find(
            field => field.name === "amount"
        );
        const durationMinutesField = config.fields?.find(
            field => field.name === "durationMinutes"
        );
        const maxDurationSeconds = getMaxDurationSeconds(config);
        const parsedDistance = parseWorkoutNumber(amount, {
            min: distanceField?.min,
            max: distanceField?.max
        });
        const parsedDuration = parseOptionalDuration(
            duration,
            maxDurationSeconds
        );

        if (!parsedDistance.valid || !parsedDuration.valid) {
            const durationLimitText =
                durationMinutesField?.max != null
                    ? ` and duration up to ${durationMinutesField.max} minutes`
                    : "";
            return invalid(
                `Distance must be between ${distanceField?.min} and ${distanceField?.max} km${durationLimitText}.`
            );
        }

        if (
            parsedDuration.value != null &&
            Number.isFinite(config.maxSpeedKmh)
        ) {
            const speedKmh =
                parsedDistance.value / (parsedDuration.value / 3600);
            if (speedKmh > config.maxSpeedKmh) {
                return invalid(
                    `${exercise} speed cannot exceed ${config.maxSpeedKmh} km/h for the entered distance and duration.`
                );
            }
        }

        workoutValues.amount = parsedDistance.value;
        workoutValues.duration = parsedDuration.value;
        workoutValues.unit = "km";
    } else if (manualType === "jumps-duration") {
        const jumpsField = config.fields?.find(
            field => field.name === "amount"
        );
        const durationMinutesField = config.fields?.find(
            field => field.name === "durationMinutes"
        );
        const minJumps = jumpsField?.min ?? 1;
        const maxJumps = jumpsField?.max ?? 10000;
        const maxDurationSeconds = getMaxDurationSeconds(config);
        const parsedJumps = parseWorkoutNumber(amount, {
            integer: true,
            min: minJumps,
            max: maxJumps
        });
        const parsedDuration = parseOptionalDuration(
            duration,
            maxDurationSeconds
        );

        if (!parsedJumps.valid || !parsedDuration.valid) {
            const durationLimitText =
                durationMinutesField?.max != null
                    ? ` and duration up to ${durationMinutesField.max} minutes`
                    : "";
            return invalid(
                `Jumps must be a whole number between ${minJumps} and ${maxJumps}${durationLimitText}.`
            );
        }

        if (
            parsedDuration.value != null &&
            Number.isFinite(config.maxRatePerSecond)
        ) {
            const ratePerSecond = parsedJumps.value / parsedDuration.value;
            if (ratePerSecond > config.maxRatePerSecond) {
                return invalid(
                    `${exercise} rate cannot exceed ${config.maxRatePerSecond} jumps per second.`
                );
            }
        }

        workoutValues.amount = parsedJumps.value;
        workoutValues.duration = parsedDuration.value;
        workoutValues.unit = "jumps";
    } else {
        return invalid("This exercise does not support manual entry yet.");
    }

    return {
        valid: true,
        exercise,
        values: workoutValues
    };
}

function resolveToday(options) {
    return isValidDateString(options?.today)
        ? options.today.trim()
        : getDateString();
}

function parseAddWorkout(body, options = {}) {
    if (!isPlainObject(body)) {
        return invalid("Workout data must be an object.");
    }

    const parsed = parseWorkoutFields(body.exercise, body);
    if (!parsed.valid) return parsed;

    let date = null;
    if (body.date !== undefined && body.date !== null) {
        if (!isValidDateString(body.date)) {
            return invalid("Date must be in YYYY-MM-DD format.");
        }
        date = body.date.trim();
        if (date > resolveToday(options)) {
            return invalid("Workout date cannot be in the future.");
        }
    }

    return {
        ...parsed,
        date
    };
}

function parseUpdateWorkout(body, existingWorkout = {}, options = {}) {
    if (!isPlainObject(body)) {
        return invalid("Workout data must be an object.");
    }

    const exercise =
        body.exercise !== undefined ? body.exercise : existingWorkout.exercise;
    const sameExercise = exercise === existingWorkout.exercise;
    const pickField = fieldName =>
        body[fieldName] !== undefined
            ? body[fieldName]
            : sameExercise
              ? existingWorkout[fieldName]
              : undefined;

    const parsed = parseWorkoutFields(exercise, {
        reps: pickField("reps"),
        sets: pickField("sets"),
        weight: pickField("weight"),
        amount: pickField("amount"),
        duration: pickField("duration"),
        variant: pickField("variant")
    });
    if (!parsed.valid) return parsed;

    let date = existingWorkout.date || null;
    if (body.date !== undefined) {
        if (!isValidDateString(body.date)) {
            return invalid("Date must be in YYYY-MM-DD format.");
        }
        date = body.date.trim();
        if (date > resolveToday(options)) {
            return invalid("Workout date cannot be in the future.");
        }
    }

    return {
        ...parsed,
        date
    };
}

module.exports = { parseAddWorkout, parseUpdateWorkout };
