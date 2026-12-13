const MAX_SOCIAL_LINKS = 10;
const MAX_SOCIAL_URL_LENGTH = 500;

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
    if (typeof value !== "string" || value.trim().length > MAX_SOCIAL_URL_LENGTH) {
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

function parseWorkoutNumber(value, { integer = false, min = 0, max = Infinity } = {}) {
    if (
        (typeof value !== "number" && typeof value !== "string") ||
        (typeof value === "string" && value.trim() === "")
    ) {
        return { valid: false, value: null };
    }

    const number = Number(value);
    const valid = Number.isFinite(number) && number >= min && number <= max &&
        (integer ? Number.isSafeInteger(number) : true);

    return { valid, value: valid ? number : null };
}

function isValidEmail(value) {
    return typeof value === "string" &&
        value.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

module.exports = {
    MAX_SOCIAL_LINKS,
    MAX_SOCIAL_URL_LENGTH,
    escapeRegex,
    isPlainObject,
    coerceSocialsInput,
    parseSocialUrl,
    parseWorkoutNumber,
    isValidEmail
};
