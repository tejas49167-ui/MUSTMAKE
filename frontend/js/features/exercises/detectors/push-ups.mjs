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
    MIN_SEGMENT_LENGTH,
    angleAt,
    angleAt3d,
    armLengths,
    average,
    smoothedAngle
} from "./geometry.mjs";

export class PushUpDetector extends RepDetector {
    constructor(thresholds = PUSH_UP_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode, "starting"),
            "Get set.",
            "Can't see arm."
        );
        this.frontView = Boolean(options.frontView);
        this.startShoulderWristY = null;
        this.startArmLength = null;
    }

    resetMovement() {
        super.resetMovement();
        this.startShoulderWristY = null;
        this.startArmLength = null;
        this.expectedSideCount = null;
    }

    update(landmarks, now = performance.now()) {
        if (this.frontView) return this.updateFrontView(landmarks, now);

        const t = this.thresholds;
        const validSides = [];

        for (const side of Object.values(LANDMARKS)) {
            const shoulder = landmarks?.[side.shoulder];
            const elbow = landmarks?.[side.elbow];
            const wrist = landmarks?.[side.wrist];

            const required =
                side === LANDMARKS.left
                    ? EXERCISE_LANDMARK_REQUIREMENTS["push-ups"].side[0]
                    : EXERCISE_LANDMARK_REQUIREMENTS["push-ups"].side[1];
            if (!visibleRequirement(landmarks, [required], t.visibility))
                continue;

            const armAngle = angleAt3d(shoulder, elbow, wrist);
            if (armAngle == null) continue;

            const lengths = armLengths(shoulder, elbow, wrist);
            if (lengths.upperArm < 0.02) continue;

            const armLength = lengths.total;
            const shoulderWristY =
                (wrist.y - shoulder.y) / Math.max(armLength, 0.1);

            validSides.push({
                angle: armAngle,
                shoulderWristY,
                confidence:
                    (shoulder.visibility +
                        elbow.visibility +
                        wrist.visibility) /
                    3
            });
        }

        if (!validSides.length) {
            if (this.loseTracking(now)) {
                this.startShoulderWristY = null;
                this.startArmLength = null;
                this.expectedSideCount = null;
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
        const currentShoulderWristY = averageSides
            ? validSides.reduce(
                  (sum, side) => sum + side.shoulderWristY * side.confidence,
                  0
              ) / totalConfidence
            : bestSide.shoulderWristY;

        return this.updateCycle(
            rawAngle,
            currentShoulderWristY,
            validSides.length,
            now
        );
    }

    updateCycle(
        rawAngle,
        currentShoulderWristY,
        sideCount,
        now,
        armLength = null
    ) {
        const t = this.thresholds;
        this.resumeTracking(now);
        const angle = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            rawAngle
        ));
        const hasRealChestDrop =
            this.startShoulderWristY == null ||
            (this.startShoulderWristY - currentShoulderWristY) /
                Math.max(
                    this.startArmLength || armLength || 1,
                    MIN_SEGMENT_LENGTH
                ) >=
                t.minShoulderDropRatio * t.movementScale;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (angle >= t.starting) {
                this.holdTransition("starting", now, t.establishMs, () => {
                    this.state = "starting";
                    this.startShoulderWristY = currentShoulderWristY;
                    this.startArmLength = armLength;
                    this.expectedSideCount = sideCount;
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "starting" || this.state === "lowering") {
            if (angle >= t.starting) {
                this.startShoulderWristY =
                    this.startShoulderWristY == null
                        ? currentShoulderWristY
                        : Math.max(
                              this.startShoulderWristY * 0.9 +
                                  currentShoulderWristY * 0.1,
                              currentShoulderWristY
                          );
                this.startArmLength = armLength;
                this.state = "starting";
                this.clearPending();
            } else if (angle <= t.bottom && hasRealChestDrop) {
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
                        this.startShoulderWristY = currentShoulderWristY;
                        this.startArmLength = armLength;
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

    updateFrontView(landmarks, now) {
        const t = this.thresholds;
        const required = EXERCISE_LANDMARK_REQUIREMENTS["push-ups"].front;
        if (!visibleRequirement(landmarks, required, t.visibility)) {
            if (this.loseTracking(now)) {
                this.startShoulderWristY = null;
                this.startArmLength = null;
                this.expectedSideCount = null;
            }
            return this.result(this.filteredAngle);
        }

        const sides = [LANDMARKS.left, LANDMARKS.right].map(side => {
            const shoulder = landmarks[side.shoulder];
            const elbow = landmarks[side.elbow];
            const wrist = landmarks[side.wrist];
            const angle = angleAt(shoulder, elbow, wrist);
            const lengths = armLengths(shoulder, elbow, wrist);
            if (angle == null || lengths.upperArm < 0.02) return null;

            const armLength = lengths.total;
            return {
                angle,
                shoulderWristY: wrist.y - shoulder.y,
                armLength
            };
        });

        if (
            sides.some(side => !side) ||
            Math.abs(sides[0].angle - sides[1].angle) > t.maxSideAngleDifference
        ) {
            if (this.loseTracking(now)) {
                this.startShoulderWristY = null;
                this.expectedSideCount = null;
            }
            return this.result(this.filteredAngle);
        }

        const rawAngle = average(sides.map(side => side.angle));
        const currentShoulderWristY = average(
            sides.map(side => side.shoulderWristY)
        );
        const currentArmLength = average(sides.map(side => side.armLength));
        return this.updateCycle(
            rawAngle,
            currentShoulderWristY,
            2,
            now,
            currentArmLength
        );
    }
}
