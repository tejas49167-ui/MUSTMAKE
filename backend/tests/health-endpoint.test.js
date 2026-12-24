const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const originalGoogleClientId = process.env.GOOGLE_CLIENT_ID;
const originalGoogleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const originalMongoUri = process.env.MONGO_URI;
const originalJwtSecret = process.env.JWT_SECRET;
process.env.GOOGLE_CLIENT_ID ||= "test-google-client-id";
process.env.GOOGLE_CLIENT_SECRET ||= "test-google-client-secret";
process.env.MONGO_URI ||= "mongodb://127.0.0.1:27017/mustmake-health-test";
process.env.JWT_SECRET ||= "test-only-health-jwt-secret-32chars";
const app = require("../app");
if (originalGoogleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
else process.env.GOOGLE_CLIENT_ID = originalGoogleClientId;
if (originalGoogleClientSecret === undefined)
    delete process.env.GOOGLE_CLIENT_SECRET;
else process.env.GOOGLE_CLIENT_SECRET = originalGoogleClientSecret;
if (originalMongoUri === undefined) delete process.env.MONGO_URI;
else process.env.MONGO_URI = originalMongoUri;
if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
else process.env.JWT_SECRET = originalJwtSecret;

test("GET /health reports 200 when MongoDB is connected and 503 when degraded, keeping GET / intact", async t => {
    const originalReadyState = mongoose.connection.readyState;
    const server = app.listen(0);

    t.after(async () => {
        mongoose.connection.readyState = originalReadyState;
        await new Promise(resolve => server.close(resolve));
    });

    await new Promise(resolve => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const rootResponse = await fetch(`${baseUrl}/`);
    assert.equal(rootResponse.status, 200);
    assert.deepEqual(await rootResponse.json(), {
        success: true,
        message: "MUSTMAKE backend is running."
    });

    mongoose.connection.readyState = 0;
    const degradedResponse = await fetch(`${baseUrl}/health`);
    assert.equal(degradedResponse.status, 503);
    assert.equal(degradedResponse.headers.get("cache-control"), "no-store");
    assert.deepEqual(await degradedResponse.json(), {
        status: "degraded",
        db: "disconnected"
    });

    mongoose.connection.readyState = 1;
    const healthyResponse = await fetch(`${baseUrl}/health`);
    assert.equal(healthyResponse.status, 200);
    assert.equal(healthyResponse.headers.get("cache-control"), "no-store");
    assert.deepEqual(await healthyResponse.json(), {
        status: "ok",
        db: "connected"
    });
});
