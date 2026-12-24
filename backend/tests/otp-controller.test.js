const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/User");
const OTP = require("../models/OTP");
const OTPGuard = require("../models/OTPGuard");
const OTPThrottle = require("../models/OTPThrottle");
const PendingSignup = require("../models/PendingSignup");
const otpAbuseService = require("../services/otp-abuse.service");
const loginRateLimitService = require("../services/login-rate-limit.service");
const authService = require("../services/auth.service");
const emailService = require("../services/email.service");

const originalSendOTPEmail = emailService.sendOTPEmail;
const sentEmails = [];
let emailFailure = false;
emailService.sendOTPEmail = async (email, otp, purpose) => {
    sentEmails.push({ email, otp, purpose });
    if (emailFailure) {
        throw new Error(`SMTP rejected ${email}; code was ${otp}.`);
    }
};
const authController = require("../controllers/auth.controller");
emailService.sendOTPEmail = originalSendOTPEmail;
const profileController = require("../controllers/profile.controller");

function responseStub() {
    return {
        statusCode: 200,
        body: null,
        headers: {},
        cookies: [],
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
        set(name, value) {
            if (name !== undefined) {
                this.headers[name] = value;
            }
            return this;
        },
        cookie(...args) {
            this.cookies.push(args);
            return this;
        },
        clearCookie() {
            return this;
        }
    };
}

function installControllerStubs(t, overrides = {}, options = {}) {
    const { stubAbuseService = true } = options;
    const models = {
        User,
        OTP,
        OTPGuard,
        OTPThrottle,
        PendingSignup
    };
    const originals = Object.entries(models).map(([name, model]) => ({
        model,
        methods: Object.fromEntries(
            Object.keys(overrides[name] || {}).map(method => [
                method,
                model[method]
            ])
        )
    }));
    const originalReadyState = mongoose.connection.readyState;
    const originalMongoUri = process.env.MONGO_URI;
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalOtpSecret = process.env.OTP_SECRET;
    const originalAbuseMethods = {
        allowOtpSend: otpAbuseService.allowOtpSend,
        allowOtpVerification: otpAbuseService.allowOtpVerification,
        reserveOtpVerification: otpAbuseService.reserveOtpVerification,
        recordOtpVerificationFailure:
            otpAbuseService.recordOtpVerificationFailure,
        clearOtpVerificationSuccess:
            otpAbuseService.clearOtpVerificationSuccess,
        resetRequesterVerificationLimits:
            otpAbuseService.resetRequesterVerificationLimits,
        ensureVerificationClientId: otpAbuseService.ensureVerificationClientId,
        applyVerificationFriction: otpAbuseService.applyVerificationFriction
    };
    const previousEmails = sentEmails.splice(0);

    process.env.MONGO_URI = "mongodb://127.0.0.1:27017/mustmake-security-test";
    process.env.JWT_SECRET = "otp-controller-test-jwt-secret";
    process.env.OTP_SECRET = "otp-controller-test-otp-secret";
    mongoose.connection.readyState = 1;
    if (stubAbuseService) {
        otpAbuseService.allowOtpSend = async () => true;
        otpAbuseService.allowOtpVerification = async () => true;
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
        otpAbuseService.applyVerificationFriction = async () => {};
    }
    for (const [name, methods] of Object.entries(overrides)) {
        Object.assign(models[name], methods);
    }

    t.after(() => {
        for (const { model, methods } of originals)
            Object.assign(model, methods);
        mongoose.connection.readyState = originalReadyState;
        if (originalMongoUri === undefined) delete process.env.MONGO_URI;
        else process.env.MONGO_URI = originalMongoUri;
        if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalJwtSecret;
        if (originalOtpSecret === undefined) delete process.env.OTP_SECRET;
        else process.env.OTP_SECRET = originalOtpSecret;
        Object.assign(otpAbuseService, originalAbuseMethods);
        sentEmails.splice(0, sentEmails.length, ...previousEmails);
    });
}

