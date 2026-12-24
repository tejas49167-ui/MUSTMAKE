require("dotenv").config();

const mongoose = require("mongoose");
const { validateStartupEnv } = require("../config/env");
const connectDB = require("../config/database");

async function main() {
    validateStartupEnv();
    await connectDB();
    await connectDB.ensureIndexes();
    console.log("Database indexes verified and initialized.");
}

if (require.main === module) {
    main()
        .catch(error => {
            console.error(
                "Could not ensure database indexes:",
                error?.message || error
            );
            process.exitCode = 1;
        })
        .finally(async () => {
            await mongoose.disconnect();
        });
}

module.exports = { main };
