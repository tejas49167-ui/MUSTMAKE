const { APP_TIME_ZONE } = require("../config/timezone");

function getDateString(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: APP_TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(date);

    const values = {};

    parts.forEach(part => {
        if (part.type !== "literal") {
            values[part.type] = part.value;
        }
    });

    return `${values.year}-${values.month}-${values.day}`;
}

function isValidDateString(value) {
    if (typeof value !== "string") return false;
    const trimmed = value.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
    const year = Number(trimmed.slice(0, 4));
    if (year < 1) return false;
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    return (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === trimmed
    );
}

function previousDateString(dateString) {
    if (!isValidDateString(dateString)) return null;
    const date = new Date(`${dateString.trim()}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().split("T")[0];
}

function calculateStreak(workouts, today = getDateString()) {
    if (!workouts || workouts.length === 0 || !isValidDateString(today)) {
        return 0;
    }

    const normalizedToday = today.trim();
    const dates = new Set(
        workouts
            .filter(workout => workout !== null && workout !== undefined)
            .map(workout => {
                const rawDate =
                    typeof workout === "string"
                        ? workout
                        : typeof workout.date === "string"
                          ? workout.date
                          : "";
                return rawDate.trim().slice(0, 10);
            })
            .filter(date => isValidDateString(date) && date <= normalizedToday)
    );

    let streak = 0;
    let currentDate = normalizedToday;

    // Keep yesterday's streak alive until the current app-local day ends.
    if (!dates.has(currentDate)) {
        currentDate = previousDateString(currentDate);
    }

    while (currentDate && dates.has(currentDate)) {
        streak++;
        currentDate = previousDateString(currentDate);
    }

    return streak;
}

module.exports = {
    getDateString,
    isValidDateString,
    previousDateString,
    calculateStreak
};
