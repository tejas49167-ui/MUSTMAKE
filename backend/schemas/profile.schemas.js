const {
    MAX_SOCIAL_LINKS,
    PROFILE_LIMITS,
    coerceSocialsInput,
    isPlainObject,
    parseSocialUrl
} = require("../utils/validation");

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
            : profileMetric(height, PROFILE_LIMITS.HEIGHT_MIN_CM, PROFILE_LIMITS.HEIGHT_MAX_CM);
    const normalizedWeight =
        weight === undefined
            ? null
            : profileMetric(weight, PROFILE_LIMITS.WEIGHT_MIN_KG, PROFILE_LIMITS.WEIGHT_MAX_KG);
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
            return invalid(`You can add up to ${MAX_SOCIAL_LINKS} social links.`);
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
        const pattern = cloudName
            ? new RegExp(
                  `^https://res\\.cloudinary\\.com/${cloudName}/image/upload/.+`,
                  "i"
              )
            : /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/.+/i;
        if (pattern.test(profilePicture)) {
            return { valid: true, value: profilePicture };
        }
    }

    return invalid("Invalid profile photo.");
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

module.exports = {
    parsePrivacyUpdate,
    parseProfileFields,
    parseProfilePicture,
    parseSignupProfile
};