test("signup OTP requests notify users when the email is already registered", async t => {
    const issuedRecords = [];
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => null,
            deleteMany: async () => ({ deletedCount: 0 }),
            create: async record => {
                const created = {
                    _id: `otp-${issuedRecords.length}`,
                    ...record
                };
                issuedRecords.push(created);
                return created;
            },
            deleteOne: async () => ({ deletedCount: 1 })
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => null,
            findOneAndUpdate: async () => ({})
        },
        User: {
            findOne: async query => {
                if (query.email === "registered@example.test") {
                    return { _id: "registered-user" };
                }
                if (query.username === "taken_name") {
                    return { _id: "username-owner" };
                }
                return null;
            }
        }
    });

    const newAddress = responseStub();
    await authController.sendOtp(
        {
            body: {
                email: "new@example.test",
                purpose: "signup",
                username: "new_person",
                password: "a-secure-test-password"
            },
            ip: "203.0.113.10"
        },
        newAddress
    );

    const registeredAddress = responseStub();
    await authController.sendOtp(
        {
            body: {
                email: "registered@example.test",
                purpose: "signup",
                username: "registered_person",
                password: "a-secure-test-password"
            },
            ip: "203.0.113.10"
        },
        registeredAddress
    );

    const takenUsername = responseStub();
    await authController.sendOtp(
        {
            body: {
                email: "another@example.test",
                purpose: "signup",
                username: "taken_name",
                password: "a-secure-test-password"
            },
            ip: "203.0.113.10"
        },
        takenUsername
    );

    assert.equal(newAddress.statusCode, 202);
    assert.equal(registeredAddress.statusCode, 409);
    assert.match(registeredAddress.body.message, /already exists.*log in/i);
    assert.equal(takenUsername.statusCode, 409);
    assert.match(takenUsername.body.message, /username is already taken/i);
    assert.equal(typeof newAddress.body.challengeToken, "string");
    assert.equal(registeredAddress.body.challengeToken, undefined);
    assert.equal(takenUsername.body.challengeToken, undefined);
    assert.equal(issuedRecords.length, 1);
    assert.equal(sentEmails.length, 1);
    assert.equal(
        issuedRecords[0].challengeHash,
        authService.hashOTP(newAddress.body.challengeToken)
    );
});

test("login OTP requests reject unknown users without issuing a code", async t => {
    let otpCreated = false;
    let emailSent = false;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            create: async () => {
                otpCreated = true;
            }
        },
        OTPGuard: {
            init: async () => OTPGuard
        },
        User: {
            findOne: async () => null
        }
    });
    emailService.sendOTPEmail = async () => {
        emailSent = true;
    };
    t.after(() => {
        emailService.sendOTPEmail = originalSendOTPEmail;
    });

    const response = responseStub();
    await authController.sendOtp(
        {
            body: { email: "missing@example.test", purpose: "login" },
            ip: "203.0.113.11"
        },
        response
    );

    assert.equal(response.statusCode, 404);
    assert.match(response.body.message, /user does not exist/i);
    assert.equal(otpCreated, false);
    assert.equal(emailSent, false);
});

test("password login reports when the user does not exist", async t => {
    const originalMethods = {
        getRateLimitKeys: loginRateLimitService.getRateLimitKeys,
        getRestriction: loginRateLimitService.getRestriction,
        reserveDeviceAttempt: loginRateLimitService.reserveDeviceAttempt,
        recordIpFailure: loginRateLimitService.recordIpFailure
    };
    installControllerStubs(t, {
        User: {
            findOne: () => ({ select: () => null })
        }
    });
    loginRateLimitService.getRateLimitKeys = () => ({
        device: "device",
        ip: "ip"
    });
    loginRateLimitService.getRestriction = async () => ({ restricted: false });
    loginRateLimitService.reserveDeviceAttempt = async () => ({
        restrictedUntil: null
    });
    loginRateLimitService.recordIpFailure = async () => {};
    t.after(() => {
        Object.assign(loginRateLimitService, originalMethods);
    });

    const response = responseStub();
    await authController.login(
        {
            body: { login: "missing@example.test", password: "password" },
            ip: "203.0.113.12"
        },
        response
    );

    assert.equal(response.statusCode, 401);
    assert.match(response.body.message, /user does not exist/i);
});

test("signup details cannot be replaced while an issued OTP is in its resend cooldown", async t => {
    const now = new Date();
    const signupDraft = {
        username: "original_user",
        passwordHash: "existing-bcrypt-hash"
    };
    let saved = false;
    let sendLimitChecks = 0;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => ({
                expiresAt: new Date(now.getTime() + 60_000),
                createdAt: now,
                signupData: signupDraft,
                async save() {
                    saved = true;
                }
            })
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => ({ lastSentAt: now, failedAttempts: 0 })
        },
        User: {
            findOne: async () => null
        }
    });
    otpAbuseService.allowOtpSend = async () => {
        sendLimitChecks += 1;
        return true;
    };

    const response = responseStub();
    await authController.sendOtp(
        {
            body: {
                email: "victim@example.test",
                purpose: "signup",
                username: "attacker_user",
                password: "attacker-controlled-password"
            },
            ip: "203.0.113.11"
        },
        response
    );

    assert.equal(response.statusCode, 202);
    assert.equal(saved, false);
    assert.equal(sendLimitChecks, 0);
    assert.deepEqual(signupDraft, {
        username: "original_user",
        passwordHash: "existing-bcrypt-hash"
    });
});

test("concurrent OTP send requests cannot both claim the email resend slot", async t => {
    let claimed = false;
    let created = 0;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => null,
            deleteMany: async () => ({ deletedCount: 0 }),
            create: async record => {
                created += 1;
                return { _id: "otp-race", ...record };
            },
            deleteOne: async () => ({ deletedCount: 1 })
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => null,
            findOneAndUpdate: async () => {
                if (claimed) {
                    const error = new Error("duplicate claim");
                    error.code = 11000;
                    throw error;
                }
                claimed = true;
                return {};
            }
        },
        User: {
            findOne: async query => (query.email ? null : null)
        }
    });

    const makeRequest = () => {
        const response = responseStub();
        return authController
            .sendOtp(
                {
                    body: {
                        email: "racing@example.test",
                        purpose: "signup",
                        username: "racing_user",
                        password: "secure-racing-password"
                    },
                    ip: "203.0.113.14"
                },
                response
            )
            .then(() => response);
    };

    const responses = await Promise.all([makeRequest(), makeRequest()]);
    assert.deepEqual(
        responses.map(response => response.statusCode).sort(),
        [202, 429]
    );
    assert.equal(created, 1);
    assert.equal(sentEmails.length, 1);
});

