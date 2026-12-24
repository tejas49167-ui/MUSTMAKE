const User = require("../models/User");
const Workout = require("../models/Workout");
const {
    calculateStreak,
    getDateString,
    isValidDateString,
    previousDateString
} = require("../utils/date");

async function getWorkoutStreak(
    userId,
    today = getDateString(),
    userModelOrDependencies = User
) {
    let userModel = User;
    let workoutModel = userModelOrDependencies === User ? Workout : null;

    if (userModelOrDependencies) {
        if (
            userModelOrDependencies.userModel ||
            userModelOrDependencies.UserModel
        ) {
            userModel =
                userModelOrDependencies.userModel ||
                userModelOrDependencies.UserModel;
            workoutModel =
                userModelOrDependencies.workoutModel ||
                userModelOrDependencies.WorkoutModel ||
                null;
        } else if (typeof userModelOrDependencies.findById === "function") {
            userModel = userModelOrDependencies;
        } else if (typeof userModelOrDependencies.distinct === "function") {
            // Fallback if a Workout model mock was passed directly
            const workoutDates = await userModelOrDependencies.distinct(
                "date",
                {
                    user: userId,
                    date: {
                        $lte: `${today}\uffff`,
                        $regex: /^\d{4}-\d{2}-\d{2}/
                    }
                }
            );
            return calculateStreak(workoutDates, today);
        }
    }

    const userQuery = userModel
        .findById(userId)
        .select("streak lastWorkoutDate");
    const user =
        typeof userQuery?.lean === "function"
            ? await userQuery.lean()
            : await userQuery;

    if (
        !user ||
        !user.lastWorkoutDate ||
        !isValidDateString(user.lastWorkoutDate)
    ) {
        return 0;
    }

    const lastWorkoutDate = user.lastWorkoutDate.trim();
    if (lastWorkoutDate > today) {
        if (workoutModel) {
            const recalculated = await recalculateUserStreak(userId, today, {
                userModel,
                workoutModel
            });
            return recalculated.streak;
        }
        return 0;
    }

    const yesterday = previousDateString(today);
    if (lastWorkoutDate < yesterday) {
        return 0;
    }

    return user.streak || 0;
}

async function recordWorkoutStreak(userId, workoutDate, dependencies = {}) {
    const userModel = dependencies.userModel || dependencies.UserModel || User;
    const workoutModel =
        dependencies.workoutModel || dependencies.WorkoutModel || Workout;
    const today = dependencies.today || getDateString();

    if (isValidDateString(workoutDate) && workoutDate.trim() === today) {
        const yesterday = previousDateString(today);
        const userQuery = userModel
            .findById(userId)
            .select("streak lastWorkoutDate");
        const user =
            typeof userQuery?.lean === "function"
                ? await userQuery.lean()
                : await userQuery;

        if (user && (!user.lastWorkoutDate || user.lastWorkoutDate <= today)) {
            let nextStreak = user.streak || 0;
            if (user.lastWorkoutDate === today) {
                if (nextStreak < 1) nextStreak = 1;
            } else if (user.lastWorkoutDate === yesterday) {
                nextStreak = (user.streak || 0) + 1;
            } else {
                nextStreak = 1;
            }

            await userModel.updateOne(
                { _id: userId },
                { $set: { streak: nextStreak, lastWorkoutDate: today } }
            );

            return { streak: nextStreak, lastWorkoutDate: today };
        }
    }

    return recalculateUserStreak(userId, today, { userModel, workoutModel });
}

async function recalculateUserStreak(
    userId,
    today = getDateString(),
    dependencies = {}
) {
    const userModel = dependencies.userModel || dependencies.UserModel || User;
    const workoutModel =
        dependencies.workoutModel || dependencies.WorkoutModel || Workout;

    const latestWorkoutQuery = workoutModel.findOne({
        user: userId,
        date: { $lte: today, $regex: /^\d{4}-\d{2}-\d{2}$/ }
    });
    const latestWorkout = await latestWorkoutQuery
        .select("date")
        .sort({ date: -1 })
        .lean();

    let currentDate = today;
    let hasWorkout = await workoutModel.exists({
        user: userId,
        date: currentDate
    });
    if (!hasWorkout) {
        currentDate = previousDateString(today);
        hasWorkout = currentDate
            ? await workoutModel.exists({ user: userId, date: currentDate })
            : false;
    }

    let streak = 0;
    let firstMatchedDate = null;
    while (currentDate && hasWorkout) {
        if (!firstMatchedDate) firstMatchedDate = currentDate;
        streak += 1;
        currentDate = previousDateString(currentDate);
        hasWorkout = currentDate
            ? await workoutModel.exists({ user: userId, date: currentDate })
            : false;
    }

    const latestValidDate =
        isValidDateString(latestWorkout?.date) &&
        latestWorkout.date.trim() <= today
            ? latestWorkout.date.trim()
            : null;
    const lastWorkoutDate = latestValidDate || firstMatchedDate || null;

    await userModel.updateOne(
        { _id: userId },
        { $set: { streak, lastWorkoutDate } }
    );

    return { streak, lastWorkoutDate };
}

module.exports = {
    getWorkoutStreak,
    recordWorkoutStreak,
    recalculateUserStreak
};
