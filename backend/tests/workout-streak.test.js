const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/User");
const Competition = require("../models/Competition");
const mongoose = require("mongoose");
const {
    getWorkoutStreak,
    recordWorkoutStreak,
    recalculateUserStreak
} = require("../services/workout-streak.service");
const { getDateString, previousDateString } = require("../utils/date");

// Set readyState after models are compiled so connectDB() passes in unit tests
mongoose.connection.readyState = 1;
if (!process.env.MONGO_URI) {
    process.env.MONGO_URI = "mongodb://127.0.0.1:27017/test-workout-streak";
}

test("User model defines streak and lastWorkoutDate with proper defaults", () => {
    const user = new User({
        name: "Test Athlete",
        email: "athlete@test.com"
    });

    assert.equal(user.streak, 0);
    assert.equal(user.lastWorkoutDate, null);
});

test("workout creation for today updates streak and lastWorkoutDate in O(1)", async () => {
    const today = "2026-11-25";
    const yesterday = "2026-11-24";
    const older = "2026-11-20";

    // Case 1: First workout ever (lastWorkoutDate is null) -> reset to 1
    {
        let updatedFields = null;
        const fakeUserModel = {
            findById() {
                return {
                    select: () => ({ streak: 0, lastWorkoutDate: null })
                };
            },
            async updateOne(filter, update) {
                updatedFields = update.$set;
            }
        };

        const result = await recordWorkoutStreak("user-1", today, {
            userModel: fakeUserModel,
            today
        });

        assert.equal(result.streak, 1);
        assert.equal(result.lastWorkoutDate, today);
        assert.deepEqual(updatedFields, { streak: 1, lastWorkoutDate: today });
    }

    // Case 2: Workout when lastWorkoutDate was yesterday -> increment streak
    {
        let updatedFields = null;
        const fakeUserModel = {
            findById() {
                return {
                    select: () => ({ streak: 4, lastWorkoutDate: yesterday })
                };
            },
            async updateOne(filter, update) {
                updatedFields = update.$set;
            }
        };

        const result = await recordWorkoutStreak("user-1", today, {
            userModel: fakeUserModel,
            today
        });

        assert.equal(result.streak, 5);
        assert.equal(result.lastWorkoutDate, today);
        assert.deepEqual(updatedFields, { streak: 5, lastWorkoutDate: today });
    }

    // Case 3: Second workout today (lastWorkoutDate is already today) -> keep streak
    {
        let updatedFields = null;
        const fakeUserModel = {
            findById() {
                return {
                    select: () => ({ streak: 5, lastWorkoutDate: today })
                };
            },
            async updateOne(filter, update) {
                updatedFields = update.$set;
            }
        };

        const result = await recordWorkoutStreak("user-1", today, {
            userModel: fakeUserModel,
            today
        });

        assert.equal(result.streak, 5);
        assert.equal(result.lastWorkoutDate, today);
        assert.deepEqual(updatedFields, { streak: 5, lastWorkoutDate: today });
    }

    // Case 4: Broken streak (lastWorkoutDate older than yesterday) -> reset to 1
    {
        let updatedFields = null;
        const fakeUserModel = {
            findById() {
                return {
                    select: () => ({ streak: 10, lastWorkoutDate: older })
                };
            },
            async updateOne(filter, update) {
                updatedFields = update.$set;
            }
        };

        const result = await recordWorkoutStreak("user-1", today, {
            userModel: fakeUserModel,
            today
        });

        assert.equal(result.streak, 1);
        assert.equal(result.lastWorkoutDate, today);
        assert.deepEqual(updatedFields, { streak: 1, lastWorkoutDate: today });
    }
});

