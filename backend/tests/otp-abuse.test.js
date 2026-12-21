const test = require("node:test");
const assert = require("node:assert/strict");
const OTPThrottle = require("../models/OTPThrottle");
const {
    OTP_SEND_EMAIL_LIMIT,
    OTP_SEND_IP_LIMIT,
    OTP_SEND_WINDOW_MS,
    OTP_VERIFY_IP_EMAIL_LIMIT,
    OTP_VERIFY_IP_LIMIT,
    OTP_VERIFY_CLIENT_EMAIL_LIMIT,
    OTP_VERIFY_CLIENT_LIMIT,
    OTP_VERIFY_CHALLENGE_LIMIT,
    OTP_VERIFY_WINDOW_MS,
    OTP_VERIFY_FRICTION_THRESHOLD,
    OTP_VERIFY_TARGET_PRESSURE_THRESHOLD,
    OTP_VERIFY_FRICTION_MAX_MS,
    createCounterPipeline,
    hashKey,
    computeVerificationFrictionDelay,
    allowOtpSend,
    allowOtpVerification,
    reserveOtpVerification,
    recordOtpVerificationFailure,
    clearOtpVerificationSuccess,
    resetRequesterVerificationLimits
} = require("../services/otp-abuse.service");

function stubThrottleStore(t) {
    const previousSecret = process.env.OTP_SECRET;
    process.env.OTP_SECRET = "otp-throttle-test-secret";
    const originals = {
        init: OTPThrottle.init,
        findOne: OTPThrottle.findOne,
        findOneAndUpdate: OTPThrottle.findOneAndUpdate,
        updateOne: OTPThrottle.updateOne,
        deleteMany: OTPThrottle.deleteMany
    };
    const records = new Map();

    OTPThrottle.init = async () => OTPThrottle;
    OTPThrottle.findOne = filter => ({
        async lean() {
            const record = records.get(filter.keyHash);
            if (!record) return null;
            const cutoff = filter.windowStartedAt?.$gt;
            if (cutoff && !(record.windowStartedAt > cutoff)) return null;
            return { ...record };
        }
    });
    OTPThrottle.findOneAndUpdate = (filter, pipeline) => ({
        async lean() {
            const existing = records.get(filter.keyHash);
            const resetCond = pipeline[0].$set._resetWindow.$or;
            const cutoff = resetCond[1].$lte[1];
            const expiresAt = pipeline[1].$set.expiresAt;
            const windowMs = expiresAt.getTime() - 24 * 60 * 60 * 1000;
            const now = new Date(
                cutoff.getTime() +
                    (pipeline[1].$set.windowStartedAt.$cond[1].getTime() -
                        cutoff.getTime())
            );
            const resetWindow = !existing || existing.windowStartedAt <= cutoff;
            const nextCond = pipeline[1].$set.count.$cond[2];
            const maxCount = nextCond.$cond ? nextCond.$cond[0].$gte[1] : null;

            let count;
            if (resetWindow) {
                count = 1;
            } else if (maxCount != null && existing.count >= maxCount) {
                count = existing.count;
            } else {
                count = existing.count + 1;
            }

            const updated = {
                keyHash: filter.keyHash,
                count,
                windowStartedAt: resetWindow ? now : existing.windowStartedAt,
                expiresAt: new Date(windowMs + 24 * 60 * 60 * 1000)
            };
            records.set(filter.keyHash, updated);
            return { ...updated };
        }
    });
    OTPThrottle.updateOne = async (filter, update) => {
        const record = records.get(filter.keyHash);
        if (!record) return { modifiedCount: 0 };
        if (
            filter.count?.$gt !== undefined &&
            !(record.count > filter.count.$gt)
        ) {
            return { modifiedCount: 0 };
        }
        record.count += update.$inc.count;
        return { modifiedCount: 1 };
    };
    OTPThrottle.deleteMany = async filter => {
        const keys = filter.keyHash?.$in || [];
        let deletedCount = 0;
        for (const key of keys) {
            if (records.delete(key)) deletedCount += 1;
        }
        return { deletedCount };
    };

    t.after(() => {
        Object.assign(OTPThrottle, originals);
        if (previousSecret === undefined) delete process.env.OTP_SECRET;
        else process.env.OTP_SECRET = previousSecret;
    });

    return records;
}

test("OTP sends are limited to ten requests per email within thirty minutes", () => {
    assert.equal(OTP_SEND_EMAIL_LIMIT, 10);
    assert.equal(OTP_SEND_WINDOW_MS, 30 * 60 * 1000);
});

