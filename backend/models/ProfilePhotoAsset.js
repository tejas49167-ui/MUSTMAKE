const mongoose = require("mongoose");

const profilePhotoAssetSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true,
            index: true
        },
        publicId: {
            type: String,
            required: true,
            unique: true
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model("ProfilePhotoAsset", profilePhotoAssetSchema);
