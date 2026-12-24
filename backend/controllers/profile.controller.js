const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../models/User");
const Workout = require("../models/Workout");
const Competition = require("../models/Competition");
const OTP = require("../models/OTP");
const OTPGuard = require("../models/OTPGuard");
const PendingSignup = require("../models/PendingSignup");
const EmailNotificationLog = require("../models/EmailNotificationLog");
const ProfilePhotoAsset = require("../models/ProfilePhotoAsset");
const ProfilePhotoCleanup = require("../models/ProfilePhotoCleanup");
const AccountDeletionToken = require("../models/AccountDeletionToken");
const OTPThrottle = require("../models/OTPThrottle");
const connectDB = require("../config/database");
const cloudinary = require("../config/cloudinary");
const emailService = require("../services/email.service");
const { hashOTP, createAuthSession } = require("../services/auth.service");
const otpAbuseService = require("../services/otp-abuse.service");
const {
    getOtpCooldownState,
    issueProtectedOtp,
    verifyProtectedOtp
} = require("../services/otp.service");
const {
    ensureOwnedProfilePhotoAsset,
    processPendingProfilePhotoCleanups
} = require("../services/profile-photo-cleanup.service");
const {
    PENDING_SIGNUP_COOKIE_NAME,
    setSessionCookie,
    clearSessionCookie,
    clearPendingSignupCookie
} = require("../utils/auth-cookie");
const { getCookieValue } = require("../utils/cookie");
const {
    MAX_PROFILE_IMAGE_SIZE,
    parseAccountDeletionOtp,
    parseAccountDeletionPassword,
    extractDeletionToken,
    parsePrivacyUpdate,
    parseProfileFields,
    parseProfilePicture,
    parseSignupProfile,
    validateProfileUploadRequest,
    validateUploadedImageMetadata
} = require("../schemas/profile.schemas");
const { getDateString } = require("../utils/date");
const { logFailure } = require("../utils/safe-log");

const DELETE_ACCOUNT_OTP_PURPOSE = "delete_account";
const DELETE_ACCOUNT_OTP_COOLDOWN_MS = 30 * 1000;
const DELETION_TOKEN_TTL_MS = 5 * 60 * 1000;
const FRESH_AUTH_MAX_AGE_MS = 15 * 60 * 1000;

function extractCloudinaryPublicId(url) {
    if (typeof url !== "string") return null;
    let parsedUrl;
    try {
        parsedUrl = new URL(url);
    } catch {
        return null;
    }

    const match = parsedUrl.pathname.match(
        /\/image\/upload\/(?:v\d+\/)?(.+)\.(?:jpe?g|png|webp)$/i
    );
    if (!match) return null;
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return null;
    }
}

const getUploadSignature = async (req, res) => {
    try {
        if (!req.userId) {
            return res
                .status(401)
                .json({ message: "Authentication required." });
        }

        // Client-reported fileSize is never trusted; it is checked only as an
        // early validation hint. Cloudinary enforces the 2 MB limit via the
        // upload preset (Cloudinary Dashboard -> Upload Settings -> Upload Presets),
        // and verifyUploadedProfileImage verifies actual asset bytes server-side.
        const uploadValidation = validateProfileUploadRequest(req.body);
        if (!uploadValidation.valid) {
            return sendProfileValidationError(res, uploadValidation);
        }

        const timestamp = Math.round(Date.now() / 1000);
        const folder = "just-do-it/profile-pictures";
        const public_id = `user_${req.userId}`;
        const allowed_formats = "jpg,jpeg,png,webp";
        const upload_preset =
            process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET?.trim();
        const config = cloudinary.config();

        if (!config.api_key || !config.api_secret || !config.cloud_name) {
            return res
                .status(500)
                .json({ message: "Cloudinary is not configured." });
        }
        if (!upload_preset) {
            return res.status(500).json({
                message: "Cloudinary profile upload preset is not configured."
            });
        }

        const paramsToSign = {
            allowed_formats,
            folder,
            overwrite: true,
            public_id,
            timestamp,
            upload_preset
        };

        const signature = cloudinary.utils.api_sign_request(
            paramsToSign,
            config.api_secret
        );

        return res.json({
            signature,
            timestamp,
            apiKey: config.api_key,
            cloudName: config.cloud_name,
            folder,
            public_id,
            publicId: public_id,
            overwrite: true,
            upload_preset,
            uploadPreset: upload_preset,
            allowed_formats,
            allowedFormats: allowed_formats,
            maxFileSize: MAX_PROFILE_IMAGE_SIZE
        });
    } catch (error) {
        logFailure("Generate upload signature failed.", error);
        return res
            .status(500)
            .json({ message: "Could not generate upload signature." });
    }
};

