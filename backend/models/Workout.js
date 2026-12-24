const mongoose = require("mongoose");
const { getDateString, isValidDateString } = require("../utils/date");
const exercises = require("../config/exercises.json");

function maxFieldValue(fieldName, fallback) {
    const values = exercises
        .flatMap(exercise => exercise.fields || [])
        .filter(field => field.name === fieldName && Number.isFinite(field.max))
        .map(field => field.max);
    return values.length ? Math.max(...values) : fallback;
}

const MAX_REPS = maxFieldValue("reps", 300);
const MAX_SETS = maxFieldValue("sets", 10);
const MAX_WEIGHT = maxFieldValue("weight", 60);
const MAX_AMOUNT = maxFieldValue("amount", 10000);
const MAX_DURATION_SECONDS = Math.max(
    maxFieldValue("duration", 360),
    Math.round(maxFieldValue("durationMinutes", 720) * 60)
);

function allExerciseVariants() {
    return [
        ...new Set(
            exercises.flatMap(exercise =>
                Array.isArray(exercise.variants) ? exercise.variants : []
            )
        )
    ];
}

const workoutSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        exercise: {
            type: String,
            required: true,
            enum: exercises.map(exercise => exercise.name)
        },

        reps: {
            type: Number,
            min: 1,
            max: MAX_REPS,
            default: null
        },

        sets: {
            type: Number,
            min: 1,
            max: MAX_SETS,
            default: null
        },

        weight: {
            type: Number,
            min: 0,
            max: MAX_WEIGHT,
            default: null
        },

        amount: {
            type: Number,
            min: 0.01,
            max: MAX_AMOUNT,
            default: null
        },

        duration: {
            type: Number,
            min: 1,
            max: MAX_DURATION_SECONDS,
            default: null
        },

        unit: {
            type: String,
            enum: [null, "km", "jumps"],
            default: null
        },

        variant: {
            type: String,
            enum: allExerciseVariants(),
            default: null
        },

        date: {
            type: String,
            required: true,
            trim: true,
            validate: [
                {
                    validator: isValidDateString,
                    message: "Date must be in YYYY-MM-DD format."
                },
                {
                    validator(value) {
                        return (
                            !isValidDateString(value) ||
                            value.trim() <= getDateString()
                        );
                    },
                    message: "Workout date cannot be in the future."
                }
            ]
        }
    },
    {
        timestamps: true
    }
);

workoutSchema.index({ user: 1, date: -1, createdAt: -1, _id: -1 });
workoutSchema.index({ user: 1, createdAt: 1 });

module.exports = mongoose.model("Workout", workoutSchema);
