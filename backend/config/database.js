const mongoose = require("mongoose");

let mongoConnection = null;
let indexInitialization = null;

mongoose.connection.on("disconnected", () => {
    mongoConnection = null;
    indexInitialization = null;
});

function getModels() {
    return [
        require("../models/AccountDeletionToken"),
        require("../models/Competition"),
        require("../models/EmailNotificationLog"),
        require("../models/GoogleOAuthState"),
        require("../models/LoginRateLimit"),
        require("../models/OTP"),
        require("../models/OTPGuard"),
        require("../models/OTPThrottle"),
        require("../models/PendingSignup"),
        require("../models/ProfilePhotoAsset"),
        require("../models/ProfilePhotoCleanup"),
        require("../models/Workout")
    ];
}

function getConnectOptions(nodeEnv = process.env.NODE_ENV) {
    return {
        serverSelectionTimeoutMS: 10000,
        autoIndex: nodeEnv !== "production"
    };
}

async function ensureUserIndexes() {
    const User = require("../models/User");
    let indexes;
    try {
        indexes = await User.collection.indexes();
    } catch (error) {
        if (error.code !== 26 && error.codeName !== "NamespaceNotFound") {
            throw error;
        }
        indexes = [];
    }

    const googleIdIndex = indexes.find(
        index =>
            index.key?.googleId === 1 && Object.keys(index.key).length === 1
    );
    const hasExpectedIndex =
        googleIdIndex?.unique === true &&
        googleIdIndex.partialFilterExpression?.googleId?.$type === "string";

    if (googleIdIndex && !hasExpectedIndex) {
        await User.collection.dropIndex(googleIdIndex.name);
    }
    await User.init();
}

async function ensureIndexes() {
    if (!indexInitialization) {
        indexInitialization = (async () => {
            await ensureUserIndexes();
            await Promise.all(getModels().map(model => model.init()));
        })().catch(error => {
            indexInitialization = null;
            throw error;
        });
    }

    await indexInitialization;
}

async function connectDB() {
    if (!process.env.MONGO_URI) {
        throw new Error("MONGO_URI is missing.");
    }

    if (mongoose.connection.readyState === 1) {
        if (
            mongoose.connection.db &&
            process.env.SKIP_DB_INDEX_INIT !== "true"
        ) {
            await ensureIndexes();
        }
        return;
    }

    if (!mongoConnection) {
        mongoConnection = mongoose
            .connect(process.env.MONGO_URI, getConnectOptions())
            .catch(error => {
                mongoConnection = null;
                throw error;
            });
    }

    await mongoConnection;
    if (process.env.SKIP_DB_INDEX_INIT !== "true") {
        await ensureIndexes();
    }
}

connectDB.ensureIndexes = ensureIndexes;
connectDB.ensureUserIndexes = ensureUserIndexes;
connectDB.getConnectOptions = getConnectOptions;
connectDB.getModels = getModels;

module.exports = connectDB;
