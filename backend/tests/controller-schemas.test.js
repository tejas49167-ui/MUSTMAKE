const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
    parsePrivacyUpdate,
    parseProfileFields,
    parseProfilePicture,
    parseSignupProfile
} = require("../schemas/profile.schemas");
const {
    parseAddCompetitor,
    parseRemoveCompetitorId
} = require("../schemas/competition.schemas");
const {
    parseEmailPreferences
} = require("../schemas/email-preferences.schemas");
const { parseAddWorkout, parseUpdateWorkout } = require("../schemas/workout.schemas");

function assertInvalid(result, message) {
    assert.deepEqual(result, { valid: false, status: 400, message });
}

test("profile schemas reject malformed profile values and preserve normalized values", () => {
    assertInvalid(parseProfileFields(null), "Profile data must be an object.");
    assertInvalid(
        parseProfileFields({}, { requireName: true }),
        "Name is required."
    );
    assertInvalid(
        parseProfileFields({ name: "  " }),
        "Please enter a name between 1 and 100 characters."
    );
    assertInvalid(
        parseProfileFields({ age: "12.5" }),
        "Age must be a whole number between 0 and 120."
    );
    assertInvalid(
        parseProfileFields({ height: 49.9 }),
        "Height must be between 50 and 300 cm."
    );
    assertInvalid(
        parseProfileFields({ weight: "501" }),
        "Weight must be between 20 and 500 kg."
    );
    assertInvalid(
        parseProfileFields({ socials: "https://example.test" }),
        "Social links must be a list of URLs."
    );
    assertInvalid(
        parseProfileFields({ socials: ["javascript:alert(1)"] }),
        "Social links must be valid HTTP or HTTPS URLs."
    );
    assertInvalid(
        parseProfileFields({
            socials: Array.from({ length: 11 }, () => "https://example.test")
        }),
        "You can add up to 10 social links."
    );

    const parsed = parseProfileFields({
        name: " Athlete ",
        age: "",
        height: "175.5",
        weight: null,
        socials: { first: " https://example.test/path " }
    });
    assert.equal(parsed.valid, true);
    assert.deepEqual(parsed.values, {
        name: "Athlete",
        age: null,
        height: { valid: true, value: 175.5 },
        weight: { valid: true, value: null },
        profilePicture: undefined,
        socials: ["https://example.test/path"],
        hasSocials: true
    });
});

test("profile consent, privacy, and Cloudinary URL schemas preserve their errors", () => {
    assertInvalid(parseSignupProfile([]), "Profile data must be an object.");
    assertInvalid(
        parseSignupProfile({ legalConsent: "true" }),
        "Please agree to the Privacy Policy and Terms & Conditions."
    );
    assert.equal(parseSignupProfile({ legalConsent: true }).valid, true);
    assertInvalid(
        parsePrivacyUpdate({ isPrivate: "false" }),
        "Privacy setting must be true or false."
    );
    assert.equal(parsePrivacyUpdate({ isPrivate: false }).isPrivate, false);

    assertInvalid(
        parseProfilePicture("data:image/png;base64,abc", "demo"),
        "Invalid profile photo."
    );
    assert.equal(parseProfilePicture(null, "demo").value, null);
    assert.equal(
        parseProfilePicture(
            "https://res.cloudinary.com/demo/image/upload/photo.jpg",
            "demo"
        ).value,
        "https://res.cloudinary.com/demo/image/upload/photo.jpg"
    );
});