test("backdated workout creation and workout deletion recalculate streak accurately and update User", async () => {
    const today = "2026-11-25";
    let updatedUser = null;

    const fakeUserModel = {
        async updateOne(filter, update) {
            updatedUser = update.$set;
        }
    };

    const checkedDates = [];
    const fakeWorkoutModel = {
        dates: ["2026-11-23", "2026-11-24", "2026-11-25"],
        findOne() {
            const query = {
                select() {
                    return query;
                },
                sort() {
                    return query;
                },
                lean: async () => ({
                    date: [...fakeWorkoutModel.dates].sort().at(-1)
                })
            };
            return query;
        },
        async exists({ date }) {
            checkedDates.push(date);
            return fakeWorkoutModel.dates.includes(date);
        }
    };

    const result = await recalculateUserStreak("user-1", today, {
        userModel: fakeUserModel,
        workoutModel: fakeWorkoutModel
    });

    assert.equal(result.streak, 3);
    assert.equal(result.lastWorkoutDate, "2026-11-25");
    assert.deepEqual(updatedUser, { streak: 3, lastWorkoutDate: "2026-11-25" });
    assert.deepEqual(checkedDates, [
        "2026-11-25",
        "2026-11-24",
        "2026-11-23",
        "2026-11-22"
    ]);

    // After deleting today's workout:
    checkedDates.length = 0;
    fakeWorkoutModel.dates = ["2026-11-23", "2026-11-24"];
    const afterDelete = await recalculateUserStreak("user-1", today, {
        userModel: fakeUserModel,
        workoutModel: fakeWorkoutModel
    });

    assert.equal(afterDelete.streak, 2);
    assert.equal(afterDelete.lastWorkoutDate, "2026-11-24");
    assert.deepEqual(updatedUser, { streak: 2, lastWorkoutDate: "2026-11-24" });
    assert.deepEqual(checkedDates, [
        "2026-11-25",
        "2026-11-24",
        "2026-11-23",
        "2026-11-22"
    ]);

    // After deleting all workouts:
    fakeWorkoutModel.dates = [];
    const afterDeleteAll = await recalculateUserStreak("user-1", today, {
        userModel: fakeUserModel,
        workoutModel: fakeWorkoutModel
    });

    assert.equal(afterDeleteAll.streak, 0);
    assert.equal(afterDeleteAll.lastWorkoutDate, null);
    assert.deepEqual(updatedUser, { streak: 0, lastWorkoutDate: null });
});

test("getWorkoutStreak reads from User and returns 0 if lastWorkoutDate is older than yesterday", async () => {
    const today = "2026-11-25";
    const yesterday = "2026-11-24";
    const older = "2026-11-23";

    // Case 1: lastWorkoutDate is today
    {
        const fakeUserModel = {
            findById() {
                return {
                    select: () => ({ streak: 7, lastWorkoutDate: today })
                };
            }
        };
        const streak = await getWorkoutStreak("user-1", today, fakeUserModel);
        assert.equal(streak, 7);
    }

    // Case 2: lastWorkoutDate is yesterday (streak alive)
    {
        const fakeUserModel = {
            findById() {
                return {
                    select: () => ({ streak: 7, lastWorkoutDate: yesterday })
                };
            }
        };
        const streak = await getWorkoutStreak("user-1", today, fakeUserModel);
        assert.equal(streak, 7);
    }

    // Case 3: lastWorkoutDate is older than yesterday -> streak expired, return 0
    {
        const fakeUserModel = {
            findById() {
                return {
                    select: () => ({ streak: 7, lastWorkoutDate: older })
                };
            }
        };
        const streak = await getWorkoutStreak("user-1", today, fakeUserModel);
        assert.equal(streak, 0);
    }

    // Case 4: user not found or has null lastWorkoutDate -> return 0
    {
        const fakeUserModel = {
            findById() {
                return {
                    select: () => null
                };
            }
        };
        const streak = await getWorkoutStreak("user-1", today, fakeUserModel);
        assert.equal(streak, 0);
    }
});

