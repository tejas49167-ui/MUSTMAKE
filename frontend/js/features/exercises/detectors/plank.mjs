import { MAX_PLANK_DURATION_SECONDS } from "../exercise-limits.mjs";
import {
    PLANK_THRESHOLDS,
    EXERCISE_LANDMARK_REQUIREMENTS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import { visible, angleAt } from "./geometry.mjs";

export class PlankTimerDetector {
    constructor(thresholds = PLANK_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        this.thresholds = detectionThresholds(thresholds, mode);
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

    update(landmarks, now = performance.now()) {
        const t = this.thresholds;
        const sideCandidates = [
            { shoulder: 11, elbow: 13, wrist: 15, hip: 23, ankle: 27 },
            { shoulder: 12, elbow: 14, wrist: 16, hip: 24, ankle: 28 }
        ];
        let hasVisibleBody = false;
        let hasVisibleSupport = false;

        for (const [sideIndex, side] of sideCandidates.entries()) {
            const shoulder = landmarks?.[side.shoulder];
            const elbow = landmarks?.[side.elbow];
            const wrist = landmarks?.[side.wrist];
            const hip = landmarks?.[side.hip];
            const ankle = landmarks?.[side.ankle];
            if (
                [shoulder, hip, ankle].every(point =>
                    visible(point, t.visibility)
                )
            ) {
                hasVisibleBody = true;
            }
            if ([elbow, wrist].every(point => visible(point, t.visibility))) {
                hasVisibleSupport = true;
            }
            const required =
                EXERCISE_LANDMARK_REQUIREMENTS.plank.side[sideIndex];
            if (!visibleRequirement(landmarks, [required], t.visibility))
                continue;

            const deltaX = ankle.x - shoulder.x;
            const deltaY = ankle.y - shoulder.y;
            const armAngle = angleAt(shoulder, elbow, wrist);
            const bodyLength = Math.hypot(deltaX, deltaY);
            if (armAngle == null || armAngle < t.minSupportArmAngle) continue;
            if (bodyLength < t.minBodyLength) continue;

            const bodyLineAngle =
                (Math.atan2(Math.abs(deltaY), Math.abs(deltaX)) * 180) /
                Math.PI;
            const hipDeviation =
                Math.abs(
                    deltaX * (shoulder.y - hip.y) -
                        (shoulder.x - hip.x) * deltaY
                ) / bodyLength;
            const bodyIsAligned =
                bodyLineAngle <= t.maxBodyLineAngle ||
                bodyLineAngle >= t.minFrontalBodyLineAngle;
            if (
                !bodyIsAligned ||
                hipDeviation > bodyLength * t.maxHipDeviation
            ) {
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
