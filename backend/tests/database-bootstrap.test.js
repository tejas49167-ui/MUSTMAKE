const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const connectDB = require("../config/database");
const Competition = require("../models/Competition");
const EmailNotificationLog = require("../models/EmailNotificationLog");
const GoogleOAuthState = require("../models/GoogleOAuthState");
const LoginRateLimit = require("../models/LoginRateLimit");
const OTP = require("../models/OTP");
const OTPGuard = require("../models/OTPGuard");
const OTPThrottle = require("../models/OTPThrottle");
const PendingSignup = require("../models/PendingSignup");
const User = require("../models/User");
const Workout = require("../models/Workout");

function stubAllModels(t, overrides = {}) {
    const models = [
        Competition,
        EmailNotificationLog,
        GoogleOAuthState,
        LoginRateLimit,
        OTP,
        OTPGuard,
        OTPThrottle,
        PendingSignup,
        User,
        Workout
    ];
    const counts = new Map();
    const originals = models.map(model => ({
        model,
        init: model.init,
        collection: model.collection
    }));

    for (const model of models) {
        counts.set(model.modelName, 0);
        model.init = async () => {
            counts.set(model.modelName, counts.get(model.modelName) + 1);
            if (overrides.onInit) {
                await overrides.onInit(model);
            }
            return model;
        };
    }

    User.collection = {
        indexes: async () => overrides.userIndexes || [],
        dropIndex: async name => {
            overrides.onDropIndex?.(name);
        }
    };

    mongoose.connection.emit("disconnected");

    t.after(() => {
        for (const entry of originals) {
            entry.model.init = entry.init;
            entry.model.collection = entry.collection;
        }
        mongoose.connection.emit("disconnected");
    });

    return counts;
}

test("connectDB.ensureIndexes initializes all models idempotently and drops legacy googleId index", async t => {
    const droppedIndexes = [];
    const counts = stubAllModels(t, {
        userIndexes: [
            {
                name: "googleId_1",
                key: { googleId: 1 },
                unique: true,
                sparse: true
            }
        ],
        onDropIndex: name => droppedIndexes.push(name)
    });

    await Promise.all([connectDB.ensureIndexes(), connectDB.ensureIndexes()]);
    await connectDB.ensureIndexes();

    assert.deepEqual(droppedIndexes, ["googleId_1"]);
    for (const [modelName, callCount] of counts.entries()) {
        assert.equal(
            callCount,
            1,
            `${modelName}.init() should run once when cached`
        );
    }

    // Disconnecting resets the cached index promise so reconnecting re-initializes cleanly.
    mongoose.connection.emit("disconnected");
    await connectDB.ensureIndexes();
    for (const [modelName, callCount] of counts.entries()) {
        assert.equal(
            callCount,
            2,
            `${modelName}.init() should re-run after disconnect`
        );
    }
});

test("connectDB.ensureIndexes resets its cached promise on initialization failure", async t => {
    let shouldFail = true;
    const counts = stubAllModels(t, {
        onInit: async model => {
            if (model === OTPThrottle && shouldFail) {
                throw new Error("transient index failure");
            }
        }
    });

    await assert.rejects(connectDB.ensureIndexes(), /transient index failure/);

    shouldFail = false;
    await connectDB.ensureIndexes();
    assert.equal(counts.get("OTPThrottle"), 2);
    assert.equal(counts.get("User"), 2);
});
