const crypto = require("crypto");
const OTPThrottle = require("../models/OTPThrottle");
const { getCookieValue } = require("../utils/cookie");

const OTP_SEND_EMAIL_LIMIT = 10;
const OTP_SEND_IP_LIMIT = 100;
const OTP_SEND_WINDOW_MS = 30 * 60 * 1000;

const OTP_VERIFY_IP_EMAIL_LIMIT = 10;
const OTP_VERIFY_IP_LIMIT = 60;
const OTP_VERIFY_CLIENT_EMAIL_LIMIT = 10;
const OTP_VERIFY_CLIENT_LIMIT = 30;
const OTP_VERIFY_CHALLENGE_LIMIT = 10;
const OTP_VERIFY_WINDOW_MS = 15 * 60 * 1000;

const OTP_VERIFY_FRICTION_THRESHOLD = 5;
const OTP_VERIFY_TARGET_PRESSURE_THRESHOLD = 15;
const OTP_VERIFY_FRICTION_BASE_MS = 250;
const OTP_VERIFY_FRICTION_MAX_MS = 2000;

const OTP_CLIENT_COOKIE_NAME = "mm_otp_client";
const LOGIN_DEVICE_COOKIE_NAME = "mm_login_device";
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const THROTTLE_TTL_MS = 24 * 60 * 60 * 1000;

function hashKey(scope, value) {
    const secret = process.env.OTP_SECRET || process.env.JWT_SECRET;
    if (!secret) throw new Error("OTP_SECRET or JWT_SECRET is missing.");

    return crypto
        .createHmac("sha256", secret)
        .update(`${scope}:${value}`)
        .digest("hex");
}

function getVerificationClientId(req) {
    const cookieHeader = req?.headers?.cookie;
    for (const cookieName of [
        OTP_CLIENT_COOKIE_NAME,
        LOGIN_DEVICE_COOKIE_NAME
    ]) {
        const candidate = getCookieValue(cookieHeader, cookieName);
        if (candidate && CLIENT_ID_PATTERN.test(candidate)) {
            return candidate;
        }
    }
    return null;
}

function ensureVerificationClientId(req, res) {
    const existing = getVerificationClientId(req);
    if (existing) return existing;
    if (typeof res?.cookie !== "function") return null;

    const clientId = crypto.randomBytes(32).toString("base64url");
    const secure = process.env.NODE_ENV === "production";
    res.cookie(OTP_CLIENT_COOKIE_NAME, clientId, {
        httpOnly: true,
        secure,
        sameSite: secure ? "none" : "lax",
        path: "/",
        maxAge: 365 * 24 * 60 * 60 * 1000
    });
    return clientId;
}

function createCounterPipeline(now, windowMs, maxCount = null) {
    const windowExpired = {
        $or: [
            { $eq: [{ $ifNull: ["$windowStartedAt", null] }, null] },
            { $lte: ["$windowStartedAt", new Date(now.getTime() - windowMs)] }
        ]
    };
    const nextCount =
        maxCount == null
            ? { $add: [{ $ifNull: ["$count", 0] }, 1] }
            : {
                  $cond: [
                      { $gte: [{ $ifNull: ["$count", 0] }, maxCount] },
                      "$count",
                      { $add: [{ $ifNull: ["$count", 0] }, 1] }
                  ]
              };

    return [
        { $set: { _resetWindow: windowExpired } },
        {
            $set: {
                count: {
                    $cond: ["$_resetWindow", 1, nextCount]
                },
                windowStartedAt: {
                    $cond: ["$_resetWindow", now, "$windowStartedAt"]
                },
                expiresAt: new Date(now.getTime() + THROTTLE_TTL_MS)
            }
        },
        { $unset: "_resetWindow" }
    ];
}

async function increment(keyHash, windowMs, now = new Date(), maxCount = null) {
    const update = createCounterPipeline(now, windowMs, maxCount);
    try {
        return await OTPThrottle.findOneAndUpdate({ keyHash }, update, {
            returnDocument: "after",
            upsert: true,
            setDefaultsOnInsert: false,
            updatePipeline: true
        }).lean();
    } catch (error) {
        if (error.code !== 11000) throw error;

        return OTPThrottle.findOneAndUpdate({ keyHash }, update, {
            returnDocument: "after",
            upsert: false,
            updatePipeline: true
        }).lean();
    }
}

async function allowRequest(scope, value, limit, windowMs, now) {
    const keyHash = hashKey(scope, value);
    const result = await increment(keyHash, windowMs, now);
    return result.count <= limit;
}

async function reserveScope(scope, value, limit, windowMs, now = new Date()) {
    const keyHash = hashKey(scope, value);
    const result = await increment(keyHash, windowMs, now, limit + 1);
    const allowed = result.count <= limit;
    return {
        scope,
        keyHash,
        allowed,
        reserved: allowed,
        count: result.count,
        windowStartedAt: result.windowStartedAt || null
    };
}

