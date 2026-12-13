const mongoose = require("mongoose");
const Workout = require("../models/Workout");
const connectDB = require("../config/database");
const { getDateString } = require("../utils/date");
const { parseAddWorkout } = require("../schemas/workout.schemas");
const { getWorkoutHistoryPage } = require("../services/workout-history.service");
const {
    getWorkoutStreak,
    recordWorkoutStreak,
    recalculateUserStreak
} = require("../services/workout-streak.service");
const { logFailure } = require("../utils/safe-log");

const addWorkout = async (req, res) => {
    try {
        const parsed = parseAddWorkout(req.body);
        if (!parsed.valid) {
            return res.status(parsed.status).json({ message: parsed.message });
        }

        await connectDB();
        const workoutDate = parsed.date || getDateString();

        const workout = await Workout.create({
            user: req.userId,
            exercise: parsed.exercise,
            ...parsed.values,
            date: workoutDate
        });

        await recordWorkoutStreak(req.userId, workoutDate);

        return res.status(201).json(workout);
    } catch (error) {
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
        return res.status(500).json({ message: "Could not load dashboard data." });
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
        const page = await getWorkoutHistoryPage(req.userId, req.query);
        if (page.invalidCursor) {
            return res.status(400).json({ message: "Invalid workout history cursor." });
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

const deleteWorkout = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: "Invalid workout ID." });
        }

        await connectDB();
        const workout = await Workout.findOneAndDelete({
            _id: req.params.id,
            user: req.userId
        });

        if (!workout) {
            return res.status(404).json({ message: "Workout not found." });
        }

        await recalculateUserStreak(req.userId);

        return res.json({ success: true });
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
    deleteWorkout
};
