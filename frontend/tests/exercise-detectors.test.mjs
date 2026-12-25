import test from "node:test";
import assert from "node:assert/strict";
import {
    EXERCISE_LANDMARK_REQUIREMENTS,
    ExerciseArmDetector,
    FrontPullUpDetector,
    JumpingJackDetector,
    PlankTimerDetector,
    PushUpDetector,
    SkippingRopeDetector,
    SquatDetector,
    createExerciseDetector
} from "../js/features/exercises/exercise-detectors.mjs";

function pose() {
    return Array.from({ length: 33 }, () => ({
        x: 0.5,
        y: 0.5,
        visibility: 0.95
    }));
}

function setPoints(landmarks, points) {
    for (const [index, point] of Object.entries(points)) {
        landmarks[index] = { ...point, visibility: 0.95 };
    }
    return landmarks;
}

function scalePose(landmarks, scale) {
    return landmarks.map(point => ({
        ...point,
        x: 0.5 + (point.x - 0.5) * scale,
        y: 0.5 + (point.y - 0.5) * scale
    }));
}

function toVideoAspect(landmarks, width, height) {
    const scale = Math.min(width, height);
    return landmarks.map(point => ({
        ...point,
        x: 0.5 + ((point.x - 0.5) * scale) / width,
        y: 0.5 + ((point.y - 0.5) * scale) / height,
        z: Number.isFinite(point.z) ? (point.z * scale) / width : point.z
    }));
}

function squatPose(angle) {
    const landmarks = pose();
    const hip =
        angle === 180
            ? { x: 0.5, y: 0.35 }
            : angle === 90
              ? { x: 0.7, y: 0.55 }
              : { x: 0.65, y: 0.397 };
    return setPoints(landmarks, {
        11: { x: hip.x, y: hip.y - 0.2 },
        13: { x: hip.x, y: hip.y - 0.1 },
        23: hip,
        25: { x: 0.5, y: 0.55 },
        27: { x: 0.5, y: 0.75 }
    });
}

function shallowThighSquatPose() {
    // Plant ankle at (0.5, 0.75) like squatPose(140); shin tilted 17 deg back, thigh 25 deg above horizontal -> ~98 deg knee.
    const landmarks = pose();
    const rad25 = (25 * Math.PI) / 180;
    const rad17 = (17 * Math.PI) / 180;
    const ankle = { x: 0.5, y: 0.75 };
    const knee = {
        x: ankle.x - 0.2 * Math.sin(rad17),
        y: ankle.y - 0.2 * Math.cos(rad17)
    };
    const hip = {
        x: knee.x + 0.2 * Math.cos(rad25),
        y: knee.y - 0.2 * Math.sin(rad25)
    };
    return setPoints(landmarks, {
        11: { x: hip.x, y: hip.y - 0.2 },
        13: { x: hip.x, y: hip.y - 0.1 },
        23: hip,
        25: knee,
        27: ankle
    });
}

function pushUpPose(angle) {
    const landmarks = pose();
    const shoulderDrop = (Math.max(0, 180 - angle) / 90) * 0.1;
    const armPoints = (shoulderX, shoulderY, wristX, wristY) => {
        const dx = wristX - shoulderX;
        const dy = wristY - shoulderY;
        const length = Math.hypot(dx, dy);
        const height =
            angle >= 180 ? 0 : length / (2 * Math.tan((angle * Math.PI) / 360));
        return {
            shoulder: { x: shoulderX, y: shoulderY },
            elbow: {
                x: (shoulderX + wristX) / 2 - (dy / length) * height,
                y: (shoulderY + wristY) / 2 + (dx / length) * height
            },
            wrist: { x: wristX, y: wristY }
        };
    };
    const leftArm = armPoints(0.25, 0.42 + shoulderDrop, 0.55, 0.6);
    const rightArm = armPoints(0.25, 0.47 + shoulderDrop, 0.55, 0.65);
    const points = {
        11: leftArm.shoulder,
        13: leftArm.elbow,
        15: leftArm.wrist,
        12: rightArm.shoulder,
        14: rightArm.elbow,
        16: rightArm.wrist,
        23: { x: 0.55, y: 0.47 + shoulderDrop * 0.5 },
        24: { x: 0.55, y: 0.52 + shoulderDrop * 0.5 },
        25: { x: 0.7, y: 0.5 + shoulderDrop * 0.25 },
        26: { x: 0.7, y: 0.55 + shoulderDrop * 0.25 },
        27: { x: 0.85, y: 0.53 },
        28: { x: 0.85, y: 0.58 }
    };
    return setPoints(landmarks, points);
}

function frontFacingPushUpPose(angle) {
    const landmarks = pose();
    const shoulderDrop = (Math.max(0, 180 - angle) / 90) * 0.12;
    const shoulderY = 0.22 + shoulderDrop;
    const wristY = 0.62;
    const elbowOffset =
        angle >= 180
            ? 0
            : (wristY - shoulderY) / (2 * Math.tan((angle * Math.PI) / 360));
    return setPoints(landmarks, {
        11: { x: 0.4, y: shoulderY },
        13: { x: 0.4 + elbowOffset, y: (shoulderY + wristY) / 2 },
        15: { x: 0.4, y: wristY },
        23: { x: 0.45, y: 0.52 },
        25: { x: 0.46, y: 0.6 },
        27: { x: 0.48, y: 0.67 },
        12: { x: 0.6, y: shoulderY },
        14: { x: 0.6 - elbowOffset, y: (shoulderY + wristY) / 2 },
        16: { x: 0.6, y: wristY },
        24: { x: 0.55, y: 0.52 },
        26: { x: 0.54, y: 0.6 },
        28: { x: 0.52, y: 0.67 }
    });
}

function frontFacingPullUpPose(angle, rise = 0) {
    const landmarks = pose();
    const elbowOffset =
        angle >= 180 ? 0 : 0.2 / Math.tan((angle * Math.PI) / 360);
    return setPoints(landmarks, {
        0: { x: 0.5, y: 0.32 - rise },
        9: { x: 0.48, y: 0.35 - rise },
        10: { x: 0.52, y: 0.35 - rise },
        11: { x: 0.4, y: 0.45 - rise },
        13: { x: 0.4 + elbowOffset, y: 0.38 - rise / 2 },
        15: { x: 0.4, y: 0.18 },
        12: { x: 0.6, y: 0.45 - rise },
        14: { x: 0.6 - elbowOffset, y: 0.38 - rise / 2 },
        16: { x: 0.6, y: 0.18 }
    });
}

function plankPose(hipY = 0.49) {
    const landmarks = pose();
    return setPoints(landmarks, {
        11: { x: 0.2, y: 0.4 },
        13: { x: 0.2, y: 0.58 },
        15: { x: 0.35, y: 0.58 },
        23: { x: 0.5, y: hipY },
        27: { x: 0.8, y: 0.58 },
        12: { x: 0.2, y: 0.4 },
        14: { x: 0.2, y: 0.58 },
        16: { x: 0.35, y: 0.58 },
        24: { x: 0.5, y: hipY },
        28: { x: 0.8, y: 0.58 }
    });
}