test("workout schema rejects invalid exercise-specific values and normalizes valid entries", () => {
    assertInvalid(parseAddWorkout([]), "Workout data must be an object.");
    assertInvalid(
        parseAddWorkout({ exercise: "Unknown" }),
        "Select a supported exercise."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Push-ups", reps: 0, sets: 1 }),
        "Reps must be between 1 and 150, and sets between 1 and 10."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Biceps Curls",
            reps: 10,
            sets: 2,
            weight: 1.2
        }),
        "Weight must be between 0 and 60 kg in 0.5 kg increments."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Plank", duration: 361 }),
        "Duration must be between 1 and 360 seconds."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Running", amount: 1, duration: 0 }),
        "Distance must be between 0.01 and 50 km, with a valid duration."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Skipping Rope", amount: 2.5 }),
        "Enter a positive jump count and a valid duration."
    );

    const parsed = parseAddWorkout({
        exercise: "Push-ups",
        reps: "12",
        sets: "3",
        date: " 2026-12-01 "
    });
    assert.equal(parsed.valid, true);
    assert.equal(parsed.exercise, "Push-ups");
    assert.deepEqual(parsed.values, {
        reps: 12,
        sets: 3,
        weight: null,
        amount: null,
        duration: null,
        unit: null
    });
    assert.equal(parsed.date, "2026-12-01");
    assert.equal(
        parseAddWorkout({ exercise: "Plank", duration: 30, date: "not-a-date" })
            .date,
        null
    );

    assertInvalid(parseUpdateWorkout(null, {}), "Workout data must be an object.");
    const existingPushups = {
        exercise: "Push-ups",
        reps: 10,
        sets: 2,
        weight: null,
        amount: null,
        duration: null,
        unit: null,
        date: "2026-12-01"
    };
    const partialUpdate = parseUpdateWorkout({ reps: "15" }, existingPushups);
    assert.equal(partialUpdate.valid, true);
    assert.equal(partialUpdate.exercise, "Push-ups");
    assert.equal(partialUpdate.date, "2026-12-01");
    assert.deepEqual(partialUpdate.values, {
        reps: 15,
        sets: 2,
        weight: null,
        amount: null,
        duration: null,
        unit: null
    });

    const clearedDurationUpdate = parseUpdateWorkout(
        { exercise: "Running", amount: 5, duration: null },
        { exercise: "Running", amount: 3, duration: 900, unit: "km", date: "2026-12-01" }
    );
    assert.equal(clearedDurationUpdate.valid, true);
    assert.deepEqual(clearedDurationUpdate.values, {
        reps: null,
        sets: null,
        weight: null,
        amount: 5,
        duration: null,
        unit: "km"
    });

    const switchExerciseUpdate = parseUpdateWorkout(
        { exercise: "Plank", duration: 45 },
        existingPushups
    );
    assert.equal(switchExerciseUpdate.valid, true);
    assert.equal(switchExerciseUpdate.exercise, "Plank");
    assert.deepEqual(switchExerciseUpdate.values, {
        reps: null,
        sets: null,
        weight: null,
        amount: null,
        duration: 45,
        unit: null
    });

    assertInvalid(
        parseUpdateWorkout({ date: "2026-02-30" }, existingPushups),
        "Date must be in YYYY-MM-DD format."
    );
    assertInvalid(
        parseUpdateWorkout({ date: null }, existingPushups),
        "Date must be in YYYY-MM-DD format."
    );
});

test("competition schemas reject malformed, self, and invalid path IDs", () => {
    const ownId = new mongoose.Types.ObjectId();
    const otherId = new mongoose.Types.ObjectId();

    assertInvalid(
        parseAddCompetitor(null, ownId),
        "Competition data must be an object."
    );
    assertInvalid(parseAddCompetitor({}, ownId), "Competitor ID is required.");
    assertInvalid(
        parseAddCompetitor({ competitorId: 123 }, ownId),
        "Invalid competitor ID."
    );
    assertInvalid(
        parseAddCompetitor({ competitorId: ownId.toString() }, ownId),
        "You cannot add yourself."
    );
    assert.equal(
        parseAddCompetitor({ competitorId: otherId.toString() }, ownId).valid,
        true
    );
    assertInvalid(parseRemoveCompetitorId("invalid"), "Invalid competitor ID.");
    assert.equal(parseRemoveCompetitorId(otherId.toString()).valid, true);
});

test("email preference schema rejects unknown fields before invalid values", () => {
    assertInvalid(
        parseEmailPreferences([]),
        "Email preferences must be an object."
    );
    assertInvalid(
        parseEmailPreferences({ unsupported: true, enabled: "yes" }),
        "Email preferences contain an unsupported field."
    );
    assertInvalid(
        parseEmailPreferences({ dailyExerciseReminder: 1 }),
        "dailyExerciseReminder must be a boolean."
    );
    assert.equal(parseEmailPreferences({ enabled: true }).valid, true);
});