test("backfillUserStreaks calculates and writes streaks and lastWorkoutDate for all users", async () => {
    const { backfillUserStreaks } = require("../scripts/backfill-user-streaks");
    const today = "2026-11-25";

    const mockUsers = [{ _id: "user-1" }, { _id: "user-2" }];

    let bulkWrittenOps = [];
    const mockUserCollection = {
        bulkWrite: async ops => {
            bulkWrittenOps.push(...ops);
        }
    };

    const mockWorkoutModel = {
        distinct: async (field, query) => {
            if (query.user === "user-1") {
                return ["2026-11-24", "2026-11-25"];
            }
            return [];
        }
    };

    const result = await backfillUserStreaks({
        skipConnect: true,
        users: mockUsers,
        userCollection: mockUserCollection,
        workoutModel: mockWorkoutModel,
        today
    });

    assert.equal(result.updatedCount, 2);
    assert.equal(bulkWrittenOps.length, 2);

    assert.deepEqual(bulkWrittenOps[0], {
        updateOne: {
            filter: { _id: "user-1" },
            update: {
                $set: {
                    streak: 2,
                    lastWorkoutDate: "2026-11-25"
                }
            }
        }
    });

    assert.deepEqual(bulkWrittenOps[1], {
        updateOne: {
            filter: { _id: "user-2" },
            update: {
                $set: {
                    streak: 0,
                    lastWorkoutDate: null
                }
            }
        }
    });
});

test("getDashboard returns today's workouts and cached streak in a single response", async t => {
    const { getDashboard } = require("../controllers/workout.controller");
    const Workout = require("../models/Workout");

    const originalFind = Workout.find;
    const originalUserFindById = User.findById;

    const mockWorkouts = [
        {
            _id: "workout-1",
            exercise: "Squats",
            reps: 20,
            sets: 3,
            date: getDateString()
        }
    ];

    Workout.find = query => {
        assert.equal(query.user, "user-1");
        assert.equal(query.date, getDateString());
        return {
            sort: () => ({
                lean: async () => mockWorkouts
            })
        };
    };

    User.findById = id => {
        assert.equal(id, "user-1");
        return {
            select: () => ({
                lean: async () => ({
                    streak: 5,
                    lastWorkoutDate: getDateString()
                })
            })
        };
    };

    t.after(() => {
        Workout.find = originalFind;
        User.findById = originalUserFindById;
    });

    const response = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };

    await getDashboard({ userId: "user-1" }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.workouts, mockWorkouts);
    assert.equal(response.body.streak, 5);
});

