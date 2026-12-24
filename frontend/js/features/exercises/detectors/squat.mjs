import {
    RepDetector,
    EXERCISE_LANDMARK_REQUIREMENTS,
    SQUAT_THRESHOLDS,
    detectionThresholds,
    getDetectionMode,
    visibleRequirement
} from "./base.mjs";
import { LANDMARKS, angleAt, average, smoothedAngle } from "./geometry.mjs";

export class SquatDetector extends RepDetector {
    constructor(thresholds = SQUAT_THRESHOLDS, options = {}) {
        const mode = getDetectionMode(options);
        super(
            detectionThresholds(thresholds, mode, "standing"),
            "Get set.",
            "Can't see legs."
        );
    }

    update(landmarks, now = performance.now()) {
        const angles = [];
        for (const side of Object.values(LANDMARKS)) {
            const hip = landmarks?.[side.hip];
            const knee = landmarks?.[side.knee];
            const ankle = landmarks?.[side.ankle];
            const required =
                side === LANDMARKS.left
                    ? EXERCISE_LANDMARK_REQUIREMENTS.squats.side[0]
                    : EXERCISE_LANDMARK_REQUIREMENTS.squats.side[1];
            if (
                !visibleRequirement(
                    landmarks,
                    [required],
                    this.thresholds.visibility
                )
            )
                continue;
            const angle = angleAt(hip, knee, ankle);
            if (angle != null) angles.push(angle);
        }
        if (!angles.length) {
            this.loseTracking(now);
            return this.result(this.filteredAngle);
        }

        this.resumeTracking(now);
        const angle = (this.filteredAngle = smoothedAngle(
            this.filteredAngle,
            average(angles)
        ));
        const t = this.thresholds;

        if (this.state === "unknown") {
            this.feedback = "Get set.";
            if (angle >= t.standing) {
                this.holdTransition("standing", now, t.establishMs, () => {
                    this.state = "standing";
                });
            } else {
                this.clearPending();
            }
        } else if (this.state === "standing" || this.state === "descending") {
            if (angle <= t.bottom) {
                this.holdTransition("bottom", now, t.bottomHoldMs, () => {
                    this.state = "bottom";
                });
            } else {
                this.clearPending();
                if (angle <= t.descending) {
                    this.state = "descending";
                } else if (angle >= t.standing) {
                    this.state = "standing";
                }
            }
        } else if (this.state === "bottom") {
            if (angle >= t.ascending && angle < t.standing) {
                this.state = "ascending";
            }
        } else if (this.state === "ascending") {
            if (angle >= t.standing) {
                this.holdTransition("standing", now, t.returnMs, () => {
                    this.state = "standing";
                    this.completeRep(now);
                });
            } else if (angle >= t.ascending) {
                this.state = "ascending";
            } else if (angle <= t.bottom) {
                this.state = "bottom";
            }
        }

        return this.result(angle);
    }
}
