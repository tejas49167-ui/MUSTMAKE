import { MAX_PLANK_DURATION_SECONDS } from "../exercise-limits.mjs";
import {
    MIN_UPPER_ARM_RATIO,
    PLANK_THRESHOLDS,
    EXERCISE_LANDMARK_REQUIREMENTS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import {
    MIN_SEGMENT_LENGTH,
    angleAt,
    angleFromHorizontal,
    distance2d,
    normalizeVideoSize,
    scaleLandmarks,
    visible
} from "./geometry.mjs";

export class PlankTimerDetector {
    constructor(thresholds = PLANK_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        this.thresholds = detectionThresholds(thresholds, mode);
        this.defaultVideoSize = normalizeVideoSize({
            width: options.videoWidth ?? options.width,
            height: options.videoHeight ?? options.height
        });
        this.reset();
    }

    reset(elapsedMs = 0) {
        this.elapsedMs = Math.max(0, Number(elapsedMs) || 0);
        this.lastValidAt = null;
        this.isCorrect = false;
        this.feedback = "Get set.";
        this.lostTrackingLabel = "Can't see legs.";
    }

    pause() {
        this.lastValidAt = null;
        this.isCorrect = false;
    }

    hasValidSupport(shoulder, support, upperArm) {
        const t = this.thresholds;
        const heightAboveSupport = support.y - shoulder.y;
        const horizontalOffset = Math.abs(shoulder.x - support.x);
        return (
            heightAboveSupport >= t.minSupportHeightRatio * upperArm &&
            horizontalOffset <= t.maxSupportHorizontalOffsetRatio * upperArm
        );
    }

    update(landmarks, now = performance.now(), videoSize = null) {
        const t = this.thresholds;
        const { points, scale } = scaleLandmarks(
            landmarks,
            videoSize || this.defaultVideoSize
        );
        const minSeg = MIN_SEGMENT_LENGTH * scale;
        const minArm = MIN_UPPER_ARM_RATIO * scale;
        const minBodyLength = t.minBodyLength * scale;

        const sideCandidates = [
            { shoulder: 11, elbow: 13, wrist: 15, hip: 23, ankle: 27 },
            { shoulder: 12, elbow: 14, wrist: 16, hip: 24, ankle: 28 }
        ];
        let hasVisibleBody = false;
        let hasVisibleSupport = false;

        if (points) {
            for (const [sideIndex, side] of sideCandidates.entries()) {
                const shoulder = points[side.shoulder];
                const elbow = points[side.elbow];
                const wrist = points[side.wrist];
                const hip = points[side.hip];
                const ankle = points[side.ankle];

                if (
                    [shoulder, hip, ankle].every(point =>
                        visible(point, t.visibility)
                    )
                ) {
                    hasVisibleBody = true;
                }
                if (
                    [elbow, wrist].every(point => visible(point, t.visibility))
                ) {
                    hasVisibleSupport = true;
                }

                const required =
                    EXERCISE_LANDMARK_REQUIREMENTS.plank.side[sideIndex];
                if (!visibleRequirement(points, [required], t.visibility)) {
                    continue;
                }

                const bodyLength = distance2d(shoulder, ankle);
                const upperArm = distance2d(shoulder, elbow);
                if (
                    bodyLength < minBodyLength ||
                    upperArm < minArm ||
                    upperArm < bodyLength * 0.08
                ) {
                    continue;
                }

                const bodyLineAngle = angleFromHorizontal(
                    shoulder,
                    ankle,
                    minSeg
                );
                if (
                    bodyLineAngle == null ||
                    bodyLineAngle > t.maxBodyLineAngle
                ) {
                    continue;
                }

                const supported =
                    this.hasValidSupport(shoulder, elbow, upperArm) ||
                    this.hasValidSupport(shoulder, wrist, upperArm);
                if (!supported) {
                    continue;
                }

                const hipAngle = angleAt(shoulder, hip, ankle, minSeg);
                if (hipAngle == null || hipAngle < t.minHipAngle) {
                    continue;
                }

                if (this.lastValidAt != null) {
                    const delta = now - this.lastValidAt;
                    if (delta > 0) {
                        this.elapsedMs = Math.min(
                            MAX_PLANK_DURATION_SECONDS * 1000,
                            this.elapsedMs + Math.min(delta, t.maxFrameGapMs)
                        );
                    }
                }
                this.lastValidAt = now;
                this.isCorrect = true;
                this.feedback = "Nice rep.";
                return this.result(true);
            }
        }

        this.pause();
        this.feedback = !hasVisibleBody
            ? this.lostTrackingLabel
            : !hasVisibleSupport
              ? "Can't see hands."
              : "Get set.";
        return this.result(false);
    }

    result(correct) {
        return {
            count: Math.floor(this.elapsedMs / 1000),
            elapsedMs: this.elapsedMs,
            state: correct ? "holding" : "paused",
            isCorrect: correct,
            feedback: this.feedback
        };
    }
}