test("deleteWorkout updates streak correspondingly when deleting the first workout of the day", async t => {
    const workoutController = require("../controllers/workout.controller");
    const Workout = require("../models/Workout");
    const today = getDateString();
    const yesterday = previousDateString(today);
    const twoDaysAgo = previousDateString(yesterday);

    const originalCreate = Workout.create;
    const originalFindOne = Workout.findOne;
    const originalFindOneAndDelete = Workout.findOneAndDelete;
    const originalExists = Workout.exists;
    const originalUserFindById = User.findById;
    const originalUserUpdateOne = User.updateOne;

    let userState = { _id: "user-1", streak: 0, lastWorkoutDate: null };
    let workouts = [];

    Workout.create = async doc => {
        const created = {
            _id: new mongoose.Types.ObjectId(),
            ...doc
        };
        workouts.push(created);
        return created;
    };
    Workout.findOne = filter => {
        const query = {
            select() {
                return query;
            },
            sort() {
                return query;
            },
            lean: async () => {
                if (filter._id) {
                    const match = workouts.find(
                        w =>
                            String(w._id) === String(filter._id) &&
                            w.user === filter.user
                    );
                    return match ? { ...match } : null;
                }
                const latest = workouts
                    .filter(w => w.user === filter.user)
                    .sort((a, b) => b.date.localeCompare(a.date))[0];
                return latest ? { date: latest.date } : null;
            }
        };
        return query;
    };
    Workout.findOneAndDelete = async filter => {
        const idx = workouts.findIndex(
            w =>
                String(w._id) === String(filter._id) &&
                w.user === filter.user &&
                (!filter.date || w.date === filter.date)
        );
        if (idx === -1) return null;
        return workouts.splice(idx, 1)[0];
    };
    Workout.exists = async filter => {
        return workouts.some(
            w => w.user === filter.user && w.date === filter.date
        );
    };
    User.findById = () => ({
        select: () => ({
            lean: async () => ({ ...userState })
        })
    });
    User.updateOne = async (_filter, update) => {
        userState = { ...userState, ...update.$set };
    };

    t.after(() => {
        Workout.create = originalCreate;
        Workout.findOne = originalFindOne;
        Workout.findOneAndDelete = originalFindOneAndDelete;
        Workout.exists = originalExists;
        User.findById = originalUserFindById;
        User.updateOne = originalUserUpdateOne;
    });

    const createResponseStub = () => ({
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    });

    // Scenario A: Streak 0 -> log first workout today (1) -> delete it -> streak back to 0
    const addRes1 = createResponseStub();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: { exercise: "Push-ups", reps: 15, sets: 2 }
        },
        addRes1
    );
    assert.equal(addRes1.statusCode, 201);
    assert.equal(userState.streak, 1);
    assert.equal(userState.lastWorkoutDate, today);

    const delRes1 = createResponseStub();
    await workoutController.deleteWorkout(
        {
            userId: "user-1",
            params: { id: String(addRes1.body._id) }
        },
        delRes1
    );
    assert.equal(delRes1.statusCode, 200);
    assert.deepEqual(delRes1.body, { success: true, streak: 0 });
    assert.equal(userState.streak, 0);
    assert.equal(userState.lastWorkoutDate, null);

    // Scenario B: Existing 2-day streak ending yesterday -> log first today (3) -> log second today (3) -> delete one (3) -> delete remaining (2)
    workouts = [
        {
            _id: new mongoose.Types.ObjectId(),
            user: "user-1",
            exercise: "Squats",
            reps: 20,
            sets: 2,
            date: twoDaysAgo
        },
        {
            _id: new mongoose.Types.ObjectId(),
            user: "user-1",
            exercise: "Squats",
            reps: 20,
            sets: 2,
            date: yesterday
        }
    ];
    userState = { _id: "user-1", streak: 2, lastWorkoutDate: yesterday };

    const addToday1 = createResponseStub();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: { exercise: "Push-ups", reps: 12, sets: 3 }
        },
        addToday1
    );
    assert.equal(userState.streak, 3);
    assert.equal(userState.lastWorkoutDate, today);

    const addToday2 = createResponseStub();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: { exercise: "Plank", duration: 60 }
        },
        addToday2
    );
    assert.equal(userState.streak, 3);

    const delOneToday = createResponseStub();
    await workoutController.deleteWorkout(
        {
            userId: "user-1",
            params: { id: String(addToday2.body._id) }
        },
        delOneToday
    );
    assert.equal(delOneToday.statusCode, 200);
    assert.deepEqual(delOneToday.body, { success: true, streak: 3 });

    const delLastToday = createResponseStub();
    await workoutController.deleteWorkout(
        {
            userId: "user-1",
            params: { id: String(addToday1.body._id) }
        },
        delLastToday
    );
    assert.equal(delLastToday.statusCode, 200);
    assert.deepEqual(delLastToday.body, { success: true, streak: 2 });
    assert.equal(userState.streak, 2);
    assert.equal(userState.lastWorkoutDate, yesterday);

    // Scenario C: Attempting to delete yesterday's or day-before-yesterday's workout is rejected
    const delYesterday = createResponseStub();
    await workoutController.deleteWorkout(
        {
            userId: "user-1",
            params: { id: String(workouts[1]._id) }
        },
        delYesterday
    );
    assert.equal(delYesterday.statusCode, 403);
    assert.equal(
        delYesterday.body.message,
        "Only today's workouts can be deleted."
    );
    assert.equal(workouts.length, 2);
    assert.equal(userState.streak, 2);

    const delTwoDaysAgo = createResponseStub();
    await workoutController.deleteWorkout(
        {
            userId: "user-1",
            params: { id: String(workouts[0]._id) }
        },
        delTwoDaysAgo
    );
    assert.equal(delTwoDaysAgo.statusCode, 403);
    assert.equal(
        delTwoDaysAgo.body.message,
        "Only today's workouts can be deleted."
    );
    assert.equal(workouts.length, 2);
    assert.equal(userState.streak, 2);
});