test("email delivery failures fail closed without logging address or OTP", async t => {
    let deleted = 0;
    let cooldownReleased;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => null,
            deleteMany: async () => ({ deletedCount: 0 }),
            create: async record => ({ _id: "otp-mail-failure", ...record }),
            deleteOne: async () => {
                deleted += 1;
                return { deletedCount: 1 };
            }
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => null,
            findOneAndUpdate: async () => ({}),
            updateOne: async (...args) => {
                cooldownReleased = args;
                return { modifiedCount: 1 };
            }
        },
        User: {
            findOne: async () => null
        }
    });
    emailFailure = true;
    t.after(() => {
        emailFailure = false;
    });
    const originalLog = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);
    t.after(() => {
        console.error = originalLog;
    });

    const response = responseStub();
    await authController.sendOtp(
        {
            body: {
                email: "private@example.test",
                purpose: "signup",
                username: "private_user",
                password: "private-password"
            },
            ip: "203.0.113.15"
        },
        response
    );

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
        message: "Could not process the code request."
    });
    assert.equal(deleted, 1);
    assert.deepEqual(cooldownReleased?.[0], {
        email: "private@example.test",
        purpose: "signup",
        lastSentAt: cooldownReleased?.[0].lastSentAt
    });
    assert.ok(cooldownReleased?.[0].lastSentAt instanceof Date);
    assert.deepEqual(cooldownReleased?.[1], { $unset: { lastSentAt: 1 } });
    assert.equal(
        JSON.stringify(logged).includes("private@example.test"),
        false
    );
    assert.equal(JSON.stringify(logged).includes(sentEmails[0].otp), false);
});

test("OTP verification is single-use even when two valid requests race", async t => {
    const token = "test-challenge-token";
    const code = "123456";
    let verificationSaved = false;
    const user = {
        _id: "0123456789abcdef01234567",
        name: "Test User",
        username: "test_user",
        email: "person@example.test",
        profilePicture: null,
        age: null,
        async save() {
            verificationSaved = true;
        }
    };
    let otpRecord;
    let consumed = false;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => otpRecord,
            findOneAndDelete: async () => {
                if (consumed) return null;
                consumed = true;
                return otpRecord;
            }
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => null,
            updateOne: async () => ({ modifiedCount: 1 })
        },
        User: {
            findOne: () => ({ select: async () => user })
        }
    });
    otpRecord = {
        _id: "otp-single-use",
        email: user.email,
        purpose: "login",
        otpHash: authService.hashOTP(code),
        challengeHash: authService.hashOTP(token),
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 0
    };

    const requests = Array.from({ length: 2 }, async () => {
        const response = responseStub();
        await authController.verifyOtp(
            {
                body: {
                    email: user.email,
                    otp: code,
                    challengeToken: token,
                    purpose: "login"
                },
                ip: "203.0.113.12"
            },
            response
        );
        return response;
    });
    const responses = await Promise.all(requests);

    assert.deepEqual(
        responses.map(response => response.statusCode).sort(),
        [200, 401]
    );
    assert.equal(user.emailVerifiedAt instanceof Date, true);
    assert.equal(verificationSaved, true);
});

test("signup OTP verification defers account creation until profile completion", async t => {
    const token = "signup-challenge-token";
    const code = "123456";
    const signupRecord = {
        _id: "otp-pending-signup",
        email: "new@example.test",
        purpose: "signup",
        signupData: {
            username: "new_user",
            passwordHash: "bcrypt-hash"
        },
        otpHash: "",
        challengeHash: "",
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 0
    };
    let pendingSignupUpdate;
    let createdUser = false;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => signupRecord,
            findOneAndDelete: async () => signupRecord
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => null,
            updateOne: async () => ({ modifiedCount: 1 })
        },
        PendingSignup: {
            init: async () => PendingSignup,
            findOneAndUpdate: async (...args) => {
                pendingSignupUpdate = args;
                return {};
            }
        },
        User: {
            findOne: async () => null,
            create: async () => {
                createdUser = true;
                throw new Error(
                    "User must not be created during OTP verification."
                );
            }
        }
    });
    signupRecord.otpHash = authService.hashOTP(code);
    signupRecord.challengeHash = authService.hashOTP(token);

    const response = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: signupRecord.email,
                otp: code,
                challengeToken: token,
                purpose: "signup"
            },
            ip: "203.0.113.16"
        },
        response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.pendingSignup, true);
    assert.equal(createdUser, false);
    assert.equal(response.cookies[0][0], "mustmake_pending_signup");
    assert.notEqual(response.cookies[0][0], "mustmake_session");
    assert.equal(pendingSignupUpdate[0].email, signupRecord.email);
    assert.equal(pendingSignupUpdate[1].$set.username, "new_user");
    assert.equal(pendingSignupUpdate[1].$set.passwordHash, "bcrypt-hash");
});