function highPlankPose(hipY = 0.57) {
    const landmarks = pose();
    return setPoints(landmarks, {
        11: { x: 0.2, y: 0.4 },
        13: { x: 0.2, y: 0.57 },
        15: { x: 0.2, y: 0.74 },
        23: { x: 0.525, y: hipY },
        27: { x: 0.85, y: 0.74 },
        12: { x: 0.2, y: 0.4 },
        14: { x: 0.2, y: 0.57 },
        16: { x: 0.2, y: 0.74 },
        24: { x: 0.525, y: hipY },
        28: { x: 0.85, y: 0.74 }
    });
}

function frontFacingPlankPose() {
    const landmarks = pose();
    return setPoints(landmarks, {
        11: { x: 0.4, y: 0.2 },
        13: { x: 0.44, y: 0.32 },
        15: { x: 0.48, y: 0.44 },
        23: { x: 0.45, y: 0.52 },
        27: { x: 0.48, y: 0.88 },
        12: { x: 0.6, y: 0.2 },
        14: { x: 0.56, y: 0.32 },
        16: { x: 0.52, y: 0.44 },
        24: { x: 0.55, y: 0.52 },
        28: { x: 0.52, y: 0.88 }
    });
}

function armExercisePose(slug, angle) {
    if (slug === "pull-ups") {
        const rise = Math.max(0, (170 - angle) / 100) * 0.22;
        return frontFacingPullUpPose(angle, rise);
    }

    const landmarks = setPoints(pose(), {
        0: { x: 0.5, y: 0.2 },
        2: { x: 0.48, y: 0.18 },
        5: { x: 0.52, y: 0.18 },
        7: { x: 0.46, y: 0.19 },
        8: { x: 0.54, y: 0.19 },
        9: { x: 0.49, y: 0.22 },
        10: { x: 0.51, y: 0.22 }
    });

    for (const side of [
        { shoulder: 11, elbow: 13, wrist: 15, hip: 23, direction: 1 },
        { shoulder: 12, elbow: 14, wrist: 16, hip: 24, direction: -1 }
    ]) {
        const shoulder = {
            x:
                0.5 +
                side.direction * (slug === "shoulder-press" ? 0.08 : 0.045),
            y: slug === "shoulder-press" ? 0.38 : 0.34
        };
        const hip = { x: shoulder.x, y: shoulder.y + 0.3 };
        let elbow;
        let wrist;

        if (slug === "lateral-raises") {
            const radians = (angle * Math.PI) / 180;
            elbow = {
                x: shoulder.x + side.direction * 0.2 * Math.sin(radians),
                y: shoulder.y + 0.2 * Math.cos(radians)
            };
            wrist = {
                x: elbow.x + side.direction * 0.18 * Math.sin(radians),
                y: elbow.y + 0.18 * Math.cos(radians)
            };
        } else if (slug === "triceps-extension") {
            elbow = { x: shoulder.x, y: shoulder.y - 0.16 };
            const radians = (angle * Math.PI) / 180;
            wrist = {
                x: elbow.x + side.direction * 0.18 * Math.sin(radians),
                y: elbow.y + 0.18 * Math.cos(radians)
            };
        } else if (slug === "shoulder-press") {
            const progress = Math.max(0, Math.min(1, (angle - 90) / 80));
            elbow = {
                x: shoulder.x + side.direction * (0.14 - 0.09 * progress),
                y: shoulder.y - progress * 0.18
            };
            const ux = shoulder.x - elbow.x;
            const uy = shoulder.y - elbow.y;
            const baseTheta = Math.atan2(uy, ux);
            const targetTheta =
                baseTheta + side.direction * ((angle * Math.PI) / 180);
            wrist = {
                x: elbow.x + 0.15 * Math.cos(targetTheta),
                y: elbow.y + 0.15 * Math.sin(targetTheta)
            };
        } else {
            elbow = { x: shoulder.x, y: shoulder.y + 0.2 };
            const radians = (angle * Math.PI) / 180;
            wrist = {
                x: elbow.x + side.direction * 0.2 * Math.sin(radians),
                y: elbow.y - 0.2 * Math.cos(radians)
            };
        }

        landmarks[side.shoulder] = { ...shoulder, visibility: 0.95 };
        landmarks[side.elbow] = { ...elbow, visibility: 0.95 };
        landmarks[side.wrist] = { ...wrist, visibility: 0.95 };
        landmarks[side.hip] = { ...hip, visibility: 0.95 };
    }
    return landmarks;
}

function hideArmSide(landmarks, side) {
    const indexes = side === "left" ? [11, 13, 15, 23] : [12, 14, 16, 24];
    for (const index of indexes) landmarks[index].visibility = 0.1;
    return landmarks;
}

function jumpingJackPose(open, ankleRatio = open ? 6.25 : 0.025) {
    const landmarks = pose();
    const hipWidth = 0.08;
    const halfAnkle = (ankleRatio * hipWidth) / 2;
    const points = {
        0: { x: 0.5, y: 0.35 },
        11: { x: 0.42, y: 0.5 },
        12: { x: 0.58, y: 0.5 },
        15: { x: 0.18, y: open ? 0.12 : 0.55 },
        16: { x: 0.82, y: open ? 0.12 : 0.55 },
        23: { x: 0.46, y: 0.62 },
        24: { x: 0.54, y: 0.62 },
        27: { x: 0.5 - halfAnkle, y: 0.9 },
        28: { x: 0.5 + halfAnkle, y: 0.9 }
    };
    return setPoints(landmarks, points);
}

function skippingRopePose(jumping, riseAmount = jumping ? 0.06 : 0) {
    const landmarks = pose();
    const hipY = 0.55 - riseAmount;
    const ankleY = 0.81 - riseAmount;
    return setPoints(landmarks, {
        0: { x: 0.5, y: hipY - 0.3 },
        11: { x: 0.45, y: hipY - 0.2 },
        12: { x: 0.55, y: hipY - 0.2 },
        23: { x: 0.46, y: hipY },
        24: { x: 0.54, y: hipY },
        25: { x: 0.46, y: (hipY + ankleY) / 2 },
        26: { x: 0.54, y: (hipY + ankleY) / 2 },
        27: { x: 0.46, y: ankleY },
        28: { x: 0.54, y: ankleY }
    });
}

function feed(detector, landmarks, start, frames = 8, videoSize = null) {
    let result;
    for (let frame = 0; frame < frames; frame += 1) {
        result = detector.update(landmarks, start + frame * 100, videoSize);
    }
    return result;
}

test("squat detector counts one full cycle and does not count a partial squat", () => {
    const detector = new SquatDetector();
    feed(detector, squatPose(180), 0);
    feed(detector, squatPose(140), 800);
    assert.equal(detector.count, 0);
    feed(detector, squatPose(180), 1600);
    assert.equal(detector.count, 0);

    feed(detector, squatPose(140), 2400);
    feed(detector, squatPose(90), 3200);
    assert.equal(detector.count, 0);
    feed(detector, squatPose(140), 4000);
    feed(detector, squatPose(180), 4800);
    assert.equal(detector.count, 1);
    feed(detector, squatPose(180), 5600);
    assert.equal(detector.count, 1);
});

