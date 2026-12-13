const { isPlainObject } = require("../utils/validation");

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
            !name.trim() ||
            name.trim().length > 100
        ) {
            return invalid("Please enter a name between 1 and 100 characters.");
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
            return invalid("Age must be a whole number between 0 and 120.");
        } else {
            const numericAge = Number(age);
            if (
                !Number.isInteger(numericAge) ||
                numericAge < 0 ||
                numericAge > 120
            ) {
                return invalid("Age must be a whole number between 0 and 120.");
            }
            normalizedAge = numericAge;
        }
    }

    function profileMetric(value, min, max) {
        if (value === "" || value === null) return { valid: true, value: null };
        if (typeof value !== "number" && typeof value !== "string") {
            return { valid: false, value: null };
        }
        const number = Number(value);
        return {
            valid: Number.isFinite(number) && number >= min && number <= max,
            value: number
        };
    }

    const normalizedHeight =
        height === undefined ? null : profileMetric(height, 50, 300);
    const normalizedWeight =
        weight === undefined ? null : profileMetric(weight, 20, 500);
    if (normalizedHeight && !normalizedHeight.valid) {
        return invalid("Height must be between 50 and 300 cm.");
    }
    if (normalizedWeight && !normalizedWeight.valid) {
        return invalid("Weight must be between 20 and 500 kg.");
    }

    let normalizedSocials;
    if (socials !== undefined) {
        if (!Array.isArray(socials) && !isPlainObject(socials)) {
            return invalid("Social links must be a list of URLs.");
        }

        const links = (
            Array.isArray(socials) ? socials : Object.values(socials)
        ).filter(
            value => value !== undefined && value !== null && value !== ""
        );
        if (links.length > 10) {
            return invalid("You can add up to 10 social links.");
        }

        normalizedSocials = [];
        for (const value of links) {
            if (typeof value !== "string" || value.trim().length > 500) {
                return invalid(
                    "Social links must be valid HTTP or HTTPS URLs."
                );
            }
            try {
                const url = new URL(value.trim());
                if (
                    !["http:", "https:"].includes(url.protocol) ||
                    !url.hostname
                ) {
                    throw new Error("Unsupported URL protocol.");
                }
                normalizedSocials.push(url.href);
            } catch {
                return invalid(
                    "Social links must be valid HTTP or HTTPS URLs."
                );
            }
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