test("updateWorkout edits only today's owned workout and rejects editing past days", async t => {
    const workoutController = require("../controllers/workout.controller");
    const Workout = require("../models/Workout");
    const today = getDateString();
    const yesterday = previousDateString(today);
    const dayBeforeYesterday = previousDateString(yesterday);
    const todayWorkoutId = new mongoose.Types.ObjectId();
    const yesterdayWorkoutId = new mongoose.Types.ObjectId();
    const olderWorkoutId = new mongoose.Types.ObjectId();

    const originalFindOne = Workout.findOne;
    const originalFindOneAndUpdate = Workout.findOneAndUpdate;
    const originalUserFindById = User.findById;

    let storedTodayWorkout = {
        _id: todayWorkoutId,
        user: "user-1",
        exercise: "Biceps Curls",
        weight: 5,
        reps: 10,
        sets: 2,
        amount: null,
        duration: null,
        unit: null,
        date: today
    };
    const storedWorkouts = new Map([
        [String(todayWorkoutId), storedTodayWorkout],
        [
            String(yesterdayWorkoutId),
            {
                _id: yesterdayWorkoutId,
                user: "user-1",
                exercise: "Squats",
                reps: 15,
                sets: 2,
                date: yesterday
            }
        ],
        [
            String(olderWorkoutId),
            {
                _id: olderWorkoutId,
                user: "user-1",
                exercise: "Push-ups",
                reps: 20,
                sets: 2,
                date: dayBeforeYesterday
            }
        ]
    ]);
    let updateCalled = false;

    Workout.findOne = async filter => {
        const match = storedWorkouts.get(String(filter._id));
        if (match && match.user === filter.user) {
            return { ...match };
        }
        return null;
    };
    Workout.findOneAndUpdate = async (filter, update) => {
        updateCalled = true;
        if (
            String(filter._id) !== String(todayWorkoutId) ||
            filter.user !== "user-1" ||
            filter.date !== today
        ) {
            return null;
        }
        storedTodayWorkout = { ...storedTodayWorkout, ...update.$set };
        return { ...storedTodayWorkout };
    };
    User.findById = () => ({
        select: () => ({
            lean: async () => ({ streak: 3, lastWorkoutDate: today })
        })
    });

    t.after(() => {
        Workout.findOne = originalFindOne;
        Workout.findOneAndUpdate = originalFindOneAndUpdate;
        User.findById = originalUserFindById;
    });

    const createResponseStub = () => ({
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    });

    // Editing today's workout succeeds
    const editRes = createResponseStub();
    await workoutController.updateWorkout(
        {
            userId: "user-1",
            params: { id: String(todayWorkoutId) },
            body: {
                exercise: "Biceps Curls",
                weight: 7.5,
                reps: 12,
                sets: 3,
                user: "attacker"
            }
        },
        editRes
    );

    assert.equal(editRes.statusCode, 200);
    assert.equal(updateCalled, true);
    assert.equal(editRes.body.streak, 3);
    assert.equal(editRes.body.workout.weight, 7.5);
    assert.equal(editRes.body.workout.reps, 12);
    assert.equal(editRes.body.workout.sets, 3);
    assert.equal(editRes.body.workout.user, "user-1");

    // Editing yesterday's workout is rejected
    updateCalled = false;
    const yesterdayRes = createResponseStub();
    await workoutController.updateWorkout(
        {
            userId: "user-1",
            params: { id: String(yesterdayWorkoutId) },
            body: { reps: 25, sets: 3 }
        },
        yesterdayRes
    );

    assert.equal(yesterdayRes.statusCode, 403);
    assert.equal(
        yesterdayRes.body.message,
        "Only today's workouts can be edited."
    );
    assert.equal(updateCalled, false);

    // Editing day-before-yesterday's workout is rejected
    const olderRes = createResponseStub();
    await workoutController.updateWorkout(
        {
            userId: "user-1",
            params: { id: String(olderWorkoutId) },
            body: { reps: 30, sets: 3 }
        },
        olderRes
    );

    assert.equal(olderRes.statusCode, 403);
    assert.equal(olderRes.body.message, "Only today's workouts can be edited.");
    assert.equal(updateCalled, false);

    // Changing today's workout date to yesterday is rejected
    const changeDateRes = createResponseStub();
    await workoutController.updateWorkout(
        {
            userId: "user-1",
            params: { id: String(todayWorkoutId) },
            body: { date: yesterday }
        },
        changeDateRes
    );

    assert.equal(changeDateRes.statusCode, 403);
    assert.equal(
        changeDateRes.body.message,
        "Only today's workouts can be edited."
    );
    assert.equal(updateCalled, false);
});