test("tracking loss resets squat calibration without producing phantom repetitions", () => {
    const detector = new SquatDetector();
    feed(detector, squatPose(180), 0);
    feed(detector, squatPose(140), 800);
    feed(detector, squatPose(90), 1600);
    detector.update(
        pose().map(() => ({ x: 0.5, y: 0.5, visibility: 0.1 })),
        2400
    );
    assert.equal(detector.count, 0);
    feed(detector, squatPose(180), 2500);
    assert.equal(detector.count, 0);
});

test("squat count survives a monitoring pause while movement calibration resets", () => {
    const detector = new SquatDetector();
    feed(detector, squatPose(180), 0);
    feed(detector, squatPose(140), 800);
    feed(detector, squatPose(90), 1600);
    feed(detector, squatPose(140), 2400);
    feed(detector, squatPose(180), 3200);
    assert.equal(detector.count, 1);

    detector.resetMovement();
    feed(detector, squatPose(180), 4100);
    feed(detector, squatPose(140), 4900);
    feed(detector, squatPose(90), 5700);
    feed(detector, squatPose(140), 6500);
    feed(detector, squatPose(180), 7300);
    assert.equal(detector.count, 2);
});

test("push-up detector counts a completed cycle once and rejects an incomplete movement", () => {
    const detector = new PushUpDetector();
    feed(detector, pushUpPose(180), 0);
    feed(detector, pushUpPose(130), 800);
    feed(detector, pushUpPose(180), 1600);
    assert.equal(detector.count, 0);

    feed(detector, pushUpPose(130), 2400);
    feed(detector, pushUpPose(90), 3200);
    feed(detector, pushUpPose(130), 4000);
    feed(detector, pushUpPose(180), 4800);
    assert.equal(detector.count, 1);
    feed(detector, pushUpPose(180), 5600);
    assert.equal(detector.count, 1);
});

test("push-up detector counts a full cycle when facing the camera", () => {
    const detector = new PushUpDetector(undefined, { frontView: true });
    let time = 0;
    for (const angle of [180, 130, 90, 130, 180, 180]) {
        feed(detector, frontFacingPushUpPose(angle), time, 6);
        time += 600;
    }
    assert.equal(detector.count, 1);
});

test("front-view push-up detection requires bilateral arm progression", () => {
    const detector = createExerciseDetector("push-ups", {
        mode: "strict",
        frontView: true
    });
    let time = 0;
    for (const angle of [180, 130, 90, 130, 180]) {
        feed(detector, frontFacingPushUpPose(angle), time, 6);
        time += 600;
    }
    assert.equal(detector.count, 1);

    const oneArm = createExerciseDetector("push-ups", { frontView: true });
    time = 0;
    for (const angle of [180, 90, 180]) {
        const landmarks = frontFacingPushUpPose(angle);
        for (const index of [12, 14, 16]) landmarks[index].visibility = 0.1;
        feed(oneArm, landmarks, time, 8);
        time += 800;
    }
    assert.equal(oneArm.count, 0);
});

test("push-up detector tracks the rep phase without visible ground-support landmarks", () => {
    const detector = new PushUpDetector();
    let time = 0;
    for (const angle of [180, 130, 90, 130, 180, 180]) {
        const landmarks = frontFacingPushUpPose(angle);
        for (const index of [23, 24, 25, 26, 27, 28]) {
            landmarks[index].visibility = 0.1;
        }
        feed(detector, landmarks, time, 6);
        time += 600;
    }

    assert.equal(detector.count, 1);
});

test("push-up detector does not require hand-to-ground alignment", () => {
    const detector = new PushUpDetector();
    let time = 0;
    for (const angle of [180, 130, 90, 130, 180, 180]) {
        const landmarks = pushUpPose(angle);
        // Elevate upper body above ankle height like an incline push-up (~20 deg torso <= 55 deg).
        for (const index of [11, 13, 15, 12, 14, 16]) {
            landmarks[index].y -= 0.18;
        }
        landmarks[23].y -= 0.08;
        landmarks[24].y -= 0.08;
        landmarks[25].y -= 0.03;
        landmarks[26].y -= 0.03;
        feed(detector, landmarks, time, 6);
        time += 600;
    }

    assert.equal(detector.count, 1);
});

test("push-up detector avoids averaging conflicting arm angles", () => {
    const detector = new PushUpDetector();
    const straight = pushUpPose(180);
    const bent = pushUpPose(90);
    for (const index of [12, 14, 16]) {
        straight[index] = { ...bent[index], visibility: 0.82 };
    }

    assert.equal(Math.round(detector.update(straight, 0).angle), 180);
});

test("push-up detector uses 3D elbow flexion alongside 2D shoulder drop", () => {
    const detector = new PushUpDetector(undefined, { frontView: true });
    const depthPose = bent => {
        const landmarks = frontFacingPushUpPose(180);
        if (bent) {
            for (const [shoulder, elbow, offset] of [
                [11, 13, 0.1],
                [12, 14, -0.1]
            ]) {
                landmarks[shoulder].y += 0.12;
                landmarks[elbow].x += offset;
                landmarks[elbow].y += 0.06;
                landmarks[elbow].z = 0.16;
            }
        }
        for (const index of [11, 12, 15, 16]) landmarks[index].z = 0;
        return landmarks;
    };

    feed(detector, depthPose(false), 0);
    feed(detector, depthPose(true), 800);
    feed(detector, depthPose(false), 1600);
    assert.equal(detector.count, 1);
});

test("push-up detector ignores depth-only elbow bends without shoulder drop", () => {
    const detector = new PushUpDetector(undefined, { frontView: true });
    const poseWithDepthBend = bent => {
        const landmarks = frontFacingPushUpPose(180);
        for (const index of [11, 12, 15, 16]) landmarks[index].z = 0;
        if (bent) {
            landmarks[13].z = 0.16;
            landmarks[14].z = 0.16;
        }
        return landmarks;
    };

    feed(detector, poseWithDepthBend(false), 0);
    feed(detector, poseWithDepthBend(true), 800);
    feed(detector, poseWithDepthBend(false), 1600);
    assert.equal(detector.count, 0);
});

test("push-up detector accepts knee support when feet are cropped", () => {
    const detector = new PushUpDetector();
    let time = 0;
    for (const angle of [180, 130, 90, 130, 180, 180]) {
        const landmarks = pushUpPose(angle);
        for (const index of [23, 24, 27, 28]) {
            landmarks[index].visibility = 0.1;
        }
        landmarks[25] = { x: 0.7, y: 0.55, visibility: 0.95 };
        landmarks[26] = { x: 0.7, y: 0.6, visibility: 0.95 };
        feed(detector, landmarks, time, 6);
        time += 600;
    }

    assert.equal(detector.count, 1);
});

test("push-up detector counts with only one visible arm", () => {
    const detector = new PushUpDetector();
    let time = 0;
    for (const angle of [180, 130, 90, 130, 180, 180]) {
        const landmarks = pushUpPose(angle);
        landmarks[16].visibility = 0.1;
        feed(detector, landmarks, time, 6);
        time += 600;
    }

    assert.equal(detector.count, 1);
});

