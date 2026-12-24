const mongoose = require("mongoose");
const Workout = require("../models/Workout");
const connectDB = require("../config/database");
const { getDateString } = require("../utils/date");
const {
    parseAddWorkout,
    parseUpdateWorkout
} = require("../schemas/workout.schemas");
const {
    getWorkoutHistoryPage
} = require("../services/workout-history.service");
const {
    getWorkoutStreak,
    recordWorkoutStreak,
    recalculateUserStreak
} = require("../services/workout-streak.service");
const { logFailure } = require("../utils/safe-log");

const addWorkout = async (req, res) => {
    try {
        const today = getDateString();
        const parsed = parseAddWorkout(req.body, { today });
        if (!parsed.valid) {
            return res.status(parsed.status).json({ message: parsed.message });
        }

        await connectDB();
        const workoutDate = parsed.date || today;

        const workout = await Workout.create({
            user: req.userId,
            exercise: parsed.exercise,
            ...parsed.values,
            date: workoutDate
        });

        await recordWorkoutStreak(req.userId, workoutDate);

        return res.status(201).json(workout);
    } catch (error) {
        if (error?.name === "ValidationError") {
            const firstMessage = Object.values(error.errors || {})[0]?.message;
            return res
                .status(400)
                .json({ message: firstMessage || "Invalid workout data." });
        }
        logFailure("Save workout failed.", error);
        return res.status(500).json({ message: "Could not save workout." });
    }
};

const getDashboard = async (req, res) => {
    try {
        await connectDB();
        const today = getDateString();
        const [workouts, streak] = await Promise.all([
            Workout.find({
                user: req.userId,
                date: today
            })
                .sort({ createdAt: -1 })
                .lean(),
            getWorkoutStreak(req.userId, today)
        ]);

        return res.json({ workouts, streak });
    } catch (error) {
        logFailure("Load dashboard failed.", error);
        return res
            .status(500)
            .json({ message: "Could not load dashboard data." });
    }
};

const getTodayWorkouts = async (req, res) => {
    try {
        await connectDB();
        const workouts = await Workout.find({
            user: req.userId,
            date: getDateString()
        })
            .sort({ createdAt: -1 })
            .lean();

        return res.json(workouts);
    } catch (error) {
        logFailure("Load today's workouts failed.", error);
        return res.status(500).json({ message: "Could not load workouts." });
    }
};

const getStreak = async (req, res) => {
    try {
        await connectDB();
        const streak = await getWorkoutStreak(req.userId, getDateString());
        return res.json({ streak });
    } catch (error) {
        logFailure("Load streak failed.", error);
        return res.status(500).json({ message: "Could not load streak." });
    }
};

const getWorkoutHistory = async (req, res) => {
    try {
        await connectDB();
        const page = await getWorkoutHistoryPage(req.userId, req.query, {
            includeId: true
        });
        if (page.invalidCursor) {
            return res
                .status(400)
                .json({ message: "Invalid workout history cursor." });
        }

        return res.json({
            workouts: page.workouts,
            nextCursor: page.nextCursor
        });
    } catch (error) {
        logFailure("Load workout history failed.", error);
        return res.status(500).json({ message: "Could not load history." });
    }
};

async function findOwnedTodayWorkout(req, res, actionVerb) {
    if (!mongoose.isValidObjectId(req.params.id)) {
        res.status(400).json({ message: "Invalid workout ID." });
        return null;
    }

    await connectDB();
    const existingQuery = Workout.findOne({
        _id: req.params.id,
        user: req.userId
    });
    const existingWorkout =
        typeof existingQuery?.lean === "function"
            ? await existingQuery.lean()
            : await existingQuery;

    if (!existingWorkout) {
        res.status(404).json({ message: "Workout not found." });
        return null;
    }

    const today = getDateString();
    if (existingWorkout.date !== today) {
        res.status(403).json({
            message: `Only today's workouts can be ${actionVerb}.`
        });
        return null;
    }

    return { existingWorkout, today };
}

const updateWorkout = async (req, res) => {
    try {
        const target = await findOwnedTodayWorkout(req, res, "edited");
        if (!target) return;

        const { existingWorkout, today } = target;
        const parsed = parseUpdateWorkout(req.body, existingWorkout, { today });
        if (!parsed.valid) {
            return res.status(parsed.status).json({ message: parsed.message });
        }

        if (parsed.date && parsed.date !== today) {
            return res.status(403).json({
                message: "Only today's workouts can be edited."
            });
        }

        const updateQuery = Workout.findOneAndUpdate(
            {
                _id: req.params.id,
                user: req.userId,
                date: today
            },
            {
                $set: {
                    exercise: parsed.exercise,
                    ...parsed.values
                }
            },
            {
                returnDocument: "after",
                runValidators: true
            }
        );
        const workout =
            typeof updateQuery?.lean === "function"
                ? await updateQuery.lean()
                : await updateQuery;

        if (!workout) {
            return res.status(404).json({ message: "Workout not found." });
        }

        const streak = await getWorkoutStreak(req.userId, today);

        return res.json({ workout, streak });
    } catch (error) {
        if (error?.name === "ValidationError") {
            const firstMessage = Object.values(error.errors || {})[0]?.message;
            return res
                .status(400)
                .json({ message: firstMessage || "Invalid workout data." });
        }
        logFailure("Update workout failed.", error);
        return res.status(500).json({ message: "Could not update workout." });
    }
};

const deleteWorkout = async (req, res) => {
    try {
        const target = await findOwnedTodayWorkout(req, res, "deleted");
        if (!target) return;

        const { today } = target;
        const workout = await Workout.findOneAndDelete({
            _id: req.params.id,
            user: req.userId,
            date: today
        });

        if (!workout) {
            return res.status(404).json({ message: "Workout not found." });
        }

        const { streak } = await recalculateUserStreak(req.userId, today);

        return res.json({ success: true, streak });
    } catch (error) {
        logFailure("Delete workout failed.", error);
        return res.status(500).json({ message: "Could not delete workout." });
    }
};

module.exports = {
    addWorkout,
    getDashboard,
    getTodayWorkouts,
    getStreak,
    getWorkoutHistory,
    updateWorkout,
    deleteWorkout
};