const getProfile = async (req, res) => {
    try {
        await connectDB();

        const user = await User.findById(req.userId).select(
            "-passwordHash +ageReferenceYear"
        );

        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        res.json({ success: true, user });
    } catch (error) {
        logFailure("Get profile failed.", error);
        res.status(500).json({ message: "Could not load profile." });
    }
};

function applyNormalizedProfile(user, values, profilePictureUrl) {
    const { name, age, height, weight, profilePicture, socials, hasSocials } =
        values;
    if (name !== undefined) user.name = name;
    if (age !== undefined) {
        user.age = age;
        user.ageReferenceYear =
            age === null ? null : Number(getDateString().slice(0, 4));
    }
    if (height) user.height = height.value;
    if (weight) user.weight = weight.value;
    if (profilePicture !== undefined) user.profilePicture = profilePictureUrl;
    if (hasSocials) user.socials = socials;
}

async function verifyUploadedProfileImage(publicId, userId) {
    const expectedPublicId = `just-do-it/profile-pictures/user_${userId}`;
    let resource;
    try {
        resource = await cloudinary.api.resource(publicId, {
            resource_type: "image"
        });
    } catch (error) {
        const statusCode = error?.http_code || error?.error?.http_code;
        if (statusCode === 404) {
            return {
                valid: false,
                status: 400,
                message: "Uploaded profile photo could not be found."
            };
        }
        logFailure("Verify Cloudinary profile image failed.", error);
        return {
            valid: false,
            status: 502,
            message: "Could not verify uploaded profile photo."
        };
    }

    const metadataValidation = validateUploadedImageMetadata(resource);
    if (!metadataValidation.valid) {
        if (publicId === expectedPublicId) {
            await cloudinary.uploader
                .destroy(publicId, { resource_type: "image" })
                .catch(() => {});
        }
        return metadataValidation;
    }

    return { valid: true };
}

async function applyProfileData(user, body, requireName) {
    const normalized = parseProfileFields(body, { requireName });
    if (!normalized.valid) return normalized;

    const pictureCloudName = normalized.values.profilePicture
        ? cloudinary.config().cloud_name
        : undefined;
    const picture = parseProfilePicture(
        normalized.values.profilePicture,
        pictureCloudName
    );
    if (!picture.valid) return picture;

    if (picture.value) {
        const publicId = extractCloudinaryPublicId(picture.value);
        if (!publicId) {
            return {
                valid: false,
                status: 400,
                message: "Invalid profile photo."
            };
        }
        // Always verify actual asset size and format on Cloudinary (even if the
        // submitted URL matches the previously stored URL, since overwrite:true
        // reuses the same public_id).
        const verification = await verifyUploadedProfileImage(
            publicId,
            user._id
        );
        if (!verification.valid) {
            return verification;
        }
        const isOwned = await ensureOwnedProfilePhotoAsset(user._id, publicId);
        if (!isOwned) {
            return {
                valid: false,
                status: 403,
                message: "Profile photo does not belong to this account."
            };
        }
    }

    applyNormalizedProfile(user, normalized.values, picture.value);
    return null;
}

function sendProfileValidationError(res, error) {
    return res.status(error.status).json({ message: error.message });
}

const saveProfile = async (req, res, requireName = false) => {
    try {
        await connectDB();
        const user = await User.findById(req.userId).select(
            "+ageReferenceYear"
        );
        if (!user) {
            return res.status(404).json({ message: "User not found." });
        }

        const validationError = await applyProfileData(
            user,
            req.body,
            requireName
        );
        if (validationError) {
            return sendProfileValidationError(res, validationError);
        }

        await user.save();
        const updatedUser = await User.findById(req.userId).select(
            "-passwordHash +ageReferenceYear"
        );
        return res.json({ success: true, user: updatedUser });
    } catch (error) {
        logFailure("Update profile failed.", error);
        return res.status(500).json({ message: "Could not update profile." });
    }
};

