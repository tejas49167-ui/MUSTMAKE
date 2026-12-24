require("dotenv").config();

const fs = require("node:fs/promises");
const mongoose = require("mongoose");
const User = require("../models/User");
const ProfilePhotoAsset = require("../models/ProfilePhotoAsset");
const cloudinary = require("../config/cloudinary");
const connectDB = require("../config/database");
const {
    getUserProfilePhotoPublicId
} = require("../services/profile-photo-cleanup.service");

function extractProfilePublicId(url) {
    if (typeof url !== "string") return null;
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }

    const cloudName = cloudinary.config().cloud_name;
    if (
        parsed.protocol !== "https:" ||
        parsed.hostname !== "res.cloudinary.com" ||
        !cloudName ||
        parsed.pathname.split("/")[1] !== cloudName
    ) {
        return null;
    }

    const match = parsed.pathname.match(
        /\/image\/upload\/(?:v\d+\/)?(.+)\.(?:jpe?g|png|webp)$/i
    );
    if (!match) return null;

    let publicId;
    try {
        publicId = decodeURIComponent(match[1]);
    } catch {
        return null;
    }
    if (
        !publicId.startsWith("just-do-it/profile-pictures/") ||
        publicId.includes("..") ||
        publicId.includes("\\")
    ) {
        return null;
    }
    return publicId;
}

async function recordOwnership(userId, publicId) {
    const existing = await ProfilePhotoAsset.findOne({ publicId });
    if (existing) {
        if (String(existing.userId) !== String(userId)) {
            throw new Error(
                `Public ID ${publicId} is already assigned to another user.`
            );
        }
        return false;
    }

    try {
        await ProfilePhotoAsset.create({ userId: String(userId), publicId });
        return true;
    } catch (error) {
        if (error?.code !== 11000) throw error;
        const owner = await ProfilePhotoAsset.findOne({ publicId });
        if (owner && String(owner.userId) === String(userId)) return false;
        throw new Error(
            `Public ID ${publicId} is already assigned to another user.`
        );
    }
}

async function main() {
    let mappingPath = null;
    for (let index = 2; index < process.argv.length; index += 1) {
        if (process.argv[index] === "--mapping" && process.argv[index + 1]) {
            mappingPath = process.argv[index + 1];
            index += 1;
        } else {
            throw new Error(
                "Usage: node scripts/backfill-profile-photo-ownership.js [--mapping verified-mapping.json]"
            );
        }
    }

    await connectDB();
    const users = await User.find({
        profilePicture: { $type: "string" }
    }).select("_id profilePicture");
    let created = 0;
    let skipped = 0;

    for (const user of users) {
        const publicId = extractProfilePublicId(user.profilePicture);
        if (publicId !== getUserProfilePhotoPublicId(user._id)) continue;
        if (await recordOwnership(user._id, publicId)) created += 1;
        else skipped += 1;
    }

    if (mappingPath) {
        const mappings = JSON.parse(await fs.readFile(mappingPath, "utf8"));
        if (!Array.isArray(mappings)) {
            throw new Error(
                "The verified mapping file must contain a JSON array."
            );
        }
        for (const mapping of mappings) {
            if (
                !mapping ||
                typeof mapping.userId !== "string" ||
                typeof mapping.publicId !== "string"
            ) {
                throw new Error(
                    "Each verified mapping must contain string userId and publicId fields."
                );
            }
            const user = await User.findById(mapping.userId).select(
                "_id profilePicture"
            );
            if (
                !user ||
                extractProfilePublicId(user.profilePicture) !== mapping.publicId
            ) {
                throw new Error(
                    `Verified mapping for user ${mapping.userId} does not match the stored profile photo.`
                );
            }
            if (await recordOwnership(user._id, mapping.publicId)) created += 1;
            else skipped += 1;
        }
    }

    console.log(
        `Profile photo ownership backfill complete: ${created} created, ${skipped} already recorded.`
    );
    if (!mappingPath) {
        console.log(
            "Legacy random public IDs were left unchanged. Add only operator-verified userId/publicId pairs with --mapping."
        );
    }
}

main()
    .catch(error => {
        console.error(
            "Profile photo ownership backfill failed:",
            error.message
        );
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect();
    });
