const connectDB = require("../config/database");
const {
    computeRetryAfterMs,
    reserveScope
} = require("../services/otp-abuse.service");

function defaultKeyGenerator(req) {
    if (req.userId) return `user:${String(req.userId)}`;
    return `ip:${req.ip || req.socket?.remoteAddress || "unknown"}`;
}

function defaultIpKeyGenerator(req) {
    return `ip:${req.ip || req.socket?.remoteAddress || "unknown"}`;
}

function applyRateLimitHeaders(res, limit, remaining, resetAtMs) {
    if (typeof res.set !== "function") return;
    res.set("X-RateLimit-Limit", String(limit));
    res.set("X-RateLimit-Remaining", String(Math.max(0, remaining)));
    res.set("X-RateLimit-Reset", String(Math.ceil(resetAtMs / 1000)));
}

function sendRateLimitExceeded(res, retryAfterMs, message) {
    const safeRetryAfterMs = Math.max(0, Number(retryAfterMs) || 0);
    if (typeof res.set === "function") {
        res.set(
            "Retry-After",
            String(Math.max(1, Math.ceil(safeRetryAfterMs / 1000)))
        );
    }
    return res.status(429).json({
        message: message || "Too many requests. Please try again later.",
        retryAfterMs: safeRetryAfterMs
    });
}

/**
 * Creates a persistent MongoDB-backed rate-limiting middleware reusing the
 * existing OTPThrottle sliding/fixed-window atomic counter infrastructure.
 */
function createMongoRateLimiter({
    scope,
    limit,
    windowMs,
    keyGenerator = defaultKeyGenerator,
    message = "Too many requests. Please try again later.",
    skip
} = {}) {
    if (!scope || !Number.isInteger(limit) || limit < 1) {
        throw new Error(
            "Rate limiter requires a valid scope and positive limit."
        );
    }
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
        throw new Error("Rate limiter requires a positive windowMs.");
    }

    return async function mongoRateLimiter(req, res, next) {
        if (typeof skip === "function" && skip(req)) {
            return next();
        }

        try {
            await connectDB();
            const now = new Date();
            const identifier = keyGenerator(req);
            const bucket = await reserveScope(
                scope,
                identifier,
                limit,
                windowMs,
                now
            );
            const resetAtMs = bucket.windowStartedAt
                ? bucket.windowStartedAt.getTime() + windowMs
                : now.getTime() + windowMs;

            applyRateLimitHeaders(res, limit, limit - bucket.count, resetAtMs);

            if (!bucket.allowed) {
                const retryAfterMs = computeRetryAfterMs(
                    [bucket],
                    windowMs,
                    now
                );
                return sendRateLimitExceeded(res, retryAfterMs, message);
            }

            return next();
        } catch (error) {
            return next(error);
        }
    };
}

/**
 * Creates a lightweight in-memory fixed-window burst rate limiter with lazy
 * expiration (no background timers) for app-level endpoint protection.
 */
function createMemoryRateLimiter({
    limit,
    windowMs,
    keyGenerator = defaultIpKeyGenerator,
    message = "Too many requests. Please try again later.",
    skip,
    maxEntries = 10000
} = {}) {
    if (!Number.isInteger(limit) || limit < 1) {
        throw new Error("Rate limiter requires a positive integer limit.");
    }
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
        throw new Error("Rate limiter requires a positive windowMs.");
    }

    const buckets = new Map();

    function pruneExpired(nowMs) {
        if (buckets.size < maxEntries) return;
        for (const [key, entry] of buckets.entries()) {
            if (entry.resetAtMs <= nowMs) {
                buckets.delete(key);
            }
        }
        while (buckets.size >= maxEntries) {
            const oldestKey = buckets.keys().next().value;
            if (oldestKey === undefined) break;
            buckets.delete(oldestKey);
        }
    }

    return function memoryRateLimiter(req, res, next) {
        if (typeof skip === "function" && skip(req)) {
            return next();
        }

        const nowMs = Date.now();
        const key = keyGenerator(req);
        let entry = buckets.get(key);

        if (!entry || entry.resetAtMs <= nowMs) {
            pruneExpired(nowMs);
            entry = {
                count: 0,
                resetAtMs: nowMs + windowMs
            };
        }

        entry.count += 1;
        buckets.set(key, entry);

        applyRateLimitHeaders(res, limit, limit - entry.count, entry.resetAtMs);

        if (entry.count > limit) {
            const retryAfterMs = Math.max(0, entry.resetAtMs - nowMs);
            return sendRateLimitExceeded(res, retryAfterMs, message);
        }

        return next();
    };
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;

const apiRateLimiter = createMemoryRateLimiter({
    limit: 120,
    windowMs: ONE_MINUTE_MS,
    message: "Too many API requests. Please slow down and try again."
});

const workoutCreateRateLimit = createMongoRateLimiter({
    scope: "api-workout-create",
    limit: 30,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many workout entries. Please wait before logging more."
});

const workoutModifyRateLimit = createMongoRateLimiter({
    scope: "api-workout-modify",
    limit: 60,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many workout updates. Please try again later."
});

const competitionAddRateLimit = createMongoRateLimiter({
    scope: "api-competition-add",
    limit: 20,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many competitor additions. Please try again later."
});

const competitionRemoveRateLimit = createMongoRateLimiter({
    scope: "api-competition-remove",
    limit: 30,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many competitor removals. Please try again later."
});

const uploadSignatureRateLimit = createMongoRateLimiter({
    scope: "api-profile-upload-signature",
    limit: 15,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many upload requests. Please try again later."
});

const profileUpdateRateLimit = createMongoRateLimiter({
    scope: "api-profile-update",
    limit: 20,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many profile updates. Please try again later."
});

const privacyUpdateRateLimit = createMongoRateLimiter({
    scope: "api-privacy-update",
    limit: 20,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many privacy setting changes. Please try again later."
});

const emailPreferencesRateLimit = createMongoRateLimiter({
    scope: "api-email-preferences-update",
    limit: 20,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many email preference updates. Please try again later."
});

const accountDeletionOtpRateLimit = createMongoRateLimiter({
    scope: "api-account-delete-otp",
    limit: 5,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many account deletion code requests. Please try again later."
});

const accountDeletionConfirmRateLimit = createMongoRateLimiter({
    scope: "api-account-delete-confirm",
    limit: 10,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many confirmation attempts. Please try again later."
});

const accountDeletionRateLimit = createMongoRateLimiter({
    scope: "api-account-delete",
    limit: 5,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many account deletion requests. Please try again later."
});

const completeSignupRateLimit = createMongoRateLimiter({
    scope: "api-auth-complete-signup",
    limit: 20,
    windowMs: FIFTEEN_MINUTES_MS,
    keyGenerator: defaultIpKeyGenerator,
    message: "Too many signup completion requests. Please try again later."
});

const logoutRateLimit = createMongoRateLimiter({
    scope: "api-auth-logout",
    limit: 60,
    windowMs: FIFTEEN_MINUTES_MS,
    message: "Too many logout requests. Please try again later."
});

module.exports = {
    createMongoRateLimiter,
    createMemoryRateLimiter,
    apiRateLimiter,
    workoutCreateRateLimit,
    workoutModifyRateLimit,
    competitionAddRateLimit,
    competitionRemoveRateLimit,
    uploadSignatureRateLimit,
    profileUpdateRateLimit,
    privacyUpdateRateLimit,
    emailPreferencesRateLimit,
    accountDeletionOtpRateLimit,
    accountDeletionConfirmRateLimit,
    accountDeletionRateLimit,
    completeSignupRateLimit,
    logoutRateLimit
};
