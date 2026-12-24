require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const cloudinary = require("../config/cloudinary");
const profileController = require("../controllers/profile.controller");
const ProfilePhotoAsset = require("../models/ProfilePhotoAsset");
const User = require("../models/User");

// Set readyState so connectDB() passes in unit tests
mongoose.connection.readyState = 1;
if (!process.env.MONGO_URI) {
    process.env.MONGO_URI = "mongodb://127.0.0.1:27017/test-profile-upload";
}

function responseStub() {
    return {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test("upload-signature endpoint returns signed Cloudinary upload payload with preset and restrictions", async t => {
    const previousPreset = process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
    process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET = "mustmake_profile_uploads";
    t.after(() => {
        if (previousPreset === undefined)
            delete process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
        else process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET = previousPreset;
    });

    const res = responseStub();
    await profileController.getUploadSignature(
        {
            userId: "user-1",
            body: {
                fileType: "image/jpeg",
                fileSize: 512 * 1024,
                fileName: "avatar.jpg"
            }
        },
        res
    );

    assert.equal(res.statusCode, 200);
    assert.ok(res.body.signature, "signature should be present");
    assert.ok(res.body.timestamp, "timestamp should be present");
    assert.equal(res.body.apiKey, cloudinary.config().api_key);
    assert.equal(res.body.cloudName, cloudinary.config().cloud_name);
    assert.equal(res.body.folder, "just-do-it/profile-pictures");
    assert.equal(res.body.public_id, "user_user-1");
    assert.equal(res.body.overwrite, true);
    assert.equal(res.body.upload_preset, "mustmake_profile_uploads");
    assert.equal(res.body.uploadPreset, "mustmake_profile_uploads");
    assert.equal(res.body.allowed_formats, "jpg,jpeg,png,webp");
    assert.equal(res.body.allowedFormats, "jpg,jpeg,png,webp");
    assert.equal(res.body.maxFileSize, 2 * 1024 * 1024);
    assert.equal("api_secret" in res.body, false);
    assert.equal("apiSecret" in res.body, false);

    // Verify signature validity
    const expectedSignature = cloudinary.utils.api_sign_request(
        {
            allowed_formats: "jpg,jpeg,png,webp",
            folder: res.body.folder,
            overwrite: true,
            public_id: "user_user-1",
            timestamp: res.body.timestamp,
            upload_preset: "mustmake_profile_uploads"
        },
        cloudinary.config().api_secret
    );
    assert.equal(res.body.signature, expectedSignature);
});

test("upload-signature fails when CLOUDINARY_PROFILE_UPLOAD_PRESET is missing", async t => {
    const previousPreset = process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
    delete process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
    t.after(() => {
        if (previousPreset === undefined)
            delete process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
        else process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET = previousPreset;
    });

    const res = responseStub();
    await profileController.getUploadSignature({ userId: "user-1" }, res);
    assert.equal(res.statusCode, 500);
    assert.equal(
        res.body.message,
        "Cloudinary profile upload preset is not configured."
    );
});

test("upload-signature rejects unsupported file types, extensions, and sizes over 2 MB", async t => {
    const previousPreset = process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
    process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET = "mustmake_profile_uploads";
    t.after(() => {
        if (previousPreset === undefined)
            delete process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
        else process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET = previousPreset;
    });

    for (const body of [
        { fileType: "image/gif", fileSize: 100 },
        { fileType: "image/svg+xml", fileSize: 100 },
        { fileType: "image/png", fileName: "avatar.gif", fileSize: 100 },
        { fileType: "image/png", fileSize: 0 },
        { fileType: "image/png", fileSize: 2 * 1024 * 1024 + 1 },
        { fileType: "image/png", fileSize: "100" }
    ]) {
        const res = responseStub();
        await profileController.getUploadSignature(
            { userId: "user-1", body },
            res
        );
        assert.equal(res.statusCode, 400);
    }
});

test("upload-signature endpoint rejects unauthenticated requests", async () => {
    const res = responseStub();
    await profileController.getUploadSignature({}, res);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.message, "Authentication required.");
});

test("profile update rejects base64 photo payloads with 400", async t => {
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: null,
        async save() {}
    };

    const originalFindById = User.findById;
    User.findById = () => ({
        select: async () => user
    });
    t.after(() => {
        User.findById = originalFindById;
    });

    const res = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: {
                profilePicture:
                    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
            }
        },
        res
    );

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Invalid profile photo.");
    assert.equal(user.profilePicture, null);
});

test("profile update rejects non-Cloudinary photo URLs with 400", async t => {
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: null,
        async save() {}
    };

    const originalFindById = User.findById;
    User.findById = () => ({
        select: async () => user
    });
    t.after(() => {
        User.findById = originalFindById;
    });

    const res = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: {
                profilePicture: "https://evil.com/malicious-avatar.png"
            }
        },
        res
    );

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, "Invalid profile photo.");
    assert.equal(user.profilePicture, null);
});

