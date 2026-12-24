const {
    MAX_SOCIAL_LINKS,
    PROFILE_LIMITS,
    coerceSocialsInput,
    escapeRegex,
    isPlainObject,
    parseSocialUrl
} = require("../utils/validation");

const MAX_PROFILE_IMAGE_SIZE = 2 * 1024 * 1024;
const ALLOWED_PROFILE_IMAGE_FORMATS = new Set(["jpg", "jpeg", "png", "webp"]);
const ALLOWED_PROFILE_IMAGE_TYPES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp"
]);
const ALLOWED_PROFILE_IMAGE_EXT = /\.(?:jpe?g|png|webp)$/i;

function invalid(message) {
    return { valid: false, status: 400, message };
}

function parseProfileFields(body, { requireName = false } = {}) {
    if (!isPlainObject(body)) {
        return invalid("Profile data must be an object.");
    }

    const { name, age, height, weight, profilePicture, socials } = body;
    if (requireName && name === undefined) {
        return invalid("Name is required.");
    }

    let normalizedName;
    if (name !== undefined) {
        if (
            typeof name !== "string" ||
            name.trim().length < PROFILE_LIMITS.NAME_MIN_LENGTH ||
            name.trim().length > PROFILE_LIMITS.NAME_MAX_LENGTH
        ) {
            return invalid(
                `Please enter a name between ${PROFILE_LIMITS.NAME_MIN_LENGTH} and ${PROFILE_LIMITS.NAME_MAX_LENGTH} characters.`
            );
        }
        normalizedName = name.trim();
    }

    let normalizedAge;
    if (age !== undefined) {
        if (age === null || age === "") {
            normalizedAge = null;
        } else if (
            (typeof age !== "number" && typeof age !== "string") ||
            (typeof age === "string" && age.trim() === "")
        ) {
            return invalid(
                `Age must be a whole number between ${PROFILE_LIMITS.AGE_MIN} and ${PROFILE_LIMITS.AGE_MAX}.`
            );
        } else {
            const numericAge = Number(age);
            if (
                !Number.isInteger(numericAge) ||
                numericAge < PROFILE_LIMITS.AGE_MIN ||
                numericAge > PROFILE_LIMITS.AGE_MAX
            ) {
                return invalid(
                    `Age must be a whole number between ${PROFILE_LIMITS.AGE_MIN} and ${PROFILE_LIMITS.AGE_MAX}.`
                );
            }
            normalizedAge = numericAge;
        }
    }

    function profileMetric(value, min, max) {
        if (value === "" || value === null) return { valid: true, value: null };
        if (
            (typeof value !== "number" && typeof value !== "string") ||
            (typeof value === "string" && value.trim() === "")
        ) {
            return { valid: false, value: null };
        }
        const number = Number(value);
        return {
            valid: Number.isFinite(number) && number >= min && number <= max,
            value: number
        };
    }

    const normalizedHeight =
        height === undefined
            ? null
            : profileMetric(
                  height,
                  PROFILE_LIMITS.HEIGHT_MIN_CM,
                  PROFILE_LIMITS.HEIGHT_MAX_CM
              );
    const normalizedWeight =
        weight === undefined
            ? null
            : profileMetric(
                  weight,
                  PROFILE_LIMITS.WEIGHT_MIN_KG,
                  PROFILE_LIMITS.WEIGHT_MAX_KG
              );
    if (normalizedHeight && !normalizedHeight.valid) {
        return invalid(
            `Height must be between ${PROFILE_LIMITS.HEIGHT_MIN_CM} and ${PROFILE_LIMITS.HEIGHT_MAX_CM} cm.`
        );
    }
    if (normalizedWeight && !normalizedWeight.valid) {
        return invalid(
            `Weight must be between ${PROFILE_LIMITS.WEIGHT_MIN_KG} and ${PROFILE_LIMITS.WEIGHT_MAX_KG} kg.`
        );
    }

    let normalizedSocials;
    if (socials !== undefined) {
        if (!Array.isArray(socials) && !isPlainObject(socials)) {
            return invalid("Social links must be a list of URLs.");
        }

        const links = coerceSocialsInput(socials).filter(
            value => value !== undefined && value !== null && value !== ""
        );
        if (links.length > MAX_SOCIAL_LINKS) {
            return invalid(
                `You can add up to ${MAX_SOCIAL_LINKS} social links.`
            );
        }

        normalizedSocials = [];
        for (const value of links) {
            const parsedUrl = parseSocialUrl(value);
            if (!parsedUrl.valid) {
                return invalid(
                    "Social links must be valid HTTP or HTTPS URLs."
                );
            }
            normalizedSocials.push(parsedUrl.value);
        }
    }

    return {
        valid: true,
        values: {
            name: normalizedName,
            age: normalizedAge,
            height: normalizedHeight,
            weight: normalizedWeight,
            profilePicture,
            socials: normalizedSocials,
            hasSocials: socials !== undefined
        }
    };
}

