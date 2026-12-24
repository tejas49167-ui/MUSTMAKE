const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/User");
const Workout = require("../models/Workout");
const Competition = require("../models/Competition");
const OTP = require("../models/OTP");
const OTPGuard = require("../models/OTPGuard");
const EmailNotificationLog = require("../models/EmailNotificationLog");
const ProfilePhotoAsset = require("../models/ProfilePhotoAsset");
const ProfilePhotoCleanup = require("../models/ProfilePhotoCleanup");
const cloudinary = require("../config/cloudinary");
const { deleteAccount } = require("../controllers/profile.controller");

function responseStub() {
    return {
        statusCode: 200,
        body: null,
        clearedCookies: [],
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
        clearCookie(name, options) {
            this.clearedCookies.push({ name, options });
            return this;
        }
    };
}

function stubAccountDeletion(
    t,
    {
        failAt = null,
        accountExists = true,
        profilePicture = null,
        ownedAssets = [],
        failDestroy = false
    } = {}
) {
    const models = [
        User,
        Workout,
        Competition,
        OTP,
        OTPGuard,
        EmailNotificationLog,
        ProfilePhotoAsset,
        ProfilePhotoCleanup
    ];
    const originalMethods = models.map(model => ({
        model,
        methods: {
            findById: model.findById,
            find: model.find,
            deleteOne: model.deleteOne,
            deleteMany: model.deleteMany,
            insertMany: model.insertMany,
            updateOne: model.updateOne
        }
    }));
    const originalStartSession = mongoose.startSession;
    const originalConnect = mongoose.connect;
    const originalReadyState = mongoose.connection.readyState;
    const originalMongoUri = process.env.MONGO_URI;
    const originalDestroy = cloudinary.uploader.destroy;
    const calls = [];
    const destroyedPublicIds = [];
    const cleanupRecords = [];
    cloudinary.uploader.destroy = async (publicId, options) => {
        destroyedPublicIds.push({ publicId, options });
        if (failDestroy) throw new Error("Cloudinary unavailable");
        return { result: "ok" };
    };
    const session = {
        async withTransaction(callback) {
            try {
                await callback();
                this.committed = true;
            } catch (error) {
                this.aborted = true;
                throw error;
            }
        },
        async endSession() {
            this.ended = true;
        }
    };
    const account = {
        email: "athlete@example.test",
        profilePicture
    };
    const deleteMany = modelName => async (filter, options) => {
        calls.push({ modelName, filter, options });
        if (failAt === modelName)
            throw new Error(`delete failure: ${modelName}`);
        return { deletedCount: 1 };
    };

    mongoose.connection.readyState = 1;
    process.env.MONGO_URI = "mongodb://127.0.0.1:27017/mustmake-test";
    mongoose.connect = async () => mongoose;
    mongoose.startSession = async () => session;
    User.findById = () => ({
        select(fields) {
            assert.equal(fields, "email");
            return this;
        },
        session(value) {
            assert.equal(value, session);
            return Promise.resolve(accountExists ? account : null);
        }
    });
    Workout.deleteMany = deleteMany("Workout");
    Competition.deleteMany = deleteMany("Competition");
    OTP.deleteMany = deleteMany("OTP");
    OTPGuard.deleteMany = deleteMany("OTPGuard");
    EmailNotificationLog.deleteMany = deleteMany("EmailNotificationLog");
    ProfilePhotoAsset.find = filter => ({
        session(value) {
            assert.deepEqual(filter, { userId: "user-1" });
            assert.equal(value, session);
            return Promise.resolve(ownedAssets);
        }
    });
    ProfilePhotoAsset.deleteMany = deleteMany("ProfilePhotoAsset");
    ProfilePhotoCleanup.insertMany = async (records, options) => {
        calls.push({ modelName: "ProfilePhotoCleanup", records, options });
        if (failAt === "ProfilePhotoCleanup") {
            throw new Error("delete failure: ProfilePhotoCleanup");
        }
        records.forEach((record, index) => {
            cleanupRecords.push({
                ...record,
                _id: `cleanup-${index}`,
                status: "pending",
                attempts: 0,
                nextAttemptAt: new Date()
            });
        });
        return cleanupRecords;
    };
    ProfilePhotoCleanup.find = filter => ({
        sort() {
            return this;
        },
        limit: async () =>
            cleanupRecords.filter(
                record =>
                    record.status === filter.status &&
                    (!filter.userId || record.userId === filter.userId)
            )
    });
    ProfilePhotoCleanup.deleteOne = async filter => {
        calls.push({ modelName: "ProfilePhotoCleanup.deleteOne", filter });
        const index = cleanupRecords.findIndex(
            record => record._id === filter._id
        );
        if (index >= 0) cleanupRecords.splice(index, 1);
        return { deletedCount: index >= 0 ? 1 : 0 };
    };
    ProfilePhotoCleanup.updateOne = async (filter, update) => {
        calls.push({
            modelName: "ProfilePhotoCleanup.updateOne",
            filter,
            update
        });
        const record = cleanupRecords.find(item => item._id === filter._id);
        if (record) Object.assign(record, update.$set);
        return { modifiedCount: record ? 1 : 0 };
    };
    User.deleteOne = async (filter, options) => {
        calls.push({ modelName: "User", filter, options });
        if (failAt === "User") throw new Error("delete failure: User");
        return { deletedCount: 1 };
    };

    t.after(() => {
        originalMethods.forEach(({ model, methods }) => {
            Object.assign(model, methods);
        });
        cloudinary.uploader.destroy = originalDestroy;
        mongoose.startSession = originalStartSession;
        mongoose.connect = originalConnect;
        mongoose.connection.readyState = originalReadyState;
        if (originalMongoUri === undefined) delete process.env.MONGO_URI;
        else process.env.MONGO_URI = originalMongoUri;
    });

    return { calls, session, destroyedPublicIds, cleanupRecords };
}

