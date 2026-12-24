const express = require("express");
const auth = require("../middleware/auth");
const {
    workoutCreateRateLimit,
    workoutModifyRateLimit
} = require("../middleware/rate-limit");
const workoutController = require("../controllers/workout.controller");

const router = express.Router();

router.post(
    "/api/workouts",
    auth,
    workoutCreateRateLimit,
    workoutController.addWorkout
);
router.get("/api/workouts/dashboard", auth, workoutController.getDashboard);
router.get("/api/workouts/today", auth, workoutController.getTodayWorkouts);
router.get("/api/workouts/streaks", auth, workoutController.getStreak);
router.get("/api/workouts/history", auth, workoutController.getWorkoutHistory);
router.put(
    "/api/workouts/:id",
    auth,
    workoutModifyRateLimit,
    workoutController.updateWorkout
);
router.delete(
    "/api/workouts/:id",
    auth,
    workoutModifyRateLimit,
    workoutController.deleteWorkout
);

module.exports = router;
