const MAX_SOCIAL_LINKS = 10;
const MAX_SOCIAL_URL_LENGTH = 500;

const PROFILE_LIMITS = Object.freeze({
    NAME_MIN_LENGTH: 1,
    NAME_MAX_LENGTH: 100,
    USERNAME_MIN_LENGTH: 3,
    USERNAME_MAX_LENGTH: 30,
    EMAIL_MAX_LENGTH: 254,
    AGE_MIN: 5,
    AGE_MAX: 122,
    HEIGHT_MIN_CM: 54,
    HEIGHT_MAX_CM: 272,
    WEIGHT_MIN_KG: 14,
    WEIGHT_MAX_KG: 300
});

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function coerceSocialsInput(value) {
    if (value === undefined || value === null) return [];
    if (isPlainObject(value)) {
        return Object.values(value).filter(
            item => item !== undefined && item !== null && item !== ""
        );
    }
    return value;
}

function parseSocialUrl(value) {
    if (
        typeof value !== "string" ||
        value.trim().length > MAX_SOCIAL_URL_LENGTH
    ) {
        return { valid: false, value: null };
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return { valid: false, value: null };
    }

    try {
        const url = new URL(trimmed);
        if (!["http:", "https:"].includes(url.protocol) || !url.hostname) {
            return { valid: false, value: null };
        }
        return { valid: true, value: url.href };
    } catch {
        return { valid: false, value: null };
    }
}

function isAlignedToStep(value, min, step) {
    if (!Number.isFinite(step) || step <= 0) return true;
    const steps = (value - min) / step;
    return (
        Number.isFinite(steps) && Math.abs(steps - Math.round(steps)) < 1e-12
    );
}

function parseWorkoutNumber(
    value,
    { integer = false, min = 0, max = Infinity } = {}
) {
    if (
        (typeof value !== "number" && typeof value !== "string") ||
        (typeof value === "string" && value.trim() === "")
    ) {
        return { valid: false, value: null };
    }

    const number = Number(value);
    const valid =
        Number.isFinite(number) &&
        number >= min &&
        number <= max &&
        (integer ? Number.isSafeInteger(number) : true);

    return { valid, value: valid ? number : null };
}

function isValidEmail(value) {
    return (
        typeof value === "string" &&
        value.length <= PROFILE_LIMITS.EMAIL_MAX_LENGTH &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    );
}

module.exports = {
    MAX_SOCIAL_LINKS,
    MAX_SOCIAL_URL_LENGTH,
    PROFILE_LIMITS,
    escapeRegex,
    isPlainObject,
    coerceSocialsInput,
    parseSocialUrl,
    isAlignedToStep,
    parseWorkoutNumber,
    isValidEmail
};
