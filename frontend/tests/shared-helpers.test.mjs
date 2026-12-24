import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const presentationSource = await readFile(
    new URL("../js/shared/workout-presentation.js", import.meta.url),
    "utf8"
);
const timeZoneConfigSource = await readFile(
    new URL("../js/shared/timezone-config.js", import.meta.url),
    "utf8"
);
const sessionCacheSource = await readFile(
    new URL("../js/shared/session-cache.js", import.meta.url),
    "utf8"
);
const sessionSource = await readFile(
    new URL("../js/shared/session.js", import.meta.url),
    "utf8"
);
const catalogSource = await readFile(
    new URL("../js/shared/exercise-catalog.js", import.meta.url),
    "utf8"
);
const cloudinaryUploadSource = await readFile(
    new URL("../js/shared/cloudinary-upload.js", import.meta.url),
    "utf8"
);
const toastSource = await readFile(
    new URL("../js/shared/toast.js", import.meta.url),
    "utf8"
);

test("workout presentation helpers share safe formatting and the app timezone", () => {
    const window = {};
    vm.runInNewContext(timeZoneConfigSource, { window });
    vm.runInNewContext(presentationSource, { window, Intl, Date });
    const { presentation } = window.MUSTMAKE;

    assert.equal(presentation.escapeHTML("<workout>"), "&lt;workout&gt;");
    assert.equal(
        presentation.formatWorkoutDetails({
            exercise: "Push-ups",
            variant: "Decline",
            reps: 15,
            sets: 3
        }),
        "Decline · 15 reps × 3 sets = 45 reps"
    );
    assert.equal(
        presentation.formatWorkoutDetails({
            exercise: "Push-ups",
            variant: "Incline",
            reps: 12,
            sets: 2
        }),
        "Incline · 12 reps × 2 sets = 24 reps"
    );
    assert.equal(
        presentation.formatWorkoutDetails({
            exercise: "Push-ups",
            variant: "Normal",
            reps: 20,
            sets: 1
        }),
        "Normal · 20 reps × 1 sets = 20 reps"
    );
    assert.equal(
        presentation.formatWorkoutDetails({
            exercise: "Push-ups",
            variant: null,
            reps: 10,
            sets: 1
        }),
        "10 reps × 1 sets = 10 reps"
    );
    assert.equal(
        presentation.formatWorkoutDetails({
            reps: 10,
            sets: 2,
            weight: 5
        }),
        "5 kg each hand · 10 reps × 2 sets = 20 reps"
    );
    assert.equal(
        presentation.formatWorkoutDetails({
            amount: 3.5,
            unit: "km",
            duration: 90
        }),
        "3.5 km · 1 min 30 sec"
    );
    assert.equal(
        presentation.formatDate("2026-11-04", {
            day: "numeric",
            month: "short",
            year: "numeric"
        }),
        "4 Nov 2026"
    );
});

test("session cache serializes values and handles storage failures", () => {
    const stored = new Map();
    const warnings = [];
    const window = {};
    const context = {
        window,
        sessionStorage: {
            getItem: key => stored.get(key) || null,
            setItem: (key, value) => stored.set(key, value)
        },
        console: { warn: (...args) => warnings.push(args) }
    };
    vm.runInNewContext(sessionCacheSource, context);

    window.MUSTMAKE.sessionCache.write("cache-key", { value: 1 }, "profile");
    assert.deepEqual(JSON.parse(stored.get("cache-key")), { value: 1 });
    assert.equal(
        window.MUSTMAKE.sessionCache.read("cache-key", "profile").value,
        1
    );
    assert.equal(window.MUSTMAKE.sessionCache.read(null), null);
    window.MUSTMAKE.sessionCache.write(null, { value: 2 });

    context.sessionStorage.getItem = () => {
        throw new Error("storage unavailable");
    };
    context.sessionStorage.setItem = () => {
        throw new Error("storage unavailable");
    };
    assert.equal(
        window.MUSTMAKE.sessionCache.read("cache-key", "profile"),
        null
    );
    window.MUSTMAKE.sessionCache.write("cache-key", { value: 2 }, "profile");
    assert.deepEqual(
        warnings.map(([message]) => message),
        ["Could not read cached profile.", "Could not cache profile."]
    );
});