async function releaseKeyHashes(keyHashes) {
    const uniqueKeys = [...new Set((keyHashes || []).filter(Boolean))];
    if (uniqueKeys.length === 0 || typeof OTPThrottle.updateOne !== "function")
        return;

    await Promise.all(
        uniqueKeys.map(keyHash =>
            OTPThrottle.updateOne(
                { keyHash, count: { $gt: 0 } },
                { $inc: { count: -1 } }
            )
        )
    );
}

async function deleteKeyHashes(keyHashes) {
    const uniqueKeys = [...new Set((keyHashes || []).filter(Boolean))];
    if (uniqueKeys.length === 0 || typeof OTPThrottle.deleteMany !== "function")
        return;

    await OTPThrottle.deleteMany({ keyHash: { $in: uniqueKeys } });
}

function computeRetryAfterMs(buckets, windowMs, now = new Date()) {
    let maxRemainingMs = 0;
    for (const bucket of buckets) {
        if (bucket.allowed) continue;
        if (!bucket.windowStartedAt) return windowMs;
        const remainingMs = Math.max(
            0,
            bucket.windowStartedAt.getTime() + windowMs - now.getTime()
        );
        if (remainingMs > maxRemainingMs) maxRemainingMs = remainingMs;
    }
    return maxRemainingMs;
}

async function getTargetFailureCount(email, now) {
    if (typeof OTPThrottle.findOne !== "function") return 0;

    const keyHash = hashKey("otp-verify-email-pressure", email);
    const query = OTPThrottle.findOne({
        keyHash,
        windowStartedAt: { $gt: new Date(now.getTime() - OTP_VERIFY_WINDOW_MS) }
    });
    const record =
        query && typeof query.lean === "function"
            ? await query.lean()
            : await query;
    return Number(record?.count) || 0;
}

function computeVerificationFrictionDelay({
    ipEmailCount = 0,
    clientEmailCount = 0,
    targetPressureCount = 0
}) {
    const requesterExcess = Math.max(
        ipEmailCount - OTP_VERIFY_FRICTION_THRESHOLD + 1,
        clientEmailCount - OTP_VERIFY_FRICTION_THRESHOLD + 1,
        0
    );
    const targetExcess =
        targetPressureCount >= OTP_VERIFY_TARGET_PRESSURE_THRESHOLD
            ? Math.ceil(
                  (targetPressureCount -
                      OTP_VERIFY_TARGET_PRESSURE_THRESHOLD +
                      1) /
                      3
              )
            : 0;
    const step = Math.max(requesterExcess, targetExcess);
    if (step <= 0) return 0;

    return Math.min(
        OTP_VERIFY_FRICTION_MAX_MS,
        OTP_VERIFY_FRICTION_BASE_MS * 2 ** Math.min(step - 1, 4)
    );
}

function applyVerificationFriction(delayMs) {
    if (!Number.isFinite(delayMs) || delayMs <= 0) return Promise.resolve();
    return new Promise(resolve => setTimeout(resolve, delayMs));
}

async function allowOtpSend(email, ip, now = new Date()) {
    const [emailAllowed, ipAllowed] = await Promise.all([
        allowRequest(
            "otp-send-email",
            email,
            OTP_SEND_EMAIL_LIMIT,
            OTP_SEND_WINDOW_MS,
            now
        ),
        allowRequest(
            "otp-send-ip",
            ip,
            OTP_SEND_IP_LIMIT,
            OTP_SEND_WINDOW_MS,
            now
        )
    ]);
    return emailAllowed && ipAllowed;
}

