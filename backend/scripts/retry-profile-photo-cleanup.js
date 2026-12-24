require("dotenv").config();

const mongoose = require("mongoose");
const connectDB = require("../config/database");
const {
    processPendingProfilePhotoCleanups
} = require("../services/profile-photo-cleanup.service");

async function main() {
    await connectDB();
    const results = await processPendingProfilePhotoCleanups();
    console.log(
        `Profile photo cleanup retry complete: ${results.completed} completed, ${results.failed} still pending.`
    );
}

main()
    .catch(error => {
        console.error("Profile photo cleanup retry failed:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect();
    });
