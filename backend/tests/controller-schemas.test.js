const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/User");
const Workout = require("../models/Workout");
const exercises = require("../config/exercises.json");
const {
    parsePrivacyUpdate,
    parseProfileFields,
    parseProfilePicture,
    parseSignupProfile
} = require("../schemas/profile.schemas");
const {
    parseAddCompetitor,
    parseRemoveCompetitorId,
    parseCompetitionPagination
} = require("../schemas/competition.schemas");
const {
    parseEmailPreferences
} = require("../schemas/email-preferences.schemas");
const {
    parseAddWorkout,
    parseUpdateWorkout
} = require("../schemas/workout.schemas");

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
        "Age must be a whole number between 5 and 122."
    );
    assertInvalid(
        parseProfileFields({ age: 4 }),
        "Age must be a whole number between 5 and 122."
    );
    assertInvalid(
        parseProfileFields({ age: 123 }),
        "Age must be a whole number between 5 and 122."
    );
    assert.equal(parseProfileFields({ age: 5 }).valid, true);
    assert.equal(parseProfileFields({ age: 122 }).valid, true);

    assertInvalid(
        parseProfileFields({ height: 53.9 }),
        "Height must be between 54 and 272 cm."
    );
    assertInvalid(
        parseProfileFields({ height: 272.1 }),
        "Height must be between 54 and 272 cm."
    );
    assert.equal(parseProfileFields({ height: 54.6 }).valid, true);

    assertInvalid(
        parseProfileFields({ weight: "13.9" }),
        "Weight must be between 14 and 300 kg."
    );
    assertInvalid(
        parseProfileFields({ weight: "300.1" }),
        "Weight must be between 14 and 300 kg."
    );
    assert.equal(parseProfileFields({ weight: 14.5 }).valid, true);
    assert.equal(parseProfileFields({ weight: 300 }).valid, true);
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
    assert.equal(
        parseProfilePicture(
            "https://res.cloudinary.com/demo/image/upload/v123/photo.jpeg",
            "demo"
        ).valid,
        true
    );
    assert.equal(
        parseProfilePicture(
            "https://res.cloudinary.com/demo/image/upload/v123/photo.webp",
            "demo"
        ).valid,
        true
    );
    assertInvalid(
        parseProfilePicture(
            "https://res.cloudinary.com/demo/image/upload/v123/evil.svg",
            "demo"
        ),
        "Invalid profile photo."
    );
    assertInvalid(
        parseProfilePicture(
            "https://res.cloudinary.com/demo/image/upload/v123/anim.gif",
            "demo"
        ),
        "Invalid profile photo."
    );
    assertInvalid(
        parseProfilePicture(
            "https://res.cloudinary.com/other/image/upload/v123/photo.jpg",
            "demo"
        ),
        "Invalid profile photo."
    );
    assertInvalid(
        parseProfilePicture(
            "https://res.cloudinary.com/demo/image/upload/v123/photo.jpg?x=1",
            "demo"
        ),
        "Invalid profile photo."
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
        "Reps must be between 1 and 100, and sets between 1 and 10."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Push-ups",
            reps: 10,
            sets: 2,
            variant: ""
        }),
        "Push-up type must be one of: Normal, Incline, Decline."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Push-ups",
            reps: 10,
            sets: 2,
            variant: "Diamond"
        }),
        "Push-up type must be one of: Normal, Incline, Decline."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Push-ups",
            reps: 10,
            sets: 2,
            variant: 123
        }),
        "Push-up type must be one of: Normal, Incline, Decline."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Pull-ups", reps: 51, sets: 1 }),
        "Reps must be between 1 and 50, and sets between 1 and 10."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Squats", reps: 201, sets: 1 }),
        "Reps must be between 1 and 200, and sets between 1 and 10."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Jumping Jacks", reps: 301, sets: 1 }),
        "Reps must be between 1 and 300, and sets between 1 and 10."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Biceps Curls",
            reps: 10,
            sets: 2,
            weight: 1.2
        }),
        "Weight must be between 0 and 50 kg in 0.5 kg increments."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Lateral Raises",
            reps: 12,
            sets: 3,
            weight: 31
        }),
        "Weight must be between 0 and 30 kg in 0.5 kg increments."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Triceps Extension",
            reps: 12,
            sets: 9,
            weight: 20
        }),
        "Reps must be between 1 and 60, and sets between 1 and 8."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Shoulder Press",
            reps: 51,
            sets: 3,
            weight: 60
        }),
        "Reps must be between 1 and 50, and sets between 1 and 8."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Plank", duration: 361 }),
        "Duration must be between 1 and 360 seconds."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Running", amount: 1, duration: 0 }),
        "Distance must be between 0.01 and 100 km and duration up to 720 minutes."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Running", amount: 10, duration: 60 }),
        "Running speed cannot exceed 45 km/h for the entered distance and duration."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Walking", amount: 51, duration: 36000 }),
        "Distance must be between 0.01 and 50 km and duration up to 720 minutes."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Cycling", amount: 251, duration: 36000 }),
        "Distance must be between 0.01 and 250 km and duration up to 720 minutes."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Swimming", amount: 26, duration: 18000 }),
        "Distance must be between 0.01 and 25 km and duration up to 480 minutes."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Skipping Rope", amount: 2.5 }),
        "Jumps must be a whole number between 1 and 10000 and duration up to 120 minutes."
    );
    assertInvalid(
        parseAddWorkout({ exercise: "Skipping Rope", amount: 10001 }),
        "Jumps must be a whole number between 1 and 10000 and duration up to 120 minutes."
    );
    assertInvalid(
        parseAddWorkout({
            exercise: "Skipping Rope",
            amount: 600,
            duration: 60
        }),
        "Skipping Rope rate cannot exceed 8 jumps per second."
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
        unit: null,
        variant: null
    });

    const parsedDecline = parseAddWorkout({
        exercise: "Push-ups",
        reps: "15",
        sets: "3",
        variant: "Decline"
    });
    assert.equal(parsedDecline.valid, true);
    assert.equal(parsedDecline.values.variant, "Decline");

    const parsedInclineNormalized = parseAddWorkout({
        exercise: "Push-ups",
        reps: "12",
        sets: "2",
        variant: " incline "
    });
    assert.equal(parsedInclineNormalized.valid, true);
    assert.equal(parsedInclineNormalized.values.variant, "Incline");

    const parsedSquatsIgnoresVariant = parseAddWorkout({
        exercise: "Squats",
        reps: "10",
        sets: "2",
        variant: "Decline"
    });
    assert.equal(parsedSquatsIgnoresVariant.valid, true);
    assert.equal(parsedSquatsIgnoresVariant.values.variant, null);
    assert.equal(parsed.date, "2026-12-01");
    assert.equal(
        parseAddWorkout({ exercise: "Plank", duration: 30 }).date,
        null
    );
    assert.equal(
        parseAddWorkout({ exercise: "Plank", duration: 30, date: null }).date,
        null
    );
    assert.equal(
        parseAddWorkout({ exercise: "Plank", duration: 30, date: "2024-02-29" })
            .date,
        "2024-02-29"
    );
    for (const badDate of [
        "not-a-date",
        "2026-02-29",
        "2026-02-30",
        "2026-04-31",
        "2026-13-01",
        "2026-00-10",
        "2026-1-5",
        "2026-12-01T12:00:00Z",
        "",
        "   ",
        12345,
        {}
    ]) {
        assertInvalid(
            parseAddWorkout({ exercise: "Plank", duration: 30, date: badDate }),
            "Date must be in YYYY-MM-DD format."
        );
    }

    assertInvalid(
        parseAddWorkout(
            { exercise: "Plank", duration: 30, date: "2026-12-25" },
            { today: "2026-12-24" }
        ),
        "Workout date cannot be in the future."
    );
    const backdatedWorkout = parseAddWorkout(
        { exercise: "Plank", duration: 30, date: "2026-12-20" },
        { today: "2026-12-24" }
    );
    assert.equal(backdatedWorkout.valid, true);
    assert.equal(backdatedWorkout.date, "2026-12-20");

    assertInvalid(
        parseUpdateWorkout(null, {}),
        "Workout data must be an object."
    );
    const existingPushups = {
        exercise: "Push-ups",
        reps: 10,
        sets: 2,
        weight: null,
        amount: null,
        duration: null,
        unit: null,
        variant: "Decline",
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
        unit: null,
        variant: "Decline"
    });

    const variantUpdate = parseUpdateWorkout(
        { variant: "Incline" },
        existingPushups
    );
    assert.equal(variantUpdate.valid, true);
    assert.equal(variantUpdate.values.variant, "Incline");

    const clearedVariantUpdate = parseUpdateWorkout(
        { variant: null },
        existingPushups
    );
    assert.equal(clearedVariantUpdate.valid, true);
    assert.equal(clearedVariantUpdate.values.variant, null);

    const clearedDurationUpdate = parseUpdateWorkout(
        { exercise: "Running", amount: 5, duration: null },
        {
            exercise: "Running",
            amount: 3,
            duration: 900,
            unit: "km",
            date: "2026-12-01"
        }
    );
    assert.equal(clearedDurationUpdate.valid, true);
    assert.deepEqual(clearedDurationUpdate.values, {
        reps: null,
        sets: null,
        weight: null,
        amount: 5,
        duration: null,
        unit: "km",
        variant: null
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
        unit: null,
        variant: null
    });

    assertInvalid(
        parseUpdateWorkout({ date: "2026-02-30" }, existingPushups),
        "Date must be in YYYY-MM-DD format."
    );
    assertInvalid(
        parseUpdateWorkout({ date: null }, existingPushups),
        "Date must be in YYYY-MM-DD format."
    );
    assertInvalid(
        parseUpdateWorkout({ date: "2026-12-25" }, existingPushups, {
            today: "2026-12-24"
        }),
        "Workout date cannot be in the future."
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

    assert.deepEqual(parseCompetitionPagination({}), {
        valid: true,
        page: 1,
        limit: 20,
        skip: 0
    });
    assert.deepEqual(parseCompetitionPagination({ page: "3", limit: "200" }), {
        valid: true,
        page: 3,
        limit: 50,
        skip: 100
    });
    assertInvalid(
        parseCompetitionPagination({ page: "-1" }),
        "Page must be a positive whole number."
    );
    assertInvalid(
        parseCompetitionPagination({ limit: "0" }),
        "Limit must be a positive whole number."
    );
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

test("User and Workout Mongoose models enforce scientifically verified bounds", async () => {
    const validUser = new User({
        name: "Athlete",
        username: "athlete_1",
        email: "athlete@example.test",
        age: 25,
        height: 175.5,
        weight: 70.2
    });
    await validUser.validate();

    const invalidUser = new User({
        name: "Too Young",
        email: "young@example.test",
        age: 4,
        height: 280,
        weight: 305
    });
    await assert.rejects(invalidUser.validate());

    for (const exercise of exercises) {
        assert.ok(
            exercise.fields.length > 0,
            `${exercise.slug} should define fields`
        );
        for (const field of exercise.fields) {
            assert.ok(
                Number.isFinite(field.min),
                `${exercise.slug}.${field.name} needs finite min`
            );
            assert.ok(
                Number.isFinite(field.max),
                `${exercise.slug}.${field.name} needs finite max`
            );
            assert.ok(
                field.max >= field.min,
                `${exercise.slug}.${field.name} max >= min`
            );
        }
        if (exercise.variants !== undefined) {
            assert.ok(
                Array.isArray(exercise.variants) && exercise.variants.length > 0
            );
        }
    }

    const pushupsConfig = exercises.find(
        exercise => exercise.slug === "push-ups"
    );
    assert.deepEqual(pushupsConfig.variants, ["Normal", "Incline", "Decline"]);
    for (const exercise of exercises) {
        if (exercise.slug !== "push-ups") {
            assert.equal(
                exercise.variants,
                undefined,
                `${exercise.slug} should not define push-up variants`
            );
        }
    }

    const validPushupVariantWorkout = new Workout({
        user: new mongoose.Types.ObjectId(),
        exercise: "Push-ups",
        reps: 15,
        sets: 3,
        variant: "Decline",
        date: "2026-12-18"
    });
    await validPushupVariantWorkout.validate();

    const invalidPushupVariantWorkout = new Workout({
        user: new mongoose.Types.ObjectId(),
        exercise: "Push-ups",
        reps: 15,
        sets: 3,
        variant: "Diamond",
        date: "2026-12-18"
    });
    await assert.rejects(invalidPushupVariantWorkout.validate());

    const invalidWorkout = new Workout({
        user: new mongoose.Types.ObjectId(),
        exercise: "Running",
        amount: 20000,
        duration: 50000,
        date: "2026-12-18"
    });
    await assert.rejects(invalidWorkout.validate());

    const invalidDateWorkout = new Workout({
        user: new mongoose.Types.ObjectId(),
        exercise: "Plank",
        duration: 30,
        date: "2026-02-30"
    });
    await assert.rejects(
        invalidDateWorkout.validate(),
        /Date must be in YYYY-MM-DD format/
    );

    const futureWorkout = new Workout({
        user: new mongoose.Types.ObjectId(),
        exercise: "Plank",
        duration: 30,
        date: "2099-01-01"
    });
    await assert.rejects(
        futureWorkout.validate(),
        /Workout date cannot be in the future/
    );
});