const completeSignup = async (req, res) => {
    try {
        await connectDB();
        const signupProfile = parseSignupProfile(req.body);
        if (!signupProfile.valid) {
            return sendProfileValidationError(res, signupProfile);
        }

        const pendingToken = getCookieValue(
            req.headers.cookie,
            PENDING_SIGNUP_COOKIE_NAME
        );
        if (!pendingToken) {
            return res.status(401).json({
                message:
                    "Signup verification expired. Please verify your email again."
            });
        }

        const pendingSignup = await PendingSignup.findOne({
            tokenHash: hashOTP(pendingToken),
            expiresAt: { $gt: new Date() }
        });
        if (!pendingSignup) {
            clearPendingSignupCookie(res);
            return res.status(401).json({
                message:
                    "Signup verification expired. Please verify your email again."
            });
        }

        const existingUser = await User.findOne({ email: pendingSignup.email });
        if (existingUser) {
            await PendingSignup.deleteOne({ _id: pendingSignup._id });
            clearPendingSignupCookie(res);
            return res.status(409).json({
                message:
                    "This email already has an account. Please log in instead."
            });
        }

        const existingUsername = await User.findOne({
            username: pendingSignup.username
        });
        if (existingUsername) {
            return res.status(409).json({
                message:
                    "That username is already taken. Please restart signup with another username."
            });
        }

        const user = new User({
            name: signupProfile.body.name,
            username: pendingSignup.username,
            email: pendingSignup.email,
            passwordHash: pendingSignup.passwordHash,
            googleId: pendingSignup.googleId,
            profilePicture: pendingSignup.profilePicture,
            emailVerifiedAt: new Date(),
            legalConsentAt: new Date()
        });
        const validationError = await applyProfileData(
            user,
            signupProfile.body,
            true
        );
        if (validationError) {
            return sendProfileValidationError(res, validationError);
        }

        await user.save();
        await PendingSignup.deleteOne({ _id: pendingSignup._id });
        const session = createAuthSession(user);
        setSessionCookie(res, session.token);
        clearPendingSignupCookie(res);
        res.set("Cache-Control", "no-store");
        return res.json({ success: true, user: session.user });
    } catch (error) {
        if (error.code === 11000) {
            const duplicateFields = Object.keys(
                error.keyPattern || error.keyValue || {}
            );
            if (duplicateFields.includes("email")) {
                return res.status(409).json({
                    message:
                        "This email already has an account. Please log in instead."
                });
            }
            if (duplicateFields.includes("username")) {
                return res.status(409).json({
                    message:
                        "That username is already taken. Please restart signup with another username."
                });
            }
            return res.status(409).json({
                message:
                    "An account already exists. Please log in or restart signup with different details."
            });
        }
        logFailure("Complete signup failed.", error);
        return res
            .status(500)
            .json({ message: "Could not create your account." });
    }
};

const updateProfile = (req, res) => saveProfile(req, res);
const completeFirstDetails = (req, res) => saveProfile(req, res, true);

const updatePrivacy = async (req, res) => {
    const settings = parsePrivacyUpdate(req.body);
    if (!settings.valid) {
        return sendProfileValidationError(res, settings);
    }
    try {
        await connectDB();
        const user = await User.findByIdAndUpdate(
            req.userId,
            { $set: { isPrivate: settings.isPrivate } },
            { returnDocument: "after", runValidators: true }
        ).select("isPrivate");
        if (!user) return res.status(404).json({ message: "User not found." });
        return res.json({ success: true, isPrivate: user.isPrivate });
    } catch (error) {
        logFailure("Update privacy setting failed.", error);
        return res
            .status(500)
            .json({ message: "Could not update privacy setting." });
    }
};

