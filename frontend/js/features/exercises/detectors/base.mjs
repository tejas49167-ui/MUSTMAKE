import {
    MIN_SEGMENT_LENGTH,
    normalizeVideoSize,
    scaleLandmarks,
    visible
} from "./geometry.mjs";

const VISIBILITY_THRESHOLD = 0.35;
const DEFAULT_LOST_GRACE_MS = 450;
const DEFAULT_MIN_REP_INTERVAL_MS = 550;
const DEFAULT_DETECTION_MODE = "forgiving";

export const STILL_UPPER_ARM_RATIO = 0.25;
export const MIN_UPPER_ARM_RATIO = 0.02;

export const DETECTION_MODE_CONFIG = Object.freeze({
    strict: Object.freeze({
        visibilityFloor: 0.45,
        phaseHoldMs: 100,
        trackingGraceMs: 220,
        repIntervalScale: 1.1
    }),
    forgiving: Object.freeze({
        visibilityFloor: 0,
        phaseHoldMs: 0,
        trackingGraceMs: 500,
        repIntervalScale: 1
    })
});

export const EXERCISE_LANDMARK_REQUIREMENTS = Object.freeze({
    squats: Object.freeze({
        side: Object.freeze([
            Object.freeze([23, 25, 27]),
            Object.freeze([24, 26, 28])
        ])
    }),
    "push-ups": Object.freeze({
        side: Object.freeze([
            Object.freeze([11, 13, 15]),
            Object.freeze([12, 14, 16])
        ]),
        front: Object.freeze([Object.freeze([11, 13, 15, 12, 14, 16])])
    }),
    "pull-ups": Object.freeze({
        side: Object.freeze([
            Object.freeze([11, 13, 15]),
            Object.freeze([12, 14, 16])
        ]),
        front: Object.freeze([Object.freeze([11, 13, 15, 12, 14, 16])])
    }),
    "biceps-curls": Object.freeze({
        side: Object.freeze([
            Object.freeze([11, 13, 15]),
            Object.freeze([12, 14, 16])
        ])
    }),
    "triceps-extension": Object.freeze({
        side: Object.freeze([
            Object.freeze([11, 13, 15]),
            Object.freeze([12, 14, 16])
        ])
    }),
    "shoulder-press": Object.freeze({
        side: Object.freeze([
            Object.freeze([11, 13, 15]),
            Object.freeze([12, 14, 16])
        ])
    }),
    "lateral-raises": Object.freeze({
        side: Object.freeze([
            Object.freeze([11, 13, 15, 23]),
            Object.freeze([12, 14, 16, 24])
        ])
    }),
    "jumping-jacks": Object.freeze({
        any: Object.freeze([Object.freeze([0, 11, 12, 15, 16, 23, 24, 27, 28])])
    }),
    "skipping-rope": Object.freeze({
        any: Object.freeze([Object.freeze([11, 12, 23, 24, 25, 26, 27, 28])])
    }),
    plank: Object.freeze({
        side: Object.freeze([
            Object.freeze([11, 13, 15, 23, 27]),
            Object.freeze([12, 14, 16, 24, 28])
        ]),
        front: Object.freeze([
            Object.freeze([11, 13, 15, 23, 27, 12, 14, 16, 24, 28])
        ])
    })
});

function isModePair(value) {
    return (
        Boolean(value) &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        ("forgiving" in value || "strict" in value)
    );
}

function resolveModeValues(thresholds, resolvedMode) {
    const resolved = {};
    for (const [key, value] of Object.entries(thresholds)) {
        if (isModePair(value)) {
            resolved[key] = value[resolvedMode];
        } else {
            resolved[key] = value;
        }
    }
    return resolved;
}

export function detectionThresholds(thresholds, mode) {
    const resolvedMode = DETECTION_MODE_CONFIG[mode]
        ? mode
        : DEFAULT_DETECTION_MODE;
    const config = DETECTION_MODE_CONFIG[resolvedMode];
    const resolved = resolveModeValues(thresholds, resolvedMode);

    const result = {
        ...resolved,
        mode: resolvedMode,
        visibility: Math.max(resolved.visibility ?? 0, config.visibilityFloor),
        bottomHoldMs: Math.max(resolved.bottomHoldMs ?? 0, config.phaseHoldMs),
        maxLostFramesGraceMs: config.trackingGraceMs,
        maxFrameGapMs: Math.min(
            resolved.maxFrameGapMs ?? config.trackingGraceMs,
            config.trackingGraceMs
        )
    };

    if (Number.isFinite(resolved.minRepIntervalMs)) {
        result.minRepIntervalMs = Math.round(
            resolved.minRepIntervalMs * config.repIntervalScale
        );
    }

    return result;
}

