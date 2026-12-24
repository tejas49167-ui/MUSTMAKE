import {
    EXERCISE_THRESHOLDS,
    PLANK_THRESHOLDS,
    PUSH_UP_THRESHOLDS,
    SQUAT_THRESHOLDS
} from "./detectors/base.mjs";
import { ExerciseArmDetector, FrontPullUpDetector } from "./detectors/arms.mjs";
import {
    JumpingJackDetector,
    JUMPING_JACK_THRESHOLDS,
    SKIPPING_ROPE_THRESHOLDS,
    SkippingRopeDetector
} from "./detectors/cardio.mjs";
import { PlankTimerDetector } from "./detectors/plank.mjs";
import { PushUpDetector } from "./detectors/push-ups.mjs";
import { SquatDetector } from "./detectors/squat.mjs";

export {
    DETECTION_MODE_CONFIG,
    EXERCISE_LANDMARK_REQUIREMENTS,
    EXERCISE_THRESHOLDS,
    JUMPING_JACK_THRESHOLDS,
    PLANK_THRESHOLDS,
    PUSH_UP_THRESHOLDS,
    SKIPPING_ROPE_THRESHOLDS,
    SQUAT_THRESHOLDS,
    ExerciseArmDetector,
    FrontPullUpDetector,
    JumpingJackDetector,
    PlankTimerDetector,
    PushUpDetector,
    SkippingRopeDetector,
    SquatDetector
} from "./detectors/index.mjs";

export function createExerciseDetector(slug, options = {}) {
    if (slug === "squats") return new SquatDetector(SQUAT_THRESHOLDS, options);
    if (slug === "push-ups")
        return new PushUpDetector(PUSH_UP_THRESHOLDS, options);
    if (slug === "plank")
        return new PlankTimerDetector(PLANK_THRESHOLDS, options);
    if (slug === "jumping-jacks")
        return new JumpingJackDetector(JUMPING_JACK_THRESHOLDS, options);
    if (slug === "skipping-rope")
        return new SkippingRopeDetector(SKIPPING_ROPE_THRESHOLDS, options);
    if (slug === "pull-ups" && options.frontView)
        return new FrontPullUpDetector(options);
    if (EXERCISE_THRESHOLDS[slug])
        return new ExerciseArmDetector(slug, options);
    return null;
}