async function reserveOtpVerification({
    email,
    ip,
    clientId = null,
    challengeToken = "",
    now = new Date()
}) {
    const requesterSpecs = [
        {
            scope: "otp-verify-ip-email",
            value: `${ip}:${email}`,
            limit: OTP_VERIFY_IP_EMAIL_LIMIT,
            isEmailScoped: true
        },
        {
            scope: "otp-verify-ip",
            value: ip,
            limit: OTP_VERIFY_IP_LIMIT,
            isEmailScoped: false
        }
    ];
    if (clientId) {
        requesterSpecs.push(
            {
                scope: "otp-verify-client-email",
                value: `${clientId}:${email}`,
                limit: OTP_VERIFY_CLIENT_EMAIL_LIMIT,
                isEmailScoped: true
            },
            {
                scope: "otp-verify-client",
                value: clientId,
                limit: OTP_VERIFY_CLIENT_LIMIT,
                isEmailScoped: false
            }
        );
    }

    const requesterResults = await Promise.all(
        requesterSpecs.map(spec =>
            reserveScope(
                spec.scope,
                spec.value,
                spec.limit,
                OTP_VERIFY_WINDOW_MS,
                now
            ).then(result => ({ ...result, isEmailScoped: spec.isEmailScoped }))
        )
    );

    const blockedRequester = requesterResults.find(bucket => !bucket.allowed);
    if (blockedRequester) {
        await releaseKeyHashes(
            requesterResults
                .filter(bucket => bucket.reserved)
                .map(bucket => bucket.keyHash)
        );
        return {
            allowed: false,
            scope: blockedRequester.scope,
            retryAfterMs: computeRetryAfterMs(
                requesterResults,
                OTP_VERIFY_WINDOW_MS,
                now
            ),
            canRequestNewCode: true,
            frictionDelayMs: 0,
            requesterEmailKeys: [],
            requesterGlobalKeys: [],
            challengeKeyHash: null
        };
    }

    let challengeResult = null;
    if (typeof challengeToken === "string" && challengeToken.length > 0) {
        challengeResult = await reserveScope(
            "otp-verify-challenge",
            challengeToken,
            OTP_VERIFY_CHALLENGE_LIMIT,
            OTP_VERIFY_WINDOW_MS,
            now
        );
        if (!challengeResult.allowed) {
            // Do not charge global IP/client spray budgets when an individual challenge is exhausted.
            await releaseKeyHashes(
                requesterResults
                    .filter(bucket => bucket.reserved && !bucket.isEmailScoped)
                    .map(bucket => bucket.keyHash)
            );
            return {
                allowed: false,
                scope: challengeResult.scope,
                retryAfterMs: computeRetryAfterMs(
                    [challengeResult],
                    OTP_VERIFY_WINDOW_MS,
                    now
                ),
                canRequestNewCode: true,
                frictionDelayMs: 0,
                requesterEmailKeys: [],
                requesterGlobalKeys: [],
                challengeKeyHash: null
            };
        }
    }

    const targetPressureCount = await getTargetFailureCount(email, now);
    const ipEmailResult = requesterResults.find(
        bucket => bucket.scope === "otp-verify-ip-email"
    );
    const clientEmailResult = requesterResults.find(
        bucket => bucket.scope === "otp-verify-client-email"
    );

    return {
        allowed: true,
        retryAfterMs: 0,
        canRequestNewCode: false,
        frictionDelayMs: computeVerificationFrictionDelay({
            ipEmailCount: ipEmailResult?.count || 0,
            clientEmailCount: clientEmailResult?.count || 0,
            targetPressureCount
        }),
        requesterEmailKeys: requesterResults
            .filter(bucket => bucket.isEmailScoped)
            .map(bucket => bucket.keyHash),
        requesterGlobalKeys: requesterResults
            .filter(bucket => !bucket.isEmailScoped)
            .map(bucket => bucket.keyHash),
        challengeKeyHash: challengeResult?.keyHash || null
    };
}

async function recordOtpVerificationFailure({ email, now = new Date() }) {
    const keyHash = hashKey("otp-verify-email-pressure", email);
    await increment(
        keyHash,
        OTP_VERIFY_WINDOW_MS,
        now,
        OTP_VERIFY_TARGET_PRESSURE_THRESHOLD + 24
    );
}

async function clearOtpVerificationSuccess(reservation) {
    if (!reservation) return;

    await Promise.all([
        deleteKeyHashes([
            ...(reservation.requesterEmailKeys || []),
            reservation.challengeKeyHash
        ]),
        releaseKeyHashes(reservation.requesterGlobalKeys || [])
    ]);
}

async function resetRequesterVerificationLimits({
    email,
    ip,
    clientId = null
}) {
    const keys = [hashKey("otp-verify-ip-email", `${ip}:${email}`)];
    if (clientId) {
        keys.push(hashKey("otp-verify-client-email", `${clientId}:${email}`));
    }
    await deleteKeyHashes(keys);
}

async function allowOtpVerification(email, ip, now = new Date()) {
    const result = await reserveOtpVerification({ email, ip, now });
    return result.allowed;
}

module.exports = {
    OTP_SEND_EMAIL_LIMIT,
    OTP_SEND_IP_LIMIT,
    OTP_SEND_WINDOW_MS,
    OTP_VERIFY_IP_EMAIL_LIMIT,
    OTP_VERIFY_IP_LIMIT,
    OTP_VERIFY_CLIENT_EMAIL_LIMIT,
    OTP_VERIFY_CLIENT_LIMIT,
    OTP_VERIFY_CHALLENGE_LIMIT,
    OTP_VERIFY_WINDOW_MS,
    OTP_VERIFY_FRICTION_THRESHOLD,
    OTP_VERIFY_TARGET_PRESSURE_THRESHOLD,
    OTP_VERIFY_FRICTION_BASE_MS,
    OTP_VERIFY_FRICTION_MAX_MS,
    OTP_CLIENT_COOKIE_NAME,
    LOGIN_DEVICE_COOKIE_NAME,
    createCounterPipeline,
    hashKey,
    getVerificationClientId,
    ensureVerificationClientId,
    computeVerificationFrictionDelay,
    applyVerificationFriction,
    allowRequest,
    allowOtpSend,
    allowOtpVerification,
    computeRetryAfterMs,
    reserveScope,
    reserveOtpVerification,
    recordOtpVerificationFailure,
    clearOtpVerificationSuccess,
    resetRequesterVerificationLimits
};