test("signup OTP verification cannot create a pending signup for an existing account", async t => {
    const token = "existing-account-challenge";
    const code = "123456";
    const signupRecord = {
        _id: "otp-existing-account",
        email: "existing@example.test",
        purpose: "signup",
        signupData: { username: "existing_user", passwordHash: "bcrypt-hash" },
        otpHash: "",
        challengeHash: "",
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 0
    };
    let otpDeleted = false;
    let pendingSignupCreated = false;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => signupRecord,
            deleteOne: async () => {
                otpDeleted = true;
                return { deletedCount: 1 };
            }
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => null
        },
        PendingSignup: {
            init: async () => PendingSignup,
            findOneAndUpdate: async () => {
                pendingSignupCreated = true;
            }
        },
        User: { findOne: async () => ({ _id: "existing-user" }) }
    });
    signupRecord.otpHash = authService.hashOTP(code);
    signupRecord.challengeHash = authService.hashOTP(token);

    const response = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: signupRecord.email,
                otp: code,
                challengeToken: token,
                purpose: "signup"
            },
            ip: "203.0.113.17"
        },
        response
    );

    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /already exists/i);
    assert.equal(otpDeleted, true);
    assert.equal(pendingSignupCreated, false);
});

test("first-details Continue creates the account only after required consent", async t => {
    const pendingSignup = {
        _id: "pending-signup",
        email: "new@example.test",
        username: "new_user",
        passwordHash: "bcrypt-hash"
    };
    const originalSave = User.prototype.save;
    let savedUser = null;
    installControllerStubs(t, {
        PendingSignup: {
            findOne: async () => pendingSignup,
            deleteOne: async () => ({ deletedCount: 1 })
        },
        User: { findOne: async () => null }
    });
    User.prototype.save = async function () {
        savedUser = this;
        return this;
    };
    t.after(() => {
        User.prototype.save = originalSave;
    });

    const response = responseStub();
    await profileController.completeSignup(
        {
            body: {
                name: "New Person",
                legalConsent: true
            },
            headers: {
                cookie: "mustmake_pending_signup=verified-token"
            }
        },
        response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(savedUser.name, "New Person");
    assert.equal(savedUser.email, pendingSignup.email);
    assert.equal(savedUser.emailVerifiedAt instanceof Date, true);
    assert.equal(savedUser.legalConsentAt instanceof Date, true);
    assert.equal(response.cookies[0][0], "mustmake_session");
});

test("first-details Continue rejects an email that already has an account", async t => {
    const pendingSignup = {
        _id: "pending-existing-signup",
        email: "existing@example.test",
        username: "existing_user",
        passwordHash: "bcrypt-hash"
    };
    const originalSave = User.prototype.save;
    let savedUser = false;
    let pendingDeleted = false;
    installControllerStubs(t, {
        PendingSignup: {
            findOne: async () => pendingSignup,
            deleteOne: async () => {
                pendingDeleted = true;
                return { deletedCount: 1 };
            }
        },
        User: { findOne: async () => ({ _id: "existing-user" }) }
    });
    User.prototype.save = async function () {
        savedUser = true;
        return this;
    };
    t.after(() => {
        User.prototype.save = originalSave;
    });

    const response = responseStub();
    await profileController.completeSignup(
        {
            body: {
                name: "Existing Person",
                legalConsent: true
            },
            headers: {
                cookie: "mustmake_pending_signup=verified-token"
            }
        },
        response
    );

    assert.equal(response.statusCode, 409);
    assert.match(
        response.body.message,
        /email already has an account.*log in instead/i
    );
    assert.equal(savedUser, false);
    assert.equal(pendingDeleted, true);
});

test("first-details Continue identifies an existing username separately", async t => {
    const pendingSignup = {
        _id: "pending-existing-username",
        email: "new@example.test",
        username: "taken_user",
        passwordHash: "bcrypt-hash"
    };
    let savedUser = false;
    installControllerStubs(t, {
        PendingSignup: {
            findOne: async () => pendingSignup
        },
        User: {
            findOne: async query =>
                query.email ? null : { _id: "existing-user" }
        }
    });
    const originalSave = User.prototype.save;
    User.prototype.save = async function () {
        savedUser = true;
        return this;
    };
    t.after(() => {
        User.prototype.save = originalSave;
    });

    const response = responseStub();
    await profileController.completeSignup(
        {
            body: {
                name: "New Person",
                legalConsent: true
            },
            headers: {
                cookie: "mustmake_pending_signup=verified-token"
            }
        },
        response
    );

    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /username is already taken/i);
    assert.equal(savedUser, false);
});

