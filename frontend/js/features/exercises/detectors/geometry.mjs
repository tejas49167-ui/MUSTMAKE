const SMOOTHING_ALPHA = 0.55;
const FAST_MOVEMENT_DELTA = 22;
const FAST_MOVEMENT_ALPHA = 0.85;
export const MIN_SEGMENT_LENGTH = 0.015;

export const LANDMARKS = {
    left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27 },
    right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28 }
};

export function visible(landmark, threshold) {
    return (
        Boolean(landmark) &&
        Number.isFinite(landmark.x) &&
        Number.isFinite(landmark.y) &&
        Number.isFinite(landmark.visibility) &&
        landmark.visibility >= threshold
    );
}

export function distance2d(first, second) {
    return Math.hypot(first.x - second.x, first.y - second.y);
}

export function armLengths(shoulder, elbow, wrist) {
    const upperArm = distance2d(shoulder, elbow);
    return {
        upperArm,
        total: upperArm + distance2d(elbow, wrist)
    };
}

export function angleAt(a, vertex, c) {
    const firstX = a.x - vertex.x;
    const firstY = a.y - vertex.y;
    const secondX = c.x - vertex.x;
    const secondY = c.y - vertex.y;
    const firstLength = Math.hypot(firstX, firstY);
    const secondLength = Math.hypot(secondX, secondY);
    if (firstLength < MIN_SEGMENT_LENGTH || secondLength < MIN_SEGMENT_LENGTH)
        return null;
    const cosine = Math.max(
        -1,
        Math.min(
            1,
            (firstX * secondX + firstY * secondY) / (firstLength * secondLength)
        )
    );
    return (Math.acos(cosine) * 180) / Math.PI;
}

export function angleAt3d(a, vertex, c) {
    if (![a, vertex, c].every(point => Number.isFinite(point.z))) {
        return angleAt(a, vertex, c);
    }

    const first = [a.x - vertex.x, a.y - vertex.y, a.z - vertex.z];
    const second = [c.x - vertex.x, c.y - vertex.y, c.z - vertex.z];
    const firstLength = Math.hypot(...first);
    const secondLength = Math.hypot(...second);
    if (firstLength < MIN_SEGMENT_LENGTH || secondLength < MIN_SEGMENT_LENGTH)
        return null;
    const cosine = Math.max(
        -1,
        Math.min(
            1,
            first.reduce(
                (sum, value, index) => sum + value * second[index],
                0
            ) /
                (firstLength * secondLength)
        )
    );
    return (Math.acos(cosine) * 180) / Math.PI;
}

export function average(values) {
    return values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : null;
}

export function smoothedAngle(previous, current) {
    if (previous == null) return current;
    const alpha =
        Math.abs(current - previous) >= FAST_MOVEMENT_DELTA
            ? FAST_MOVEMENT_ALPHA
            : SMOOTHING_ALPHA;
    return previous * (1 - alpha) + current * alpha;
}
