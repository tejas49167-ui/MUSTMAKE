const bcrypt = require("bcryptjs");
const User = require("../../models/User");
const OTP = require("../../models/OTP");
const OTPGuard = require("../../models/OTPGuard");
const connectDB = require("../../config/database");
const {
    OTP_MAX_ATTEMPTS,
    createAuthSession
} = require("../../services/auth.service");
const otpAbuseService = require("../../services/otp-abuse.service");
const {
    getClientIp,
    verifyHashesTimingSafe,
    isOtpLocked,
    isWithinCooldown,
    claimOtpSend,
    resetOtpGuard,
    createAndDispatchOtp,
    recordFailedVerification
} = require("../../services/otp.service");
const { savePendingSignup } = require("../../services/pending-signup.service");
const {
    clearPendingSignupCookie,
    setSessionCookie
} = require("../../utils/auth-cookie");
const {
    parseOtpIdentity,
    parseSignupCredentials
} = require("../../schemas/auth.schemas");
const { logFailure } = require("../../utils/safe-log");

function sendIdentityError(res, identity) {
    return res.status(identity.status).json({ message: identity.message });
}

async function resolveSignupData(body, previousOTP, now) {
    const hasSignupFields =
        typeof body.username === "string" || typeof body.password === "string";

    if (hasSignupFields) {
        const credentials = parseSignupCredentials(body);
        if (!credentials.valid) {
            return {
                error: {
                    status: credentials.status,
                    message: credentials.message
                }
            };
        }
        return {
            signupData: {
                username: credentials.username,
                passwordHash: await bcrypt.hash(credentials.password, 12)
            }
        };
    }

    if (previousOTP?.expiresAt > now && previousOTP.signupData?.passwordHash) {
        const signupData = previousOTP.signupData.toObject
            ? previousOTP.signupData.toObject()
            : previousOTP.signupData;
        return { signupData };
    }

    return {
        error: {
            status: 400,
            message: "Signup details expired. Please enter your details again."
        }
    };
}

async function finalizeLoginSession(email, res) {
    const user = await User.findOne({ email }).select(
        "+ageReferenceYear +sessionVersion"
    );
    if (!user) return null;

    if (!user.emailVerifiedAt) {
        user.emailVerifiedAt = new Date();
        if (typeof user.save === "function") await user.save();
    }

    const session = createAuthSession(user);
    res.set("Cache-Control", "no-store");
    clearPendingSignupCookie(res);
    setSessionCookie(res, session.token);

    return session.user;
}

/* ==========================================================================
   4. EXPRESS ROUTE CONTROLLERS
   ========================================================================== */

const sendOtp = async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        await connectDB();

        const identity = parseOtpIdentity(
            req.body,
            "Email and OTP purpose are required."
        );
        if (!identity.valid) {
            return sendIdentityError(res, identity);
        }
        const { body, email: cleanEmail, purpose } = identity;

        if (
            purpose === "signup" &&
            (await User.findOne({ email: cleanEmail }))
        ) {
            return res
                .status(409)
                .json({ message: "User already exists. Please log in." });
        }
        if (
            purpose === "login" &&
            !(await User.findOne({ email: cleanEmail }))
        ) {
            return res
                .status(404)
                .json({ message: "User does not exist. Please sign up." });
        }

        const now = new Date();
        const ip = getClientIp(req);
        const previousOTP = await OTP.findOne({ email: cleanEmail, purpose });
        const guard = await OTPGuard.findOne({ email: cleanEmail, purpose });

        if (isOtpLocked(guard, now)) {
            return res.status(429).json({
                message:
                    "Too many incorrect code attempts. Please try again later."
            });
        }

        const recentSentAt = isWithinCooldown(guard, previousOTP, now);
        if (recentSentAt) {
            return res.status(202).json({
                success: true,
                codeAlreadySent: true,
                sentAt: recentSentAt,
                message: "A code was sent recently. Use the most recent code."
            });
        }

        let signupData = null;
        if (purpose === "signup") {
            const resolved = await resolveSignupData(body, previousOTP, now);
            if (resolved.error) {
                return res
                    .status(resolved.error.status)
                    .json({ message: resolved.error.message });
            }
            signupData = resolved.signupData;

            if (await User.findOne({ username: signupData.username })) {
                return res.status(409).json({
                    message:
                        "That username is already taken. Please choose another one."
                });
            }
        }

        if (!(await otpAbuseService.allowOtpSend(cleanEmail, ip, now))) {
            return res.status(429).json({
                message: "Too many code requests. Please try again later."
            });
        }

        if (!(await claimOtpSend(cleanEmail, purpose, now))) {
            return res.status(429).json({
                message:
                    "Too many code requests. Please wait before trying again."
            });
        }

        const challengeToken = await createAndDispatchOtp({
            email: cleanEmail,
            purpose,
            signupData,
            now
        });

        const clientId = otpAbuseService.ensureVerificationClientId(req, res);
        await otpAbuseService.resetRequesterVerificationLimits({
            email: cleanEmail,
            ip,
            clientId
        });

        return res.status(202).json({
            success: true,
            challengeToken,
            sentAt: now.getTime(),
            message: "Verification code sent."
        });
    } catch (error) {
        logFailure("Send OTP failed.", error);
        return res
            .status(500)
            .json({ message: "Could not process the code request." });
    }
};

