import {
    MIN_UPPER_ARM_RATIO,
    RepDetector,
    EXERCISE_THRESHOLDS,
    EXERCISE_LANDMARK_REQUIREMENTS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import {
    HEAD_LANDMARKS,
    LANDMARKS,
    MIN_SEGMENT_LENGTH,
    angleAt,
    angleFromVertical,
    average,
    clonePoint,
    distance2d,
    scaleLandmarks,
    smoothedAngle,
    visible,
    withinStillLimit
} from "./geometry.mjs";

function headReferenceY(points, threshold, shoulderY) {
    const ys = [];
    for (const index of HEAD_LANDMARKS.upperHead) {
        const point = points[index];
        if (visible(point, threshold) && point.y < shoulderY) {
            ys.push(point.y);
        }
    }
    return ys.length ? Math.min(...ys) : null;
}

function pullUpHeadY(points, landmarkMode, threshold) {
    if (landmarkMode === "mouth") {
        const mouthYs = [];
        for (const index of HEAD_LANDMARKS.mouth) {
            const point = points[index];
            if (visible(point, threshold)) {
                mouthYs.push(point.y);
            }
        }
        return mouthYs.length ? average(mouthYs) : null;
    }
    const nose = points[HEAD_LANDMARKS.nose];
    return visible(nose, threshold) ? nose.y : null;
}

class SideArmRepDetector extends RepDetector {
    constructor(slug, thresholds, lostTrackingLabel, options = {}) {
        super(thresholds, "Get set.", lostTrackingLabel, options);
        this.slug = slug;
        this.startWrist = null;
        this.startUpperArm = null;
    }

    resetMovement() {
        super.resetMovement();
        this.startWrist = null;
        this.startUpperArm = null;
    }

    updateSample(sample, now) {
        if (!sample) {
            this.loseTracking(now);
            return this.result(this.filteredAngle);
        }

        if (!sample.formValid) {
            this.failFormCheck(now);
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        const t = this.thresholds;
        const filtered = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            sample.angle
        ));

        if (this.slug === "pull-ups") {
            return this.updatePullUpSample(sample, filtered, now);
        }

        const descending = t.start > t.bottom;
        const atStart = descending ? filtered >= t.start : filtered <= t.start;
        const atActive = descending
            ? filtered <= t.active
            : filtered >= t.active;
        const atBottom =
            (descending ? filtered <= t.bottom : filtered >= t.bottom) &&
            sample.repPointValid;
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
            } else {
                this.clearPending();
                if (atReturn) {
                    this.state = "returning";
                } else if (atBottom) {
                    this.state = "bottom";
                }
            }
        }

        return this.result(filtered);
    }

    updatePullUpSample(sample, filtered, now) {
        const t = this.thresholds;
        const refUpperArm = this.startUpperArm || sample.upperArm;
        const stillWrist =
            !this.startWrist ||
            withinStillLimit(
                sample.wrist,
                this.startWrist,
                refUpperArm,
                t.maxHandDriftRatio
            );

        if (this.state !== "unknown" && this.state !== "start" && !stillWrist) {
            this.failFormCheck(now);
            return this.result(filtered);
        }

        const atStart = filtered >= t.start && !sample.headAboveWrist;
        const atActive = filtered <= t.active;
        const atRepPoint = sample.headAboveWrist;
        const atReturn = filtered >= t.return;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (atStart) {
                this.holdTransition("start", now, t.establishMs, () => {
                    this.state = "start";
                    this.startWrist = clonePoint(sample.wrist);
                    this.startUpperArm = sample.upperArm;
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "start" || this.state === "active") {
            if (atStart) {
                if (!stillWrist || !this.startWrist) {
                    this.startWrist = clonePoint(sample.wrist);
                }
                this.startUpperArm = sample.upperArm;
                this.state = "start";
                this.clearPending();
            } else if (atRepPoint) {
                this.holdTransition("bottom", now, t.bottomHoldMs, () => {
                    this.state = "bottom";
                });
            } else {
                this.clearPending();
                if (atActive) {
                    this.state = "active";
                }
            }
        } else if (this.state === "bottom" || this.state === "returning") {
            if (atStart) {
                this.holdTransition("start", now, t.returnMs, () => {
                    this.state = "start";
                    this.startWrist = clonePoint(sample.wrist);
                    this.startUpperArm = sample.upperArm;
                    this.completeRep(now);
                });
            } else {
                this.clearPending();
                if (atReturn) {
                    this.state = "returning";
                } else if (atRepPoint) {
                    this.state = "bottom";
                }
            }
        }

        return this.result(filtered);
    }
}

function evaluateArmSide(points, name, side, slug, thresholds, scale) {
    const minSeg = MIN_SEGMENT_LENGTH * scale;
    const minArm = MIN_UPPER_ARM_RATIO * scale;
    const required =
        EXERCISE_LANDMARK_REQUIREMENTS[slug].side[name === "left" ? 0 : 1];
    if (!visibleRequirement(points, [required], thresholds.visibility)) {
        return null;
    }

    const shoulder = points[side.shoulder];
    const elbow = points[side.elbow];
    const wrist = points[side.wrist];
    const hip = points[side.hip];
    const upperArm = distance2d(shoulder, elbow);
    if (upperArm < minArm) return null;

    if (slug === "lateral-raises") {
        const elbowAngle = angleAt(shoulder, elbow, wrist, minSeg);
        const shoulderAngle = angleAt(hip, shoulder, elbow, minSeg);
        if (elbowAngle == null || shoulderAngle == null) return null;

        const formValid =
            elbowAngle >= thresholds.minElbowAngle &&
            shoulderAngle <= thresholds.maxShoulderAngle;
        return {
            side: name,
            angle: shoulderAngle,
            formValid,
            repPointValid: true
        };
    }

    const elbowAngle = angleAt(shoulder, elbow, wrist, minSeg);
    if (elbowAngle == null) return null;

    if (slug === "biceps-curls") {
        const upperArmAngle =
            visible(hip, thresholds.visibility) &&
            distance2d(shoulder, hip) >= minSeg
                ? angleAt(elbow, shoulder, hip, minSeg)
                : angleFromVertical(shoulder, elbow, false, minSeg);
        const formValid =
            upperArmAngle != null &&
            upperArmAngle <= thresholds.maxUpperArmAngle;
        return {
            side: name,
            angle: elbowAngle,
            formValid,
            repPointValid: true
        };
    }

    if (slug === "shoulder-press") {
        const formValid = wrist.y <= shoulder.y;
        const headY = headReferenceY(points, thresholds.visibility, shoulder.y);
        const repPointValid = headY != null && wrist.y < headY;
        return {
            side: name,
            angle: elbowAngle,
            formValid,
            repPointValid
        };
    }

    if (slug === "triceps-extension") {
        const verticalAngle = angleFromVertical(shoulder, elbow, true, minSeg);
        const formValid =
            elbow.y < shoulder.y &&
            verticalAngle != null &&
            verticalAngle <= thresholds.maxUpperArmVerticalAngle;
        return {
            side: name,
            angle: elbowAngle,
            formValid,
            repPointValid: true
        };
    }

    if (slug === "pull-ups") {
        const headY = pullUpHeadY(
            points,
            thresholds.repHeadLandmark,
            thresholds.visibility
        );
        if (headY == null) return null;

        return {
            side: name,
            angle: elbowAngle,
            wrist,
            upperArm,
            formValid: wrist.y < shoulder.y,
            headAboveWrist: headY < wrist.y,
            repPointValid: headY < wrist.y
        };
    }

    return null;
}

export function armCycleAngles(landmarks, slug, thresholds, videoSize = null) {
    const { points, scale } = scaleLandmarks(landmarks, videoSize);
    if (!points) return [];
    const values = [];
    for (const [name, side] of Object.entries(LANDMARKS)) {
        const evaluated = evaluateArmSide(
            points,
            name,
            side,
            slug,
            thresholds,
            scale
        );
        if (evaluated && evaluated.formValid) {
            values.push({ side: name, angle: evaluated.angle });
        }
    }
    return values;
}

export function shoulderRaiseAngles(
    landmarks,
    slug,
    thresholds,
    videoSize = null
) {
    return armCycleAngles(landmarks, slug, thresholds, videoSize);
}

export class ExerciseArmDetector extends RepDetector {
    constructor(slug, options = {}) {
        const baseConfig = EXERCISE_THRESHOLDS[slug];
        if (!baseConfig) {
            throw new Error(
                `No arm detector configuration exists for ${slug}.`
            );
        }
        const mode = getDetectionMode(options);
        const config = detectionThresholds(baseConfig, mode);
        const lostTrackingLabel =
            slug === "pull-ups"
                ? "Can't see hands/head."
                : slug === "lateral-raises"
                  ? "Can't see arms."
                  : "Can't see hands.";

        super(config, "Get set.", lostTrackingLabel, options);
        this.slug = slug;
        this.sideDetectors = Object.fromEntries(
            Object.keys(LANDMARKS).map(side => [
                side,
                new SideArmRepDetector(slug, config, lostTrackingLabel, options)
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
        const reset = super.loseTracking(now);
        for (const detector of Object.values(this.sideDetectors || {})) {
            detector.loseTracking(now);
        }
        return reset;
    }

    failFormCheck(now = null) {
        super.failFormCheck(now);
        for (const detector of Object.values(this.sideDetectors || {})) {
            detector.failFormCheck(now);
        }
        return false;
    }

    update(landmarks, now = performance.now(), videoSize = null) {
        const { points, scale } = this.scalePose(landmarks, videoSize);
        if (!points) {
            this.loseTracking(now);
            return this.result(this.filteredAngle);
        }

        const samples = new Map();
        for (const [name, side] of Object.entries(LANDMARKS)) {
            const evaluated = evaluateArmSide(
                points,
                name,
                side,
                this.slug,
                this.thresholds,
                scale
            );
            if (evaluated) {
                samples.set(name, evaluated);
            }
        }

        if (!samples.size) {
            this.loseTracking(now);
            return this.result(this.filteredAngle);
        }

        const validSamples = [...samples.values()].filter(
            sample => sample.formValid
        );
        if (!validSamples.length) {
            this.failFormCheck(now);
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        let repCompletedThisFrame = false;

        for (const [side, detector] of Object.entries(this.sideDetectors)) {
            const sample = samples.get(side) || null;
            const previousCount = detector.count;
            detector.updateSample(sample, now);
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

        const angle = average(validSamples.map(value => value.angle));
        this.state = current?.state || "unknown";
        this.filteredAngle = angle;
        return this.result(angle);
    }
}

export class FrontPullUpDetector extends RepDetector {
    constructor(options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(EXERCISE_THRESHOLDS["pull-ups"], mode),
            "Get set.",
            "Can't see hands/head.",
            options
        );
        this.startWrists = null;
        this.startUpperArm = null;
    }

    resetMovement() {
        super.resetMovement();
        this.startWrists = null;
        this.startUpperArm = null;
    }

    captureStartAnchors(sides, upperArm) {
        this.startWrists = {
            left: clonePoint(sides[0].wrist),
            right: clonePoint(sides[1].wrist)
        };
        this.startUpperArm = upperArm;
    }

    handsStayStill(sides, referenceUpperArm) {
        if (!this.startWrists) return true;
        const maxDrift = this.thresholds.maxHandDriftRatio;
        return (
            withinStillLimit(
                sides[0].wrist,
                this.startWrists.left,
                referenceUpperArm,
                maxDrift
            ) &&
            withinStillLimit(
                sides[1].wrist,
                this.startWrists.right,
                referenceUpperArm,
                maxDrift
            )
        );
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
        const required = EXERCISE_LANDMARK_REQUIREMENTS["pull-ups"].front;
        const headY = pullUpHeadY(points, t.repHeadLandmark, t.visibility);
        if (
            !visibleRequirement(points, required, t.visibility) ||
            headY == null
        ) {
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
            const angle = angleAt(shoulder, elbow, wrist, minSeg);
            const upperArm = distance2d(shoulder, elbow);
            if (angle == null || upperArm < minArm) return null;

            return {
                angle,
                upperArm,
                wrist,
                aboveShoulder: wrist.y < shoulder.y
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

        if (sides.some(side => !side.aboveShoulder)) {
            this.failFormCheck(now);
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        const angle = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            average(sides.map(side => side.angle))
        ));
        const currentUpperArm = average(sides.map(side => side.upperArm));
        const refUpperArm = this.startUpperArm || currentUpperArm;
        const stillHands = this.handsStayStill(sides, refUpperArm);

        if (this.state !== "unknown" && this.state !== "start" && !stillHands) {
            this.failFormCheck(now);
            return this.result(angle);
        }

        const wristLineY = average(sides.map(side => side.wrist.y));
        const headAboveWrist = headY < wristLineY;
        const atStart = angle >= t.start && !headAboveWrist;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (atStart) {
                this.holdTransition("start", now, t.establishMs, () => {
                    this.state = "start";
                    this.captureStartAnchors(sides, currentUpperArm);
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "start" || this.state === "active") {
            if (atStart) {
                if (!stillHands || !this.startWrists) {
                    this.captureStartAnchors(sides, currentUpperArm);
                } else {
                    this.startUpperArm = currentUpperArm;
                }
                this.state = "start";
                this.clearPending();
            } else if (headAboveWrist) {
                this.holdTransition("bottom", now, t.bottomHoldMs, () => {
                    this.state = "bottom";
                });
            } else {
                this.clearPending();
                if (angle <= t.active) this.state = "active";
            }
        } else if (this.state === "bottom" || this.state === "returning") {
            if (atStart) {
                this.holdTransition("start", now, t.returnMs, () => {
                    this.state = "start";
                    this.captureStartAnchors(sides, currentUpperArm);
                    this.completeRep(now);
                });
            } else {
                this.clearPending();
                if (angle >= t.return) {
                    this.state = "returning";
                } else if (headAboveWrist) {
                    this.state = "bottom";
                }
            }
        }

        return this.result(angle);
    }
}
