const { isPlainObject, parseWorkoutNumber } = require("../utils/validation");
const exercises = require("../config/exercises.json");

const exercisesByName = new Map(
    exercises.map(exercise => [exercise.name, exercise])
);

function invalid(message) {
    return { valid: false, status: 400, message };
}

function parseOptionalDuration(duration) {
    return duration == null || duration === ""
        ? { valid: true, value: null }
        : parseWorkoutNumber(duration, { integer: true, min: 1 });
}

function parseAddWorkout(body) {
    if (!isPlainObject(body)) {
        return invalid("Workout data must be an object.");
    }

    const { exercise, reps, sets, weight, amount, duration } = body;
    const config = exercisesByName.get(exercise);
    const manualType = config?.manualType;

    if (typeof exercise !== "string" || !manualType) {
        return invalid("Select a supported exercise.");
    }

    const workoutValues = {
        reps: null,
        sets: null,
        weight: null,
        amount: null,
        duration: null,
        unit: null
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
                !Number.isInteger((parsedWeight.value - minWeight) / weightStep)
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
        const maxDuration = durationField?.max ?? 900;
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
        const parsedDistance = parseWorkoutNumber(amount, {
            min: distanceField?.min,
            max: distanceField?.max
        });
        const parsedDuration = parseOptionalDuration(duration);

        if (!parsedDistance.valid || !parsedDuration.valid) {
            return invalid(
                `Distance must be between ${distanceField?.min} and ${distanceField?.max} km, with a valid duration.`
            );
        }
        workoutValues.amount = parsedDistance.value;
        workoutValues.duration = parsedDuration.value;
        workoutValues.unit = "km";
    } else if (manualType === "jumps-duration") {
        const parsedJumps = parseWorkoutNumber(amount, {
            integer: true,
            min: 1
        });
        const parsedDuration = parseOptionalDuration(duration);

        if (!parsedJumps.valid || !parsedDuration.valid) {
            return invalid("Enter a positive jump count and a valid duration.");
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
        values: workoutValues,
        date:
            typeof body.date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
                ? body.date.trim()
                : null
    };
}

module.exports = { parseAddWorkout };