test("push-up detector tracks using the visible arm when the other arm is unreliable", () => {
    const detector = new PushUpDetector();
    feed(detector, pushUpPose(180), 0);
    feed(detector, pushUpPose(130), 800);
    feed(detector, pushUpPose(90), 1600);
    const unreliable = pushUpPose(180);
    unreliable[13].visibility = 0.1;
    detector.update(unreliable, 2400);
    assert.equal(detector.count, 0);
    assert.notEqual(detector.state, "unknown");
});

test("push-up detector retains its phase through brief elbow occlusion only", () => {
    const detector = new PushUpDetector();
    feed(detector, pushUpPose(180), 0);
    feed(detector, pushUpPose(90), 800);
    const lost = pose().map(() => ({ x: 0.5, y: 0.5, visibility: 0.1 }));

    detector.update(lost, 1600);
    assert.equal(detector.state, "bottom");
    detector.update(lost, 2100);
    assert.equal(detector.state, "unknown");
    feed(detector, pushUpPose(180), 2200);
    assert.equal(detector.count, 0);
});

test("forgiving mode bridges a short tracking gap while strict mode resets after one", () => {
    const forgiving = createExerciseDetector("push-ups", { mode: "forgiving" });
    feed(forgiving, pushUpPose(180), 0);
    feed(forgiving, pushUpPose(90), 800);
    forgiving.update(null, 1600);
    feed(forgiving, pushUpPose(130), 1800);
    feed(forgiving, pushUpPose(180), 2400);
    assert.equal(forgiving.count, 1);

    const strict = createExerciseDetector("push-ups", { mode: "strict" });
    feed(strict, pushUpPose(180), 0);
    feed(strict, pushUpPose(90), 800);
    strict.update(null, 1600);
    feed(strict, pushUpPose(130), 1900);
    feed(strict, pushUpPose(180), 2500);
    assert.equal(strict.count, 0);
});

test("push-up detector counts immediately at lockout without recounting a hold", () => {
    const detector = new PushUpDetector();
    detector.update(pushUpPose(180), 0);
    detector.update(pushUpPose(180), 120);
    assert.equal(detector.state, "starting");

    detector.update(pushUpPose(80), 130);
    assert.equal(detector.state, "bottom");

    detector.update(pushUpPose(180), 170);
    assert.equal(detector.count, 1);
    detector.update(pushUpPose(180), 205);
    assert.equal(detector.count, 1);
});

test("both detectors count a faster full cycle without counting a hold twice", () => {
    const squat = new SquatDetector();
    let time = 0;
    for (const angle of [180, 140, 90, 140, 180, 180]) {
        feed(squat, squatPose(angle), time, 4);
        time += 400;
    }
    assert.equal(squat.count, 1);

    const pushUp = new PushUpDetector();
    time = 0;
    for (const angle of [180, 130, 90, 130, 180, 180]) {
        feed(pushUp, pushUpPose(angle), time, 4);
        time += 400;
    }
    assert.equal(pushUp.count, 1);
});

test("plank timer accrues only while posture is aligned and visible", () => {
    const detector = new PlankTimerDetector();
    detector.update(plankPose(), 0);
    detector.update(plankPose(), 110);
    assert.equal(detector.elapsedMs, 110);

    const badForm = detector.update(plankPose(0.68), 220);
    assert.equal(badForm.isCorrect, false);
    assert.equal(detector.elapsedMs, 110);

    detector.update(plankPose(), 330);
    detector.update(plankPose(), 440);
    assert.equal(detector.elapsedMs, 220);

    const lost = detector.update(null, 550);
    assert.equal(lost.isCorrect, false);
    detector.update(plankPose(), 660);
    assert.equal(detector.elapsedMs, 220);
    detector.update(plankPose(), 770);
    assert.equal(detector.elapsedMs, 330);
});

test("plank timer caps valid tracked time at six minutes", () => {
    const detector = new PlankTimerDetector();
    for (let frame = 0; frame <= 721; frame += 1) {
        detector.update(plankPose(), frame * 500);
    }

    assert.equal(detector.elapsedMs, 360000);
    assert.equal(detector.result(true).count, 360);
});

test("plank timer rejects front-on poses and unreliable arm support", () => {
    const detector = new PlankTimerDetector();
    const frontOn = plankPose();
    for (const index of [11, 12, 23, 24, 27, 28]) frontOn[index].x = 0.5;
    assert.equal(detector.update(frontOn, 0).isCorrect, false);

    const missingArms = plankPose();
    for (const index of [13, 14, 15, 16]) missingArms[index].visibility = 0.1;
    assert.equal(detector.update(missingArms, 100).isCorrect, false);
    assert.equal(detector.elapsedMs, 0);
});

test("plank timer rejects diagonally misaligned body posture", () => {
    const detector = new PlankTimerDetector();
    const diagonalPose = plankPose();
    const radians = (68 * Math.PI) / 180;
    for (const landmark of diagonalPose) {
        const x = landmark.x - 0.5;
        const y = landmark.y - 0.5;
        landmark.x = 0.5 + x * Math.cos(radians) - y * Math.sin(radians);
        landmark.y = 0.5 + x * Math.sin(radians) + y * Math.cos(radians);
    }

    assert.equal(detector.update(diagonalPose, 0).isCorrect, false);
    assert.equal(detector.elapsedMs, 0);
});

// Updated from the old head-on plank test: plank requires a side-on shoulder-ankle line within 30 deg of horizontal.
test("plank timer rejects head-on vertical poses", () => {
    const detector = new PlankTimerDetector();
    const frontalPose = frontFacingPlankPose();

    assert.equal(detector.update(frontalPose, 0).isCorrect, false);
    assert.equal(detector.update(frontalPose, 110).isCorrect, false);
    assert.equal(detector.elapsedMs, 0);
});

test("exercise-specific arm detectors count a full range cycle for each movement", () => {
    const cases = [
        ["pull-ups", [170, 135, 75, 115, 170]],
        ["biceps-curls", [170, 140, 50, 85, 170]],
        ["triceps-extension", [50, 80, 165, 140, 50]],
        ["shoulder-press", [90, 110, 170, 150, 90]],
        ["lateral-raises", [10, 45, 95, 65, 10]]
    ];
    for (const [slug, sequence] of cases) {
        const detector = new ExerciseArmDetector(slug);
        let time = 0;
        for (const angle of [...sequence, sequence[0]]) {
            feed(detector, armExercisePose(slug, angle), time, 7);
            time += 700;
        }
        assert.equal(
            detector.count,
            1,
            `${slug} should count one complete movement`
        );
    }
});

test("arm detectors count movements that pass over the active angle band", () => {
    const cases = [
        ["pull-ups", 170, 70],
        ["biceps-curls", 170, 50],
        ["triceps-extension", 50, 165],
        ["shoulder-press", 90, 170],
        ["lateral-raises", 10, 95]
    ];
    for (const [slug, start, bottom] of cases) {
        const detector = new ExerciseArmDetector(slug);
        let time = 0;
        for (const angle of [start, bottom, start, start]) {
            feed(detector, armExercisePose(slug, angle), time, 7);
            time += 700;
        }
        assert.equal(
            detector.count,
            1,
            `${slug} should count a fast full movement`
        );
    }
});

