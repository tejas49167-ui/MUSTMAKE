const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/User");
const Workout = require("../models/Workout");
const Competition = require("../models/Competition");
const workoutController = require("../controllers/workout.controller");
const profileController = require("../controllers/profile.controller");
const competitionController = require("../controllers/competition.controller");
const usersController = require("../controllers/users.controller");

function responseStub() {
    return {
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
}

function installStubs(t, methods) {
    const models = { User, Workout, Competition };
    const originals = Object.entries(methods).map(([name, modelMethods]) => ({
        model: models[name],
        methods: Object.fromEntries(
            Object.keys(modelMethods).map(method => [
                method,
                models[name][method]
            ])
        )
    }));
    const originalReadyState = mongoose.connection.readyState;
    const originalMongoUri = process.env.MONGO_URI;
    process.env.MONGO_URI =
        "mongodb://127.0.0.1:27017/mustmake-authorization-test";
    mongoose.connection.readyState = 1;
    for (const [name, modelMethods] of Object.entries(methods)) {
        Object.assign(models[name], modelMethods);
    }

    t.after(() => {
        for (const { model, methods: originalMethods } of originals) {
            Object.assign(model, originalMethods);
        }
        mongoose.connection.readyState = originalReadyState;
        if (originalMongoUri === undefined) delete process.env.MONGO_URI;
        else process.env.MONGO_URI = originalMongoUri;
    });
}

test("workout deletion is scoped to the authenticated owner", async t => {
    let lookupFilter;
    let deleteFilter;
    const workoutId = new mongoose.Types.ObjectId().toString();
    const { getDateString } = require("../utils/date");
    const today = getDateString();

    installStubs(t, {
        Workout: {
            findOne: async filter => {
                lookupFilter = filter;
                return null;
            },
            findOneAndDelete: async filter => {
                deleteFilter = filter;
                return null;
            }
        }
    });
    const response = responseStub();

    await workoutController.deleteWorkout(
        {
            userId: "owner-id",
            params: { id: workoutId }
        },
        response
    );

    assert.deepEqual(lookupFilter, {
        _id: workoutId,
        user: "owner-id"
    });
    assert.equal(deleteFilter, undefined);
    assert.equal(response.statusCode, 404);

    // Also verify findOneAndDelete is scoped to owner and today when lookup succeeds
    Workout.findOne = async filter => ({
        _id: filter._id,
        user: filter.user,
        date: today
    });
    const raceResponse = responseStub();
    await workoutController.deleteWorkout(
        {
            userId: "owner-id",
            params: { id: workoutId }
        },
        raceResponse
    );

    assert.deepEqual(deleteFilter, {
        _id: workoutId,
        user: "owner-id",
        date: today
    });
    assert.equal(raceResponse.statusCode, 404);
});

test("workout updates are scoped to the authenticated owner and validate workout IDs", async t => {
    let lookupFilter;
    const workoutId = new mongoose.Types.ObjectId().toString();
    installStubs(t, {
        Workout: {
            findOne: async filter => {
                lookupFilter = filter;
                return null;
            }
        }
    });

    const notFoundResponse = responseStub();
    await workoutController.updateWorkout(
        {
            userId: "owner-id",
            params: { id: workoutId },
            body: { reps: 12, sets: 2 }
        },
        notFoundResponse
    );

    assert.deepEqual(lookupFilter, {
        _id: workoutId,
        user: "owner-id"
    });
    assert.equal(notFoundResponse.statusCode, 404);

    const badIdResponse = responseStub();
    await workoutController.updateWorkout(
        {
            userId: "owner-id",
            params: { id: "not-a-valid-id" },
            body: { reps: 12, sets: 2 }
        },
        badIdResponse
    );
    assert.equal(badIdResponse.statusCode, 400);
});

test("profile updates ignore body-supplied identity and sensitive fields", async t => {
    const user = {
        _id: "authenticated-user",
        name: "Original",
        email: "original@example.test",
        passwordHash: "unchanged-hash",
        age: null,
        height: null,
        weight: null,
        socials: {},
        async save() {}
    };
    const queriedIds = [];
    installStubs(t, {
        User: {
            findById(id) {
                queriedIds.push(String(id));
                return { select: async () => user };
            }
        }
    });
    const response = responseStub();

    await profileController.updateProfile(
        {
            userId: "authenticated-user",
            body: {
                name: "Updated",
                user: "attacker-user",
                email: "attacker@example.test",
                passwordHash: "attacker-hash",
                googleId: "attacker-google-id"
            }
        },
        response
    );

    assert.equal(response.statusCode, 200);
    assert.deepEqual(queriedIds, ["authenticated-user", "authenticated-user"]);
    assert.equal(user.name, "Updated");
    assert.equal(user.email, "original@example.test");
    assert.equal(user.passwordHash, "unchanged-hash");
});

test("competition creation and removal are scoped to the authenticated owner", async t => {
    const competitorId = new mongoose.Types.ObjectId().toString();
    let createdRecord;
    let removalFilter;
    installStubs(t, {
        User: {
            findById: async id =>
                id === competitorId ? { _id: competitorId } : null
        },
        Competition: {
            findOne: async () => null,
            create: async record => {
                createdRecord = record;
                return record;
            },
            findOneAndDelete: async filter => {
                removalFilter = filter;
                return null;
            }
        }
    });

    const addResponse = responseStub();
    await competitionController.addCompetitor(
        {
            userId: "authenticated-owner",
            body: { competitorId }
        },
        addResponse
    );
    assert.equal(addResponse.statusCode, 201);
    assert.deepEqual(createdRecord, {
        owner: "authenticated-owner",
        competitor: competitorId
    });

    const removeResponse = responseStub();
    await competitionController.removeCompetitor(
        {
            userId: "authenticated-owner",
            params: { userId: competitorId }
        },
        removeResponse
    );
    assert.equal(removeResponse.statusCode, 404);
    assert.deepEqual(removalFilter, {
        owner: "authenticated-owner",
        competitor: competitorId
    });
});

test("Competition model defines secondary index on competitor", () => {
    const indexes = Competition.schema.indexes();
    const competitorIndex = indexes.find(
        ([fields]) =>
            fields.competitor === 1 && Object.keys(fields).length === 1
    );
    assert.ok(competitorIndex, "Index on competitor: 1 should exist");
});

test("private profiles enforce 401 for anonymous requests and 403 for non-owners while allowing owners", async t => {
    const ownerId = new mongoose.Types.ObjectId();
    const otherUserId = new mongoose.Types.ObjectId();
    const viewerId = new mongoose.Types.ObjectId();
    const missingUserId = new mongoose.Types.ObjectId();
    let competitionFilter;
    const privateUser = {
        _id: ownerId,
        name: "Private Athlete",
        username: "private_athlete",
        isPrivate: true
    };
    const publicUser = {
        _id: otherUserId,
        name: "Public Athlete",
        username: "public_athlete",
        isPrivate: false
    };

    installStubs(t, {
        User: {
            findById: id => ({
                select: async () => {
                    if (String(id) === String(ownerId)) return privateUser;
                    if (String(id) === String(otherUserId)) return publicUser;
                    return null;
                }
            })
        },
        Workout: {
            find: () => ({
                select() {
                    return this;
                },
                sort() {
                    return this;
                },
                limit() {
                    return this;
                },
                lean: async () => []
            })
        },
        Competition: {
            exists: async filter => {
                competitionFilter = filter;
                return (
                    String(filter.owner) === String(viewerId) &&
                    String(filter.competitor) === String(otherUserId)
                );
            }
        }
    });

    const unauthProfileRes = responseStub();
    await usersController.getPublicProfile(
        { params: { id: ownerId.toString() }, query: {} },
        unauthProfileRes
    );
    assert.equal(unauthProfileRes.statusCode, 401);

    const unauthSearchRes = responseStub();
    await usersController.searchUsers(
        { query: { q: "athlete" } },
        unauthSearchRes
    );
    assert.equal(unauthSearchRes.statusCode, 401);

    const forbiddenRes = responseStub();
    await usersController.getPublicProfile(
        {
            userId: otherUserId.toString(),
            params: { id: ownerId.toString() },
            query: {}
        },
        forbiddenRes
    );
    assert.equal(forbiddenRes.statusCode, 403);
    assert.equal(forbiddenRes.body.message, "This account is private.");
    assert.equal(forbiddenRes.body.user, undefined);

    const ownerRes = responseStub();
    await usersController.getPublicProfile(
        {
            userId: ownerId.toString(),
            params: { id: ownerId.toString() },
            query: {}
        },
        ownerRes
    );
    assert.equal(ownerRes.statusCode, 200);
    assert.equal(ownerRes.body.user.username, "private_athlete");
    assert.equal(ownerRes.body.isCompetitor, false);

    const publicProfileRes = responseStub();
    await usersController.getPublicProfile(
        {
            userId: viewerId.toString(),
            params: { id: otherUserId.toString() },
            query: {}
        },
        publicProfileRes
    );
    assert.equal(publicProfileRes.statusCode, 200);
    assert.equal(publicProfileRes.body.isCompetitor, true);
    assert.deepEqual(competitionFilter, {
        owner: viewerId.toString(),
        competitor: otherUserId
    });

    const missingRes = responseStub();
    await usersController.getPublicProfile(
        {
            userId: otherUserId.toString(),
            params: { id: missingUserId.toString() },
            query: {}
        },
        missingRes
    );
    assert.equal(missingRes.statusCode, 404);
});

test("competition creation rejects unauthenticated requests with 401 and private accounts with 403", async t => {
    const privateId = new mongoose.Types.ObjectId().toString();
    let createCalled = false;

    installStubs(t, {
        User: {
            findById: async id =>
                id === privateId ? { _id: privateId, isPrivate: true } : null
        },
        Competition: {
            findOne: async () => null,
            create: async () => {
                createCalled = true;
                return {};
            }
        }
    });

    const unauthRes = responseStub();
    await competitionController.addCompetitor(
        { body: { competitorId: privateId } },
        unauthRes
    );
    assert.equal(unauthRes.statusCode, 401);

    const forbiddenRes = responseStub();
    await competitionController.addCompetitor(
        {
            userId: "other-user",
            body: { competitorId: privateId }
        },
        forbiddenRes
    );
    assert.equal(forbiddenRes.statusCode, 403);
    assert.equal(forbiddenRes.body.message, "This account is private.");
    assert.equal(createCalled, false);
});
