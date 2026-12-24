export const MAX_PLANK_DURATION_SECONDS = 360;
export const DEFAULT_MAX_REVIEWED_VALUE = 150;

export function getReviewedField(exercise) {
    const fields = exercise?.fields;
    if (!Array.isArray(fields)) return null;

    if (exercise.slug === "plank") {
        return fields.find(field => field.name === "duration") || null;
    }
    if (exercise.slug === "skipping-rope") {
        return fields.find(field => field.name === "amount") || null;
    }
    return fields.find(field => field.name === "reps") || null;
}

export function getMaxReviewedValue(exercise) {
    const field = getReviewedField(exercise);
    if (Number.isFinite(field?.max)) return field.max;

    return exercise?.slug === "plank"
        ? MAX_PLANK_DURATION_SECONDS
        : DEFAULT_MAX_REVIEWED_VALUE;
}

export function isAlignedToStep(value, min, step) {
    if (!Number.isFinite(step) || step <= 0) return true;
    const steps = (value - min) / step;
    return (
        Number.isFinite(steps) && Math.abs(steps - Math.round(steps)) < 1e-12
    );
}