test("OTP expires and the fifth wrong code locks and consumes the challenge", async t => {
    const code = "123456";
    const token = "bound-challenge";
    let otpRecord;
    const guard = { failedAttempts: 0, attemptWindowStartedAt: null };
    let deleted = false;
    installControllerStubs(t, {
        OTP: {
            init: async () => OTP,
            findOne: async () => (deleted ? null : otpRecord),
            findOneAndUpdate: async () => {
                if (otpRecord.attempts >= authService.OTP_MAX_ATTEMPTS)
                    return null;
                otpRecord.attempts += 1;
                return { ...otpRecord };
            },
            deleteOne: async () => ({ deletedCount: 1 }),
            deleteMany: async () => {
                deleted = true;
                return { deletedCount: 1 };
            }
        },
        OTPGuard: {
            init: async () => OTPGuard,
            findOne: async () => (guard.failedAttempts ? guard : null),
            findOneAndUpdate: async (query, update, options) => {
                if (query.attemptWindowStartedAt?.$gt) {
                    if (!guard.attemptWindowStartedAt) return null;
                    guard.failedAttempts += 1;
                } else if (options?.upsert) {
                    guard.failedAttempts = 1;
                    guard.attemptWindowStartedAt =
                        update.$set.attemptWindowStartedAt;
                } else {
                    return null;
                }
                return { ...guard };
            }
        }
    });
    otpRecord = {
        _id: "otp-attempts",
        email: "person@example.test",
        purpose: "login",
        otpHash: authService.hashOTP(code),
        challengeHash: authService.hashOTP(token),
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 0
    };

    otpRecord.expiresAt = new Date(Date.now() - 1000);
    const expired = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: "person@example.test",
                otp: code,
                challengeToken: token,
                purpose: "login"
            },
            ip: "203.0.113.13"
        },
        expired
    );
    assert.equal(expired.statusCode, 401);
    otpRecord.expiresAt = new Date(Date.now() + 60_000);

    const statuses = [];
    for (
        let attempt = 0;
        attempt < authService.OTP_MAX_ATTEMPTS;
        attempt += 1
    ) {
        const response = responseStub();
        await authController.verifyOtp(
            {
                body: {
                    email: "person@example.test",
                    otp: "000000",
                    challengeToken: token,
                    purpose: "login"
                },
                ip: "203.0.113.13"
            },
            response
        );
        statuses.push(response.statusCode);
    }

    assert.ok(statuses.every(status => status === 401));
    assert.equal(deleted, true);
});

