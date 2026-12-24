const ProfilePhotoAsset = require("../models/ProfilePhotoAsset");
const ProfilePhotoCleanup = require("../models/ProfilePhotoCleanup");
const cloudinary = require("../config/cloudinary");
const { logFailure } = require("../utils/safe-log");

function getUserProfilePhotoPublicId(userId) {
    return `just-do-it/profile-pictures/user_${userId}`;
}

async function ensureOwnedProfilePhotoAsset(userId, publicId) {
    const existing = await ProfilePhotoAsset.findOne({ publicId });
    if (existing) {
        return String(existing.userId) === String(userId);
    }

    if (publicId !== getUserProfilePhotoPublicId(userId)) {
        return false;
    }

    try {
        await ProfilePhotoAsset.create({ userId: String(userId), publicId });
        return true;
    } catch (error) {
        if (error?.code !== 11000) throw error;
        const owner = await ProfilePhotoAsset.findOne({ publicId });
        return Boolean(owner && String(owner.userId) === String(userId));
    }
}

function retryDelay(attempts) {
    return Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** Math.min(attempts - 1, 6));
}

async function processPendingProfilePhotoCleanups({
    userId,
    limit = 100
} = {}) {
    const filter = {
        status: "pending",
        nextAttemptAt: { $lte: new Date() }
    };
    if (userId !== undefined) filter.userId = String(userId);

    const records = await ProfilePhotoCleanup.find(filter)
        .sort({ createdAt: 1 })
        .limit(limit);
    let completed = 0;
    let failed = 0;

    for (const record of records) {
        try {
            const result = await cloudinary.uploader.destroy(record.publicId, {
                resource_type: "image"
            });
            if (
                result?.result &&
                !["ok", "not found"].includes(result.result)
            ) {
                throw new Error(
                    `Cloudinary destroy returned ${result.result}.`
                );
            }
            await ProfilePhotoCleanup.deleteOne({ _id: record._id });
            completed += 1;
        } catch (error) {
            failed += 1;
            const attempts = (record.attempts || 0) + 1;
            const lastError = String(
                error?.message || "Cloudinary destroy failed."
            ).slice(0, 1000);
            try {
                await ProfilePhotoCleanup.updateOne(
                    { _id: record._id },
                    {
                        $set: {
                            attempts,
                            lastError,
                            nextAttemptAt: new Date(
                                Date.now() + retryDelay(attempts)
                            )
                        }
                    }
                );
            } catch (updateError) {
                logFailure(
                    "Could not update profile photo cleanup retry metadata.",
                    updateError
                );
            }
            logFailure(
                "Could not remove deleted account's profile photo.",
                error
            );
        }
    }

    return { completed, failed };
}

module.exports = {
    ensureOwnedProfilePhotoAsset,
    getUserProfilePhotoPublicId,
    processPendingProfilePhotoCleanups
};
