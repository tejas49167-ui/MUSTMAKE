const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const express = require("express");
const OTPThrottle = require("../models/OTPThrottle");
const User = require("../models/User");
const {
    createMongoRateLimiter,
    createMemoryRateLimiter
} = require("../middleware/rate-limit");
const workoutsRoutes = require("../routes/workouts.routes");
const competitionRoutes = require("../routes/competition.routes");
const profileRoutes = require("../routes/profile.routes");
const emailPreferencesRoutes = require("../routes/email-preferences.routes");
const authRoutes = require("../routes/auth.routes");

function stubThrottleStore(t) {
    const previousSecret = process.env.OTP_SECRET;
    const previousMongoUri = process.env.MONGO_URI;
    const previousReadyState = mongoose.connection.readyState;
    process.env.OTP_SECRET = "api-rate-limit-test-secret";
    process.env.MONGO_URI =
        "mongodb://127.0.0.1:27017/mustmake-rate-limit-test";
    mongoose.connection.readyState = 1;

    const originals = {
        init: OTPThrottle.init,
        findOneAndUpdate: OTPThrottle.findOneAndUpdate
    };
    const records = new Map();

    OTPThrottle.init = async () => OTPThrottle;
    OTPThrottle.findOneAndUpdate = (filter, pipeline) => ({
        async lean() {
            const existing = records.get(filter.keyHash);
            const resetCond = pipeline[0].$set._resetWindow.$or;
            const cutoff = resetCond[1].$lte[1];
            const expiresAt = pipeline[1].$set.expiresAt;
            const windowMs = expiresAt.getTime() - 24 * 60 * 60 * 1000;
            const now = new Date(
                cutoff.getTime() +
                    (pipeline[1].$set.windowStartedAt.$cond[1].getTime() -
                        cutoff.getTime())
            );
            const resetWindow = !existing || existing.windowStartedAt <= cutoff;
            const nextCond = pipeline[1].$set.count.$cond[2];
            const maxCount = nextCond.$cond ? nextCond.$cond[0].$gte[1] : null;

            let count;
            if (resetWindow) {
                count = 1;
            } else if (maxCount != null && existing.count >= maxCount) {
                count = existing.count;
            } else {
                count = existing.count + 1;
            }

            const updated = {
                keyHash: filter.keyHash,
                count,
                windowStartedAt: resetWindow ? now : existing.windowStartedAt,
                expiresAt: new Date(windowMs + 24 * 60 * 60 * 1000)
            };
            records.set(filter.keyHash, updated);
            return { ...updated };
        }
    });

    t.after(() => {
        Object.assign(OTPThrottle, originals);
        mongoose.connection.readyState = previousReadyState;
        if (previousSecret === undefined) delete process.env.OTP_SECRET;
        else process.env.OTP_SECRET = previousSecret;
        if (previousMongoUri === undefined) delete process.env.MONGO_URI;
        else process.env.MONGO_URI = previousMongoUri;
    });

    return records;
}

