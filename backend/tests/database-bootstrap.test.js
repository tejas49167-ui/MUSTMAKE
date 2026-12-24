const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const connectDB = require("../config/database");
const { validateStartupEnv } = require("../config/env");
const AccountDeletionToken = require("../models/AccountDeletionToken");
const Competition = require("../models/Competition");
const EmailNotificationLog = require("../models/EmailNotificationLog");
const GoogleOAuthState = require("../models/GoogleOAuthState");
const LoginRateLimit = require("../models/LoginRateLimit");
const OTP = require("../models/OTP");
const OTPGuard = require("../models/OTPGuard");
const OTPThrottle = require("../models/OTPThrottle");
const PendingSignup = require("../models/PendingSignup");
const ProfilePhotoAsset = require("../models/ProfilePhotoAsset");
const ProfilePhotoCleanup = require("../models/ProfilePhotoCleanup");
const User = require("../models/User");
const Workout = require("../models/Workout");

function stubAllModels(t, overrides = {}) {
    const models = [
        AccountDeletionToken,
        Competition,
        EmailNotificationLog,
        GoogleOAuthState,
        LoginRateLimit,
        OTP,
        OTPGuard,
        OTPThrottle,
        PendingSignup,
        ProfilePhotoAsset,
        ProfilePhotoCleanup,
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

test("production database options disable implicit autoIndex and manage every model", () => {
    assert.equal(connectDB.getConnectOptions("production").autoIndex, false);
    assert.equal(connectDB.getConnectOptions("development").autoIndex, true);

    const modelFiles = fs
        .readdirSync(path.resolve(__dirname, "../models"))
        .filter(file => file.endsWith(".js"));
    const managedModels = new Set(
        connectDB.getModels().map(model => `${model.modelName}.js`)
    );
    managedModels.add("User.js");

    for (const file of modelFiles) {
        assert.ok(
            managedModels.has(file),
            `Model ${file} must be managed in database.js index initialization`
        );
    }
});

test("startup environment validation rejects missing or invalid configuration and accepts valid settings", () => {
    assert.throws(
        () => validateStartupEnv({}),
        /MONGO_URI is required[\s\S]*JWT_SECRET is required[\s\S]*GOOGLE_CLIENT_ID is required[\s\S]*GOOGLE_CLIENT_SECRET is required/
    );

    assert.throws(
        () =>
            validateStartupEnv({
                NODE_ENV: "production",
                MONGO_URI: "mongodb+srv://cluster.example.test/mustmake",
                JWT_SECRET: "too-short-secret",
                GOOGLE_CLIENT_ID: "client-id",
                GOOGLE_CLIENT_SECRET: "client-secret",
                FRONTEND_URL: "http://localhost:5500"
            }),
        /JWT_SECRET must be at least 32 characters[\s\S]*FRONTEND_URL must be a valid non-local https:\/\/ URL/
    );

    assert.throws(
        () =>
            validateStartupEnv({
                MONGO_URI: "mongodb://127.0.0.1:27017/mustmake",
                JWT_SECRET: "dev-secret",
                GOOGLE_CLIENT_ID: "client-id",
                GOOGLE_CLIENT_SECRET: "client-secret",
                TRUST_PROXY: "invalid",
                PORT: "99999",
                CLOUDINARY_URL: "https://not-cloudinary"
            }),
        /TRUST_PROXY[\s\S]*CLOUDINARY_URL[\s\S]*PORT/
    );

    const valid = validateStartupEnv({
        NODE_ENV: "production",
        MONGO_URI: "mongodb+srv://cluster.example.test/mustmake",
        JWT_SECRET: "a".repeat(32),
        GOOGLE_CLIENT_ID: "client-id",
        GOOGLE_CLIENT_SECRET: "client-secret",
        FRONTEND_URL: "https://mustmake.site",
        BACKEND_URL: "https://mustmakebackend.vercel.app",
        GOOGLE_CALLBACK_URL:
            "https://mustmakebackend.vercel.app/api/auth/google/callback",
        CLOUDINARY_URL: "cloudinary://key:secret@cloud",
        EMAIL_PROVIDER: "resend",
        TRUST_PROXY: "1",
        PORT: "4000"
    });
    assert.deepEqual(valid, { isProduction: true, trustProxy: 1 });
});

test("backend and frontend package.json declare supported Node.js >=20.19.0", () => {
    const backendPkg = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8")
    );
    const frontendPkg = JSON.parse(
        fs.readFileSync(
            path.resolve(__dirname, "../../frontend/package.json"),
            "utf8"
        )
    );
    assert.equal(backendPkg.engines?.node, ">=20.19.0");
    assert.equal(frontendPkg.engines?.node, ">=20.19.0");
    assert.equal(
        backendPkg.scripts?.["db:indexes"],
        "node scripts/ensure-indexes.js"
    );
});