test("profile update saves verified Cloudinary secure_url directly without server upload", async t => {
    const cloudName = cloudinary.config().cloud_name;
    const validCloudinaryUrl = `https://res.cloudinary.com/${cloudName}/image/upload/v1234567890/just-do-it/profile-pictures/user_user-1.jpg`;

    let saved = false;
    const createdAssets = [];
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: null,
        async save() {
            saved = true;
        }
    };

    const originalFindById = User.findById;
    const originalResource = cloudinary.api.resource;
    const originalAssetFindOne = ProfilePhotoAsset.findOne;
    const originalAssetCreate = ProfilePhotoAsset.create;
    User.findById = () => ({
        select: async () => user
    });
    cloudinary.api.resource = async () => ({
        format: "jpg",
        bytes: 256 * 1024
    });
    ProfilePhotoAsset.findOne = async () => null;
    ProfilePhotoAsset.create = async asset => {
        createdAssets.push(asset);
        return asset;
    };
    t.after(() => {
        User.findById = originalFindById;
        cloudinary.api.resource = originalResource;
        ProfilePhotoAsset.findOne = originalAssetFindOne;
        ProfilePhotoAsset.create = originalAssetCreate;
    });

    const res = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: {
                profilePicture: validCloudinaryUrl
            }
        },
        res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(user.profilePicture, validCloudinaryUrl);
    assert.deepEqual(createdAssets, [
        {
            userId: "user-1",
            publicId: "just-do-it/profile-pictures/user_user-1"
        }
    ]);
});

test("profile update rejects another user's Cloudinary photo", async t => {
    const cloudName = cloudinary.config().cloud_name;
    const otherUsersUrl = `https://res.cloudinary.com/${cloudName}/image/upload/v1/just-do-it/profile-pictures/user_user-2.jpg`;
    let saved = false;
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: otherUsersUrl,
        async save() {
            saved = true;
        }
    };

    const originalFindById = User.findById;
    const originalResource = cloudinary.api.resource;
    const originalAssetFindOne = ProfilePhotoAsset.findOne;
    User.findById = () => ({ select: async () => user });
    cloudinary.api.resource = async () => ({
        format: "jpg",
        bytes: 256 * 1024
    });
    ProfilePhotoAsset.findOne = async () => ({ userId: "user-2" });
    t.after(() => {
        User.findById = originalFindById;
        cloudinary.api.resource = originalResource;
        ProfilePhotoAsset.findOne = originalAssetFindOne;
    });

    const res = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: { profilePicture: otherUsersUrl }
        },
        res
    );

    assert.equal(res.statusCode, 403);
    assert.equal(
        res.body.message,
        "Profile photo does not belong to this account."
    );
    assert.equal(saved, false);
    assert.equal(user.profilePicture, otherUsersUrl);
});

test("profile update accepts an explicitly owned legacy random public ID", async t => {
    const cloudName = cloudinary.config().cloud_name;
    const legacyUrl = `https://res.cloudinary.com/${cloudName}/image/upload/v1234567890/just-do-it/profile-pictures/a8f10b2c3d4e.png`;
    let saved = false;
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: null,
        async save() {
            saved = true;
        }
    };

    const originalFindById = User.findById;
    const originalResource = cloudinary.api.resource;
    const originalAssetFindOne = ProfilePhotoAsset.findOne;
    User.findById = () => ({ select: async () => user });
    cloudinary.api.resource = async () => ({
        format: "png",
        bytes: 256 * 1024
    });
    ProfilePhotoAsset.findOne = async () => ({ userId: "user-1" });
    t.after(() => {
        User.findById = originalFindById;
        cloudinary.api.resource = originalResource;
        ProfilePhotoAsset.findOne = originalAssetFindOne;
    });

    const res = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: { profilePicture: legacyUrl }
        },
        res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(user.profilePicture, legacyUrl);
});