const verifyOtp = async (req, res) => {
    res.set("Cache-Control", "no-store");
    const invalidResponse = () =>
        res.status(401).json({ message: "Invalid or expired code." });

    try {
        await connectDB();

        const identity = parseOtpIdentity(
            req.body,
            "Email, OTP and purpose are required."
        );
        if (!identity.valid) {
            return sendIdentityError(res, identity);
        }
        const { body, email: cleanEmail, purpose } = identity;

        const now = new Date();
        const ip = getClientIp(req);
        const clientId = otpAbuseService.getVerificationClientId(req);
        const cleanOTP = typeof body.otp === "string" ? body.otp.trim() : "";
        const challengeToken =
            typeof body.challengeToken === "string" ? body.challengeToken : "";

        const verificationAccess = await otpAbuseService.reserveOtpVerification(
            {
                email: cleanEmail,
                ip,
                clientId,
                challengeToken,
                now
            }
        );
        if (!verificationAccess.allowed) {
            if (
                Number.isFinite(verificationAccess.retryAfterMs) &&
                verificationAccess.retryAfterMs > 0
            ) {
                res.set(
                    "Retry-After",
                    String(
                        Math.max(
                            1,
                            Math.ceil(verificationAccess.retryAfterMs / 1000)
                        )
                    )
                );
            }
            return res.status(429).json({
                message:
                    "Too many code attempts. Request a new code or try again later.",
                retryAfterMs: verificationAccess.retryAfterMs ?? 0,
                canRequestNewCode:
                    verificationAccess.canRequestNewCode !== false
            });
        }

        if (verificationAccess.frictionDelayMs > 0) {
            await otpAbuseService.applyVerificationFriction(
                verificationAccess.frictionDelayMs
            );
        }

        const recordFailure = () =>
            otpAbuseService.recordOtpVerificationFailure({
                email: cleanEmail,
                now
            });

        if (!/^\d{6}$/.test(cleanOTP)) {
            await recordFailure();
            return invalidResponse();
        }

        const guard = await OTPGuard.findOne({ email: cleanEmail, purpose });
        if (isOtpLocked(guard, now)) {
            await recordFailure();
            return invalidResponse();
        }

        const otpRecord = await OTP.findOne({ email: cleanEmail, purpose });

        if (!otpRecord || otpRecord.expiresAt <= now) {
            if (otpRecord)
                await OTP.deleteOne({
                    _id: otpRecord._id,
                    expiresAt: { $lte: now }
                });
            await recordFailure();
            return invalidResponse();
        }

        if (
            otpRecord.attempts >= OTP_MAX_ATTEMPTS ||
            (purpose === "signup" && !otpRecord.signupData?.passwordHash)
        ) {
            await OTP.deleteOne({ _id: otpRecord._id });
            await recordFailure();
            return invalidResponse();
        }

        const { otpMatches, challengeMatches } = verifyHashesTimingSafe(
            cleanOTP,
            challengeToken,
            otpRecord
        );

        if (otpMatches && challengeMatches && purpose === "signup") {
            if (await User.findOne({ email: cleanEmail })) {
                await OTP.deleteOne({ _id: otpRecord._id });
                await otpAbuseService.clearOtpVerificationSuccess(
                    verificationAccess
                );
                return res.status(409).json({
                    message:
                        "An account with this email already exists. Please log in."
                });
            }
        }

        if (!otpMatches || !challengeMatches) {
            if (challengeMatches) {
                await recordFailedVerification(
                    otpRecord,
                    cleanEmail,
                    purpose,
                    new Date()
                );
            }
            await recordFailure();
            return invalidResponse();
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
            return invalidResponse();
        }

        await Promise.all([
            resetOtpGuard(cleanEmail, purpose),
            otpAbuseService.clearOtpVerificationSuccess(verificationAccess)
        ]);

        if (purpose === "signup") {
            try {
                await savePendingSignup(
                    {
                        email: cleanEmail,
                        username: consumedOTP.signupData.username,
                        passwordHash: consumedOTP.signupData.passwordHash,
                        authProvider: "password"
                    },
                    res
                );
                return res.json({
                    success: true,
                    pendingSignup: true,
                    message:
                        "Email verified. Complete your details to create your account."
                });
            } catch (error) {
                if (error.code === 11000) {
                    return res.status(409).json({
                        message:
                            "Signup could not be completed. Please restart signup."
                    });
                }
                throw error;
            }
        }

        const sessionUser = await finalizeLoginSession(cleanEmail, res);
        if (!sessionUser) return invalidResponse();

        return res.json({ success: true, user: sessionUser });
    } catch (error) {
        logFailure("Verify OTP failed.", error);
        return res.status(500).json({ message: "Could not verify the code." });
    }
};

module.exports = {
    sendOtp,
    verifyOtp
};
