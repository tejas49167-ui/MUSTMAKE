const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/User");

test("User.socials defaults to an empty array and accepts valid HTTP/HTTPS URL arrays", async () => {
    const user = new User({
        name: "Athlete",
        email: "athlete@example.test"
    });
    assert.deepEqual(user.socials, []);
    await user.validate();

    user.socials = [
        " https://instagram.com/athlete ",
        "http://example.test/profile"
    ];
    await user.validate();
    assert.deepEqual(
        [...user.socials],
        ["https://instagram.com/athlete", "http://example.test/profile"]
    );
});

test("User.socials safely coerces legacy object and null documents without failing validation", async () => {
    const id = new mongoose.Types.ObjectId();

    const emptyObjectDoc = User.hydrate({
        _id: id,
        name: "Legacy Empty",
        email: "legacy-empty@example.test",
        socials: {}
    });
    await emptyObjectDoc.validate();
    assert.deepEqual([...emptyObjectDoc.socials], []);

    const legacyMapDoc = User.hydrate({
        _id: id,
        name: "Legacy Map",
        email: "legacy-map@example.test",
        socials: {
            instagram: "https://instagram.com/legacy",
            youtube: null,
            github: ""
        }
    });
    await legacyMapDoc.validate();
    assert.deepEqual(
        [...legacyMapDoc.socials],
        ["https://instagram.com/legacy"]
    );

    const nullSocialsDoc = User.hydrate({
        _id: id,
        name: "Legacy Null",
        email: "legacy-null@example.test",
        socials: null
    });
    await nullSocialsDoc.validate();
});

test("User.socials rejects invalid URLs, excessive counts, and non-array scalar values", async () => {
    const invalidUrlUser = new User({
        name: "Bad URL",
        email: "badurl@example.test",
        socials: ["javascript:alert(1)"]
    });
    await assert.rejects(
        invalidUrlUser.validate(),
        /Social links must be valid HTTP or HTTPS URLs/
    );

    const tooManyLinksUser = new User({
        name: "Too Many",
        email: "toomany@example.test",
        socials: Array.from({ length: 11 }, () => "https://example.test")
    });
    await assert.rejects(
        tooManyLinksUser.validate(),
        /You can add up to 10 social links/
    );

    const scalarUser = new User({
        name: "Scalar",
        email: "scalar@example.test",
        socials: "https://example.test"
    });
    await assert.rejects(scalarUser.validate(), /Cast to \[String\] failed/);
});