function createResponseStub() {
    return {
        statusCode: 200,
        headers: {},
        body: null,
        set(name, value) {
            this.headers[name] = value;
            return this;
        },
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

function getRouteStack(router, method, path) {
    const layer = router.stack.find(
        item =>
            item.route &&
            item.route.path === path &&
            item.route.methods[method.toLowerCase()]
    );
    return layer ? layer.route.stack.map(s => s.handle) : [];
}

test("Mongo-backed rate limiter reuses OTPThrottle, isolates users, and sets Retry-After on 429", async t => {
    stubThrottleStore(t);
    const limiter = createMongoRateLimiter({
        scope: "test-write-scope",
        limit: 2,
        windowMs: 60_000,
        message: "Write rate limit exceeded."
    });

    for (let i = 0; i < 2; i += 1) {
        const res = createResponseStub();
        let nextCalled = false;
        await limiter({ userId: "user-a", ip: "203.0.113.1" }, res, () => {
            nextCalled = true;
        });
        assert.equal(nextCalled, true);
        assert.equal(res.headers["X-RateLimit-Limit"], "2");
        assert.equal(res.headers["X-RateLimit-Remaining"], String(1 - i));
    }

    // 3rd request for user-a is rejected with 429
    const blockedRes = createResponseStub();
    let blockedNext = false;
    await limiter({ userId: "user-a", ip: "203.0.113.1" }, blockedRes, () => {
        blockedNext = true;
    });
    assert.equal(blockedNext, false);
    assert.equal(blockedRes.statusCode, 429);
    assert.equal(blockedRes.body.message, "Write rate limit exceeded.");
    assert.ok(Number(blockedRes.headers["Retry-After"]) >= 1);

    // Separate user on same IP still gets full quota
    const otherRes = createResponseStub();
    let otherNext = false;
    await limiter({ userId: "user-b", ip: "203.0.113.1" }, otherRes, () => {
        otherNext = true;
    });
    assert.equal(otherNext, true);
});

test("memory burst rate limiter protects API routes and returns 429 when exceeded", () => {
    const limiter = createMemoryRateLimiter({
        limit: 3,
        windowMs: 60_000,
        message: "Too many API requests."
    });

    for (let i = 0; i < 3; i += 1) {
        const res = createResponseStub();
        let nextCalled = false;
        limiter({ ip: "198.51.100.2" }, res, () => {
            nextCalled = true;
        });
        assert.equal(nextCalled, true);
    }

    const blocked = createResponseStub();
    let nextCalled = false;
    limiter({ ip: "198.51.100.2" }, blocked, () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.body.message, "Too many API requests.");
    assert.ok(Number(blocked.headers["Retry-After"]) >= 1);
});

test("authenticated write routes mount rate-limiting middleware after auth and return 429 when throttled", async t => {
    stubThrottleStore(t);
    const jwt = require("jsonwebtoken");
    const previousJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "api-rate-limit-jwt-secret";
    const originalExists = User.exists;
    User.exists = async () => ({ _id: "657f1f77bcf86cd799439011" });
    t.after(() => {
        User.exists = originalExists;
        if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousJwtSecret;
    });

    const expectedProtectedRoutes = [
        [workoutsRoutes, "post", "/api/workouts", 30],
        [workoutsRoutes, "put", "/api/workouts/:id", 60],
        [workoutsRoutes, "delete", "/api/workouts/:id", 60],
        [competitionRoutes, "post", "/api/competition/add", 20],
        [competitionRoutes, "delete", "/api/competition/:userId", 30],
        [profileRoutes, "post", "/api/profile/upload-signature", 15],
        [profileRoutes, "put", "/api/profile", 20],
        [profileRoutes, "put", "/api/profile/first-details", 20],
        [profileRoutes, "put", "/api/settings/privacy", 20],
        [profileRoutes, "post", "/api/account/delete-otp", 5],
        [profileRoutes, "post", "/api/account/delete-confirmation", 10],
        [profileRoutes, "delete", "/api/account", 5],
        [
            emailPreferencesRoutes,
            "put",
            "/api/settings/email-notifications",
            20
        ],
        [authRoutes, "post", "/api/auth/logout", 60]
    ];

    for (const [router, method, routePath] of expectedProtectedRoutes) {
        const handlers = getRouteStack(router, method, routePath);
        assert.ok(
            handlers.length >= 3,
            `${method.toUpperCase()} ${routePath} should have auth + rate-limiter + handler`
        );
        assert.equal(
            handlers[1].name,
            "mongoRateLimiter",
            `${method.toUpperCase()} ${routePath} should mount mongoRateLimiter`
        );
    }

    const completeSignupHandlers = getRouteStack(
        authRoutes,
        "put",
        "/api/auth/complete-signup"
    );
    assert.equal(completeSignupHandlers[0].name, "mongoRateLimiter");

    // End-to-end HTTP check through Express router for upload-signature and competition add
    const testApp = express();
    testApp.use(express.json());
    testApp.use(profileRoutes);
    testApp.use(competitionRoutes);
    testApp.use(workoutsRoutes);

    const server = testApp.listen(0);
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
    });
    await new Promise(resolve => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = jwt.sign(
        { userId: "657f1f77bcf86cd799439011" },
        process.env.JWT_SECRET
    );
    const cookieHeader = `mustmake_session=${token}`;

    // Exhaust upload-signature limit (15)
    for (let i = 0; i < 15; i += 1) {
        const res = await fetch(`${baseUrl}/api/profile/upload-signature`, {
            method: "POST",
            headers: {
                Cookie: cookieHeader,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ fileType: "image/gif", fileSize: 100 })
        });
        assert.equal(res.status, 400);
    }
    const throttledUpload = await fetch(
        `${baseUrl}/api/profile/upload-signature`,
        {
            method: "POST",
            headers: {
                Cookie: cookieHeader,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ fileType: "image/jpeg", fileSize: 100 })
        }
    );
    assert.equal(throttledUpload.status, 429);

    // Exhaust competition/add limit (20)
    for (let i = 0; i < 20; i += 1) {
        const res = await fetch(`${baseUrl}/api/competition/add`, {
            method: "POST",
            headers: {
                Cookie: cookieHeader,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({})
        });
        assert.equal(res.status, 400);
    }
    const throttledCompAdd = await fetch(`${baseUrl}/api/competition/add`, {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({})
    });
    assert.equal(throttledCompAdd.status, 429);

    // Exhaust workout creation limit (30)
    for (let i = 0; i < 30; i += 1) {
        const res = await fetch(`${baseUrl}/api/workouts`, {
            method: "POST",
            headers: {
                Cookie: cookieHeader,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({})
        });
        assert.equal(res.status, 400);
    }
    const throttledWorkout = await fetch(`${baseUrl}/api/workouts`, {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({})
    });
    assert.equal(throttledWorkout.status, 429);
});