// Updated from old lenient 90-degree biceps curl test: curls now require <= 65 deg forgiving (<= 55 strict),
// so a 90-degree half curl does not count while a full curl at visibility 0.5 still counts.
test("biceps curl rejects 90-degree short-range curl and counts full curl at moderate visibility", () => {
    const shortCurl = new ExerciseArmDetector("biceps-curls");
    let time = 0;
    for (const angle of [150, 130, 90, 130, 150, 150]) {
        const landmarks = armExercisePose("biceps-curls", angle);
        for (const index of [11, 13, 15, 23, 12, 14, 16, 24]) {
            landmarks[index].visibility = 0.5;
        }
        feed(shortCurl, landmarks, time, 7);
        time += 700;
    }
    assert.equal(shortCurl.count, 0);

    const fullCurl = new ExerciseArmDetector("biceps-curls");
    time = 0;
    for (const angle of [155, 130, 60, 130, 155, 155]) {
        const landmarks = armExercisePose("biceps-curls", angle);
        for (const index of [11, 13, 15, 23, 12, 14, 16, 24]) {
            landmarks[index].visibility = 0.5;
        }
        feed(fullCurl, landmarks, time, 7);
        time += 700;
    }
    assert.equal(fullCurl.count, 1);
});

test("side-view pull-ups do not require hip or lower-body visibility", () => {
    const detector = createExerciseDetector("pull-ups", {
        mode: "forgiving",
        frontView: false
    });
    let time = 0;
    for (const angle of [170, 70, 170, 170]) {
        const landmarks = armExercisePose("pull-ups", angle);
        for (const index of [23, 24, 25, 26, 27, 28]) {
            landmarks[index].visibility = 0.1;
        }
        feed(detector, landmarks, time, 7);
        time += 700;
    }
    assert.equal(detector.count, 1);
});

test("curls, triceps extensions, and shoulder presses use forgiving hand-and-arm tracking", () => {
    // Updated biceps-curls angle sequence from [140..95] (below new >= 150 / <= 65 bounds) to full range [155..60].
    const cases = [
        ["biceps-curls", [155, 120, 60, 120, 155, 155]],
        ["triceps-extension", [75, 110, 155, 125, 75, 75]],
        ["shoulder-press", [100, 125, 155, 115, 100, 100]]
    ];

    for (const [slug, sequence] of cases) {
        const detector = new ExerciseArmDetector(slug);
        let time = 0;
        for (const angle of sequence) {
            const landmarks = armExercisePose(slug, angle);
            for (const index of [11, 12, 13, 14, 15, 16]) {
                landmarks[index].visibility = 0.4;
            }
            for (const index of [23, 24]) landmarks[index].visibility = 0.1;
            feed(detector, landmarks, time, 6);
            time += 600;
        }

        assert.equal(
            detector.count,
            1,
            `${slug} should count with wrist/arm visibility only`
        );
    }
});

test("curls count with only the exercise-specific arm landmarks in frame", () => {
    const detector = new ExerciseArmDetector("biceps-curls", {
        mode: "strict"
    });
    const required = new Set([11, 13, 15, 12, 14, 16]);
    let time = 0;
    for (const angle of [170, 50, 170, 170]) {
        const landmarks = armExercisePose("biceps-curls", angle);
        landmarks.forEach((point, index) => {
            if (!required.has(index)) point.visibility = 0.1;
        });
        feed(detector, landmarks, time, 8);
        time += 800;
    }
    assert.equal(detector.count, 1);
    assert.deepEqual(EXERCISE_LANDMARK_REQUIREMENTS["biceps-curls"].side, [
        [11, 13, 15],
        [12, 14, 16]
    ]);
});

test("strict and forgiving modes reject partial reps while respecting landmark confidence", () => {
    for (const mode of ["strict", "forgiving"]) {
        const incomplete = new ExerciseArmDetector("biceps-curls", { mode });
        let time = 0;
        for (const angle of [170, 120, 170, 170]) {
            feed(incomplete, armExercisePose("biceps-curls", angle), time, 7);
            time += 700;
        }
        assert.equal(
            incomplete.count,
            0,
            `${mode} mode must reject a partial curl`
        );
    }

    const strict = new ExerciseArmDetector("biceps-curls", { mode: "strict" });
    const forgiving = new ExerciseArmDetector("biceps-curls", {
        mode: "forgiving"
    });
    let time = 0;
    for (const angle of [170, 55, 170, 170]) {
        const landmarks = armExercisePose("biceps-curls", angle);
        for (const index of [11, 13, 15, 12, 14, 16]) {
            landmarks[index].visibility = 0.4;
        }
        feed(strict, landmarks, time, 7);
        feed(forgiving, landmarks, time, 7);
        time += 700;
    }
    assert.equal(strict.count, 0);
    assert.equal(forgiving.count, 1);
});

test("front-view pull-ups require bilateral elbow and shoulder progression", () => {
    const detector = createExerciseDetector("pull-ups", {
        mode: "strict",
        frontView: true
    });
    assert.ok(detector instanceof FrontPullUpDetector);

    let time = 0;
    for (const [angle, rise] of [
        [170, 0],
        [135, 0.05],
        [75, 0.2],
        [115, 0.14],
        [170, 0]
    ]) {
        feed(detector, frontFacingPullUpPose(angle, rise), time, 7);
        time += 700;
    }
    assert.equal(detector.count, 1);

    const armOnly = createExerciseDetector("pull-ups", { frontView: true });
    time = 0;
    for (const angle of [170, 75, 170]) {
        feed(armOnly, frontFacingPullUpPose(angle, 0), time, 7);
        time += 700;
    }
    assert.equal(armOnly.count, 0);
});

test("arm detectors track either side independently and count alternating reps", () => {
    const detector = new ExerciseArmDetector("biceps-curls");
    let time = 0;
    for (const side of ["left", "right"]) {
        for (const angle of [170, 60, 170, 170]) {
            feed(
                detector,
                hideArmSide(armExercisePose("biceps-curls", angle), side),
                time,
                7
            );
            time += 700;
        }
    }
    assert.equal(detector.count, 2);
});

test("jumping jack detector requires an open and returned closed position", () => {
    const detector = new JumpingJackDetector();
    let time = 0;
    for (const open of [false, true, false, false]) {
        feed(detector, jumpingJackPose(open), time, 6);
        time += 600;
    }
    assert.equal(detector.count, 1);

    const incomplete = new JumpingJackDetector();
    time = 0;
    for (const open of [false, true, true]) {
        feed(incomplete, jumpingJackPose(open), time, 6);
        time += 600;
    }
    assert.equal(incomplete.count, 0);
});

test("strict jumping-jack detection counts a full cycle and rejects an incomplete one", () => {
    const strict = new JumpingJackDetector(undefined, { mode: "strict" });
    feed(strict, jumpingJackPose(false), 0, 6);
    feed(strict, jumpingJackPose(true), 600, 6);
    feed(strict, jumpingJackPose(false), 1200, 6);
    assert.equal(strict.count, 1);

    const incomplete = new JumpingJackDetector(undefined, { mode: "strict" });
    feed(incomplete, jumpingJackPose(false), 0, 6);
    feed(incomplete, jumpingJackPose(true), 600, 6);
    assert.equal(incomplete.count, 0);
});

