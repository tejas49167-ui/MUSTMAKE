import {
    RepDetector,
    EXERCISE_LANDMARK_REQUIREMENTS,
    JUMPING_JACK_THRESHOLDS,
    SKIPPING_ROPE_THRESHOLDS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import { HEAD_LANDMARKS, angleAt, distance2d, visible } from "./geometry.mjs";

export { JUMPING_JACK_THRESHOLDS, SKIPPING_ROPE_THRESHOLDS };

export class JumpingJackDetector extends RepDetector {
    constructor(thresholds = JUMPING_JACK_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode),
            "Get set.",
            "Can't see hands/legs.",
            options
        );
    }

    update(landmarks, now = performance.now(), videoSize = null) {
        const { points, scale } = this.scalePose(landmarks, videoSize);
        if (!points) {
            this.loseTracking(now);
            return this.result(null);
        }

        const t = this.thresholds;
        const minSeg = this.segmentFloor(scale);
        const required = EXERCISE_LANDMARK_REQUIREMENTS["jumping-jacks"].any;
        if (!visibleRequirement(points, required, t.visibility)) {
            this.loseTracking(now);
            return this.result(null);
        }

        const shoulderWidth = distance2d(points[11], points[12]);
        const hipWidth = distance2d(points[23], points[24]);
        if (shoulderWidth < minSeg || hipWidth < minSeg) {
            this.loseTracking(now);
            return this.result(null);
        }

        this.resumeTracking(now);
        const nose = points[HEAD_LANDMARKS.nose];
        const ankleGap = Math.abs(points[27].x - points[28].x);
        const legRatio = ankleGap / hipWidth;

        const wristsBelowShoulders =
            points[15].y > points[11].y && points[16].y > points[12].y;
        const wristsAboveNose = points[15].y < nose.y && points[16].y < nose.y;

        const jumping = wristsAboveNose && legRatio >= t.feetOpenMin;
        const closed = wristsBelowShoulders && legRatio <= t.feetClosedMax;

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

export class SkippingRopeDetector extends RepDetector {
    constructor(thresholds = SKIPPING_ROPE_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode),
            "Get set.",
            "Can't see legs.",
            options
        );
        this.baselineHipY = null;
        this.baselineLeftAnkleY = null;
        this.baselineRightAnkleY = null;
    }

    resetMovement() {
        super.resetMovement();
        this.baselineHipY = null;
        this.baselineLeftAnkleY = null;
        this.baselineRightAnkleY = null;
    }

    estimateBodyHeight(points, minSeg) {
        const shoulderMidY = (points[11].y + points[12].y) / 2;
        const ankleMidY = (points[27].y + points[28].y) / 2;
        const nose = points[HEAD_LANDMARKS.nose];
        if (
            visible(nose, this.thresholds.visibility) &&
            nose.y < shoulderMidY
        ) {
            const noseToAnkle = ankleMidY - nose.y;
            return noseToAnkle >= minSeg ? noseToAnkle * 1.1 : null;
        }
        const shoulderToAnkle = ankleMidY - shoulderMidY;
        return shoulderToAnkle >= minSeg ? shoulderToAnkle * 1.22 : null;
    }

    update(landmarks, now = performance.now(), videoSize = null) {
        const { points, scale } = this.scalePose(landmarks, videoSize);
        if (!points) {
            this.loseTracking(now);
            return this.result(null);
        }

        const t = this.thresholds;
        const minSeg = this.segmentFloor(scale);
        const required = EXERCISE_LANDMARK_REQUIREMENTS["skipping-rope"].any;
        if (!visibleRequirement(points, required, t.visibility)) {
            this.loseTracking(now);
            return this.result(null);
        }

        const leftLeg = angleAt(points[23], points[25], points[27], minSeg);
        const rightLeg = angleAt(points[24], points[26], points[28], minSeg);
        const bodyHeight = this.estimateBodyHeight(points, minSeg);
        const hipY = (points[23].y + points[24].y) / 2;
        const leftAnkleY = points[27].y;
        const rightAnkleY = points[28].y;

        if (leftLeg == null || rightLeg == null || bodyHeight == null) {
            this.loseTracking(now);
            return this.result(null);
        }

        if (
            Math.abs(leftLeg - rightLeg) > 90 ||
            Math.abs(points[27].x - points[28].x) >
                bodyHeight * t.maxAnkleSpreadBodyRatio
        ) {
            this.failFormCheck(now);
            return this.result(null);
        }

        this.resumeTracking(now);
        if (this.state === "unknown") {
            this.feedback = "Get set.";
            this.baselineHipY =
                this.baselineHipY == null
                    ? hipY
                    : this.baselineHipY * 0.8 + hipY * 0.2;
            this.baselineLeftAnkleY =
                this.baselineLeftAnkleY == null
                    ? leftAnkleY
                    : this.baselineLeftAnkleY * 0.8 + leftAnkleY * 0.2;
            this.baselineRightAnkleY =
                this.baselineRightAnkleY == null
                    ? rightAnkleY
                    : this.baselineRightAnkleY * 0.8 + rightAnkleY * 0.2;

            if (
                leftLeg > t.minStandingKneeAngle &&
                rightLeg > t.minStandingKneeAngle
            ) {
                this.holdTransition("grounded", now, t.establishMs, () => {
                    this.state = "grounded";
                    this.baselineHipY = hipY;
                    this.baselineLeftAnkleY = leftAnkleY;
                    this.baselineRightAnkleY = rightAnkleY;
                });
            } else {
                this.clearPending();
            }
        } else {
            const hipRise = (this.baselineHipY - hipY) / bodyHeight;
            const leftAnkleRise =
                (this.baselineLeftAnkleY - leftAnkleY) / bodyHeight;
            const rightAnkleRise =
                (this.baselineRightAnkleY - rightAnkleY) / bodyHeight;

            if (this.state === "grounded") {
                const allRose =
                    hipRise >= t.minRiseRatio &&
                    leftAnkleRise >= t.minRiseRatio &&
                    rightAnkleRise >= t.minRiseRatio;

                if (allRose) {
                    this.holdTransition("airborne", now, t.settleMs, () => {
                        this.state = "airborne";
                    });
                } else {
                    this.clearPending();
                    if (
                        leftAnkleRise <= t.landingToleranceRatio &&
                        rightAnkleRise <= t.landingToleranceRatio
                    ) {
                        this.baselineHipY =
                            this.baselineHipY * 0.96 + hipY * 0.04;
                        this.baselineLeftAnkleY =
                            this.baselineLeftAnkleY * 0.96 + leftAnkleY * 0.04;
                        this.baselineRightAnkleY =
                            this.baselineRightAnkleY * 0.96 +
                            rightAnkleY * 0.04;
                    }
                }
            } else if (this.state === "airborne") {
                const allLanded =
                    hipRise <= t.landingToleranceRatio &&
                    leftAnkleRise <= t.landingToleranceRatio &&
                    rightAnkleRise <= t.landingToleranceRatio;

                if (allLanded) {
                    this.holdTransition("grounded", now, t.returnMs, () => {
                        this.state = "grounded";
                        this.baselineHipY =
                            this.baselineHipY * 0.85 + hipY * 0.15;
                        this.baselineLeftAnkleY =
                            this.baselineLeftAnkleY * 0.85 + leftAnkleY * 0.15;
                        this.baselineRightAnkleY =
                            this.baselineRightAnkleY * 0.85 +
                            rightAnkleY * 0.15;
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