export function visibleRequirement(landmarks, indexes, threshold) {
    return indexes.some(group =>
        group.every(index => visible(landmarks?.[index], threshold))
    );
}

export function getDetectionMode(options = {}) {
    return options.strict === false
        ? "forgiving"
        : options.mode || DEFAULT_DETECTION_MODE;
}

export const SQUAT_THRESHOLDS = Object.freeze({
    visibility: VISIBILITY_THRESHOLD,
    standing: 160,
    descending: 140,
    bottom: 100,
    maxThighAngleFromHorizontal: Object.freeze({
        forgiving: null,
        strict: 10
    }),
    ascending: 115,
    maxFootDriftRatio: STILL_UPPER_ARM_RATIO,
    settleMs: 0,
    establishMs: 150,
    returnMs: 0,
    minRepIntervalMs: 600
});

export const PUSH_UP_THRESHOLDS = Object.freeze({
    visibility: 0.3,
    starting: 155,
    lowering: 135,
    bottom: Object.freeze({ forgiving: 100, strict: 90 }),
    returning: 125,
    maxHandDriftRatio: STILL_UPPER_ARM_RATIO,
    minShoulderDropRatio: Object.freeze({ forgiving: 0.1, strict: 0.15 }),
    maxTorsoHorizontalAngle: 55,
    minKneeLineAngle: 155,
    settleMs: 0,
    establishMs: 120,
    returnMs: 0,
    maxSideAngleDifference: 35,
    minRepIntervalMs: 550
});

export const PLANK_THRESHOLDS = Object.freeze({
    visibility: 0.35,
    maxBodyLineAngle: 30,
    minSupportHeightRatio: 0.5,
    maxSupportHorizontalOffsetRatio: Object.freeze({
        forgiving: 1.0,
        strict: 0.85
    }),
    minHipAngle: Object.freeze({ forgiving: 160, strict: 165 }),
    minBodyLength: 0.18,
    maxFrameGapMs: 500
});

export const EXERCISE_THRESHOLDS = Object.freeze({
    "pull-ups": Object.freeze({
        visibility: 0.35,
        start: 150,
        active: 130,
        return: 130,
        repHeadLandmark: Object.freeze({
            forgiving: "nose",
            strict: "mouth"
        }),
        maxHandDriftRatio: STILL_UPPER_ARM_RATIO,
        settleMs: 0,
        establishMs: 120,
        returnMs: 0,
        minRepIntervalMs: 600,
        maxSideAngleDifference: 35,
        name: "pull-up"
    }),
    "biceps-curls": Object.freeze({
        visibility: 0.3,
        start: 150,
        active: 130,
        bottom: Object.freeze({ forgiving: 65, strict: 55 }),
        return: 115,
        maxUpperArmAngle: 30,
        settleMs: 0,
        establishMs: 100,
        returnMs: 0,
        minRepIntervalMs: 500,
        name: "biceps curl"
    }),
    "triceps-extension": Object.freeze({
        visibility: 0.3,
        start: 100,
        active: 120,
        bottom: Object.freeze({ forgiving: 150, strict: 160 }),
        return: 130,
        maxUpperArmVerticalAngle: 30,
        settleMs: 0,
        establishMs: 100,
        returnMs: 0,
        minRepIntervalMs: 500,
        name: "triceps extension"
    }),
    "shoulder-press": Object.freeze({
        visibility: 0.3,
        start: 100,
        active: 120,
        bottom: Object.freeze({ forgiving: 150, strict: 160 }),
        return: 130,
        settleMs: 0,
        establishMs: 100,
        returnMs: 0,
        minRepIntervalMs: 550,
        name: "shoulder press"
    }),
    "lateral-raises": Object.freeze({
        visibility: 0.35,
        start: 35,
        active: 50,
        bottom: Object.freeze({ forgiving: 75, strict: 85 }),
        return: 55,
        minElbowAngle: 140,
        maxShoulderAngle: 115,
        settleMs: 0,
        establishMs: 120,
        returnMs: 0,
        minRepIntervalMs: 550,
        name: "lateral raise"
    })
});