test("jumping jack detector remains reliable when the person appears smaller in frame", () => {
    const detector = new JumpingJackDetector();
    let time = 0;
    for (const open of [false, true, false, false]) {
        feed(detector, scalePose(jumpingJackPose(open), 0.35), time, 6);
        time += 600;
    }
    assert.equal(detector.count, 1);
});

test("jumping jack detector rejects a movement that never opens the arms or stance", () => {
    const detector = new JumpingJackDetector();
    feed(detector, jumpingJackPose(false), 0, 6);

    const narrowOpen = jumpingJackPose(true);
    narrowOpen[27].x = 0.465;
    narrowOpen[28].x = 0.535;
    narrowOpen[15].y = 0.55;
    narrowOpen[16].y = 0.55;
    feed(detector, narrowOpen, 600, 6);
    feed(detector, jumpingJackPose(false), 1200, 6);

    assert.equal(detector.count, 0);
});

// Updated from old lenient arms-only jack test: jumping jacks now require both arms above nose AND legs open >= 1.6x / 2x hip width.
test("jumping jack detector rejects arms-only and legs-only partial movements", () => {
    for (const mode of ["forgiving", "strict"]) {
        const armsOnlyDetector = new JumpingJackDetector(undefined, { mode });
        const armsOnly = jumpingJackPose(true, 1.0);
        feed(armsOnlyDetector, jumpingJackPose(false), 0, 6);
        feed(armsOnlyDetector, armsOnly, 600, 6);
        feed(armsOnlyDetector, jumpingJackPose(false), 1200, 6);
        assert.equal(armsOnlyDetector.count, 0);

        const legsOnlyDetector = new JumpingJackDetector(undefined, { mode });
        const legsOnly = jumpingJackPose(false, 2.5);
        feed(legsOnlyDetector, jumpingJackPose(false), 0, 6);
        feed(legsOnlyDetector, legsOnly, 600, 6);
        feed(legsOnlyDetector, jumpingJackPose(false), 1200, 6);
        assert.equal(legsOnlyDetector.count, 0);
    }
});

test("skipping rope detector requires a visible jump and landing cycle", () => {
    const detector = new SkippingRopeDetector();
    let time = 0;
    for (const jumping of [false, true, false, false]) {
        feed(detector, skippingRopePose(jumping), time, 6);
        time += 600;
    }
    assert.equal(detector.count, 1);
});

test("strict skipping-rope detection preserves the full jump-and-landing cycle", () => {
    const detector = new SkippingRopeDetector(undefined, { mode: "strict" });
    let time = 0;
    for (const jumping of [false, true, false]) {
        feed(detector, skippingRopePose(jumping), time, 6);
        time += 600;
    }
    assert.equal(detector.count, 1);
});

test("skipping rope detector detects jumps when the person appears smaller in frame", () => {
    const detector = new SkippingRopeDetector();
    let time = 0;
    for (const jumping of [false, true, false, false]) {
        feed(detector, scalePose(skippingRopePose(jumping), 0.3), time, 6);
        time += 600;
    }
    assert.equal(detector.count, 1);
});

// Updated from old lenient small-hop test: skipping rope now requires hips AND both ankles to rise >= 1.5% / 2% of body height.
test("skipping rope detector rejects small hip-only hop and knee bobbing with feet down", () => {
    for (const mode of ["forgiving", "strict"]) {
        const smallHopDetector = new SkippingRopeDetector(undefined, { mode });
        const smallHop = skippingRopePose(false);
        smallHop[23].y -= 0.01;
        smallHop[24].y -= 0.01;
        feed(smallHopDetector, skippingRopePose(false), 0, 6);
        feed(smallHopDetector, smallHop, 600, 6);
        feed(smallHopDetector, skippingRopePose(false), 1200, 6);
        assert.equal(smallHopDetector.count, 0);

        const kneeBobDetector = new SkippingRopeDetector(undefined, { mode });
        const bobDown = skippingRopePose(false);
        bobDown[23].y += 0.04;
        bobDown[24].y += 0.04;
        bobDown[25].x += 0.03;
        bobDown[26].x -= 0.03;
        const bobUp = skippingRopePose(false);
        bobUp[23].y -= 0.02;
        bobUp[24].y -= 0.02;
        feed(kneeBobDetector, skippingRopePose(false), 0, 6);
        feed(kneeBobDetector, bobDown, 600, 6);
        feed(kneeBobDetector, bobUp, 1200, 6);
        feed(kneeBobDetector, skippingRopePose(false), 1800, 6);
        assert.equal(kneeBobDetector.count, 0);
    }
});

test("detector selection covers each AI exercise and excludes running and walking", () => {
    const aiSlugs = [
        "push-ups",
        "pull-ups",
        "squats",
        "plank",
        "jumping-jacks",
        "skipping-rope",
        "biceps-curls",
        "shoulder-press",
        "lateral-raises",
        "triceps-extension"
    ];
    for (const slug of aiSlugs) {
        assert.ok(
            createExerciseDetector(slug),
            `${slug} should have a detector`
        );
    }
    assert.equal(createExerciseDetector("running"), null);
    assert.equal(createExerciseDetector("walking"), null);
});

// ---------------------------------------------------------------------------
// Tightened mode-specific, wrong-movement, cross-exercise & aspect tests
// ---------------------------------------------------------------------------