test("exercise catalog fetch is shared and the response is cached", async () => {
    const stored = new Map();
    const calls = [];
    const catalog = [{ slug: "squats" }];
    const window = { backend_url: "" };
    const context = {
        window,
        sessionStorage: {
            getItem: key => stored.get(key) || null,
            setItem: (key, value) => stored.set(key, value)
        },
        fetch: async (...args) => {
            calls.push(args);
            await new Promise(resolve => setTimeout(resolve, 0));
            return {
                ok: true,
                status: 200,
                json: async () => catalog
            };
        },
        console
    };
    vm.runInNewContext(sessionCacheSource, context);
    vm.runInNewContext(catalogSource, context);

    const [first, second] = await Promise.all([
        window.MUSTMAKE.loadExerciseCatalog(),
        window.MUSTMAKE.loadExerciseCatalog()
    ]);

    assert.equal(first[0].slug, catalog[0].slug);
    assert.equal(second[0].slug, catalog[0].slug);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "/api/exercises?v=6");
    const cached = await window.MUSTMAKE.loadExerciseCatalog();
    assert.equal(cached[0].slug, catalog[0].slug);
    assert.equal(calls.length, 1);
});

test("Cloudinary image uploads validate files and submit the signed multipart form", async () => {
    const calls = [];
    class FakeFormData {
        constructor() {
            this.fields = [];
        }
        append(name, value) {
            this.fields.push([name, value]);
        }
    }

    const window = { backend_url: "https://api.example.test" };
    const context = {
        window,
        FormData: FakeFormData,
        fetch: async (url, options) => {
            calls.push([url, options]);
            if (calls.length === 1) {
                return {
                    ok: true,
                    json: async () => ({
                        signature: "signature",
                        timestamp: 123,
                        apiKey: "api-key",
                        cloudName: "cloud",
                        folder: "profiles",
                        publicId: "user-1",
                        overwrite: true,
                        uploadPreset: "mustmake_profile_uploads",
                        allowedFormats: "jpg,jpeg,png,webp"
                    })
                };
            }
            return {
                ok: true,
                json: async () => ({
                    secure_url: "https://res.cloudinary.test/photo.jpg"
                })
            };
        }
    };
    vm.runInNewContext(cloudinaryUploadSource, context);

    const { validateCloudinaryImage, uploadCloudinaryImage } = window.MUSTMAKE;
    assert.throws(
        () => validateCloudinaryImage({ type: "image/gif", size: 100 }),
        /JPG, PNG or WebP/
    );
    assert.throws(
        () =>
            validateCloudinaryImage({
                type: "image/png",
                name: "fake.svg",
                size: 100
            }),
        /JPG, PNG or WebP/
    );
    assert.throws(
        () => validateCloudinaryImage({ type: "image/png", size: 0 }),
        /valid image file/
    );
    assert.throws(
        () =>
            validateCloudinaryImage({
                type: "image/png",
                size: 2 * 1024 * 1024 + 1
            }),
        /smaller than 2 MB/
    );

    const file = {
        type: "image/webp",
        name: "avatar.webp",
        size: 2 * 1024 * 1024
    };
    const result = await uploadCloudinaryImage(file);
    assert.equal(result.secure_url, "https://res.cloudinary.test/photo.jpg");
    assert.deepEqual(
        calls.map(([url, options]) => [url, options.method]),
        [
            ["https://api.example.test/api/profile/upload-signature", "POST"],
            ["https://api.cloudinary.com/v1_1/cloud/image/upload", "POST"]
        ]
    );
    assert.deepEqual(JSON.parse(calls[0][1].body), {
        fileType: "image/webp",
        fileSize: 2 * 1024 * 1024,
        fileName: "avatar.webp"
    });
    assert.deepEqual(calls[1][1].body.fields, [
        ["file", file],
        ["api_key", "api-key"],
        ["timestamp", 123],
        ["signature", "signature"],
        ["folder", "profiles"],
        ["public_id", "user-1"],
        ["overwrite", "true"],
        ["upload_preset", "mustmake_profile_uploads"],
        ["allowed_formats", "jpg,jpeg,png,webp"]
    ]);
});