test("OTP throttles use keyed hashes and isolate verification attempts per requester and challenge", async t => {
    const records = stubThrottleStore(t);
    const now = new Date("2026-11-04T12:00:00.000Z");

    const sendResults = await Promise.all(
        Array.from({ length: OTP_SEND_EMAIL_LIMIT + 4 }, () =>
            allowOtpSend("person@example.test", "203.0.113.42", now)
        )
    );
    assert.equal(sendResults.filter(Boolean).length, OTP_SEND_EMAIL_LIMIT);
    assert.ok(records.has(hashKey("otp-send-email", "person@example.test")));
    assert.ok(records.has(hashKey("otp-send-ip", "203.0.113.42")));
    assert.equal([...records.keys()].includes("person@example.test"), false);

    // Exhausting verification from an attacker IP does NOT exhaust the victim's IP bucket.
    const attackerResults = await Promise.all(
        Array.from({ length: OTP_VERIFY_IP_EMAIL_LIMIT + 5 }, () =>
            reserveOtpVerification({
                email: "person@example.test",
                ip: "198.51.100.42",
                now
            })
        )
    );
    assert.equal(
        attackerResults.filter(result => result.allowed).length,
        OTP_VERIFY_IP_EMAIL_LIMIT
    );
    assert.equal(attackerResults.filter(result => !result.allowed).length, 5);
    assert.ok(
        attackerResults.some(
            result => !result.allowed && result.canRequestNewCode === true
        )
    );

    const victimAccess = await reserveOtpVerification({
        email: "person@example.test",
        ip: "203.0.113.50",
        challengeToken: "victim-challenge-token",
        now
    });
    assert.equal(victimAccess.allowed, true);
    await clearOtpVerificationSuccess(victimAccess);

    // Distributed guesses sharing one challengeToken are stopped across distinct IPs.
    const distributedChallengeResults = await Promise.all(
        Array.from({ length: OTP_VERIFY_CHALLENGE_LIMIT + 4 }, (_, index) =>
            reserveOtpVerification({
                email: "person@example.test",
                ip: `192.0.2.${index + 1}`,
                challengeToken: "distributed-challenge-token",
                now
            })
        )
    );
    assert.equal(
        distributedChallengeResults.filter(result => result.allowed).length,
        OTP_VERIFY_CHALLENGE_LIMIT
    );

    // Rotating IPs with the same client cookie still hits the client+email limit.
    const clientCookieResults = await Promise.all(
        Array.from({ length: OTP_VERIFY_CLIENT_EMAIL_LIMIT + 3 }, (_, index) =>
            reserveOtpVerification({
                email: "cookie-target@example.test",
                ip: `203.0.113.${index + 1}`,
                clientId: "shared-attacker-client-id-43-characters-0",
                now
            })
        )
    );
    assert.equal(
        clientCookieResults.filter(result => result.allowed).length,
        OTP_VERIFY_CLIENT_EMAIL_LIMIT
    );

    const ipSendResults = await Promise.all(
        Array.from({ length: OTP_SEND_IP_LIMIT + 2 }, (_, index) =>
            allowOtpSend(`user-${index}@example.test`, "198.51.100.8", now)
        )
    );
    assert.equal(ipSendResults.filter(Boolean).length, OTP_SEND_IP_LIMIT);

    const ipVerifyResults = await Promise.all(
        Array.from({ length: OTP_VERIFY_IP_LIMIT + 2 }, (_, index) =>
            allowOtpVerification(
                `verify-${index}@example.test`,
                "198.51.100.9",
                now
            )
        )
    );
    assert.equal(ipVerifyResults.filter(Boolean).length, OTP_VERIFY_IP_LIMIT);

    // Client global spray limit across multiple emails.
    const clientSprayResults = await Promise.all(
        Array.from({ length: OTP_VERIFY_CLIENT_LIMIT + 2 }, (_, index) =>
            reserveOtpVerification({
                email: `spray-${index}@example.test`,
                ip: `198.51.100.${100 + index}`,
                clientId: "spray-client-id-43-characters-long-token-00",
                now
            })
        )
    );
    assert.equal(
        clientSprayResults.filter(result => result.allowed).length,
        OTP_VERIFY_CLIENT_LIMIT
    );
});

