const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../models/User");
const Workout = require("../models/Workout");
const Competition = require("../models/Competition");
const OTP = require("../models/OTP");
const OTPGuard = require("../models/OTPGuard");
const OTPThrottle = require("../models/OTPThrottle");
const EmailNotificationLog = require("../models/EmailNotificationLog");
const ProfilePhotoAsset = require("../models/ProfilePhotoAsset");
const ProfilePhotoCleanup = require("../models/ProfilePhotoCleanup");
const AccountDeletionToken = require("../models/AccountDeletionToken");
const PendingSignup = require("../models/PendingSignup");
const cloudinary = require("../config/cloudinary");
const emailService = require("../services/email.service");
const otpAbuseService = require("../services/otp-abuse.service");
const { hashOTP } = require("../services/auth.service");
const {
    getDeleteChallenge,
    sendDeleteAccountOtp,
    confirmAccountDeletion,
    deleteAccount
} = require("../controllers/profile.controller");

function responseStub() {
    return {
        statusCode: 200,
        body: null,
        headers: {},
        cookies: [],
        clearedCookies: [],
        set(name, value) {
            if (name !== undefined) this.headers[name] = value;
            return this;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
        cookie(...args) {
            this.cookies.push(args);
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
        failDestroy = false,
        passwordHash = "$2a$04$invalidplaceholder",
        googleId = null,
        email = "athlete@example.test",
        preseedToken = true
    } = {}
) {
    const models = [
        User,
        Workout,
        Competition,
        OTP,
        OTPGuard,
        OTPThrottle,
        EmailNotificationLog,
        ProfilePhotoAsset,
        ProfilePhotoCleanup,
        AccountDeletionToken,
        PendingSignup
    ];
    const originalMethods = models.map(model => ({
        model,
        methods: {
            findById: model.findById,
            findOne: model.findOne,
            findOneAndUpdate: model.findOneAndUpdate,
            findOneAndDelete: model.findOneAndDelete,
            find: model.find,
            create: model.create,
            deleteOne: model.deleteOne,
            deleteMany: model.deleteMany,
            insertMany: model.insertMany,
            updateOne: model.updateOne,
            distinct: model.distinct,
            updateMany: model.updateMany
        }
    }));
    const originalStartSession = mongoose.startSession;
    const originalConnect = mongoose.connect;
    const originalReadyState = mongoose.connection.readyState;
    const originalMongoUri = process.env.MONGO_URI;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalOtpSecret = process.env.OTP_SECRET;
    const originalDestroy = cloudinary.uploader.destroy;
    const originalSendOTPEmail = emailService.sendOTPEmail;
    const originalAbuse = {
        allowOtpSend: otpAbuseService.allowOtpSend,
        reserveOtpVerification: otpAbuseService.reserveOtpVerification,
        recordOtpVerificationFailure:
            otpAbuseService.recordOtpVerificationFailure,
        clearOtpVerificationSuccess:
            otpAbuseService.clearOtpVerificationSuccess,
        resetRequesterVerificationLimits:
            otpAbuseService.resetRequesterVerificationLimits,
        ensureVerificationClientId: otpAbuseService.ensureVerificationClientId,
        getVerificationClientId: otpAbuseService.getVerificationClientId,
        applyVerificationFriction: otpAbuseService.applyVerificationFriction
    };

    const calls = [];
    const destroyedPublicIds = [];
    const cleanupRecords = [];
    const deletionTokens = [];
    const otpRecords = [];
    const otpGuards = [];
    const sentEmails = [];

    process.env.MONGO_URI = "mongodb://127.0.0.1:27017/mustmake-test";
    process.env.JWT_SECRET = "account-deletion-test-jwt-secret";
    process.env.OTP_SECRET = "account-deletion-test-otp-secret";
    mongoose.connection.readyState = 1;
    mongoose.connect = async () => mongoose;
    mongoose.startSession = async () => session;

    cloudinary.uploader.destroy = async (publicId, options) => {
        destroyedPublicIds.push({ publicId, options });
        if (failDestroy) throw new Error("Cloudinary unavailable");
        return { result: "ok" };
    };
    emailService.sendOTPEmail = async (to, otp, purpose) => {
        sentEmails.push({ to, otp, purpose });
    };
    otpAbuseService.allowOtpSend = async () => true;
    otpAbuseService.reserveOtpVerification = async () => ({
        allowed: true,
        retryAfterMs: 0,
        canRequestNewCode: false,
        frictionDelayMs: 0,
        requesterEmailKeys: [],
        requesterGlobalKeys: [],
        challengeKeyHash: null
    });
    otpAbuseService.recordOtpVerificationFailure = async () => {};
    otpAbuseService.clearOtpVerificationSuccess = async () => {};
    otpAbuseService.resetRequesterVerificationLimits = async () => {};
    otpAbuseService.ensureVerificationClientId = () => null;
    otpAbuseService.getVerificationClientId = () => null;
    otpAbuseService.applyVerificationFriction = async () => {};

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

    const userId = new mongoose.Types.ObjectId().toString();
    const account = {
        _id: userId,
        email,
        passwordHash,
        googleId,
        profilePicture
    };

    const validDeletionToken = crypto.randomBytes(32).toString("base64url");
    if (preseedToken) {
        deletionTokens.push({
            userId,
            tokenHash: hashOTP(validDeletionToken),
            authMethod: passwordHash ? "password" : "otp",
            expiresAt: new Date(Date.now() + 5 * 60 * 1000)
        });
    }

    const deleteMany = modelName => async (filter, options) => {
        calls.push({ modelName, filter, options });
        if (failAt === modelName) {
            throw new Error(`delete failure: ${modelName}`);
        }
        return { deletedCount: 1 };
    };

    User.findById = () => {
        const result = accountExists ? account : null;
        return {
            select(fields) {
                this._selected = fields;
                return this;
            },
            lean() {
                return Promise.resolve(result ? { ...result } : null);
            },
            session(value) {
                assert.equal(value, session);
                return Promise.resolve(result);
            },
            then(onFulfilled, onRejected) {
                return Promise.resolve(result).then(onFulfilled, onRejected);
            }
        };
    };

    AccountDeletionToken.create = async doc => {
        const created = { ...doc };
        deletionTokens.push(created);
        return created;
    };
    AccountDeletionToken.deleteMany = async (filter, options) => {
        if (options?.session) {
            calls.push({ modelName: "AccountDeletionToken", filter, options });
        }
        for (let i = deletionTokens.length - 1; i >= 0; i -= 1) {
            if (String(deletionTokens[i].userId) === String(filter.userId)) {
                deletionTokens.splice(i, 1);
            }
        }
        return { deletedCount: 1 };
    };
    AccountDeletionToken.findOneAndDelete = async filter => {
        const idx = deletionTokens.findIndex(
            entry =>
                String(entry.userId) === String(filter.userId) &&
                entry.tokenHash === filter.tokenHash &&
                entry.expiresAt > filter.expiresAt.$gt
        );
        if (idx === -1) return null;
        return deletionTokens.splice(idx, 1)[0];
    };

    OTP.findOne = async filter =>
        otpRecords.find(
            r => r.email === filter.email && r.purpose === filter.purpose
        ) || null;
    OTP.deleteMany = async (filter, options) => {
        if (options?.session) {
            calls.push({ modelName: "OTP", filter, options });
        }
        for (let i = otpRecords.length - 1; i >= 0; i -= 1) {
            const r = otpRecords[i];
            if (
                r.email === filter.email &&
                (!filter.purpose || r.purpose === filter.purpose)
            ) {
                otpRecords.splice(i, 1);
            }
        }
        return { deletedCount: 1 };
    };
    OTP.create = async doc => {
        const created = {
            _id: `otp-${otpRecords.length + 1}`,
            attempts: 0,
            createdAt: new Date(),
            ...doc
        };
        otpRecords.push(created);
        return created;
    };
    OTP.deleteOne = async filter => {
        const idx = otpRecords.findIndex(r => r._id === filter._id);
        if (idx >= 0) otpRecords.splice(idx, 1);
        return { deletedCount: idx >= 0 ? 1 : 0 };
    };
    OTP.findOneAndUpdate = async (filter, update) => {
        const rec = otpRecords.find(
            r =>
                r._id === filter._id &&
                r.attempts < filter.attempts.$lt &&
                r.expiresAt > filter.expiresAt.$gt
        );
        if (!rec) return null;
        rec.attempts += update.$inc.attempts;
        return rec;
    };
    OTP.findOneAndDelete = async filter => {
        const idx = otpRecords.findIndex(
            r =>
                r._id === filter._id &&
                r.otpHash === filter.otpHash &&
                r.challengeHash === filter.challengeHash &&
                r.expiresAt > filter.expiresAt.$gt &&
                r.attempts < filter.attempts.$lt
        );
        if (idx === -1) return null;
        return otpRecords.splice(idx, 1)[0];
    };

    OTPGuard.findOne = async filter =>
        otpGuards.find(
            g => g.email === filter.email && g.purpose === filter.purpose
        ) || null;
    OTPGuard.findOneAndUpdate = async (filter, update, options) => {
        let guard = otpGuards.find(
            g => g.email === filter.email && g.purpose === filter.purpose
        );
        if (!guard && options?.upsert) {
            guard = {
                email: filter.email,
                purpose: filter.purpose,
                failedAttempts: 0
            };
            otpGuards.push(guard);
        }
        if (!guard) return null;
        if (update.$set) Object.assign(guard, update.$set);
        if (update.$inc) {
            guard.failedAttempts =
                (guard.failedAttempts || 0) + update.$inc.failedAttempts;
        }
        return guard;
    };
    OTPGuard.updateOne = async (filter, update) => {
        const guard = otpGuards.find(
            g => g.email === filter.email && g.purpose === filter.purpose
        );
        if (guard && update.$set) Object.assign(guard, update.$set);
        if (guard && update.$unset) {
            for (const key of Object.keys(update.$unset)) delete guard[key];
        }
        return { modifiedCount: guard ? 1 : 0 };
    };
    OTPGuard.deleteMany = deleteMany("OTPGuard");

    Workout.deleteMany = deleteMany("Workout");
    Competition.deleteMany = deleteMany("Competition");
    Competition.distinct = async () => [];
    EmailNotificationLog.deleteMany = deleteMany("EmailNotificationLog");
    PendingSignup.deleteMany = deleteMany("PendingSignup");
    OTPThrottle.deleteMany = deleteMany("OTPThrottle");
    ProfilePhotoAsset.find = filter => ({
        session(value) {
            assert.deepEqual(filter, { userId });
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
        emailService.sendOTPEmail = originalSendOTPEmail;
        Object.assign(otpAbuseService, originalAbuse);
        mongoose.startSession = originalStartSession;
        mongoose.connect = originalConnect;
        mongoose.connection.readyState = originalReadyState;
        if (originalMongoUri === undefined) delete process.env.MONGO_URI;
        else process.env.MONGO_URI = originalMongoUri;
        if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalJwtSecret;
        if (originalOtpSecret === undefined) delete process.env.OTP_SECRET;
        else process.env.OTP_SECRET = originalOtpSecret;
    });

    return {
        userId,
        validDeletionToken,
        deletionTokens,
        otpRecords,
        otpGuards,
        sentEmails,
        calls,
        session,
        destroyedPublicIds,
        cleanupRecords
    };
}

test("account deletion rejects missing, invalid, expired, cross-user, and replayed confirmation tokens", async t => {
    const { userId, validDeletionToken, deletionTokens, calls } =
        stubAccountDeletion(t);

    // 1. Missing token -> 403
    const missingRes = responseStub();
    await deleteAccount({ userId, headers: {} }, missingRes);
    assert.equal(missingRes.statusCode, 403);
    assert.equal(calls.length, 0);

    // 2. Wrong format / unknown token -> 403
    const invalidRes = responseStub();
    await deleteAccount(
        {
            userId,
            headers: { "x-deletion-token": "a".repeat(43) }
        },
        invalidRes
    );
    assert.equal(invalidRes.statusCode, 403);
    assert.equal(calls.length, 0);

    // 3. Token belonging to another user -> 403
    const otherUserId = new mongoose.Types.ObjectId().toString();
    const otherUserRes = responseStub();
    await deleteAccount(
        {
            userId: otherUserId,
            headers: { "x-deletion-token": validDeletionToken }
        },
        otherUserRes
    );
    assert.equal(otherUserRes.statusCode, 403);
    assert.equal(calls.length, 0);

    // 4. Expired token -> 403
    const expiredToken = crypto.randomBytes(32).toString("base64url");
    deletionTokens.push({
        userId,
        tokenHash: hashOTP(expiredToken),
        authMethod: "password",
        expiresAt: new Date(Date.now() - 1000)
    });
    const expiredRes = responseStub();
    await deleteAccount(
        {
            userId,
            headers: { "x-deletion-token": expiredToken }
        },
        expiredRes
    );
    assert.equal(expiredRes.statusCode, 403);
    assert.equal(calls.length, 0);

    // 5. Valid token succeeds once, and replay is rejected (single-use)
    const firstRes = responseStub();
    await deleteAccount(
        {
            userId,
            headers: { "x-deletion-token": validDeletionToken }
        },
        firstRes
    );
    assert.equal(firstRes.statusCode, 200);

    const replayRes = responseStub();
    await deleteAccount(
        {
            userId,
            headers: { "x-deletion-token": validDeletionToken }
        },
        replayRes
    );
    assert.equal(replayRes.statusCode, 403);
});

test("password-based account deletion supports password confirmation and optional OTP verification", async t => {
    const passwordHash = await bcrypt.hash("CorrectHorseBatteryStaple", 4);
    const { userId, deletionTokens, sentEmails, calls } = stubAccountDeletion(
        t,
        {
            passwordHash,
            preseedToken: false
        }
    );

    const challengeRes = responseStub();
    await getDeleteChallenge(
        { userId, authIssuedAt: Date.now() - 30 * 60 * 1000 },
        challengeRes
    );
    assert.equal(challengeRes.statusCode, 200);
    assert.equal(challengeRes.body.authMethod, "otp");
    assert.deepEqual(challengeRes.body.availableMethods, ["otp", "password"]);
    assert.equal(challengeRes.body.isFreshSession, false);
    assert.equal(challengeRes.body.freshAuthRequired, true);

    // Password-based account can also request an OTP and confirm with it
    const otpReqRes = responseStub();
    await sendDeleteAccountOtp({ userId, ip: "203.0.113.10" }, otpReqRes);
    assert.equal(otpReqRes.statusCode, 202);
    assert.equal(sentEmails.length, 1);

    const otpConfirmRes = responseStub();
    await confirmAccountDeletion(
        {
            userId,
            ip: "203.0.113.10",
            body: {
                otp: sentEmails[0].otp,
                challengeToken: otpReqRes.body.challengeToken
            }
        },
        otpConfirmRes
    );
    assert.equal(otpConfirmRes.statusCode, 200);
    assert.equal(otpConfirmRes.body.authMethod, "otp");
    assert.match(otpConfirmRes.body.deletionToken, /^[A-Za-z0-9_-]{43}$/);

    const staleRes = responseStub();
    await confirmAccountDeletion(
        {
            userId,
            authIssuedAt: Date.now() - 30 * 60 * 1000,
            body: { password: "CorrectHorseBatteryStaple" }
        },
        staleRes
    );
    assert.equal(staleRes.statusCode, 403);
    assert.match(staleRes.body.message, /log in again/);

    // Missing password
    const emptyRes = responseStub();
    await confirmAccountDeletion(
        { userId, authIssuedAt: Date.now(), body: {} },
        emptyRes
    );
    assert.equal(emptyRes.statusCode, 400);

    // Wrong password -> 403
    const wrongRes = responseStub();
    await confirmAccountDeletion(
        {
            userId,
            authIssuedAt: Date.now(),
            body: { password: "WrongPassword" }
        },
        wrongRes
    );
    assert.equal(wrongRes.statusCode, 403);
    assert.equal(deletionTokens.length, 1);
    assert.equal(calls.filter(call => call.modelName === "User").length, 0);

    // Valid password -> issues short-lived single-use deletionToken
    const okRes = responseStub();
    await confirmAccountDeletion(
        {
            userId,
            authIssuedAt: Date.now(),
            body: { password: "CorrectHorseBatteryStaple" }
        },
        okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.success, true);
    assert.equal(okRes.body.authMethod, "password");
    assert.match(okRes.body.deletionToken, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(okRes.body.expiresInMs, 5 * 60 * 1000);
    assert.equal(deletionTokens.length, 1);

    // Delete with issued token succeeds; reuse fails
    const delRes = responseStub();
    await deleteAccount(
        { userId, body: { deletionToken: okRes.body.deletionToken } },
        delRes
    );
    assert.equal(delRes.statusCode, 200);
    assert.ok(calls.some(call => call.modelName === "User"));
});

test("Google account deletion requires OTP confirmation and consumes OTP + deletion token single-use", async t => {
    const { userId, sentEmails, deletionTokens, calls } = stubAccountDeletion(
        t,
        {
            passwordHash: null,
            googleId: "google-sub-123",
            preseedToken: false
        }
    );

    const challengeRes = responseStub();
    await getDeleteChallenge(
        { userId, authIssuedAt: Date.now() },
        challengeRes
    );
    assert.equal(challengeRes.statusCode, 200);
    assert.equal(challengeRes.body.authMethod, "otp");
    assert.equal(challengeRes.body.isFreshSession, true);

    // Password confirmation fails without OTP
    const noOtpRes = responseStub();
    await confirmAccountDeletion(
        { userId, body: { password: "any" } },
        noOtpRes
    );
    assert.equal(noOtpRes.statusCode, 400);

    // Send OTP
    const sendOtpRes = responseStub();
    await sendDeleteAccountOtp({ userId, ip: "203.0.113.10" }, sendOtpRes);
    assert.equal(sendOtpRes.statusCode, 202);
    assert.equal(sendOtpRes.body.success, true);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].purpose, "delete_account");

    // Wrong OTP -> 403
    const wrongOtpRes = responseStub();
    await confirmAccountDeletion(
        {
            userId,
            ip: "203.0.113.10",
            body: {
                otp: "000000",
                challengeToken: sendOtpRes.body.challengeToken
            }
        },
        wrongOtpRes
    );
    assert.equal(wrongOtpRes.statusCode, 403);
    assert.equal(deletionTokens.length, 0);

    // Valid OTP -> issues short-lived single-use deletionToken
    const validOtpRes = responseStub();
    await confirmAccountDeletion(
        {
            userId,
            ip: "203.0.113.10",
            body: {
                otp: sentEmails[0].otp,
                challengeToken: sendOtpRes.body.challengeToken
            }
        },
        validOtpRes
    );
    assert.equal(validOtpRes.statusCode, 200);
    assert.equal(validOtpRes.body.authMethod, "otp");
    assert.match(validOtpRes.body.deletionToken, /^[A-Za-z0-9_-]{43}$/);

    // Replaying the same OTP fails
    const replayOtpRes = responseStub();
    await confirmAccountDeletion(
        {
            userId,
            ip: "203.0.113.10",
            body: {
                otp: sentEmails[0].otp,
                challengeToken: sendOtpRes.body.challengeToken
            }
        },
        replayOtpRes
    );
    assert.equal(replayOtpRes.statusCode, 403);

    // Complete deletion with token
    const delRes = responseStub();
    await deleteAccount(
        {
            userId,
            headers: { "x-deletion-token": validOtpRes.body.deletionToken }
        },
        delRes
    );
    assert.equal(delRes.statusCode, 200);
    assert.ok(calls.some(call => call.modelName === "User"));
});

test("account deletion transaction removes owned records, relationships and OTP state", async t => {
    const { userId, validDeletionToken, calls, session } =
        stubAccountDeletion(t);
    const res = responseStub();

    await deleteAccount(
        { userId, headers: { "x-deletion-token": validDeletionToken } },
        res
    );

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
            "PendingSignup",
            "OTPThrottle",
            "EmailNotificationLog",
            "ProfilePhotoAsset",
            "AccountDeletionToken",
            "User"
        ]
    );
    assert.ok(calls.every(call => call.options.session === session));
    assert.deepEqual(calls[0].filter, { user: userId });
    assert.deepEqual(calls[2].filter, { email: "athlete@example.test" });
    assert.deepEqual(calls[3].filter, { email: "athlete@example.test" });
    assert.deepEqual(calls[4].filter, { email: "athlete@example.test" });
    assert.ok(calls[5].filter.keyHash.$in.length >= 2);
    assert.deepEqual(calls[6].filter, { user: userId });
    assert.deepEqual(calls[7].filter, { userId });
    assert.deepEqual(calls[8].filter, { userId });
    assert.deepEqual(calls[9].filter, { _id: userId });
});