const getDeleteChallenge = async (req, res) => {
    res.set?.("Cache-Control", "no-store");
    try {
        await connectDB();
        const user = await User.findById(req.userId)
            .select("email passwordHash googleId")
            .lean();
        if (!user) {
            return res.status(404).json({ message: "Account not found." });
        }

        const hasPassword = Boolean(user.passwordHash);
        const authMethod = "otp";
        const availableMethods = hasPassword ? ["otp", "password"] : ["otp"];
        const isFreshSession =
            typeof req.authIssuedAt === "number" &&
            Date.now() - req.authIssuedAt <= FRESH_AUTH_MAX_AGE_MS;
        const otpCooldown = user.email
            ? await getOtpCooldownState({
                  email: user.email,
                  purpose: DELETE_ACCOUNT_OTP_PURPOSE,
                  cooldownMs: DELETE_ACCOUNT_OTP_COOLDOWN_MS
              })
            : null;

        return res.json({
            authMethod,
            availableMethods,
            email: user.email,
            isFreshSession,
            freshAuthRequired: true,
            ...(otpCooldown
                ? {
                      otpCooldownMs: otpCooldown.cooldownMs,
                      otpCooldownRemainingMs: otpCooldown.retryAfterMs,
                      hasActiveOtp: otpCooldown.hasActiveOtp,
                      ...(otpCooldown.otpExpiresAt
                          ? { otpExpiresAt: otpCooldown.otpExpiresAt }
                          : {}),
                      ...(otpCooldown.retryAfterMs > 0 && otpCooldown.sentAt
                          ? { otpSentAt: otpCooldown.sentAt }
                          : {})
                  }
                : {})
        });
    } catch (error) {
        logFailure("Load account deletion challenge failed.", error);
        return res.status(500).json({
            message: "Could not prepare account deletion verification."
        });
    }
};

const sendDeleteAccountOtp = async (req, res) => {
    res.set?.("Cache-Control", "no-store");
    try {
        await connectDB();
        const user = await User.findById(req.userId)
            .select("email passwordHash googleId")
            .lean();
        if (!user) {
            return res.status(404).json({ message: "Account not found." });
        }

        if (!user.email) {
            return res.status(400).json({
                message: "No verified email is associated with this account."
            });
        }

        const result = await issueProtectedOtp({
            email: user.email,
            purpose: DELETE_ACCOUNT_OTP_PURPOSE,
            req,
            res,
            cooldownMs: DELETE_ACCOUNT_OTP_COOLDOWN_MS,
            cooldownStatus: 429,
            sendEmail: emailService.sendOTPEmail
        });
        return res.status(result.status).json(result.body);
    } catch (error) {
        logFailure("Send account deletion OTP failed.", error);
        return res.status(500).json({
            message: "Could not send deletion verification code."
        });
    }
};

const confirmAccountDeletion = async (req, res) => {
    res.set?.("Cache-Control", "no-store");
    try {
        await connectDB();
        const user = await User.findById(req.userId).select(
            "email passwordHash googleId +ageReferenceYear +sessionVersion"
        );
        if (!user) {
            return res.status(404).json({ message: "Account not found." });
        }

        const hasPassword = Boolean(user.passwordHash);
        const requestedOtp =
            req.body &&
            (req.body.otp !== undefined ||
                req.body.challengeToken !== undefined) &&
            req.body.password === undefined;
        const authMethod = hasPassword && !requestedOtp ? "password" : "otp";
        if (authMethod === "password") {
            const issuedAt =
                typeof req.authIssuedAt === "number" &&
                Number.isFinite(req.authIssuedAt)
                    ? req.authIssuedAt
                    : null;
            const sessionAge =
                issuedAt === null ? null : Date.now() - issuedAt;
            if (
                sessionAge === null ||
                sessionAge < 0 ||
                sessionAge > FRESH_AUTH_MAX_AGE_MS
            ) {
                return res.status(403).json({
                    message:
                        "Please log in again within the last 15 minutes before deleting your account."
                });
            }
            const parsed = parseAccountDeletionPassword(req.body);
            if (!parsed.valid) {
                return res
                    .status(parsed.status)
                    .json({ message: parsed.message });
            }
            const passwordMatch = await bcrypt.compare(
                parsed.password,
                user.passwordHash
            );
            if (!passwordMatch) {
                return res.status(403).json({ message: "Incorrect password." });
            }
        } else {
            const parsed = parseAccountDeletionOtp(req.body);
            if (!parsed.valid) {
                return res
                    .status(parsed.status)
                    .json({ message: parsed.message });
            }
            const verification = await verifyProtectedOtp({
                email: user.email,
                purpose: DELETE_ACCOUNT_OTP_PURPOSE,
                otp: parsed.otp,
                challengeToken: parsed.challengeToken,
                req,
                res,
                failureStatus: 403
            });
            if (!verification.verified) {
                return res.status(verification.status).json(verification.body);
            }
        }

        const deletionToken = crypto.randomBytes(32).toString("base64url");
        const expiresAt = new Date(Date.now() + DELETION_TOKEN_TTL_MS);

        await AccountDeletionToken.deleteMany({ userId: req.userId });
        await AccountDeletionToken.create({
            userId: req.userId,
            tokenHash: hashOTP(deletionToken),
            authMethod,
            expiresAt
        });

        if (process.env.JWT_SECRET && typeof res.cookie === "function") {
            const refreshedSession = createAuthSession(user);
            setSessionCookie(res, refreshedSession.token);
        }

        return res.json({
            success: true,
            deletionToken,
            authMethod,
            expiresInMs: DELETION_TOKEN_TTL_MS
        });
    } catch (error) {
        logFailure("Confirm account deletion failed.", error);
        return res.status(500).json({
            message: "Could not verify account deletion request."
        });
    }
};