test("profile update rejects oversized or disallowed Cloudinary assets without updating profilePicture", async t => {
    const cloudName = cloudinary.config().cloud_name;
    const existingUrl = `https://res.cloudinary.com/${cloudName}/image/upload/v1/just-do-it/profile-pictures/old.jpg`;
    const ownUploadUrl = `https://res.cloudinary.com/${cloudName}/image/upload/v2/just-do-it/profile-pictures/user_user-1.png`;
    const destroyed = [];
    let saved = false;
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: existingUrl,
        async save() {
            saved = true;
        }
    };

    const originalFindById = User.findById;
    const originalResource = cloudinary.api.resource;
    const originalDestroy = cloudinary.uploader.destroy;
    User.findById = () => ({ select: async () => user });
    cloudinary.uploader.destroy = async publicId => {
        destroyed.push(publicId);
        return { result: "ok" };
    };
    t.after(() => {
        User.findById = originalFindById;
        cloudinary.api.resource = originalResource;
        cloudinary.uploader.destroy = originalDestroy;
    });

    // Oversized asset
    cloudinary.api.resource = async () => ({
        format: "png",
        bytes: 2 * 1024 * 1024 + 10
    });
    const sizeRes = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: { profilePicture: ownUploadUrl }
        },
        sizeRes
    );
    assert.equal(sizeRes.statusCode, 400);
    assert.equal(
        sizeRes.body.message,
        "Profile photo must be 2 MB or smaller."
    );
    assert.equal(saved, false);
    assert.equal(user.profilePicture, existingUrl);

    // Disallowed format even with .png extension
    cloudinary.api.resource = async () => ({ format: "gif", bytes: 1024 });
    const formatRes = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: { profilePicture: ownUploadUrl }
        },
        formatRes
    );
    assert.equal(formatRes.statusCode, 400);
    assert.equal(
        formatRes.body.message,
        "Only JPG, JPEG, PNG and WebP images are allowed."
    );
    assert.equal(saved, false);
    assert.equal(user.profilePicture, existingUrl);
    assert.equal(destroyed.length, 2);

    // Missing asset on Cloudinary
    cloudinary.api.resource = async () => {
        const err = new Error("Not found");
        err.http_code = 404;
        throw err;
    };
    const missingRes = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: { profilePicture: ownUploadUrl }
        },
        missingRes
    );
    assert.equal(missingRes.statusCode, 400);
    assert.equal(saved, false);
    assert.equal(user.profilePicture, existingUrl);
});

test("profile update allows clearing photo with null", async t => {
    const cloudName = cloudinary.config().cloud_name;
    let saved = false;
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: `https://res.cloudinary.com/${cloudName}/image/upload/old.jpg`,
        async save() {
            saved = true;
        }
    };

    const originalFindById = User.findById;
    User.findById = () => ({
        select: async () => user
    });
    t.after(() => {
        User.findById = originalFindById;
    });

    const res = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: {
                profilePicture: null
            }
        },
        res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(user.profilePicture, null);
});

test("profile update verifies actual Cloudinary size even when client spoofed fileSize or reused the same URL", async t => {
    const cloudName = cloudinary.config().cloud_name;
    const sameUrl = `https://res.cloudinary.com/${cloudName}/image/upload/v1/just-do-it/profile-pictures/user_user-1.jpg`;
    const previousPreset = process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
    process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET = "mustmake_profile_uploads";

    let saved = false;
    const destroyed = [];
    const user = {
        _id: "user-1",
        name: "Athlete",
        email: "athlete@example.test",
        profilePicture: sameUrl,
        async save() {
            saved = true;
        }
    };

    const originalFindById = User.findById;
    const originalResource = cloudinary.api.resource;
    const originalDestroy = cloudinary.uploader.destroy;
    User.findById = () => ({ select: async () => user });
    cloudinary.api.resource = async () => ({
        format: "jpg",
        bytes: 2 * 1024 * 1024 + 512
    });
    cloudinary.uploader.destroy = async publicId => {
        destroyed.push(publicId);
        return { result: "ok" };
    };

    t.after(() => {
        User.findById = originalFindById;
        cloudinary.api.resource = originalResource;
        cloudinary.uploader.destroy = originalDestroy;
        if (previousPreset === undefined)
            delete process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET;
        else process.env.CLOUDINARY_PROFILE_UPLOAD_PRESET = previousPreset;
    });

    // Client reports tiny 100-byte size to obtain signature (not trusted as actual size)
    const sigRes = responseStub();
    await profileController.getUploadSignature(
        {
            userId: "user-1",
            body: { fileType: "image/jpeg", fileSize: 100, fileName: "a.jpg" }
        },
        sigRes
    );
    assert.equal(sigRes.statusCode, 200);
    assert.equal(sigRes.body.upload_preset, "mustmake_profile_uploads");

    // Client uploads >2 MB file overwriting user_user-1 and submits the same URL
    const updateRes = responseStub();
    await profileController.updateProfile(
        {
            userId: "user-1",
            body: { profilePicture: sameUrl }
        },
        updateRes
    );
    assert.equal(updateRes.statusCode, 400);
    assert.equal(
        updateRes.body.message,
        "Profile photo must be 2 MB or smaller."
    );
    assert.equal(saved, false);
    assert.deepEqual(destroyed, ["just-do-it/profile-pictures/user_user-1"]);
});