function parseProfilePicture(profilePicture, cloudName) {
    if (profilePicture === undefined) {
        return { valid: true, value: undefined };
    }
    if (!profilePicture) {
        return { valid: true, value: null };
    }

    if (typeof profilePicture === "string") {
        let parsedUrl;
        try {
            parsedUrl = new URL(profilePicture);
        } catch {
            return invalid("Invalid profile photo.");
        }

        if (
            parsedUrl.protocol !== "https:" ||
            parsedUrl.hostname !== "res.cloudinary.com" ||
            parsedUrl.search ||
            parsedUrl.hash ||
            parsedUrl.username ||
            parsedUrl.password
        ) {
            return invalid("Invalid profile photo.");
        }

        let decodedPath;
        try {
            decodedPath = decodeURIComponent(parsedUrl.pathname);
        } catch {
            return invalid("Invalid profile photo.");
        }

        if (decodedPath.includes("..") || decodedPath.includes("\\")) {
            return invalid("Invalid profile photo.");
        }

        const cloudSegment = cloudName ? escapeRegex(cloudName) : "[^/]+";
        const pattern = new RegExp(
            `^/${cloudSegment}/image/upload/(?:v\\d+/)?.+\\.(?:jpe?g|png|webp)$`,
            "i"
        );
        if (pattern.test(decodedPath)) {
            return { valid: true, value: profilePicture };
        }
    }

    return invalid("Invalid profile photo.");
}

/**
 * Advisory pre-upload validation of client-supplied metadata.
 * Client-reported fileSize is never trusted as proof of uploaded size;
 * Cloudinary upload preset limits and server-side resource metadata
 * verification enforce the actual 2 MB cap.
 */
function validateProfileUploadRequest(body) {
    if (body === undefined || body === null) {
        return { valid: true };
    }
    if (!isPlainObject(body)) {
        return invalid("Upload metadata must be an object.");
    }

    const fileType = body.fileType ?? body.mimeType ?? body.type;
    if (fileType !== undefined) {
        if (
            typeof fileType !== "string" ||
            !ALLOWED_PROFILE_IMAGE_TYPES.has(fileType.trim().toLowerCase())
        ) {
            return invalid("Only JPG, JPEG, PNG and WebP images are allowed.");
        }
    }

    if (body.format !== undefined) {
        const normalizedFormat =
            typeof body.format === "string"
                ? body.format.trim().toLowerCase().replace(/^\./, "")
                : "";
        if (!ALLOWED_PROFILE_IMAGE_FORMATS.has(normalizedFormat)) {
            return invalid("Only JPG, JPEG, PNG and WebP images are allowed.");
        }
    }

    const fileName = body.fileName ?? body.filename ?? body.originalName;
    if (fileName !== undefined) {
        if (
            typeof fileName !== "string" ||
            !fileName.trim() ||
            !ALLOWED_PROFILE_IMAGE_EXT.test(fileName.trim())
        ) {
            return invalid("Only JPG, JPEG, PNG and WebP images are allowed.");
        }
    }

    const fileSize = body.fileSize ?? body.size;
    if (fileSize !== undefined) {
        if (typeof fileSize !== "number" || !Number.isFinite(fileSize)) {
            return invalid("Invalid profile photo file size.");
        }
        if (fileSize <= 0) {
            return invalid("Profile photo cannot be empty.");
        }
        if (fileSize > MAX_PROFILE_IMAGE_SIZE) {
            return invalid("Profile photo must be 2 MB or smaller.");
        }
    }

    return { valid: true };
}

function validateUploadedImageMetadata(resource) {
    if (!isPlainObject(resource)) {
        return invalid("Could not verify uploaded profile photo.");
    }

    const format =
        typeof resource.format === "string"
            ? resource.format.trim().toLowerCase()
            : "";
    if (!ALLOWED_PROFILE_IMAGE_FORMATS.has(format)) {
        return invalid("Only JPG, JPEG, PNG and WebP images are allowed.");
    }

    if (
        typeof resource.bytes !== "number" ||
        !Number.isFinite(resource.bytes) ||
        resource.bytes <= 0 ||
        resource.bytes > MAX_PROFILE_IMAGE_SIZE
    ) {
        return invalid("Profile photo must be 2 MB or smaller.");
    }

    return { valid: true };
}

function parseSignupProfile(body) {
    if (!isPlainObject(body)) {
        return invalid("Profile data must be an object.");
    }
    if (body.legalConsent !== true) {
        return invalid(
            "Please agree to the Privacy Policy and Terms & Conditions."
        );
    }
    return { valid: true, body };
}

function parsePrivacyUpdate(body) {
    if (!isPlainObject(body) || typeof body.isPrivate !== "boolean") {
        return invalid("Privacy setting must be true or false.");
    }
    return { valid: true, isPrivate: body.isPrivate };
}

function parseAccountDeletionPassword(body) {
    if (
        !isPlainObject(body) ||
        typeof body.password !== "string" ||
        !body.password
    ) {
        return invalid("Password confirmation is required.");
    }
    if (Buffer.byteLength(body.password, "utf8") > 72) {
        return { valid: false, status: 403, message: "Incorrect password." };
    }
    return { valid: true, password: body.password };
}

function parseAccountDeletionOtp(body) {
    if (!isPlainObject(body)) {
        return invalid("Verification code and challenge token are required.");
    }
    const otp = typeof body.otp === "string" ? body.otp.trim() : "";
    const challengeToken =
        typeof body.challengeToken === "string"
            ? body.challengeToken.trim()
            : "";
    if (!otp || !challengeToken) {
        return invalid("Verification code and challenge token are required.");
    }
    return { valid: true, otp, challengeToken };
}

function extractDeletionToken(req) {
    const headerToken =
        typeof req?.get === "function"
            ? req.get("x-deletion-token")
            : req?.headers?.["x-deletion-token"];
    const rawToken =
        headerToken || req?.body?.deletionToken || req?.body?.confirmationToken;
    if (typeof rawToken !== "string") return null;
    const trimmed = rawToken.trim();
    return /^[A-Za-z0-9_-]{43}$/.test(trimmed) ? trimmed : null;
}

module.exports = {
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
};