const deleteAccount = async (req, res) => {
    res.set?.("Cache-Control", "no-store");
    const deletionToken = extractDeletionToken(req);
    if (!deletionToken) {
        return res.status(403).json({
            message:
                "Fresh account confirmation is required before deleting your account."
        });
    }

    let session;
    try {
        await connectDB();

        const consumedToken = await AccountDeletionToken.findOneAndDelete({
            userId: req.userId,
            tokenHash: hashOTP(deletionToken),
            expiresAt: { $gt: new Date() }
        });
        if (!consumedToken) {
            return res.status(403).json({
                message:
                    "Account deletion confirmation is invalid or has expired."
            });
        }

        session = await mongoose.startSession();
        let user = null;
        await session.withTransaction(async () => {
            user = await User.findById(req.userId)
                .select("email")
                .session(session);
            if (!user) return;

            const ownedAssets = await ProfilePhotoAsset.find({
                userId: req.userId
            }).session(session);
            if (ownedAssets.length) {
                await ProfilePhotoCleanup.insertMany(
                    ownedAssets.map(asset => ({
                        userId: req.userId,
                        publicId: asset.publicId
                    })),
                    { session }
                );
            }

            await Workout.deleteMany({ user: req.userId }, { session });
            const ownerQuery = Competition.distinct("owner", {
                competitor: req.userId
            });
            const affectedCompetitionOwners =
                typeof ownerQuery?.session === "function"
                    ? await ownerQuery.session(session)
                    : await ownerQuery;
            await Competition.deleteMany(
                {
                    $or: [{ owner: req.userId }, { competitor: req.userId }]
                },
                { session }
            );
            if (affectedCompetitionOwners.length) {
                await User.updateMany(
                    {
                        _id: { $in: affectedCompetitionOwners },
                        competitionCount: { $gt: 0 }
                    },
                    { $inc: { competitionCount: -1 } },
                    { session }
                );
            }
            await OTP.deleteMany({ email: user.email }, { session });
            await OTPGuard.deleteMany({ email: user.email }, { session });
            await PendingSignup.deleteMany(
                { email: user.email },
                { session }
            );
            await OTPThrottle.deleteMany(
                {
                    keyHash: {
                        $in: [
                            otpAbuseService.hashKey(
                                "otp-send-email",
                                user.email
                            ),
                            otpAbuseService.hashKey(
                                "otp-verify-email-pressure",
                                user.email
                            )
                        ]
                    }
                },
                { session }
            );
            await EmailNotificationLog.deleteMany(
                { user: req.userId },
                { session }
            );
            await ProfilePhotoAsset.deleteMany(
                { userId: req.userId },
                { session }
            );
            await AccountDeletionToken.deleteMany(
                { userId: req.userId },
                { session }
            );
            await User.deleteOne({ _id: req.userId }, { session });
        });

        if (!user) {
            return res.status(404).json({ message: "Account not found." });
        }

        try {
            await processPendingProfilePhotoCleanups({ userId: req.userId });
        } catch (error) {
            logFailure(
                "Could not process deleted account's profile photo cleanup.",
                error
            );
        }

        clearSessionCookie(res);
        return res.json({ success: true });
    } catch (error) {
        logFailure("Delete account failed.", error);
        return res
            .status(500)
            .json({ message: "Could not delete your account." });
    } finally {
        await session?.endSession();
    }
};

module.exports = {
    getProfile,
    getUploadSignature,
    updateProfile,
    completeFirstDetails,
    completeSignup,
    updatePrivacy,
    getDeleteChallenge,
    sendDeleteAccountOtp,
    confirmAccountDeletion,
    deleteAccount
};