test("account deletion aborts on dependent-data failure and leaves the account record untouched", async t => {
    const { userId, validDeletionToken, calls, session } = stubAccountDeletion(
        t,
        { failAt: "OTPGuard" }
    );
    const res = responseStub();

    await deleteAccount(
        { userId, headers: { "x-deletion-token": validDeletionToken } },
        res
    );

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
    const { userId, validDeletionToken, calls, session } = stubAccountDeletion(
        t,
        { accountExists: false }
    );
    const res = responseStub();

    await deleteAccount(
        { userId, headers: { "x-deletion-token": validDeletionToken } },
        res
    );

    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { message: "Account not found." });
    assert.equal(session.committed, true);
    assert.equal(session.ended, true);
    assert.equal(calls.length, 0);
});

test("account deletion does not destroy an unowned Cloudinary asset from the stored URL", async t => {
    const { userId, validDeletionToken, session, destroyedPublicIds } =
        stubAccountDeletion(t, {
            profilePicture:
                "https://res.cloudinary.com/demo/image/upload/v12345/just-do-it/profile-pictures/another-users-photo.png"
        });
    const res = responseStub();

    await deleteAccount(
        { userId, headers: { "x-deletion-token": validDeletionToken } },
        res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(session.committed, true);
    assert.deepEqual(destroyedPublicIds, []);
});

test("account deletion destroys only explicitly owned profile photo IDs", async t => {
    const publicId = "just-do-it/profile-pictures/user_user-1";
    const {
        userId,
        validDeletionToken,
        session,
        destroyedPublicIds,
        cleanupRecords
    } = stubAccountDeletion(t, {
        ownedAssets: [{ publicId, userId: "user-1" }]
    });
    const res = responseStub();

    await deleteAccount(
        { userId, headers: { "x-deletion-token": validDeletionToken } },
        res
    );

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
    const { userId, validDeletionToken, destroyedPublicIds } =
        stubAccountDeletion(t, {
            profilePicture: `https://res.cloudinary.com/demo/image/upload/v12345/${publicId}.png`,
            ownedAssets: [{ publicId, userId: "user-1" }]
        });
    const res = responseStub();

    await deleteAccount(
        { userId, headers: { "x-deletion-token": validDeletionToken } },
        res
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(
        destroyedPublicIds.map(item => item.publicId),
        [publicId]
    );
});

test("account deletion keeps a durable retry record when Cloudinary destroy fails", async t => {
    const publicId = "just-do-it/profile-pictures/user_user-1";
    const {
        userId,
        validDeletionToken,
        calls,
        cleanupRecords,
        destroyedPublicIds
    } = stubAccountDeletion(t, {
        ownedAssets: [{ publicId, userId: "user-1" }],
        failDestroy: true
    });
    const res = responseStub();

    await deleteAccount(
        { userId, headers: { "x-deletion-token": validDeletionToken } },
        res
    );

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

test("account deletion OTP enforces 30-second cooldown and reports remaining cooldown in challenge", async t => {
    const { userId, sentEmails, otpRecords, otpGuards } = stubAccountDeletion(
        t,
        {
            passwordHash: null,
            googleId: "google-sub-cooldown",
            preseedToken: false
        }
    );

    const firstRes = responseStub();
    await sendDeleteAccountOtp({ userId, ip: "203.0.113.10" }, firstRes);
    assert.equal(firstRes.statusCode, 202);
    assert.equal(firstRes.body.cooldownMs, 30 * 1000);
    assert.equal(sentEmails.length, 1);

    const challengeRes = responseStub();
    await getDeleteChallenge(
        { userId, authIssuedAt: Date.now() },
        challengeRes
    );
    assert.equal(challengeRes.statusCode, 200);
    assert.equal(challengeRes.body.otpCooldownMs, 30 * 1000);
    assert.ok(challengeRes.body.otpCooldownRemainingMs > 0);
    assert.ok(challengeRes.body.otpCooldownRemainingMs <= 30 * 1000);
    assert.equal(challengeRes.body.hasActiveOtp, true);
    assert.equal(typeof challengeRes.body.otpExpiresAt, "number");
    assert.equal(typeof challengeRes.body.otpSentAt, "number");

    const throttledRes = responseStub();
    await sendDeleteAccountOtp({ userId, ip: "203.0.113.10" }, throttledRes);
    assert.equal(throttledRes.statusCode, 429);
    assert.ok(Number(throttledRes.headers["Retry-After"]) >= 1);
    assert.ok(Number(throttledRes.headers["Retry-After"]) <= 30);
    assert.ok(throttledRes.body.retryAfterMs > 0);
    assert.match(throttledRes.body.message, /wait \d+ seconds/i);
    assert.equal(sentEmails.length, 1);

    // Simulate 31 seconds elapsing so resend succeeds again
    const past = new Date(Date.now() - 31 * 1000);
    otpGuards.forEach(guard => {
        guard.lastSentAt = past;
    });
    otpRecords.forEach(record => {
        record.createdAt = past;
    });

    const retryRes = responseStub();
    await sendDeleteAccountOtp({ userId, ip: "203.0.113.10" }, retryRes);
    assert.equal(retryRes.statusCode, 202);
    assert.equal(sentEmails.length, 2);
});
