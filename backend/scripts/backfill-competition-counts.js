require("dotenv").config();

const mongoose = require("mongoose");
const connectDB = require("../config/database");
const Competition = require("../models/Competition");
const User = require("../models/User");

async function main() {
    await connectDB();
    const counts = await Competition.aggregate([
        { $group: { _id: "$owner", count: { $sum: 1 } } }
    ]);

    const owners = new Set(counts.map(entry => String(entry._id)));
    await User.updateMany(
        { competitionCount: { $ne: null } },
        { $set: { competitionCount: 0 } }
    );

    if (counts.length) {
        await User.bulkWrite(
            counts.map(entry => ({
                updateOne: {
                    filter: { _id: entry._id },
                    update: { $set: { competitionCount: entry.count } }
                }
            }))
        );
    }

    console.log(
        `Synchronized competitionCount for ${counts.length} owners${owners.size ? "." : " (no competitions found)."}`
    );
}

main()
    .catch(error => {
        console.error("Competition count backfill failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect();
    });
