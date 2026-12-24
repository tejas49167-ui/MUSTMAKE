const User = require("../models/User");
const connectDB = require("../config/database");
const {
    parseEmailPreferences
} = require("../schemas/email-preferences.schemas");
const {
    REMINDER_TIME,
    REMINDER_TIME_ZONE,
    getNextReminderAt
} = require("../utils/email-reminder-time");
const { logFailure } = require("../utils/safe-log");

function serializePreferences(user) {
    const preferences = user.emailPreferences || {};
    return {
        enabled: preferences.enabled === true,
        dailyExerciseReminder: preferences.dailyExerciseReminder === true,
        emailVerified: Boolean(user.emailVerifiedAt)
    };
}

async function getPreferences(req, res) {
    try {
        await connectDB();
        const user = await User.findById(req.userId)
            .select("emailVerifiedAt emailPreferences")
            .lean();
        if (!user) return res.status(404).json({ message: "User not found." });

        return res.json({
            success: true,
            preferences: serializePreferences(user)
        });
    } catch (error) {
        logFailure("Load email preferences failed.", error);
        return res
            .status(500)
            .json({ message: "Could not load email preferences." });
    }
}

async function updatePreferences(req, res) {
    const parsed = parseEmailPreferences(req.body);
    if (!parsed.valid) {
        return res.status(parsed.status).json({ message: parsed.message });
    }
    const values = parsed.values;

    try {
        await connectDB();
        const user = await User.findById(req.userId).select(
            "emailVerifiedAt emailPreferences"
        );
        if (!user) return res.status(404).json({ message: "User not found." });

        const current = user.emailPreferences || {};
        const updated = {
            enabled: values.enabled ?? current.enabled ?? false,
            dailyExerciseReminder:
                values.dailyExerciseReminder ??
                current.dailyExerciseReminder ??
                false
        };
        const isReminderEnabled =
            updated.enabled && updated.dailyExerciseReminder;
        const nextReminderAt = isReminderEnabled
            ? getNextReminderAt(new Date(), REMINDER_TIME, REMINDER_TIME_ZONE)
            : null;
        const fieldsToSave = {};
        for (const [key, value] of Object.entries(values)) {
            fieldsToSave[`emailPreferences.${key}`] = value;
        }
        fieldsToSave["emailPreferences.nextReminderAt"] = nextReminderAt;

        const savedUser = await User.findByIdAndUpdate(
            req.userId,
            { $set: fieldsToSave },
            { returnDocument: "after", runValidators: true }
        ).select("emailVerifiedAt emailPreferences");
        if (!savedUser)
            return res.status(404).json({ message: "User not found." });

        return res.json({
            success: true,
            preferences: serializePreferences(savedUser)
        });
    } catch (error) {
        logFailure("Update email preferences failed.", error);
        return res
            .status(500)
            .json({ message: "Could not save email preferences." });
    }
}

module.exports = { getPreferences, updatePreferences };