function installStatefulOtpEnvironment(t, user) {
    const throttles = new Map();
    const guards = new Map();
    let activeOtp = null;
    let otpSeq = 0;

    const guardKey = (email, purpose) => `${email}:${purpose}`;

    installControllerStubs(
        t,
        {
            User: {
                findOne: query => {
                    const matched = query.email === user.email ? user : null;
                    return {
                        then: (resolve, reject) =>
                            Promise.resolve(matched).then(resolve, reject),
                        select: async () => matched
                    };
                }
            },
            OTP: {
                init: async () => OTP,
                findOne: async query =>
                    activeOtp &&
                    activeOtp.email === query.email &&
                    activeOtp.purpose === query.purpose
                        ? activeOtp
                        : null,
                deleteMany: async query => {
                    if (
                        activeOtp &&
                        activeOtp.email === query.email &&
                        activeOtp.purpose === query.purpose
                    ) {
                        activeOtp = null;
                        return { deletedCount: 1 };
                    }
                    return { deletedCount: 0 };
                },
                deleteOne: async query => {
                    if (
                        activeOtp &&
                        (!query._id || activeOtp._id === query._id)
                    ) {
                        activeOtp = null;
                        return { deletedCount: 1 };
                    }
                    return { deletedCount: 0 };
                },
                create: async record => {
                    activeOtp = {
                        _id: `otp-${++otpSeq}`,
                        attempts: 0,
                        createdAt: new Date(),
                        ...record
                    };
                    return activeOtp;
                },
                findOneAndUpdate: async (query, update) => {
                    if (!activeOtp || activeOtp._id !== query._id) return null;
                    if (
                        query.attempts?.$lt !== undefined &&
                        !(activeOtp.attempts < query.attempts.$lt)
                    ) {
                        return null;
                    }
                    if (
                        query.expiresAt?.$gt &&
                        !(activeOtp.expiresAt > query.expiresAt.$gt)
                    ) {
                        return null;
                    }
                    activeOtp.attempts += update.$inc.attempts;
                    return { ...activeOtp };
                },
                findOneAndDelete: async query => {
                    if (
                        !activeOtp ||
                        activeOtp._id !== query._id ||
                        activeOtp.otpHash !== query.otpHash ||
                        activeOtp.challengeHash !== query.challengeHash ||
                        !(activeOtp.expiresAt > query.expiresAt.$gt) ||
                        !(activeOtp.attempts < query.attempts.$lt)
                    ) {
                        return null;
                    }
                    const deleted = activeOtp;
                    activeOtp = null;
                    return deleted;
                }
            },
            OTPGuard: {
                init: async () => OTPGuard,
                findOne: async query =>
                    guards.get(guardKey(query.email, query.purpose)) || null,
                findOneAndUpdate: async (query, update, options) => {
                    const key = guardKey(query.email, query.purpose);
                    const existing = guards.get(key) || {
                        email: query.email,
                        purpose: query.purpose,
                        failedAttempts: 0
                    };
                    if (query.$and) {
                        const resendCutoff =
                            query.$and[0].$or[1].lastSentAt.$lte;
                        const attemptCutoff =
                            query.$and[1].$or[1].attemptWindowStartedAt.$lte;
                        const maxAttempts =
                            query.$and[1].$or[2].failedAttempts.$lt;
                        if (
                            existing.lastSentAt &&
                            !(existing.lastSentAt <= resendCutoff)
                        )
                            return null;
                        if (
                            existing.attemptWindowStartedAt &&
                            existing.attemptWindowStartedAt > attemptCutoff &&
                            !(existing.failedAttempts < maxAttempts)
                        ) {
                            return null;
                        }
                        const next = {
                            ...existing,
                            lastSentAt: update.$set.lastSentAt
                        };
                        guards.set(key, next);
                        return next;
                    }
                    if (query.attemptWindowStartedAt?.$gt) {
                        if (
                            !existing.attemptWindowStartedAt ||
                            !(
                                existing.attemptWindowStartedAt >
                                query.attemptWindowStartedAt.$gt
                            )
                        ) {
                            return null;
                        }
                        existing.failedAttempts += update.$inc.failedAttempts;
                        guards.set(key, existing);
                        return { ...existing };
                    }
                    if (options?.upsert) {
                        const next = {
                            ...existing,
                            failedAttempts: update.$set.failedAttempts,
                            attemptWindowStartedAt:
                                update.$set.attemptWindowStartedAt
                        };
                        guards.set(key, next);
                        return { ...next };
                    }
                    return null;
                },
                updateOne: async (query, update) => {
                    const existing = guards.get(
                        guardKey(query.email, query.purpose)
                    );
                    if (!existing) return { modifiedCount: 0 };
                    if (update.$set?.failedAttempts !== undefined) {
                        existing.failedAttempts = update.$set.failedAttempts;
                    }
                    if (update.$unset?.attemptWindowStartedAt) {
                        delete existing.attemptWindowStartedAt;
                    }
                    if (update.$unset?.lastSentAt) {
                        delete existing.lastSentAt;
                    }
                    return { modifiedCount: 1 };
                }
            },
            OTPThrottle: {
                init: async () => OTPThrottle,
                findOne: filter => ({
                    async lean() {
                        const record = throttles.get(filter.keyHash);
                        if (!record) return null;
                        if (
                            filter.windowStartedAt?.$gt &&
                            !(
                                record.windowStartedAt >
                                filter.windowStartedAt.$gt
                            )
                        ) {
                            return null;
                        }
                        return { ...record };
                    }
                }),
                findOneAndUpdate: (filter, pipeline) => ({
                    async lean() {
                        const existing = throttles.get(filter.keyHash);
                        const cutoff =
                            pipeline[0].$set._resetWindow.$or[1].$lte[1];
                        const expiresAt = pipeline[1].$set.expiresAt;
                        const now = pipeline[1].$set.windowStartedAt.$cond[1];
                        const resetWindow =
                            !existing || existing.windowStartedAt <= cutoff;
                        const nextCond = pipeline[1].$set.count.$cond[2];
                        const maxCount = nextCond.$cond
                            ? nextCond.$cond[0].$gte[1]
                            : null;
                        let count;
                        if (resetWindow) {
                            count = 1;
                        } else if (
                            maxCount != null &&
                            existing.count >= maxCount
                        ) {
                            count = existing.count;
                        } else {
                            count = existing.count + 1;
                        }
                        const updated = {
                            keyHash: filter.keyHash,
                            count,
                            windowStartedAt: resetWindow
                                ? now
                                : existing.windowStartedAt,
                            expiresAt
                        };
                        throttles.set(filter.keyHash, updated);
                        return { ...updated };
                    }
                }),
                updateOne: async (filter, update) => {
                    const record = throttles.get(filter.keyHash);
                    if (!record) return { modifiedCount: 0 };
                    if (
                        filter.count?.$gt !== undefined &&
                        !(record.count > filter.count.$gt)
                    ) {
                        return { modifiedCount: 0 };
                    }
                    record.count += update.$inc.count;
                    return { modifiedCount: 1 };
                },
                deleteMany: async filter => {
                    let deletedCount = 0;
                    for (const key of filter.keyHash?.$in || []) {
                        if (throttles.delete(key)) deletedCount += 1;
                    }
                    return { deletedCount };
                }
            }
        },
        { stubAbuseService: false }
    );

    return {
        getActiveOtp: () => activeOtp,
        getGuard: purpose => guards.get(guardKey(user.email, purpose))
    };
}