test("all 10 exercises count full reps and reject half reps and wrong movements in both forgiving and strict modes", () => {
    const runSeq = (detector, frames) => {
        let time = 0;
        for (const poseFrame of frames) {
            feed(detector, poseFrame, time, 8);
            time += 800;
        }
        return detector.count;
    };

    for (const mode of ["forgiving", "strict"]) {
        // 1. Push-ups (side & front)
        assert.equal(
            runSeq(
                createExerciseDetector("push-ups", { mode }),
                [180, 130, 88, 130, 180].map(pushUpPose)
            ),
            1
        );
        assert.equal(
            runSeq(
                createExerciseDetector("push-ups", { mode }),
                [180, 110, 180].map(pushUpPose)
            ),
            0,
            `${mode} push-up must reject half rep (110 deg)`
        );
        const bentHands = [180, 88, 180].map(angle => {
            const p = pushUpPose(angle);
            if (angle === 88) {
                p[15].x -= 0.1;
                p[16].x -= 0.1;
            }
            return p;
        });
        assert.equal(
            runSeq(createExerciseDetector("push-ups", { mode }), bentHands),
            0,
            `${mode} push-up must reject moving hands`
        );
        const bentKnees = [180, 88, 180].map(angle => {
            const p = pushUpPose(angle);
            p[25].y += 0.15;
            p[26].y += 0.15;
            return p;
        });
        assert.equal(
            runSeq(createExerciseDetector("push-ups", { mode }), bentKnees),
            0,
            `${mode} side push-up must reject bent knees (< 155)`
        );

        // 2. Pull-ups
        assert.equal(
            runSeq(createExerciseDetector("pull-ups", { mode }), [
                frontFacingPullUpPose(170, 0),
                frontFacingPullUpPose(75, 0.2),
                frontFacingPullUpPose(170, 0)
            ]),
            1
        );
        // Nose above wrist line (0.16 < 0.18) with mouth below (0.19 > 0.18): counts in forgiving, 0 in strict.
        assert.equal(
            runSeq(createExerciseDetector("pull-ups", { mode }), [
                frontFacingPullUpPose(170, 0),
                frontFacingPullUpPose(95, 0.16),
                frontFacingPullUpPose(170, 0)
            ]),
            mode === "forgiving" ? 1 : 0,
            `${mode} pull-up nose vs mouth boundary`
        );
        const lowHandsPullUp = [
            frontFacingPullUpPose(170, 0),
            frontFacingPullUpPose(75, 0.2),
            frontFacingPullUpPose(170, 0)
        ];
        lowHandsPullUp[1][15].y = 0.55;
        lowHandsPullUp[1][16].y = 0.55;
        assert.equal(
            runSeq(
                createExerciseDetector("pull-ups", { mode }),
                lowHandsPullUp
            ),
            0
        );

        // 3. Squats
        assert.equal(
            runSeq(
                createExerciseDetector("squats", { mode }),
                [180, 140, 90, 140, 180].map(squatPose)
            ),
            1
        );
        assert.equal(
            runSeq(
                createExerciseDetector("squats", { mode }),
                [180, 120, 180].map(squatPose)
            ),
            0
        );
        // 98 deg knee with 25 deg thigh above horizontal: passes forgiving (<= 100), fails strict (thigh > 10 deg).
        assert.equal(
            runSeq(createExerciseDetector("squats", { mode }), [
                squatPose(180),
                squatPose(140),
                shallowThighSquatPose(),
                squatPose(140),
                squatPose(180)
            ]),
            mode === "forgiving" ? 1 : 0
        );
        // Moving feet (standing leg curl) must be 0.
        const movingFeet = [180, 140, 90, 140, 180].map(squatPose);
        movingFeet[2][27].y -= 0.12;
        assert.equal(
            runSeq(createExerciseDetector("squats", { mode }), movingFeet),
            0
        );

        // 4. Biceps curls
        assert.equal(
            runSeq(
                createExerciseDetector("biceps-curls", { mode }),
                [170, 50, 170].map(a => armExercisePose("biceps-curls", a))
            ),
            1
        );
        assert.equal(
            runSeq(
                createExerciseDetector("biceps-curls", { mode }),
                [170, 60, 170].map(a => armExercisePose("biceps-curls", a))
            ),
            mode === "forgiving" ? 1 : 0
        );
        // Flared upper arm > 30 deg (with hips visible and with hips hidden) -> 0.
        const flaredCurl = [170, 50, 170].map(a => {
            const p = armExercisePose("biceps-curls", a);
            p[13].x += 0.15;
            p[14].x -= 0.15;
            return p;
        });
        assert.equal(
            runSeq(
                createExerciseDetector("biceps-curls", { mode }),
                flaredCurl
            ),
            0
        );
        const flaredCurlNoHips = flaredCurl.map(p => {
            const copy = p.map(pt => ({ ...pt }));
            copy[23].visibility = 0.1;
            copy[24].visibility = 0.1;
            return copy;
        });
        assert.equal(
            runSeq(
                createExerciseDetector("biceps-curls", { mode }),
                flaredCurlNoHips
            ),
            0
        );

        // 5. Shoulder press
        assert.equal(
            runSeq(
                createExerciseDetector("shoulder-press", { mode }),
                [90, 165, 90].map(a => armExercisePose("shoulder-press", a))
            ),
            1
        );
        assert.equal(
            runSeq(
                createExerciseDetector("shoulder-press", { mode }),
                [90, 155, 90].map(a => armExercisePose("shoulder-press", a))
            ),
            mode === "forgiving" ? 1 : 0
        );
        assert.equal(
            runSeq(
                createExerciseDetector("shoulder-press", { mode }),
                [90, 130, 90].map(a => armExercisePose("shoulder-press", a))
            ),
            0
        );
        // Wrists below head (T-pose / horizontal arm extension) -> 0.
        const tPose = [90, 170, 90].map(a =>
            armExercisePose("lateral-raises", a)
        );
        assert.equal(
            runSeq(createExerciseDetector("shoulder-press", { mode }), tPose),
            0
        );

        // 6. Lateral raises
        assert.equal(
            runSeq(
                createExerciseDetector("lateral-raises", { mode }),
                [10, 90, 10].map(a => armExercisePose("lateral-raises", a))
            ),
            1
        );
        assert.equal(
            runSeq(
                createExerciseDetector("lateral-raises", { mode }),
                [10, 80, 10].map(a => armExercisePose("lateral-raises", a))
            ),
            mode === "forgiving" ? 1 : 0
        );
        // Bent elbows (< 140) -> 0; raised > 115 -> 0.
        const bentElbowRaise = [10, 90, 10].map(a => {
            const p = armExercisePose("lateral-raises", a);
            p[15].y = p[13].y - 0.18;
            p[16].y = p[14].y - 0.18;
            return p;
        });
        assert.equal(
            runSeq(
                createExerciseDetector("lateral-raises", { mode }),
                bentElbowRaise
            ),
            0
        );
        assert.equal(
            runSeq(
                createExerciseDetector("lateral-raises", { mode }),
                [10, 125, 10].map(a => armExercisePose("lateral-raises", a))
            ),
            0
        );

        // 7. Triceps extension (one arm, overhead)
        assert.equal(
            runSeq(
                createExerciseDetector("triceps-extension", { mode }),
                [60, 165, 60].map(a =>
                    hideArmSide(
                        armExercisePose("triceps-extension", a),
                        "right"
                    )
                )
            ),
            1
        );
        assert.equal(
            runSeq(
                createExerciseDetector("triceps-extension", { mode }),
                [60, 155, 60].map(a =>
                    hideArmSide(
                        armExercisePose("triceps-extension", a),
                        "right"
                    )
                )
            ),
            mode === "forgiving" ? 1 : 0
        );
        // Wrong movement: elbow below shoulder or upper arm > 30 deg from vertical.
        assert.equal(
            runSeq(
                createExerciseDetector("triceps-extension", { mode }),
                [60, 165, 60].map(a => armExercisePose("biceps-curls", a))
            ),
            0
        );

        // 8. Jumping jacks
        assert.equal(
            runSeq(createExerciseDetector("jumping-jacks", { mode }), [
                jumpingJackPose(false),
                jumpingJackPose(true, 1.8),
                jumpingJackPose(false)
            ]),
            mode === "forgiving" ? 1 : 0
        );
        assert.equal(
            runSeq(createExerciseDetector("jumping-jacks", { mode }), [
                jumpingJackPose(false),
                jumpingJackPose(true, 2.2),
                jumpingJackPose(false)
            ]),
            1
        );

        // 9. Skipping rope
        assert.equal(
            runSeq(createExerciseDetector("skipping-rope", { mode }), [
                skippingRopePose(false),
                skippingRopePose(true, 0.011), // ~1.78% of body height (0.616): passes 1.5% forgiving, fails 2.0% strict
                skippingRopePose(false)
            ]),
            mode === "forgiving" ? 1 : 0
        );
        assert.equal(
            runSeq(createExerciseDetector("skipping-rope", { mode }), [
                skippingRopePose(false),
                skippingRopePose(true, 0.03), // ~4.87% of body height
                skippingRopePose(false)
            ]),
            1
        );

        // 10. Plank
        const plankDetector = createExerciseDetector("plank", { mode });
        assert.equal(plankDetector.update(plankPose(), 0).isCorrect, true);
        assert.equal(plankDetector.update(plankPose(), 150).isCorrect, true);
        assert.equal(plankDetector.elapsedMs, 150);
        // 162 deg shoulder-hip-ankle: passes 160 forgiving, fails 165 strict.
        const slightSagPlank = plankPose(0.537);
        const sagDetector = createExerciseDetector("plank", { mode });
        assert.equal(
            sagDetector.update(slightSagPlank, 0).isCorrect,
            mode === "forgiving"
        );
        // High plank works too.
        assert.equal(
            createExerciseDetector("plank", { mode }).update(highPlankPose(), 0)
                .isCorrect,
            true
        );
    }
});