test("workout and competition endpoints preserve and project push-up variants", async t => {
    const workoutController = require("../controllers/workout.controller");
    const competitionController = require("../controllers/competition.controller");
    const Workout = require("../models/Workout");
    const today = getDateString();
    const workoutId = new mongoose.Types.ObjectId();

    const originalCreate = Workout.create;
    const originalFindOne = Workout.findOne;
    const originalFindOneAndUpdate = Workout.findOneAndUpdate;
    const originalFind = Workout.find;
    const originalUserFindById = User.findById;
    const originalUserUpdateOne = User.updateOne;
    const originalCompetitionFind = Competition.find;
    const originalCompetitionCountDocuments = Competition.countDocuments;

    let createdDoc = null;
    let storedWorkout = null;
    let selectedCompetitionFields = null;

    Workout.create = async doc => {
        createdDoc = { _id: workoutId, ...doc };
        storedWorkout = { ...createdDoc };
        return createdDoc;
    };
    Workout.findOne = async () => (storedWorkout ? { ...storedWorkout } : null);
    Workout.findOneAndUpdate = async (_filter, update) => {
        storedWorkout = { ...storedWorkout, ...update.$set };
        return { ...storedWorkout };
    };
    Workout.find = () => ({
        select(fields) {
            selectedCompetitionFields = fields;
            return this;
        },
        sort() {
            return this;
        },
        lean: async () => [storedWorkout]
    });
    User.findById = () => ({
        select: () => ({
            lean: async () => ({ streak: 1, lastWorkoutDate: today })
        })
    });
    User.updateOne = async () => {};
    Competition.countDocuments = async () => 1;
    Competition.find = () => ({
        populate() {
            return this;
        },
        sort() {
            return this;
        },
        skip() {
            return this;
        },
        limit: async () => [
            {
                competitor: {
                    _id: "user-1",
                    name: "Athlete",
                    username: "athlete",
                    profilePicture: null,
                    isPrivate: false
                }
            }
        ]
    });

    t.after(() => {
        Workout.create = originalCreate;
        Workout.findOne = originalFindOne;
        Workout.findOneAndUpdate = originalFindOneAndUpdate;
        Workout.find = originalFind;
        User.findById = originalUserFindById;
        User.updateOne = originalUserUpdateOne;
        Competition.find = originalCompetitionFind;
        Competition.countDocuments = originalCompetitionCountDocuments;
    });

    const createResponseStub = () => ({
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    });

    const addRes = createResponseStub();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: {
                exercise: "Push-ups",
                variant: "Decline",
                reps: 15,
                sets: 3
            }
        },
        addRes
    );
    assert.equal(addRes.statusCode, 201);
    assert.equal(createdDoc.variant, "Decline");

    const updateRes = createResponseStub();
    await workoutController.updateWorkout(
        {
            userId: "user-1",
            params: { id: String(workoutId) },
            body: {
                exercise: "Push-ups",
                variant: "Incline",
                reps: 18,
                sets: 3
            }
        },
        updateRes
    );
    assert.equal(updateRes.statusCode, 200);
    assert.equal(updateRes.body.workout.variant, "Incline");

    const compRes = createResponseStub();
    await competitionController.getCompetitors(
        { userId: "viewer-1", query: {} },
        compRes
    );
    assert.equal(compRes.statusCode, 200);
    assert.equal(
        selectedCompetitionFields,
        "user exercise variant reps sets weight amount duration unit date createdAt"
    );
    assert.equal(
        compRes.body.competitors[0].todayWorkouts[0].variant,
        "Incline"
    );
});

