import {
    RepDetector,
    EXERCISE_LANDMARK_REQUIREMENTS,
    SQUAT_THRESHOLDS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import {
    LANDMARKS,
    angleAt,
    average,
    clonePoint,
    estimateUpperArmLength,
    smoothedAngle,
    thighAngleAboveHorizontal,
    withinStillLimit
} from "./geometry.mjs";

export class SquatDetector extends RepDetector {
    constructor(thresholds = SQUAT_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode),
            "Get set.",
            "Can't see legs.",
            options
        );
        this.startAnkles = null;
        this.startUpperArm = null;
    }

    resetMovement() {
        super.resetMovement();
        this.startAnkles = null;
        this.startUpperArm = null;
    }

    captureStartAnchors(sides, upperArm) {
        this.startAnkles = {};
        for (const side of sides) {
            this.startAnkles[side.name] = clonePoint(side.ankle);
        }
        this.startUpperArm = upperArm;
    }

    feetStayStill(sides, referenceUpperArm) {
        if (!this.startAnkles) return true;
        const maxDrift = this.thresholds.maxFootDriftRatio;
        for (const side of sides) {
            const anchor = this.startAnkles[side.name];
            if (!anchor) continue;
            if (
                !withinStillLimit(
                    side.ankle,
                    anchor,
                    referenceUpperArm,
                    maxDrift
                )
            ) {
                return false;
            }
        }
        return true;
    }

    update(landmarks, now = performance.now(), videoSize = null) {
        const { points, scale } = this.scalePose(landmarks, videoSize);
        if (!points) {
            if (this.loseTracking(now)) {
                this.resetMovement();
                this.feedback = this.lostTrackingLabel;
            }
            return this.result(this.filteredAngle);
        }

        const t = this.thresholds;
        const minSeg = this.segmentFloor(scale);
        const minArm = this.upperArmFloor(scale);
        const sides = [];

        for (const [name, side] of Object.entries(LANDMARKS)) {
            const hip = points[side.hip];
            const knee = points[side.knee];
            const ankle = points[side.ankle];
            const required =
                EXERCISE_LANDMARK_REQUIREMENTS.squats.side[
                    name === "left" ? 0 : 1
                ];
            if (!visibleRequirement(points, [required], t.visibility)) continue;

            const kneeAngle = angleAt(hip, knee, ankle, minSeg);
            const thighAngle = thighAngleAboveHorizontal(hip, knee, minSeg);
            if (kneeAngle == null || thighAngle == null) continue;

            sides.push({ name, kneeAngle, thighAngle, ankle });
        }

        if (!sides.length) {
            if (this.loseTracking(now)) {
                this.resetMovement();
                this.feedback = this.lostTrackingLabel;
            }
            return this.result(this.filteredAngle);
        }

        const upperArm = estimateUpperArmLength(
            points,
            t.visibility,
            minArm,
            true
        );
        if (upperArm == null) {
            if (this.loseTracking(now)) {
                this.resetMovement();
                this.feedback = this.lostTrackingLabel;
            }
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        const angle = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            average(sides.map(side => side.kneeAngle))
        ));
        const thighAngle = average(sides.map(side => side.thighAngle));
        const refUpperArm = this.startUpperArm || upperArm;
        const feetStill = this.feetStayStill(sides, refUpperArm);

        if (
            this.state !== "unknown" &&
            this.state !== "standing" &&
            !feetStill
        ) {
            this.failFormCheck(now);
            return this.result(angle);
        }

        const atRepDepth =
            angle <= t.bottom &&
            (t.maxThighAngleFromHorizontal == null ||
                thighAngle <= t.maxThighAngleFromHorizontal);

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (angle >= t.standing) {
                this.holdTransition("standing", now, t.establishMs, () => {
                    this.state = "standing";
                    this.captureStartAnchors(sides, upperArm);
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "standing" || this.state === "descending") {
            if (angle >= t.standing) {
                if (!feetStill || !this.startAnkles) {
                    this.captureStartAnchors(sides, upperArm);
                } else {
                    this.startUpperArm = upperArm;
                }
                this.state = "standing";
                this.clearPending();
            } else if (atRepDepth) {
                this.holdTransition("bottom", now, t.bottomHoldMs, () => {
                    this.state = "bottom";
                });
            } else {
                this.clearPending();
                if (angle <= t.descending) {
                    this.state = "descending";
                }
            }
        } else if (this.state === "bottom") {
            if (angle >= t.ascending && angle < t.standing) {
                this.state = "ascending";
            } else {
                this.clearPending();
            }
        } else if (this.state === "ascending") {
            if (angle >= t.standing) {
                this.holdTransition("standing", now, t.returnMs, () => {
                    this.state = "standing";
                    this.captureStartAnchors(sides, upperArm);
                    this.completeRep(now);
                });
            } else {
                this.clearPending();
                if (atRepDepth) {
                    this.state = "bottom";
                }
            }
        }

        return this.result(angle);
    }
}
