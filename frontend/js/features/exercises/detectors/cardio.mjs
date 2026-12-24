import {
    RepDetector,
    EXERCISE_LANDMARK_REQUIREMENTS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import { MIN_SEGMENT_LENGTH, angleAt, distance2d } from "./geometry.mjs";

export const JUMPING_JACK_THRESHOLDS = Object.freeze({
    visibility: 0.35,
    armsDownMax: 0.48,
    armsUpMin: 0.58,
    feetClosedMax: 0.85,
    feetOpenMin: 0.92,
    settleMs: 0,
    establishMs: 120,
    returnMs: 0,
    minRepIntervalMs: 320
});

export class JumpingJackDetector extends RepDetector {
    constructor(thresholds = JUMPING_JACK_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode),
            "Get set.",
            "Can't see hands/legs."
        );
    }

    update(landmarks, now = performance.now()) {
        const t = this.thresholds;
        const required = EXERCISE_LANDMARK_REQUIREMENTS["jumping-jacks"].any;
        if (!visibleRequirement(landmarks, required, t.visibility)) {
            this.loseTracking(now);
            return this.result(null);
        }
        const shoulderWidth = Math.abs(landmarks[11].x - landmarks[12].x);
        const hipWidth = Math.abs(landmarks[23].x - landmarks[24].x);
        if (shoulderWidth < 0.02 || hipWidth < 0.015) {
            this.loseTracking(now);
            return this.result(null);
        }

        this.resumeTracking(now);
        const armHeight =
            (landmarks[11].y -
                landmarks[15].y +
                (landmarks[12].y - landmarks[16].y)) /
            (2 * shoulderWidth);
        const legWidth = Math.abs(landmarks[27].x - landmarks[28].x) / hipWidth;

        const armsOpen = armHeight >= t.armsUpMin;
        const legsOpen = legWidth >= t.feetOpenMin;
        const jumping = armsOpen || legsOpen;
        const closed =
            armHeight <= t.armsDownMax && legWidth <= t.feetClosedMax;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (closed) {
                this.holdTransition("closed", now, t.establishMs, () => {
                    this.state = "closed";
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "closed") {
            if (jumping) {
                this.holdTransition("open", now, t.settleMs, () => {
                    this.state = "open";
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "open") {
            if (closed) {
                this.holdTransition("closed", now, t.returnMs, () => {
                    this.state = "closed";
                    this.completeRep(now);
                });
            } else {
                this.clearPending();
            }
        }
        return this.result(jumping ? "open" : closed ? "closed" : this.state);
    }
}

export const SKIPPING_ROPE_THRESHOLDS = Object.freeze({
    visibility: 0.35,
    minFootClearance: 0.04,
    landingTolerance: 0.018,
    settleMs: 0,
    establishMs: 120,
    returnMs: 0,
    minRepIntervalMs: 240
});

export class SkippingRopeDetector extends RepDetector {
    constructor(thresholds = SKIPPING_ROPE_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode),
            "Get set.",
            "Can't see legs."
        );
        this.baselineHipY = null;
    }

    resetMovement() {
        super.resetMovement();
        this.baselineHipY = null;
    }

    update(landmarks, now = performance.now()) {
        const t = this.thresholds;
        const required = EXERCISE_LANDMARK_REQUIREMENTS["skipping-rope"].any;
        if (!visibleRequirement(landmarks, required, t.visibility)) {
            this.loseTracking(now);
            return this.result(null);
        }
        const leftLeg = angleAt(landmarks[23], landmarks[25], landmarks[27]);
        const rightLeg = angleAt(landmarks[24], landmarks[26], landmarks[28]);
        const hipY = (landmarks[23].y + landmarks[24].y) / 2;
        const torsoLength =
            (distance2d(landmarks[11], landmarks[23]) +
                distance2d(landmarks[12], landmarks[24])) /
            2;

        if (
            leftLeg == null ||
            rightLeg == null ||
            Math.abs(leftLeg - rightLeg) > 90 ||
            Math.abs(landmarks[27].x - landmarks[28].x) > 0.45 ||
            torsoLength < MIN_SEGMENT_LENGTH
        ) {
            this.loseTracking(now);
            return this.result(null);
        }

        this.resumeTracking(now);
        if (this.state === "unknown") {
            this.feedback = "Get set.";
            this.baselineHipY =
                this.baselineHipY == null
                    ? hipY
                    : this.baselineHipY * 0.8 + hipY * 0.2;
            if (leftLeg > 140 && rightLeg > 140) {
                this.holdTransition("grounded", now, t.establishMs, () => {
                    this.state = "grounded";
                    this.baselineHipY = hipY;
                });
            } else {
                this.clearPending();
            }
        } else {
            const rise = (this.baselineHipY - hipY) / torsoLength;
            if (this.state === "grounded") {
                if (rise >= t.minFootClearance) {
                    this.holdTransition("airborne", now, t.settleMs, () => {
                        this.state = "airborne";
                    });
                } else {
                    this.clearPending();
                    this.baselineHipY = this.baselineHipY * 0.96 + hipY * 0.04;
                }
            } else if (this.state === "airborne") {
                if (rise <= t.landingTolerance) {
                    this.holdTransition("grounded", now, t.returnMs, () => {
                        this.state = "grounded";
                        this.baselineHipY =
                            this.baselineHipY * 0.85 + hipY * 0.15;
                        this.completeRep(now);
                    });
                } else {
                    this.clearPending();
                }
            }
        }
        return this.result(hipY);
    }
}
