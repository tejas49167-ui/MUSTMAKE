const crypto = require("crypto");
const OTP = require("../models/OTP");
const OTPGuard = require("../models/OTPGuard");
const {
    OTP_EXPIRY_MINUTES,
    OTP_MAX_ATTEMPTS,
    OTP_RESEND_COOLDOWN_MS,
    OTP_ATTEMPT_WINDOW_MS,
    generateOTP,
    generateOTPChallenge,
    hashOTP
} = require("./auth.service");
const { sendOTPEmail } = require("./email.service");
const otpAbuseService = require("./otp-abuse.service");

function getClientIp(req) {
    return req.ip || req.socket?.remoteAddress || "unknown";
}

function verifyHashesTimingSafe(cleanOTP, challengeToken, otpRecord) {
    const submittedOtpHash = Buffer.from(hashOTP(cleanOTP), "hex");
    const storedOtpHash = Buffer.from(otpRecord.otpHash, "hex");
    const submittedChallengeHash = Buffer.from(hashOTP(challengeToken), "hex");
    const storedChallengeHash = Buffer.from(
        otpRecord.challengeHash || "",
        "hex"
    );

    const otpMatches =
        submittedOtpHash.length === storedOtpHash.length &&
        crypto.timingSafeEqual(submittedOtpHash, storedOtpHash);

    const challengeMatches =
        submittedChallengeHash.length === storedChallengeHash.length &&
        storedChallengeHash.length > 0 &&
        crypto.timingSafeEqual(submittedChallengeHash, storedChallengeHash);

    return { otpMatches, challengeMatches };
}

function isOtpLocked(guard, now = new Date()) {
    return Boolean(
        guard &&
        guard.failedAttempts >= OTP_MAX_ATTEMPTS &&
        guard.attemptWindowStartedAt &&
        guard.attemptWindowStartedAt.getTime() >
            now.getTime() - OTP_ATTEMPT_WINDOW_MS
    );
}

function isWithinCooldown(
    guard,
    previousOTP,
    now = new Date(),
    cooldownMs = OTP_RESEND_COOLDOWN_MS
) {
    const cooldownStartedAt = guard?.lastSentAt || previousOTP?.createdAt;
    if (
        cooldownStartedAt &&
        cooldownStartedAt.getTime() > now.getTime() - cooldownMs
    ) {
        return cooldownStartedAt.getTime();
    }
    return null;
}

function buildSendClaimFilter(
    email,
    purpose,
    now,
    cooldownMs = OTP_RESEND_COOLDOWN_MS
) {
    const resendCutoff = new Date(now.getTime() - cooldownMs);
    const attemptCutoff = new Date(now.getTime() - OTP_ATTEMPT_WINDOW_MS);

    return {
        email,
        purpose,
        $and: [
            {
                $or: [
                    { lastSentAt: { $exists: false } },
                    { lastSentAt: { $lte: resendCutoff } }
                ]
            },
            {
                $or: [
                    { attemptWindowStartedAt: { $exists: false } },
                    { attemptWindowStartedAt: { $lte: attemptCutoff } },
                    { failedAttempts: { $lt: OTP_MAX_ATTEMPTS } }
                ]
            }
        ]
    };
}

function buildActiveAttemptWindowFilter(email, purpose, now) {
    return {
        email,
        purpose,
        attemptWindowStartedAt: {
            $gt: new Date(now.getTime() - OTP_ATTEMPT_WINDOW_MS)
        }
    };
}

function buildExpiredAttemptWindowFilter(email, purpose, now) {
    return {
        email,
        purpose,
        $or: [
            { attemptWindowStartedAt: { $exists: false } },
            {
                attemptWindowStartedAt: {
                    $lte: new Date(now.getTime() - OTP_ATTEMPT_WINDOW_MS)
                }
            }
        ]
    };
}

async function claimOtpSend(
    email,
    purpose,
    now = new Date(),
    cooldownMs = OTP_RESEND_COOLDOWN_MS
) {
    try {
        return await OTPGuard.findOneAndUpdate(
            buildSendClaimFilter(email, purpose, now, cooldownMs),
            {
                $set: { lastSentAt: now },
                $setOnInsert: { email, purpose }
            },
            { returnDocument: "after", upsert: true }
        );
    } catch (error) {
        if (error.code === 11000) return null;
        throw error;
    }
}

async function incrementOtpFailures(email, purpose, now = new Date()) {
    const activeWindow = buildActiveAttemptWindowFilter(email, purpose, now);

    const incremented = await OTPGuard.findOneAndUpdate(
        activeWindow,
        { $inc: { failedAttempts: 1 } },
        { returnDocument: "after" }
    );

    if (incremented) return incremented;

    try {
        return await OTPGuard.findOneAndUpdate(
            buildExpiredAttemptWindowFilter(email, purpose, now),
            {
                $set: {
                    failedAttempts: 1,
                    attemptWindowStartedAt: now
                },
                $setOnInsert: { email, purpose }
            },
            { returnDocument: "after", upsert: true }
        );
    } catch (error) {
        if (error.code !== 11000) throw error;

        const retried = await OTPGuard.findOneAndUpdate(
            activeWindow,
            { $inc: { failedAttempts: 1 } },
            { returnDocument: "after" }
        );

        if (!retried) throw error;
        return retried;
    }
}