test("unauthenticated attacker exhausting OTP verification from another IP cannot lock out the legitimate user", async t => {
    const user = {
        _id: "0123456789abcdef01234570",
        name: "Legit User",
        username: "legit_user",
        email: "victim@example.test",
        profilePicture: null,
        age: null,
        async save() {}
    };
    const state = installStatefulOtpEnvironment(t, user);
    const frictionDelays = [];
    otpAbuseService.applyVerificationFriction = async ms => {
        frictionDelays.push(ms);
    };

    // 1. Legitimate user requests an OTP from their IP.
    const sendRes = responseStub();
    await authController.sendOtp(
        {
            body: { email: user.email, purpose: "login" },
            ip: "203.0.113.50"
        },
        sendRes
    );
    assert.equal(sendRes.statusCode, 202);
    const victimChallenge = sendRes.body.challengeToken;
    const victimOtp = sentEmails[0].otp;
    const victimCookie = `${sendRes.cookies[0][0]}=${sendRes.cookies[0][1]}`;

    // 2. Attacker from another IP hammers verifyOtp without the challengeToken (including matching digits).
    const attackerStatuses = [];
    for (let i = 0; i < otpAbuseService.OTP_VERIFY_IP_EMAIL_LIMIT + 5; i += 1) {
        const res = responseStub();
        await authController.verifyOtp(
            {
                body: {
                    email: user.email,
                    otp: i === 0 ? victimOtp : "000000",
                    challengeToken:
                        i % 2 === 0 ? "" : "attacker-wrong-challenge",
                    purpose: "login"
                },
                ip: "198.51.100.20"
            },
            res
        );
        attackerStatuses.push(res);
    }

    assert.equal(
        attackerStatuses
            .slice(0, otpAbuseService.OTP_VERIFY_IP_EMAIL_LIMIT)
            .every(r => r.statusCode === 401),
        true
    );
    const blockedAttackerRes = attackerStatuses.slice(
        otpAbuseService.OTP_VERIFY_IP_EMAIL_LIMIT
    );
    assert.equal(
        blockedAttackerRes.every(r => r.statusCode === 429),
        true
    );
    assert.equal(blockedAttackerRes[0].body.canRequestNewCode, true);
    assert.ok(blockedAttackerRes[0].body.retryAfterMs > 0);
    assert.ok(Number(blockedAttackerRes[0].headers["Retry-After"]) >= 1);
    assert.ok(frictionDelays.length > 0);

    // Victim's active OTP and guard must remain intact.
    assert.equal(state.getActiveOtp().attempts, 0);
    assert.equal(state.getGuard("login").failedAttempts, 0);

    // 3. Legitimate user verifies from their IP and cookie without hitting 429.
    const verifyRes = responseStub();
    await authController.verifyOtp(
        {
            headers: { cookie: victimCookie },
            body: {
                email: user.email,
                otp: victimOtp,
                challengeToken: victimChallenge,
                purpose: "login"
            },
            ip: "203.0.113.50"
        },
        verifyRes
    );
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.success, true);
    assert.equal(verifyRes.cookies[0][0], "mustmake_session");
});

test("distributed attackers without challengeToken induce progressive friction without blocking valid OTP verification", async t => {
    const user = {
        _id: "0123456789abcdef01234571",
        name: "Target User",
        username: "target_user",
        email: "distributed-target@example.test",
        profilePicture: null,
        age: null,
        async save() {}
    };
    installStatefulOtpEnvironment(t, user);
    const frictionDelays = [];
    otpAbuseService.applyVerificationFriction = async ms => {
        frictionDelays.push(ms);
    };

    const sendRes = responseStub();
    await authController.sendOtp(
        {
            body: { email: user.email, purpose: "login" },
            ip: "203.0.113.60"
        },
        sendRes
    );
    const victimChallenge = sendRes.body.challengeToken;
    const victimOtp = sentEmails[0].otp;

    // 25 distinct attacker IPs probe the email without the valid challengeToken.
    for (let i = 0; i < 25; i += 1) {
        const res = responseStub();
        await authController.verifyOtp(
            {
                body: {
                    email: user.email,
                    otp: String(100000 + i),
                    challengeToken: `wrong-challenge-${i}`,
                    purpose: "login"
                },
                ip: `192.0.2.${i + 1}`
            },
            res
        );
        assert.equal(res.statusCode, 401);
    }

    assert.ok(
        frictionDelays.some(
            ms => ms >= otpAbuseService.OTP_VERIFY_FRICTION_BASE_MS
        )
    );

    // Legitimate user still succeeds cleanly with valid OTP + challengeToken.
    const victimRes = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: user.email,
                otp: victimOtp,
                challengeToken: victimChallenge,
                purpose: "login"
            },
            ip: "203.0.113.60"
        },
        victimRes
    );
    assert.equal(victimRes.statusCode, 200);
    assert.equal(victimRes.body.success, true);
});

