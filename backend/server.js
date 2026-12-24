const app = require("./app");
const connectDB = require("./config/database");
const { validateStartupEnv } = require("./config/env");
const { logFailure } = require("./utils/safe-log");

const PORT = process.env.PORT || 4000;

(async () => {
    try {
        validateStartupEnv();
        await connectDB();

        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}`);
        });
    } catch (error) {
        logFailure("Server startup failed.", error);
        process.exit(1);
    }
})();
