import { visible } from "./geometry.mjs";

const VISIBILITY_THRESHOLD = 0.35;
const DEFAULT_LOST_GRACE_MS = 450;
const DEFAULT_MIN_REP_INTERVAL_MS = 550;
const DEFAULT_DETECTION_MODE = "forgiving";

export const DETECTION_MODE_CONFIG = Object.freeze({
    strict: Object.freeze({
        visibilityFloor: 0.45,
        rangeFraction: 0.1,
        phaseHoldMs: 100,
        trackingGraceMs: 220,
        movementScale: 1.1
    }),
    forgiving: Object.freeze({
        visibilityFloor: 0,
        rangeFraction: 0.1,
        phaseHoldMs: 0,
        trackingGraceMs: 500,
        movementScale: 0.9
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
            Object.freeze([11, 13, 23]),
            Object.freeze([12, 14, 24])
        ])
    }),
    "jumping-jacks": Object.freeze({
        any: Object.freeze([Object.freeze([11, 12, 15, 16, 23, 24, 27, 28])])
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

export function detectionThresholds(thresholds, mode, startKey = null) {
    const config =
        DETECTION_MODE_CONFIG[mode] || DETECTION_MODE_CONFIG.forgiving;
    const result = {
        ...thresholds,
        mode: DETECTION_MODE_CONFIG[mode] ? mode : DEFAULT_DETECTION_MODE,
        visibility: Math.max(thresholds.visibility, config.visibilityFloor),
        bottomHoldMs: config.phaseHoldMs,
        maxLostFramesGraceMs: config.trackingGraceMs,
        maxFrameGapMs: Math.min(
            thresholds.maxFrameGapMs ?? config.trackingGraceMs,
            config.trackingGraceMs
        ),
        movementScale: config.movementScale
    };

    if (Number.isFinite(thresholds.minRepIntervalMs)) {
        result.minRepIntervalMs = Math.round(
            thresholds.minRepIntervalMs * config.movementScale
        );
    }

    const direction = result.mode === "strict" ? 1 : -1;

    adjustThresholdPair(
        result,
        thresholds,
        "armsUpMin",
        "armsDownMax",
        config,
        direction
    );
    adjustThresholdPair(
        result,
        thresholds,
        "feetOpenMin",
        "feetClosedMax",
        config,
        direction
    );
    adjustPlankThresholds(result, thresholds, config, direction);
    adjustStartAndBottom(result, thresholds, startKey, config, direction);

    return result;
}

function adjustThresholdPair(
    result,
    thresholds,
    upperKey,
    lowerKey,
    config,
    direction
) {
    if (
        !Number.isFinite(thresholds[upperKey]) ||
        !Number.isFinite(thresholds[lowerKey])
    ) {
        return;
    }

    const adjustment =
        Math.abs(thresholds[upperKey] - thresholds[lowerKey]) *
        config.rangeFraction *
        direction;
    result[upperKey] += adjustment;
    result[lowerKey] -= adjustment;
}

function adjustPlankThresholds(result, thresholds, config, direction) {
    if (Number.isFinite(thresholds.minFootClearance)) {
        result.minFootClearance *= config.movementScale;
        result.landingTolerance /= config.movementScale;
    }

    if (!Number.isFinite(thresholds.maxBodyLineAngle)) return;

    const modeDirection = result.mode === "strict" ? -1 : 1;
    result.maxBodyLineAngle *= 1 + config.rangeFraction * modeDirection;
    result.minFrontalBodyLineAngle +=
        (90 - thresholds.minFrontalBodyLineAngle) *
        config.rangeFraction *
        direction;
    result.maxHipDeviation *= config.movementScale;
    result.minSupportArmAngle *= config.movementScale;
}

function adjustStartAndBottom(result, thresholds, startKey, config, direction) {
    if (
        !startKey ||
        !Number.isFinite(thresholds[startKey]) ||
        !Number.isFinite(thresholds.bottom)
    ) {
        return;
    }

    const startDirection = Math.sign(thresholds[startKey] - thresholds.bottom);
    const adjustment =
        Math.abs(thresholds[startKey] - thresholds.bottom) *
        config.rangeFraction *
        direction;
    result[startKey] = thresholds[startKey] + startDirection * adjustment;
    result.bottom = thresholds.bottom - startDirection * adjustment;
}

export function visibleRequirement(landmarks, indexes, threshold) {
    return indexes.some(group =>
        group.every(index => visible(landmarks?.[index], threshold))
    );
}

export function getDetectionMode(options) {
    return options.strict === false
        ? "forgiving"
        : options.mode || DEFAULT_DETECTION_MODE;
}

export const SQUAT_THRESHOLDS = Object.freeze({
    visibility: VISIBILITY_THRESHOLD,
    standing: 150,
    descending: 140,
    bottom: 115,
    ascending: 125,
    settleMs: 0,
    establishMs: 150,
    returnMs: 0,
    minRepIntervalMs: 600
});

export const PUSH_UP_THRESHOLDS = Object.freeze({
    visibility: 0.3,
    starting: 140,
    lowering: 128,
    bottom: 115,
    returning: 125,
    minShoulderDropRatio: 0.05,
    settleMs: 0,
    establishMs: 120,
    returnMs: 0,
    maxLostFramesGraceMs: 500,
    maxSideAngleDifference: 35,
    minRepIntervalMs: 550
});

export const PLANK_THRESHOLDS = Object.freeze({
    visibility: 0.35,
    maxBodyLineAngle: 60,
    minFrontalBodyLineAngle: 75,
    maxHipDeviation: 0.24,
    minBodyLength: 0.18,
    minSupportArmAngle: 45,
    maxFrameGapMs: 500
});

export const EXERCISE_THRESHOLDS = Object.freeze({
    "pull-ups": {
        visibility: 0.35,
        start: 140,
        active: 130,
        bottom: 108,
        return: 128,
        settleMs: 0,
        establishMs: 120,
        returnMs: 0,
        minRepIntervalMs: 600,
        maxSideAngleDifference: 35,
        minShoulderRiseRatio: 0.05,
        name: "pull-up"
    },
    "biceps-curls": {
        visibility: 0.3,
        start: 132,
        active: 122,
        bottom: 108,
        return: 120,
        settleMs: 0,
        establishMs: 100,
        returnMs: 0,
        minRepIntervalMs: 500,
        name: "biceps curl"
    },
    "triceps-extension": {
        visibility: 0.3,
        start: 85,
        active: 98,
        bottom: 130,
        return: 112,
        settleMs: 0,
        establishMs: 100,
        returnMs: 0,
        minRepIntervalMs: 500,
        name: "triceps extension"
    },
    "shoulder-press": {
        visibility: 0.3,
        start: 110,
        active: 118,
        bottom: 136,
        return: 120,
        settleMs: 0,
        establishMs: 100,
        returnMs: 0,
        minRepIntervalMs: 550,
        name: "shoulder press"
    },
    "lateral-raises": {
        visibility: 0.35,
        start: 38,
        active: 48,
        bottom: 72,
        return: 52,
        settleMs: 0,
        establishMs: 120,
        returnMs: 0,
        minRepIntervalMs: 550,
        name: "lateral raise"
    }
});

export class RepDetector {
    constructor(
        thresholds,
        initialLabel = "Get set.",
        lostTrackingLabel = "Can't see u."
    ) {
        this.thresholds = thresholds;
        this.initialLabel = initialLabel;
        this.lostTrackingLabel = lostTrackingLabel;
        this.reset();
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