test("standing curls produce 0 push-ups and 0 pull-ups, and standing or lying flat produces 0s plank", () => {
    const curlSequence = [170, 120, 50, 120, 170].map(angle =>
        armExercisePose("biceps-curls", angle)
    );

    for (const mode of ["forgiving", "strict"]) {
        for (const frontView of [false, true]) {
            const pushUp = createExerciseDetector("push-ups", {
                mode,
                frontView
            });
            const pullUp = createExerciseDetector("pull-ups", {
                mode,
                frontView
            });
            let time = 0;
            for (const frame of curlSequence) {
                feed(pushUp, frame, time, 8);
                feed(pullUp, frame, time, 8);
                time += 800;
            }
            assert.equal(pushUp.count, 0);
            assert.equal(pullUp.count, 0);
        }

        // Standing pose -> 0 s plank.
        const standing = setPoints(pose(), {
            11: { x: 0.48, y: 0.2 },
            13: { x: 0.48, y: 0.35 },
            15: { x: 0.48, y: 0.5 },
            23: { x: 0.49, y: 0.52 },
            27: { x: 0.5, y: 0.9 },
            12: { x: 0.52, y: 0.2 },
            14: { x: 0.52, y: 0.35 },
            16: { x: 0.52, y: 0.5 },
            24: { x: 0.51, y: 0.52 },
            28: { x: 0.5, y: 0.9 }
        });
        const standPlank = createExerciseDetector("plank", { mode });
        standPlank.update(standing, 0);
        standPlank.update(standing, 200);
        assert.equal(standPlank.elapsedMs, 0);

        // Lying flat on the floor -> 0 s plank.
        const lyingFlat = setPoints(pose(), {
            11: { x: 0.2, y: 0.6 },
            13: { x: 0.35, y: 0.62 },
            15: { x: 0.45, y: 0.62 },
            23: { x: 0.5, y: 0.6 },
            27: { x: 0.8, y: 0.6 },
            12: { x: 0.2, y: 0.6 },
            14: { x: 0.35, y: 0.62 },
            16: { x: 0.45, y: 0.62 },
            24: { x: 0.5, y: 0.6 },
            28: { x: 0.8, y: 0.6 }
        });
        const flatPlank = createExerciseDetector("plank", { mode });
        flatPlank.update(lyingFlat, 0);
        flatPlank.update(lyingFlat, 200);
        assert.equal(flatPlank.elapsedMs, 0);
    }
});

test("detectors scale coordinates by video width and height in both 16:9 and 9:16", () => {
    const aspects = [
        { width: 1280, height: 720 },
        { width: 720, height: 1280 }
    ];

    for (const videoSize of aspects) {
        for (const mode of ["forgiving", "strict"]) {
            // Squat
            const squat = createExerciseDetector("squats", { mode });
            let time = 0;
            for (const angle of [180, 140, 90, 140, 180]) {
                feed(
                    squat,
                    toVideoAspect(
                        squatPose(angle),
                        videoSize.width,
                        videoSize.height
                    ),
                    time,
                    8,
                    videoSize
                );
                time += 800;
            }
            assert.equal(squat.count, 1);

            // Push-up
            const pushUp = createExerciseDetector("push-ups", { mode });
            time = 0;
            for (const angle of [180, 130, 88, 130, 180]) {
                feed(
                    pushUp,
                    toVideoAspect(
                        pushUpPose(angle),
                        videoSize.width,
                        videoSize.height
                    ),
                    time,
                    8,
                    videoSize
                );
                time += 800;
            }
            assert.equal(pushUp.count, 1);

            // Jumping jack
            const jack = createExerciseDetector("jumping-jacks", { mode });
            time = 0;
            for (const open of [false, true, false]) {
                feed(
                    jack,
                    toVideoAspect(
                        jumpingJackPose(open),
                        videoSize.width,
                        videoSize.height
                    ),
                    time,
                    8,
                    videoSize
                );
                time += 800;
            }
            assert.equal(jack.count, 1);

            // Skipping rope
            const skip = createExerciseDetector("skipping-rope", { mode });
            time = 0;
            for (const jumping of [false, true, false]) {
                feed(
                    skip,
                    toVideoAspect(
                        skippingRopePose(jumping),
                        videoSize.width,
                        videoSize.height
                    ),
                    time,
                    8,
                    videoSize
                );
                time += 800;
            }
            assert.equal(skip.count, 1);

            // Plank
            const plank = createExerciseDetector("plank", { mode });
            const scaledPlank = toVideoAspect(
                plankPose(),
                videoSize.width,
                videoSize.height
            );
            assert.equal(
                plank.update(scaledPlank, 0, videoSize).isCorrect,
                true
            );
            assert.equal(
                plank.update(scaledPlank, 150, videoSize).isCorrect,
                true
            );
            assert.equal(plank.elapsedMs, 150);
        }
    }

    // Verify aspect scaling catches a 40-deg plank in 9:16 that would look < 30 deg in raw normalized coords.
    const steepIn9x16 = setPoints(pose(), {
        11: { x: 0.2, y: 0.4 },
        13: { x: 0.2, y: 0.55 },
        15: { x: 0.3, y: 0.55 },
        23: { x: 0.5, y: 0.47 },
        27: { x: 0.8, y: 0.54 },
        12: { x: 0.2, y: 0.4 },
        14: { x: 0.2, y: 0.55 },
        16: { x: 0.3, y: 0.55 },
        24: { x: 0.5, y: 0.47 },
        28: { x: 0.8, y: 0.54 }
    });
    // Raw dx = 0.6, dy = 0.14 (~13 deg); in 720x1280 dx = 432, dy = 179.2 (~22.5 deg), wait make dy = 0.22 -> raw 20 deg, 9:16 = 33.1 deg!
    steepIn9x16[23].y = 0.51;
    steepIn9x16[24].y = 0.51;
    steepIn9x16[27].y = 0.62;
    steepIn9x16[28].y = 0.62;
    const plank9x16 = new PlankTimerDetector();
    assert.equal(
        plank9x16.update(steepIn9x16, 0, { width: 720, height: 1280 })
            .isCorrect,
        false
    );
});