async function resetOtpGuard(email, purpose) {
    return OTPGuard.updateOne(
        { email, purpose },
        {
            $set: { failedAttempts: 0 },
            $unset: { attemptWindowStartedAt: 1 }
        }
    );
}

async function createAndDispatchOtp({
    email,
    purpose,
    signupData,
    now,
    sendEmail = sendOTPEmail
}) {
    const challengeToken = generateOTPChallenge();
    const otp = generateOTP();
    const otpHash = hashOTP(otp);
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);

    await OTP.deleteMany({ email, purpose });

    const otpRecord = await OTP.create({
        email,
        otpHash,
        challengeHash: hashOTP(challengeToken),
        purpose,
        expiresAt,
        ...(signupData ? { signupData } : {})
    });

    try {
        await sendEmail(email, otp, purpose);
    } catch (error) {
        await Promise.all([
            OTP.deleteOne({ _id: otpRecord._id, otpHash }),
            OTPGuard.updateOne(
                { email, purpose, lastSentAt: now },
                { $unset: { lastSentAt: 1 } }
            )
        ]);
        throw error;
    }

    return challengeToken;
}

async function recordFailedVerification(
    otpRecord,
    email,
    purpose,
    now = new Date()
) {
    const updatedRecord = await OTP.findOneAndUpdate(
        {
            _id: otpRecord._id,
            attempts: { $lt: OTP_MAX_ATTEMPTS },
            expiresAt: { $gt: now }
        },
        { $inc: { attempts: 1 } },
        { returnDocument: "after" }
    );

    if (!updatedRecord) return;

    const updatedGuard = await incrementOtpFailures(email, purpose, now);
    if (
        updatedRecord.attempts >= OTP_MAX_ATTEMPTS ||
        updatedGuard.failedAttempts >= OTP_MAX_ATTEMPTS
    ) {
        await OTP.deleteMany({ email, purpose });
    }
}

async function getOtpCooldownState({
    email,
    purpose,
    now = new Date(),
    cooldownMs = OTP_RESEND_COOLDOWN_MS
}) {
    const [guard, previousOTP] = await Promise.all([
        OTPGuard.findOne({ email, purpose }),
        OTP.findOne({ email, purpose })
    ]);
    const hasActiveOtp = Boolean(
        previousOTP &&
        previousOTP.expiresAt &&
        previousOTP.expiresAt > now &&
        (previousOTP.attempts || 0) < OTP_MAX_ATTEMPTS &&
        !isOtpLocked(guard, now)
    );
    const otpExpiresAt = hasActiveOtp ? previousOTP.expiresAt.getTime() : null;
    const recentSentAt = isWithinCooldown(guard, previousOTP, now, cooldownMs);
    if (!recentSentAt) {
        return {
            sentAt: null,
            retryAfterMs: 0,
            cooldownMs,
            hasActiveOtp,
            otpExpiresAt
        };
    }
    return {
        sentAt: recentSentAt,
        retryAfterMs: Math.max(0, recentSentAt + cooldownMs - now.getTime()),
        cooldownMs,
        hasActiveOtp,
        otpExpiresAt
    };
}

async function issueProtectedOtp({
    email,
    purpose,
    req,
    res,
    now = new Date(),
    sendEmail = sendOTPEmail,
    cooldownMs = OTP_RESEND_COOLDOWN_MS,
    cooldownStatus = 202
}) {
    const ip = getClientIp(req);
    const previousOTP = await OTP.findOne({ email, purpose });
    const guard = await OTPGuard.findOne({ email, purpose });

    if (isOtpLocked(guard, now)) {
        return {
            status: 429,
            body: {
                message:
                    "Too many incorrect code attempts. Please try again later."
            }
        };
    }

    const recentSentAt = isWithinCooldown(guard, previousOTP, now, cooldownMs);
    if (recentSentAt) {
        const retryAfterMs = Math.max(
            0,
            recentSentAt + cooldownMs - now.getTime()
        );
        if (cooldownStatus === 429) {
            const retryAfterSeconds = Math.max(
                1,
                Math.ceil(retryAfterMs / 1000)
            );
            res?.set?.("Retry-After", String(retryAfterSeconds));
            return {
                status: 429,
                body: {
                    message: `Please wait ${retryAfterSeconds} seconds before requesting another code.`,
                    retryAfterMs,
                    sentAt: recentSentAt,
                    cooldownMs
                }
            };
        }
        return {
            status: 202,
            body: {
                success: true,
                codeAlreadySent: true,
                sentAt: recentSentAt,
                message: "A code was sent recently. Use the most recent code."
            }
        };
    }

    if (!(await otpAbuseService.allowOtpSend(email, ip, now))) {
        return {
            status: 429,
            body: {
                message: "Too many code requests. Please try again later."
            }
        };
    }

    if (!(await claimOtpSend(email, purpose, now, cooldownMs))) {
        const retryAfterSeconds = Math.max(1, Math.ceil(cooldownMs / 1000));
        res?.set?.("Retry-After", String(retryAfterSeconds));
        return {
            status: 429,
            body: {
                message:
                    "Too many code requests. Please wait before trying again.",
                retryAfterMs: cooldownMs,
                cooldownMs
            }
        };
    }

    const challengeToken = await createAndDispatchOtp({
        email,
        purpose,
        now,
        sendEmail
    });

    const clientId = otpAbuseService.ensureVerificationClientId(req, res);
    await otpAbuseService.resetRequesterVerificationLimits({
        email,
        ip,
        clientId
    });

    return {
        status: 202,
        body: {
            success: true,
            challengeToken,
            sentAt: now.getTime(),
            cooldownMs,
            expiresInMs: OTP_EXPIRY_MINUTES * 60 * 1000,
            message: "Verification code sent."
        }
    };
}