test("account deletion transaction removes owned records, relationships and OTP state", async t => {
    const { calls, session } = stubAccountDeletion(t);
    const res = responseStub();

    await deleteAccount({ userId: "user-1" }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { success: true });
    assert.ok(
        res.clearedCookies.some(cookie => cookie.name === "mustmake_session")
    );
    assert.equal(session.committed, true);
    assert.equal(session.ended, true);
    assert.deepEqual(
        calls.map(call => call.modelName),
        [
            "Workout",
            "Competition",
            "OTP",
            "OTPGuard",
            "EmailNotificationLog",
            "ProfilePhotoAsset",
            "User"
        ]
    );
    assert.ok(calls.every(call => call.options.session === session));
    assert.deepEqual(calls[0].filter, { user: "user-1" });
    assert.deepEqual(calls[2].filter, { email: "athlete@example.test" });
    assert.deepEqual(calls[3].filter, { email: "athlete@example.test" });
    assert.deepEqual(calls[4].filter, { user: "user-1" });
    assert.deepEqual(calls[5].filter, { userId: "user-1" });
    assert.deepEqual(calls[6].filter, { _id: "user-1" });
});

test("account deletion aborts on dependent-data failure and leaves the account record untouched", async t => {
    const { calls, session } = stubAccountDeletion(t, { failAt: "OTPGuard" });
    const res = responseStub();

    await deleteAccount({ userId: "user-1" }, res);

    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { message: "Could not delete your account." });
    assert.equal(session.committed, undefined);
    assert.equal(session.aborted, true);
    assert.equal(session.ended, true);
    assert.equal(
        calls.some(call => call.modelName === "User"),
        false
    );
});

test("account deletion returns 404 without deleting records for an unknown account", async t => {
    const { calls, session } = stubAccountDeletion(t, { accountExists: false });
    const res = responseStub();

    await deleteAccount({ userId: "missing-user" }, res);

    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { message: "Account not found." });
    assert.equal(session.committed, true);
    assert.equal(session.ended, true);
    assert.equal(calls.length, 0);
});

test("account deletion does not destroy an unowned Cloudinary asset from the stored URL", async t => {
    const { session, destroyedPublicIds } = stubAccountDeletion(t, {
        profilePicture:
            "https://res.cloudinary.com/demo/image/upload/v12345/just-do-it/profile-pictures/another-users-photo.png"
    });
    const res = responseStub();

    await deleteAccount({ userId: "user-1" }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(session.committed, true);
    assert.deepEqual(destroyedPublicIds, []);
});

test("account deletion destroys only explicitly owned profile photo IDs", async t => {
    const publicId = "just-do-it/profile-pictures/user_user-1";
    const { session, destroyedPublicIds, cleanupRecords } = stubAccountDeletion(
        t,
        {
            ownedAssets: [{ publicId, userId: "user-1" }]
        }
    );
    const res = responseStub();

    await deleteAccount({ userId: "user-1" }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(session.committed, true);
    assert.deepEqual(destroyedPublicIds, [
        {
            publicId,
            options: { resource_type: "image" }
        }
    ]);
    assert.deepEqual(cleanupRecords, []);
});

test("account deletion cleans up a legacy random public ID only when ownership is recorded", async t => {
    const publicId = "just-do-it/profile-pictures/a8f10b2c3d4e";
    const { destroyedPublicIds } = stubAccountDeletion(t, {
        profilePicture: `https://res.cloudinary.com/demo/image/upload/v12345/${publicId}.png`,
        ownedAssets: [{ publicId, userId: "user-1" }]
    });
    const res = responseStub();

    await deleteAccount({ userId: "user-1" }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(
        destroyedPublicIds.map(item => item.publicId),
        [publicId]
    );
});

test("account deletion keeps a durable retry record when Cloudinary destroy fails", async t => {
    const publicId = "just-do-it/profile-pictures/user_user-1";
    const { calls, cleanupRecords, destroyedPublicIds } = stubAccountDeletion(
        t,
        {
            ownedAssets: [{ publicId, userId: "user-1" }],
            failDestroy: true
        }
    );
    const res = responseStub();

    await deleteAccount({ userId: "user-1" }, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { success: true });
    assert.deepEqual(
        destroyedPublicIds.map(item => item.publicId),
        [publicId]
    );
    assert.equal(cleanupRecords.length, 1);
    assert.equal(cleanupRecords[0].status, "pending");
    assert.equal(cleanupRecords[0].attempts, 1);
    assert.equal(cleanupRecords[0].lastError, "Cloudinary unavailable");
    assert.ok(
        calls.findIndex(call => call.modelName === "ProfilePhotoCleanup") <
            calls.findIndex(call => call.modelName === "User")
    );
});