test("session helpers detect signed-in users and end server sessions before clearing storage and redirecting", async () => {
    const events = [];
    let storedUser = JSON.stringify({ id: "user-1", name: "Alex" });
    const window = {
        backend_url: "https://api.example.test",
        clearPrivateCaches: () => events.push("clearPrivateCaches"),
        location: {
            href: "https://mustmake.site/profile",
            replace: url => events.push(`replace:${url}`)
        },
        fetch: async (url, init) => {
            events.push(
                `fetch:${url}:${init.method}:${init.credentials}:${storedUser === null ? "cleared" : "present"}`
            );
            return { ok: true, status: 200 };
        }
    };
    const context = {
        window,
        localStorage: {
            getItem: key => (key === "user" ? storedUser : null),
            removeItem: key => {
                events.push(`removeItem:${key}`);
                if (key === "user") storedUser = null;
            }
        },
        console
    };
    vm.runInNewContext(sessionSource, context);

    assert.equal(window.MUSTMAKE.hasSignedInUser(), true);

    await window.MUSTMAKE.logout({ redirectTo: "/", replace: true });
    assert.deepEqual(events, [
        "fetch:https://api.example.test/api/auth/logout:POST:include:present",
        "clearPrivateCaches",
        "removeItem:user",
        "replace:/"
    ]);
    assert.equal(window.MUSTMAKE.hasSignedInUser(), false);

    storedUser = "{bad-json";
    assert.equal(window.MUSTMAKE.hasSignedInUser(), false);

    events.length = 0;
    const warnings = [];
    context.console = { warn: (...args) => warnings.push(args[0]) };
    storedUser = JSON.stringify({ id: "user-2" });
    window.fetch = async (url, init) => {
        events.push(`fetch:${url}:${init.method}:${init.credentials}`);
        throw new Error("network down");
    };

    await window.MUSTMAKE.logout();
    assert.deepEqual(events, [
        "fetch:https://api.example.test/api/auth/logout:POST:include",
        "clearPrivateCaches",
        "removeItem:user"
    ]);
    assert.equal(window.location.href, "/login");
    assert.deepEqual(warnings, ["Could not end the server session."]);
});

test("playDiscardSound plays discardsession.mp3 while respecting user sound preference", async () => {
    const audioInstances = [];
    class FakeAudio {
        constructor() {
            this.src = "";
            this.preload = "";
            this.currentTime = 5;
            this.playCalls = 0;
            audioInstances.push(this);
        }
        play() {
            this.playCalls += 1;
            return Promise.resolve();
        }
    }

    let soundPref = null;
    const window = {
        location: { pathname: "/today" },
        addEventListener: () => {}
    };
    const document = {
        readyState: "complete",
        body: null,
        addEventListener: () => {},
        removeEventListener: () => {}
    };
    const context = {
        window,
        document,
        Audio: FakeAudio,
        localStorage: {
            getItem: key => {
                if (key === "user") return JSON.stringify({ _id: "u1" });
                if (key === "mustmake_exercise_sound:u1") return soundPref;
                return null;
            }
        },
        sessionStorage: {
            getItem: () => null,
            removeItem: () => {},
            setItem: () => {}
        },
        console
    };

    vm.runInNewContext(toastSource, context);

    const discardAudio = audioInstances.find(
        a => a.src === "/assets/discardsession.mp3"
    );
    assert.ok(discardAudio);

    window.playDiscardSound();
    assert.equal(discardAudio.currentTime, 0);
    assert.equal(discardAudio.playCalls, 1);

    soundPref = "false";
    window.playDiscardSound();
    assert.equal(discardAudio.playCalls, 1);
});