test("successful verification and fresh OTP issuance recover requester buckets without unbounded pre-check increments", async t => {
    const records = stubThrottleStore(t);
    const now = new Date("2026-11-04T12:00:00.000Z");

    // 9 failures followed by a valid submission at #10 succeeds and clears requester failure state.
    for (let i = 0; i < OTP_VERIFY_IP_EMAIL_LIMIT - 1; i += 1) {
        const access = await reserveOtpVerification({
            email: "recover@example.test",
            ip: "203.0.113.77",
            now
        });
        assert.equal(access.allowed, true);
        await recordOtpVerificationFailure({
            email: "recover@example.test",
            now
        });
    }

    const tenthValid = await reserveOtpVerification({
        email: "recover@example.test",
        ip: "203.0.113.77",
        challengeToken: "valid-tenth-challenge",
        now
    });
    assert.equal(tenthValid.allowed, true);
    await clearOtpVerificationSuccess(tenthValid);

    assert.equal(
        records.get(
            hashKey("otp-verify-ip-email", "203.0.113.77:recover@example.test")
        ),
        undefined
    );
    assert.equal(
        records.get(hashKey("otp-verify-ip", "203.0.113.77")).count,
        9
    );

    // Requesting a fresh OTP resets an exhausted (ip, email) requester bucket.
    for (let i = 0; i < OTP_VERIFY_IP_EMAIL_LIMIT; i += 1) {
        await reserveOtpVerification({
            email: "nat-user@example.test",
            ip: "203.0.113.88",
            now
        });
    }
    const blocked = await reserveOtpVerification({
        email: "nat-user@example.test",
        ip: "203.0.113.88",
        now
    });
    assert.equal(blocked.allowed, false);
    assert.ok(
        blocked.retryAfterMs > 0 && blocked.retryAfterMs <= OTP_VERIFY_WINDOW_MS
    );

    await resetRequesterVerificationLimits({
        email: "nat-user@example.test",
        ip: "203.0.113.88",
        clientId: null
    });
    const afterResend = await reserveOtpVerification({
        email: "nat-user@example.test",
        ip: "203.0.113.88",
        challengeToken: "fresh-challenge",
        now
    });
    assert.equal(afterResend.allowed, true);
});

test("progressive friction scales with requester retries and distributed target pressure without 429 lockout", async t => {
    stubThrottleStore(t);
    const now = new Date("2026-11-04T12:00:00.000Z");

    assert.equal(
        computeVerificationFrictionDelay({
            ipEmailCount: OTP_VERIFY_FRICTION_THRESHOLD - 1,
            targetPressureCount: OTP_VERIFY_TARGET_PRESSURE_THRESHOLD - 1
        }),
        0
    );
    assert.equal(
        computeVerificationFrictionDelay({
            ipEmailCount: OTP_VERIFY_FRICTION_THRESHOLD
        }),
        250
    );
    assert.equal(
        computeVerificationFrictionDelay({
            ipEmailCount: OTP_VERIFY_FRICTION_THRESHOLD + 10
        }),
        OTP_VERIFY_FRICTION_MAX_MS
    );

    // Distributed failures raise target pressure and induce progressive friction, never blocking a fresh IP.
    for (let i = 0; i < OTP_VERIFY_TARGET_PRESSURE_THRESHOLD + 3; i += 1) {
        await recordOtpVerificationFailure({
            email: "pressured@example.test",
            now
        });
    }

    const victimAccess = await reserveOtpVerification({
        email: "pressured@example.test",
        ip: "203.0.113.99",
        challengeToken: "victim-clean-challenge",
        now
    });
    assert.equal(victimAccess.allowed, true);
    assert.ok(victimAccess.frictionDelayMs >= 250);
    assert.ok(victimAccess.frictionDelayMs <= OTP_VERIFY_FRICTION_MAX_MS);
});

test("OTP throttle windows reset atomically and retain bounded TTL", () => {
    const now = new Date("2026-11-04T12:00:00.000Z");
    const windowMs = 15 * 60 * 1000;
    const pipeline = createCounterPipeline(now, windowMs);

    assert.deepEqual(
        pipeline[0].$set._resetWindow.$or[1].$lte[1],
        new Date(now.getTime() - windowMs)
    );
    assert.deepEqual(pipeline[1].$set.count.$cond[1], 1);
    assert.deepEqual(pipeline[1].$set.windowStartedAt.$cond[1], now);
    assert.deepEqual(
        pipeline[1].$set.expiresAt,
        new Date(now.getTime() + 24 * 60 * 60 * 1000)
    );

    const cappedPipeline = createCounterPipeline(now, windowMs, 11);
    assert.deepEqual(
        cappedPipeline[1].$set.count.$cond[2].$cond[0].$gte[1],
        11
    );
});