test("distributed brute force sharing a challengeToken is still blocked across all IPs", async t => {
    const user = {
        _id: "0123456789abcdef01234572",
        name: "Challenge User",
        username: "challenge_user",
        email: "challenge-target@example.test",
        profilePicture: null,
        age: null,
        async save() {}
    };
    const state = installStatefulOtpEnvironment(t, user);
    otpAbuseService.applyVerificationFriction = async () => {};

    const sendRes = responseStub();
    await authController.sendOtp(
        {
            body: { email: user.email, purpose: "login" },
            ip: "198.51.100.1"
        },
        sendRes
    );
    const issuedChallenge = sendRes.body.challengeToken;
    const realOtp = sentEmails[0].otp;

    const statuses = [];
    for (
        let i = 0;
        i < otpAbuseService.OTP_VERIFY_CHALLENGE_LIMIT + 3;
        i += 1
    ) {
        const res = responseStub();
        await authController.verifyOtp(
            {
                body: {
                    email: user.email,
                    otp: "000000",
                    challengeToken: issuedChallenge,
                    purpose: "login"
                },
                ip: `198.51.100.${i + 10}`
            },
            res
        );
        statuses.push(res.statusCode);
    }

    assert.equal(state.getActiveOtp(), null);
    assert.deepEqual(
        statuses
            .slice(0, otpAbuseService.OTP_VERIFY_CHALLENGE_LIMIT)
            .every(s => s === 401),
        true
    );
    assert.deepEqual(
        statuses
            .slice(otpAbuseService.OTP_VERIFY_CHALLENGE_LIMIT)
            .every(s => s === 429),
        true
    );

    // Even guessing the real OTP later with the burned challengeToken is rejected.
    const replayRes = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: user.email,
                otp: realOtp,
                challengeToken: issuedChallenge,
                purpose: "login"
            },
            ip: "198.51.100.99"
        },
        replayRes
    );
    assert.equal(replayRes.statusCode, 429);
});

test("exhausted requester on a shared IP recovers by requesting a fresh OTP and verifies valid code at boundary", async t => {
    const user = {
        _id: "0123456789abcdef01234573",
        name: "Recovery User",
        username: "recovery_user",
        email: "recover-nat@example.test",
        profilePicture: null,
        age: null,
        async save() {}
    };
    const state = installStatefulOtpEnvironment(t, user);
    otpAbuseService.applyVerificationFriction = async () => {};

    const sharedIp = "203.0.113.99";
    const firstSend = responseStub();
    await authController.sendOtp(
        {
            body: { email: user.email, purpose: "login" },
            ip: sharedIp
        },
        firstSend
    );
    assert.equal(firstSend.statusCode, 202);
    const firstChallenge = firstSend.body.challengeToken;
    const firstOtp = sentEmails[0].otp;

    // 9 wrong attempts (missing challengeToken) from sharedIp, followed by valid 10th attempt.
    for (let i = 0; i < otpAbuseService.OTP_VERIFY_IP_EMAIL_LIMIT - 1; i += 1) {
        const res = responseStub();
        await authController.verifyOtp(
            {
                body: { email: user.email, otp: "000000", purpose: "login" },
                ip: sharedIp
            },
            res
        );
        assert.equal(res.statusCode, 401);
    }
    const boundarySuccess = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: user.email,
                otp: firstOtp,
                challengeToken: firstChallenge,
                purpose: "login"
            },
            ip: sharedIp
        },
        boundarySuccess
    );
    assert.equal(boundarySuccess.statusCode, 200);

    // Now exhaust the sharedIp bucket completely (10 wrong attempts -> 11th returns 429).
    const secondSend = responseStub();
    state.getGuard("login").lastSentAt = new Date(Date.now() - 120_000);
    await authController.sendOtp(
        {
            body: { email: user.email, purpose: "login" },
            ip: sharedIp
        },
        secondSend
    );
    assert.equal(secondSend.statusCode, 202);

    for (let i = 0; i < otpAbuseService.OTP_VERIFY_IP_EMAIL_LIMIT; i += 1) {
        const res = responseStub();
        await authController.verifyOtp(
            {
                body: { email: user.email, otp: "000000", purpose: "login" },
                ip: sharedIp
            },
            res
        );
        assert.equal(res.statusCode, 401);
    }
    const blockedRes = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: user.email,
                otp: sentEmails[1].otp,
                challengeToken: secondSend.body.challengeToken,
                purpose: "login"
            },
            ip: sharedIp
        },
        blockedRes
    );
    assert.equal(blockedRes.statusCode, 429);
    assert.equal(blockedRes.body.canRequestNewCode, true);

    // User requests a fresh OTP after cooldown -> recovers requester bucket and verifies new OTP.
    state.getGuard("login").lastSentAt = new Date(Date.now() - 120_000);
    const recoverySend = responseStub();
    await authController.sendOtp(
        {
            body: { email: user.email, purpose: "login" },
            ip: sharedIp
        },
        recoverySend
    );
    assert.equal(recoverySend.statusCode, 202);

    const recoveryVerify = responseStub();
    await authController.verifyOtp(
        {
            body: {
                email: user.email,
                otp: sentEmails[2].otp,
                challengeToken: recoverySend.body.challengeToken,
                purpose: "login"
            },
            ip: sharedIp
        },
        recoveryVerify
    );
    assert.equal(recoveryVerify.statusCode, 200);
    assert.equal(recoveryVerify.body.success, true);
});
