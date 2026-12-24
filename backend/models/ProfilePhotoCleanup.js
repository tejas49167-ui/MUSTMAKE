const mongoose = require("mongoose");

const profilePhotoCleanupSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true,
            index: true
        },
        publicId: {
            type: String,
            required: true
        },
        status: {
            type: String,
            enum: ["pending"],
            default: "pending",
            required: true
        },
        attempts: {
            type: Number,
            default: 0,
            min: 0
        },
        lastError: {
            type: String,
            default: null
        },
        nextAttemptAt: {
            type: Date,
            default: Date.now
        }
    },
    { timestamps: true }
);

profilePhotoCleanupSchema.index({ status: 1, nextAttemptAt: 1 });

module.exports = mongoose.model(
    "ProfilePhotoCleanup",
    profilePhotoCleanupSchema
);
