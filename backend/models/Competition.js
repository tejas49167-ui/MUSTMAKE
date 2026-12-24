const mongoose = require("mongoose");

const MAX_COMPETITORS_PER_USER = 50;

const competitionSchema = new mongoose.Schema(
    {
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        competitor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    {
        timestamps: true
    }
);

// Prevent adding the same competitor twice
competitionSchema.index(
    {
        owner: 1,
        competitor: 1
    },
    {
        unique: true
    }
);

competitionSchema.index({ owner: 1, createdAt: -1, _id: -1 });
competitionSchema.index({ competitor: 1 });
competitionSchema.statics.MAX_COMPETITORS_PER_USER = MAX_COMPETITORS_PER_USER;

module.exports = mongoose.model("Competition", competitionSchema);