test("future-dated workouts are rejected by addWorkout and ignored by streak calculations, while backdated workouts recalculate accurately", async t => {
    const workoutController = require("../controllers/workout.controller");
    const Workout = require("../models/Workout");
    const { calculateStreak } = require("../utils/date");

    const today = getDateString();
    const yesterday = previousDateString(today);
    const twoDaysAgo = previousDateString(yesterday);
    const tomorrow = (() => {
        const d = new Date(`${today}T00:00:00.000Z`);
        d.setUTCDate(d.getUTCDate() + 1);
        return d.toISOString().slice(0, 10);
    })();

    // 1. calculateStreak ignores future dates
    assert.equal(
        calculateStreak([twoDaysAgo, yesterday, today, tomorrow], today),
        3
    );

    // 2. addWorkout rejects future-dated workout without saving
    const originalCreate = Workout.create;
    const originalFindOne = Workout.findOne;
    const originalExists = Workout.exists;
    const originalUserFindById = User.findById;
    const originalUserUpdateOne = User.updateOne;

    let userState = { _id: "user-1", streak: 0, lastWorkoutDate: null };
    const workouts = [];

    Workout.create = async doc => {
        const created = { _id: new mongoose.Types.ObjectId(), ...doc };
        workouts.push(created);
        return created;
    };
    Workout.findOne = filter => {
        const maxDate = filter.date?.$lte || null;
        const query = {
            select() {
                return query;
            },
            sort() {
                return query;
            },
            lean: async () => {
                const matching = workouts
                    .filter(
                        w =>
                            w.user === filter.user &&
                            (!maxDate || w.date <= maxDate)
                    )
                    .sort((a, b) => b.date.localeCompare(a.date));
                return matching[0] ? { date: matching[0].date } : null;
            }
        };
        return query;
    };
    Workout.exists = async filter =>
        workouts.some(w => w.user === filter.user && w.date === filter.date);
    User.findById = () => ({
        select: () => ({
            lean: async () => ({ ...userState })
        })
    });
    User.updateOne = async (_filter, update) => {
        userState = { ...userState, ...update.$set };
    };

    t.after(() => {
        Workout.create = originalCreate;
        Workout.findOne = originalFindOne;
        Workout.exists = originalExists;
        User.findById = originalUserFindById;
        User.updateOne = originalUserUpdateOne;
    });

    const createRes = () => ({
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    });

    const futureRes = createRes();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: { exercise: "Push-ups", reps: 10, sets: 2, date: tomorrow }
        },
        futureRes
    );
    assert.equal(futureRes.statusCode, 400);
    assert.equal(
        futureRes.body.message,
        "Workout date cannot be in the future."
    );
    assert.equal(workouts.length, 0);

    // 3. Backdated workouts are accepted and build streak accurately
    const resToday = createRes();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: { exercise: "Squats", reps: 15, sets: 2, date: today }
        },
        resToday
    );
    assert.equal(resToday.statusCode, 201);
    assert.equal(userState.streak, 1);

    const resBackdated1 = createRes();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: { exercise: "Squats", reps: 15, sets: 2, date: yesterday }
        },
        resBackdated1
    );
    assert.equal(resBackdated1.statusCode, 201);
    assert.equal(userState.streak, 2);
    assert.equal(userState.lastWorkoutDate, today);

    const resBackdated2 = createRes();
    await workoutController.addWorkout(
        {
            userId: "user-1",
            body: { exercise: "Squats", reps: 15, sets: 2, date: twoDaysAgo }
        },
        resBackdated2
    );
    assert.equal(resBackdated2.statusCode, 201);
    assert.equal(userState.streak, 3);
    assert.equal(userState.lastWorkoutDate, today);

    // 4. Legacy/corrupted future-dated DB workout records & lastWorkoutDate are ignored
    workouts.push({
        _id: new mongoose.Types.ObjectId(),
        user: "user-1",
        exercise: "Plank",
        duration: 60,
        date: tomorrow
    });
    userState.lastWorkoutDate = tomorrow;
    userState.streak = 99;

    const healedStreak = await getWorkoutStreak("user-1", today, {
        userModel: User,
        workoutModel: Workout
    });
    assert.equal(healedStreak, 3);
    assert.equal(userState.streak, 3);
    assert.equal(userState.lastWorkoutDate, today);

    const recalculated = await recalculateUserStreak("user-1", today, {
        userModel: User,
        workoutModel: Workout
    });
    assert.deepEqual(recalculated, { streak: 3, lastWorkoutDate: today });

    // Direct Workout distinct fallback ignores future records
    const distinctStreak = await getWorkoutStreak("user-1", today, {
        distinct: async (_field, filter) => {
            assert.equal(filter.date.$lte, `${today}\uffff`);
            return [twoDaysAgo, yesterday, today, tomorrow];
        }
    });
    assert.equal(distinctStreak, 3);
});
