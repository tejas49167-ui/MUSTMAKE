import {
    RepDetector,
    EXERCISE_THRESHOLDS,
    EXERCISE_LANDMARK_REQUIREMENTS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import {
    LANDMARKS,
    MIN_SEGMENT_LENGTH,
    angleAt,
    armLengths,
    average,
    distance2d,
    smoothedAngle
} from "./geometry.mjs";

class AngleCycleDetector extends RepDetector {
    constructor(thresholds, lostTrackingLabel) {
        super(thresholds, "Get set.", lostTrackingLabel);
    }

    updateAngle(angle, now) {
        if (!Number.isFinite(angle)) {
            this.loseTracking(now);
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        const t = this.thresholds;
        const filtered = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            angle
        ));
        const descending = t.start > t.bottom;

        const atStart = descending ? filtered >= t.start : filtered <= t.start;
        const atActive = descending
            ? filtered <= t.active
            : filtered >= t.active;
        const atBottom = descending
            ? filtered <= t.bottom
            : filtered >= t.bottom;
        const atReturn = descending
            ? filtered >= t.return
            : filtered <= t.return;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (atStart) {
                this.holdTransition("start", now, t.establishMs, () => {
                    this.state = "start";
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "start" || this.state === "active") {
            if (atBottom) {
                this.holdTransition("bottom", now, t.bottomHoldMs, () => {
                    this.state = "bottom";
                });
            } else {
                this.clearPending();
                if (atActive) {
                    this.state = "active";
                } else if (atStart) {
                    this.state = "start";
                }
            }
        } else if (this.state === "bottom" || this.state === "returning") {
            if (atStart) {
                this.holdTransition("start", now, t.returnMs, () => {
                    this.state = "start";
                    this.completeRep(now);
                });
            } else if (atReturn) {
                this.state = "returning";
            } else if (atBottom) {
                this.state = "bottom";
            }
        }

        return this.result(filtered);
    }
}

export function armCycleAngles(landmarks, slug, thresholds) {
    const values = [];
    for (const [name, side] of Object.entries(LANDMARKS)) {
        const shoulder = landmarks?.[side.shoulder];
        const elbow = landmarks?.[side.elbow];
        const wrist = landmarks?.[side.wrist];
        const required =
            EXERCISE_LANDMARK_REQUIREMENTS[slug].side[name === "left" ? 0 : 1];
        if (!visibleRequirement(landmarks, [required], thresholds.visibility))
            continue;
        const angle = angleAt(shoulder, elbow, wrist);
        if (angle == null) continue;
        if (distance2d(shoulder, elbow) < 0.02) continue;
        values.push({ side: name, angle });
    }
    return values;
}

export function shoulderRaiseAngles(landmarks, slug, thresholds) {
    const values = [];
    for (const [name, side] of Object.entries(LANDMARKS)) {
        const shoulder = landmarks?.[side.shoulder];
        const elbow = landmarks?.[side.elbow];
        const hip = landmarks?.[side.hip];
        const required =
            EXERCISE_LANDMARK_REQUIREMENTS[slug].side[name === "left" ? 0 : 1];
        if (!visibleRequirement(landmarks, [required], thresholds.visibility))
            continue;
        const angle = angleAt(hip, shoulder, elbow);
        if (angle != null) values.push({ side: name, angle });
    }
    return values;
}

export class ExerciseArmDetector extends AngleCycleDetector {
    constructor(slug, options = {}) {
        const baseConfig = EXERCISE_THRESHOLDS[slug];
        if (!baseConfig)
            throw new Error(
                `No arm detector configuration exists for ${slug}.`
            );
        const mode = getDetectionMode(options);
        const config = detectionThresholds(baseConfig, mode, "start");
        const lostTrackingLabel =
            slug === "pull-ups"
                ? "Can't see hands/hips."
                : slug === "lateral-raises"
                  ? "Can't see arms."
                  : "Can't see hands.";

        super(config, lostTrackingLabel);
        this.slug = slug;
        this.sideDetectors = Object.fromEntries(
            Object.keys(LANDMARKS).map(side => [
                side,
                new AngleCycleDetector(config, lostTrackingLabel)
            ])
        );
    }

    reset(count = 0) {
        super.reset(count);
        for (const detector of Object.values(this.sideDetectors || {})) {
            detector.reset();
        }
    }

    loseTracking(now = null) {
        super.loseTracking(now);
        for (const detector of Object.values(this.sideDetectors || {})) {
            detector.loseTracking(now);
        }
    }

    update(landmarks, now = performance.now()) {
        const angles =
            this.thresholds.name === "lateral raise"
                ? shoulderRaiseAngles(landmarks, this.slug, this.thresholds)
                : armCycleAngles(landmarks, this.slug, this.thresholds);

        if (!angles.length) {
            this.loseTracking(now);
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        const bySide = new Map(angles.map(({ side, angle }) => [side, angle]));
        let repCompletedThisFrame = false;

        for (const [side, detector] of Object.entries(this.sideDetectors)) {
            const angle = bySide.get(side);
            if (angle == null) {
                detector.loseTracking(now);
                continue;
            }
            const previousCount = detector.count;
            detector.updateAngle(angle, now);
            if (detector.count > previousCount) {
                repCompletedThisFrame = true;
            }
        }

        if (repCompletedThisFrame) {
            this.completeRep(now);
        } else if (this.feedback !== "Nice rep.") {
            this.feedback = "Get set.";
        }

        const activeDetectors = Object.values(this.sideDetectors).filter(
            detector => detector.state !== "unknown"
        );
        const current = activeDetectors.sort(
            (first, second) =>
                ["start", "active", "bottom", "returning"].indexOf(
                    second.state
                ) -
                ["start", "active", "bottom", "returning"].indexOf(first.state)
        )[0];

        const angle = average(angles.map(value => value.angle));
        this.state = current?.state || "unknown";
        this.filteredAngle = angle;
        return this.result(angle);
    }
}

export class FrontPullUpDetector extends RepDetector {
    constructor(options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(EXERCISE_THRESHOLDS["pull-ups"], mode, "start"),
            "Get set.",
            "Can't see hands/hips."
        );
        this.baselineShoulderWristY = null;
        this.baselineArmLength = null;
    }

    resetMovement() {
        super.resetMovement();
        this.baselineShoulderWristY = null;
        this.baselineArmLength = null;
    }

    update(landmarks, now = performance.now()) {
        const t = this.thresholds;
        const required = EXERCISE_LANDMARK_REQUIREMENTS["pull-ups"].front;
        if (!visibleRequirement(landmarks, required, t.visibility)) {
            this.loseTracking(now);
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
            this.loseTracking(now);
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        const angle = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            average(sides.map(side => side.angle))
        ));
        const currentShoulderWristY = average(
            sides.map(side => side.shoulderWristY)
        );
        const currentArmLength = average(sides.map(side => side.armLength));
        const hasShoulderRise =
            this.baselineShoulderWristY != null &&
            (currentShoulderWristY - this.baselineShoulderWristY) /
                Math.max(
                    this.baselineArmLength || currentArmLength,
                    MIN_SEGMENT_LENGTH
                ) >=
                t.minShoulderRiseRatio * t.movementScale;
        const returnedToHang =
            this.baselineShoulderWristY == null ||
            (currentShoulderWristY - this.baselineShoulderWristY) /
                Math.max(
                    this.baselineArmLength || currentArmLength,
                    MIN_SEGMENT_LENGTH
                ) <=
                t.minShoulderRiseRatio * t.movementScale;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (angle >= t.start) {
                this.holdTransition("start", now, t.establishMs, () => {
                    this.state = "start";
                    this.baselineShoulderWristY = currentShoulderWristY;
                    this.baselineArmLength = currentArmLength;
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "start" || this.state === "active") {
            if (angle >= t.start) {
                this.baselineShoulderWristY =
                    this.baselineShoulderWristY == null
                        ? currentShoulderWristY
                        : Math.min(
                              this.baselineShoulderWristY,
                              currentShoulderWristY
                          );
                this.baselineArmLength = currentArmLength;
                this.state = "start";
                this.clearPending();
            } else if (angle <= t.bottom && hasShoulderRise) {
                this.holdTransition("bottom", now, t.bottomHoldMs, () => {
                    this.state = "bottom";
                });
            } else {
                this.clearPending();
                if (angle <= t.active) this.state = "active";
            }
        } else if (this.state === "bottom" || this.state === "returning") {
            if (angle >= t.start && returnedToHang) {
                this.holdTransition("start", now, t.returnMs, () => {
                    this.state = "start";
                    this.baselineShoulderWristY = currentShoulderWristY;
                    this.baselineArmLength = currentArmLength;
                    this.completeRep(now);
                });
            } else {
                this.clearPending();
                if (angle >= t.return) {
                    this.state = "returning";
                } else if (angle <= t.bottom) {
                    this.state = "bottom";
                }
            }
        }

        return this.result(angle);
    }
}
