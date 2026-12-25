import {
    RepDetector,
    PUSH_UP_THRESHOLDS,
    EXERCISE_LANDMARK_REQUIREMENTS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import {
    LANDMARKS,
    angleAt,
    angleAt3d,
    angleFromHorizontal,
    average,
    clonePoint,
    distance2d,
    smoothedAngle,
    visible,
    withinStillLimit
} from "./geometry.mjs";

export class PushUpDetector extends RepDetector {
    constructor(thresholds = PUSH_UP_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode),
            "Get set.",
            "Can't see arm.",
            options
        );
        this.frontView = Boolean(options.frontView);
        this.startShoulderY = null;
        this.startUpperArm = null;
        this.startWrists = null;
        this.expectedSideCount = null;
    }

    resetMovement() {
        super.resetMovement();
        this.startShoulderY = null;
        this.startUpperArm = null;
        this.startWrists = null;
        this.expectedSideCount = null;
    }

    sideBodyIsValid(points, minSeg) {
        const t = this.thresholds;
        for (const side of Object.values(LANDMARKS)) {
            const shoulder = points[side.shoulder];
            const hip = points[side.hip];
            const knee = points[side.knee];
            if (
                !visible(shoulder, t.visibility) ||
                !visible(hip, t.visibility)
            ) {
                continue;
            }

            const torsoAngle = angleFromHorizontal(shoulder, hip, minSeg);
            if (torsoAngle == null || torsoAngle > t.maxTorsoHorizontalAngle) {
                return false;
            }

            if (visible(knee, t.visibility)) {
                const kneeLineAngle = angleAt(shoulder, hip, knee, minSeg);
                if (
                    kneeLineAngle == null ||
                    kneeLineAngle < t.minKneeLineAngle
                ) {
                    return false;
                }
            }
        }
        return true;
    }

    handsStayStill(currentWrists, referenceUpperArm) {
        if (!this.startWrists) return true;
        const maxDrift = this.thresholds.maxHandDriftRatio;
        for (const [sideName, wrist] of Object.entries(currentWrists)) {
            const anchor = this.startWrists[sideName];
            if (!anchor) continue;
            if (!withinStillLimit(wrist, anchor, referenceUpperArm, maxDrift)) {
                return false;
            }
        }
        return true;
    }

    captureStartAnchors(
        currentWrists,
        currentShoulderY,
        currentUpperArm,
        sideCount
    ) {
        this.startWrists = {
            ...(currentWrists.left
                ? { left: clonePoint(currentWrists.left) }
                : {}),
            ...(currentWrists.right
                ? { right: clonePoint(currentWrists.right) }
                : {})
        };
        this.startShoulderY = currentShoulderY;
        this.startUpperArm = currentUpperArm;
        this.expectedSideCount = sideCount;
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

        if (this.frontView) {
            return this.updateFrontView(points, scale, now);
        }

        const t = this.thresholds;
        const minSeg = this.segmentFloor(scale);
        const minArm = this.upperArmFloor(scale);
        const validSides = [];
        let hasVisibleArm = false;
        let hasFormFailure = false;

        for (const [name, side] of Object.entries(LANDMARKS)) {
            const shoulder = points[side.shoulder];
            const elbow = points[side.elbow];
            const wrist = points[side.wrist];

            const required =
                EXERCISE_LANDMARK_REQUIREMENTS["push-ups"].side[
                    name === "left" ? 0 : 1
                ];
            if (!visibleRequirement(points, [required], t.visibility)) continue;

            const armAngle = angleAt3d(shoulder, elbow, wrist, minSeg);
            const upperArm = distance2d(shoulder, elbow);
            if (armAngle == null || upperArm < minArm) continue;

            hasVisibleArm = true;
            if (wrist.y <= shoulder.y) {
                hasFormFailure = true;
                continue;
            }

            validSides.push({
                name,
                angle: armAngle,
                shoulderY: shoulder.y,
                upperArm,
                wrist,
                confidence:
                    (shoulder.visibility +
                        elbow.visibility +
                        wrist.visibility) /
                    3
            });
        }

        if (hasVisibleArm && !this.sideBodyIsValid(points, minSeg)) {
            this.failFormCheck(now);
            return this.result(this.filteredAngle);
        }

        if (!validSides.length) {
            if (hasVisibleArm && hasFormFailure) {
                this.failFormCheck(now);
            } else if (this.loseTracking(now)) {
                this.resetMovement();
                this.feedback = this.lostTrackingLabel;
            }
            return this.result(this.filteredAngle);
        }

        validSides.sort((a, b) => b.confidence - a.confidence);
        const bestSide = validSides[0];
        const averageSides =
            validSides.length === 2 &&
            validSides[1].confidence >= bestSide.confidence - 0.2 &&
            Math.abs(validSides[0].angle - validSides[1].angle) <=
                t.maxSideAngleDifference;
        const totalConfidence = averageSides
            ? validSides[0].confidence + validSides[1].confidence
            : 1;
        const rawAngle = averageSides
            ? validSides.reduce(
                  (sum, side) => sum + side.angle * side.confidence,
                  0
              ) / totalConfidence
            : bestSide.angle;
        const currentShoulderY = averageSides
            ? validSides.reduce(
                  (sum, side) => sum + side.shoulderY * side.confidence,
                  0
              ) / totalConfidence
            : bestSide.shoulderY;
        const currentUpperArm = averageSides
            ? average(validSides.map(side => side.upperArm))
            : bestSide.upperArm;
        const currentWrists = {};
        for (const side of validSides) {
            if (averageSides || side === bestSide) {
                currentWrists[side.name] = side.wrist;
            }
        }

        return this.updateCycle(
            rawAngle,
            currentShoulderY,
            currentUpperArm,
            currentWrists,
            validSides.length,
            now
        );
    }

    updateFrontView(points, scale, now) {
        const t = this.thresholds;
        const minSeg = this.segmentFloor(scale);
        const minArm = this.upperArmFloor(scale);
        const required = EXERCISE_LANDMARK_REQUIREMENTS["push-ups"].front;
        if (!visibleRequirement(points, required, t.visibility)) {
            if (this.loseTracking(now)) {
                this.resetMovement();
                this.feedback = this.lostTrackingLabel;
            }
            return this.result(this.filteredAngle);
        }

        const sides = [LANDMARKS.left, LANDMARKS.right].map(side => {
            const shoulder = points[side.shoulder];
            const elbow = points[side.elbow];
            const wrist = points[side.wrist];
            const angle = angleAt3d(shoulder, elbow, wrist, minSeg);
            const upperArm = distance2d(shoulder, elbow);
            if (angle == null || upperArm < minArm) return null;

            return {
                angle,
                shoulderY: shoulder.y,
                upperArm,
                wrist,
                belowShoulder: wrist.y > shoulder.y
            };
        });

        if (
            sides.some(side => !side) ||
            Math.abs(sides[0].angle - sides[1].angle) > t.maxSideAngleDifference
        ) {
            if (this.loseTracking(now)) {
                this.resetMovement();
                this.feedback = this.lostTrackingLabel;
            }
            return this.result(this.filteredAngle);
        }

        if (sides.some(side => !side.belowShoulder)) {
            this.failFormCheck(now);
            return this.result(this.filteredAngle);
        }

        const rawAngle = average(sides.map(side => side.angle));
        const currentShoulderY = average(sides.map(side => side.shoulderY));
        const currentUpperArm = average(sides.map(side => side.upperArm));
        const currentWrists = {
            left: sides[0].wrist,
            right: sides[1].wrist
        };

        return this.updateCycle(
            rawAngle,
            currentShoulderY,
            currentUpperArm,
            currentWrists,
            2,
            now
        );
    }

    updateCycle(
        rawAngle,
        currentShoulderY,
        currentUpperArm,
        currentWrists,
        sideCount,
        now
    ) {
        const t = this.thresholds;
        this.resumeTracking(now);
        const angle = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            rawAngle
        ));
        const refUpperArm = this.startUpperArm || currentUpperArm;
        const stillHands = this.handsStayStill(currentWrists, refUpperArm);

        if (
            this.state !== "unknown" &&
            this.state !== "starting" &&
            !stillHands
        ) {
            this.failFormCheck(now);
            return this.result(angle);
        }

        const shoulderDrop =
            this.startShoulderY != null
                ? currentShoulderY - this.startShoulderY
                : 0;
        const hasShoulderDrop =
            shoulderDrop >= t.minShoulderDropRatio * refUpperArm;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (angle >= t.starting) {
                this.holdTransition("starting", now, t.establishMs, () => {
                    this.state = "starting";
                    this.captureStartAnchors(
                        currentWrists,
                        currentShoulderY,
                        currentUpperArm,
                        sideCount
                    );
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "starting" || this.state === "lowering") {
            if (angle >= t.starting) {
                if (!stillHands || this.startShoulderY == null) {
                    this.captureStartAnchors(
                        currentWrists,
                        currentShoulderY,
                        currentUpperArm,
                        sideCount
                    );
                } else {
                    this.startShoulderY = Math.min(
                        this.startShoulderY,
                        currentShoulderY
                    );
                    this.startUpperArm = currentUpperArm;
                }
                this.state = "starting";
                this.clearPending();
            } else if (angle <= t.bottom && hasShoulderDrop) {
                this.holdTransition("bottom", now, t.bottomHoldMs, () => {
                    this.state = "bottom";
                });
            } else {
                this.clearPending();
                if (angle <= t.lowering) this.state = "lowering";
            }
        } else if (this.state === "bottom" || this.state === "returning") {
            if (angle >= t.starting) {
                if (
                    this.expectedSideCount != null &&
                    sideCount < this.expectedSideCount
                ) {
                    this.clearPending();
                    this.state = "returning";
                } else {
                    this.holdTransition("starting", now, t.returnMs, () => {
                        this.state = "starting";
                        this.captureStartAnchors(
                            currentWrists,
                            currentShoulderY,
                            currentUpperArm,
                            sideCount
                        );
                        this.completeRep(now);
                    });
                }
            } else {
                this.clearPending();
                if (angle >= t.returning) {
                    this.state = "returning";
                } else if (angle <= t.bottom) {
                    this.state = "bottom";
                }
            }
        }

        return this.result(angle);
    }
}
