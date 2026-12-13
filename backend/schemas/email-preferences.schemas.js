const { isPlainObject } = require("../utils/validation");

const BOOLEAN_PREFERENCES = ["enabled", "dailyExerciseReminder"];

function parseEmailPreferences(body) {
    if (!isPlainObject(body)) {
        return {
            valid: false,
            status: 400,
            message: "Email preferences must be an object."
        };
    }

    const allowedKeys = new Set(BOOLEAN_PREFERENCES);
    if (Object.keys(body).some(key => !allowedKeys.has(key))) {
        return {
            valid: false,
            status: 400,
            message: "Email preferences contain an unsupported field."
        };
    }

    for (const key of BOOLEAN_PREFERENCES) {
        if (body[key] !== undefined && typeof body[key] !== "boolean") {
            return {
                valid: false,
                status: 400,
                message: `${key} must be a boolean.`
            };
        }
    }

    return { valid: true, values: body };
}

module.exports = {
    BOOLEAN_PREFERENCES,
    parseEmailPreferences
};