export const JUMPING_JACK_THRESHOLDS = Object.freeze({
    visibility: 0.35,
    feetClosedMax: 1.2,
    feetOpenMin: Object.freeze({ forgiving: 1.6, strict: 2.0 }),
    settleMs: 0,
    establishMs: 120,
    returnMs: 0,
    minRepIntervalMs: 320
});

export const SKIPPING_ROPE_THRESHOLDS = Object.freeze({
    visibility: 0.35,
    minRiseRatio: Object.freeze({ forgiving: 0.015, strict: 0.02 }),
    landingToleranceRatio: Object.freeze({ forgiving: 0.008, strict: 0.006 }),
    maxAnkleSpreadBodyRatio: 0.5,
    minStandingKneeAngle: 140,
    settleMs: 0,
    establishMs: 120,
    returnMs: 0,
    minRepIntervalMs: 240
});

export class RepDetector {
    constructor(
        thresholds,
        initialLabel = "Get set.",
        lostTrackingLabel = "Can't see u.",
        options = {}
    ) {
        this.thresholds = thresholds;
        this.initialLabel = initialLabel;
        this.lostTrackingLabel = lostTrackingLabel;
        this.defaultVideoSize = normalizeVideoSize({
            width: options.videoWidth ?? options.width,
            height: options.videoHeight ?? options.height
        });
        this.reset();
    }

    scalePose(landmarks, videoSize = null) {
        return scaleLandmarks(landmarks, videoSize || this.defaultVideoSize);
    }

    segmentFloor(scale) {
        return MIN_SEGMENT_LENGTH * scale;
    }

    upperArmFloor(scale) {
        return MIN_UPPER_ARM_RATIO * scale;
    }

    reset(count = 0) {
        this.count = count;
        this.lastRepAt = -Infinity;
        this.resetMovement();
    }

    resetMovement() {
        this.state = "unknown";
        this.filteredAngle = null;
        this.pendingState = null;
        this.pendingSince = 0;
        this.lastSeenAt = null;
        this.feedback = this.initialLabel;
    }

    failFormCheck(now = null) {
        this.resetMovement();
        if (now != null) {
            this.lastSeenAt = now;
        }
        return false;
    }

    loseTracking(now = null) {
        const graceMs =
            this.thresholds?.maxLostFramesGraceMs ?? DEFAULT_LOST_GRACE_MS;
        if (
            now != null &&
            this.lastSeenAt != null &&
            now - this.lastSeenAt <= graceMs &&
            this.state !== "unknown"
        ) {
            return false;
        }
        this.state = "unknown";
        this.filteredAngle = null;
        this.pendingState = null;
        this.feedback = this.lostTrackingLabel;
        return true;
    }

    resumeTracking(now) {
        const graceMs =
            this.thresholds?.maxLostFramesGraceMs ?? DEFAULT_LOST_GRACE_MS;
        if (this.lastSeenAt != null && now - this.lastSeenAt > graceMs) {
            this.resetMovement();
        }
        this.lastSeenAt = now;
    }

    completeRep(now) {
        const minInterval =
            this.thresholds?.minRepIntervalMs ?? DEFAULT_MIN_REP_INTERVAL_MS;
        if (now - this.lastRepAt < minInterval) {
            return false;
        }
        this.count += 1;
        this.lastRepAt = now;
        this.feedback = "Nice rep.";
        return true;
    }

    holdTransition(nextState, now, duration, onTransition) {
        if (duration <= 0) {
            this.pendingState = null;
            onTransition();
            return true;
        }
        if (this.pendingState !== nextState) {
            this.pendingState = nextState;
            this.pendingSince = now;
            return false;
        }
        if (now - this.pendingSince < duration) return false;
        this.pendingState = null;
        onTransition();
        return true;
    }

    clearPending() {
        this.pendingState = null;
    }

    result(angle) {
        return {
            count: this.count,
            state: this.state,
            angle,
            feedback: this.feedback
        };
    }
}