async function verifyProtectedOtp({
    email,
    purpose,
    otp,
    challengeToken,
    req,
    res,
    now = new Date(),
    failureStatus = 401
}) {
    const ip = getClientIp(req);
    const clientId = otpAbuseService.getVerificationClientId(req);
    const cleanOTP = typeof otp === "string" ? otp.trim() : "";
    const cleanChallenge =
        typeof challengeToken === "string" ? challengeToken : "";

    const verificationAccess = await otpAbuseService.reserveOtpVerification({
        email,
        ip,
        clientId,
        challengeToken: cleanChallenge,
        now
    });
    if (!verificationAccess.allowed) {
        if (
            Number.isFinite(verificationAccess.retryAfterMs) &&
            verificationAccess.retryAfterMs > 0
        ) {
            res.set?.(
                "Retry-After",
                String(
                    Math.max(
                        1,
                        Math.ceil(verificationAccess.retryAfterMs / 1000)
                    )
                )
            );
        }
        return {
            verified: false,
            status: 429,
            body: {
                message:
                    "Too many code attempts. Request a new code or try again later.",
                retryAfterMs: verificationAccess.retryAfterMs ?? 0,
                canRequestNewCode:
                    verificationAccess.canRequestNewCode !== false
            }
        };
    }

    if (verificationAccess.frictionDelayMs > 0) {
        await otpAbuseService.applyVerificationFriction(
            verificationAccess.frictionDelayMs
        );
    }

    const recordFailure = () =>
        otpAbuseService.recordOtpVerificationFailure({ email, now });
    const invalidResult = () => ({
        verified: false,
        status: failureStatus,
        body: { message: "Invalid or expired code." }
    });

    if (!/^\d{6}$/.test(cleanOTP)) {
        await recordFailure();
        return invalidResult();
    }

    const guard = await OTPGuard.findOne({ email, purpose });
    if (isOtpLocked(guard, now)) {
        await recordFailure();
        return invalidResult();
    }

    const otpRecord = await OTP.findOne({ email, purpose });
    if (!otpRecord || otpRecord.expiresAt <= now) {
        if (otpRecord) {
            await OTP.deleteOne({
                _id: otpRecord._id,
                expiresAt: { $lte: now }
            });
        }
        await recordFailure();
        return invalidResult();
    }

    if (otpRecord.attempts >= OTP_MAX_ATTEMPTS) {
        await OTP.deleteOne({ _id: otpRecord._id });
        await recordFailure();
        return invalidResult();
    }

    const { otpMatches, challengeMatches } = verifyHashesTimingSafe(
        cleanOTP,
        cleanChallenge,
        otpRecord
    );

    if (!otpMatches || !challengeMatches) {
        if (challengeMatches) {
            await recordFailedVerification(
                otpRecord,
                email,
                purpose,
                new Date()
            );
        }
        await recordFailure();
        return invalidResult();
    }

    const consumedOTP = await OTP.findOneAndDelete({
        _id: otpRecord._id,
        otpHash: otpRecord.otpHash,
        challengeHash: otpRecord.challengeHash,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: OTP_MAX_ATTEMPTS }
    });
    if (!consumedOTP) {
        await recordFailure();
        return invalidResult();
    }

    await Promise.all([
        resetOtpGuard(email, purpose),
        otpAbuseService.clearOtpVerificationSuccess(verificationAccess)
    ]);

    return { verified: true, consumedOTP };
}

module.exports = {
    getClientIp,
    verifyHashesTimingSafe,
    isOtpLocked,
    isWithinCooldown,
    getOtpCooldownState,
    claimOtpSend,
    incrementOtpFailures,
    resetOtpGuard,
    createAndDispatchOtp,
    recordFailedVerification,
    issueProtectedOtp,
    verifyProtectedOtp
};
