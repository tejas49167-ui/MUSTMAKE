const app = require("./app");
const connectDB = require("./config/database");

const PORT = process.env.PORT || 4000;

(async () => {
    await connectDB();
    await connectDB.ensureIndexes();

    app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });
})();
