const SMOOTHING_ALPHA = 0.55;
const FAST_MOVEMENT_DELTA = 22;
const FAST_MOVEMENT_ALPHA = 0.85;
export const MIN_SEGMENT_LENGTH = 0.015;

export const LANDMARKS = {
    left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27 },
    right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28 }
};

export const HEAD_LANDMARKS = Object.freeze({
    nose: 0,
    upperHead: Object.freeze([0, 2, 5, 7, 8]),
    mouth: Object.freeze([9, 10])
});

export function normalizeVideoSize(videoSize) {
    const width =
        Number.isFinite(videoSize?.width) && videoSize.width > 0
            ? videoSize.width
            : 1;
    const height =
        Number.isFinite(videoSize?.height) && videoSize.height > 0
            ? videoSize.height
            : 1;
    return {
        width,
        height,
        scale: Math.min(width, height)
    };
}

export function scaleLandmarks(landmarks, videoSize = null) {
    if (!Array.isArray(landmarks)) {
        return { points: null, ...normalizeVideoSize(videoSize) };
    }
    const size = normalizeVideoSize(videoSize);
    const points = landmarks.map(landmark => {
        if (!landmark) return null;
        return {
            ...landmark,
            x: landmark.x * size.width,
            y: landmark.y * size.height,
            z: Number.isFinite(landmark.z)
                ? landmark.z * size.width
                : landmark.z
        };
    });
    return { points, ...size };
}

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

/**
 * Returns a plain 2D coordinate copy for anchoring stillness checks across frames.
 */
export function clonePoint(point) {
    return point ? { x: point.x, y: point.y } : null;
}

export function armLengths(shoulder, elbow, wrist) {
    const upperArm = distance2d(shoulder, elbow);
    return {
        upperArm,
        total: upperArm + distance2d(elbow, wrist)
    };
}

export function angleAt(a, vertex, c, minLength = MIN_SEGMENT_LENGTH) {
    const firstX = a.x - vertex.x;
    const firstY = a.y - vertex.y;
    const secondX = c.x - vertex.x;
    const secondY = c.y - vertex.y;
    const firstLength = Math.hypot(firstX, firstY);
    const secondLength = Math.hypot(secondX, secondY);
    if (firstLength < minLength || secondLength < minLength) return null;
    const cosine = Math.max(
        -1,
        Math.min(
            1,
            (firstX * secondX + firstY * secondY) / (firstLength * secondLength)
        )
    );
    return (Math.acos(cosine) * 180) / Math.PI;
}

export function angleAt3d(a, vertex, c, minLength = MIN_SEGMENT_LENGTH) {
    if (![a, vertex, c].every(point => Number.isFinite(point.z))) {
        return angleAt(a, vertex, c, minLength);
    }

    const first = [a.x - vertex.x, a.y - vertex.y, a.z - vertex.z];
    const second = [c.x - vertex.x, c.y - vertex.y, c.z - vertex.z];
    const firstLength = Math.hypot(...first);
    const secondLength = Math.hypot(...second);
    if (firstLength < minLength || secondLength < minLength) return null;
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

export function angleFromHorizontal(a, b, minLength = MIN_SEGMENT_LENGTH) {
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (Math.hypot(dx, dy) < minLength) return null;
    return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export function thighAngleAboveHorizontal(
    hip,
    knee,
    minLength = MIN_SEGMENT_LENGTH
) {
    const dx = Math.abs(knee.x - hip.x);
    const dy = knee.y - hip.y;
    if (Math.hypot(dx, dy) < minLength) return null;
    return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export function angleFromVertical(
    from,
    to,
    upward = false,
    minLength = MIN_SEGMENT_LENGTH
) {
    const dx = Math.abs(to.x - from.x);
    const dy = upward ? from.y - to.y : to.y - from.y;
    if (Math.hypot(dx, dy) < minLength) return null;
    return (Math.atan2(dx, dy) * 180) / Math.PI;
}

export function estimateUpperArmLength(
    landmarks,
    visibility,
    minLength = MIN_SEGMENT_LENGTH,
    allowLegFallback = false
) {
    const armLengthsFound = [];
    for (const side of Object.values(LANDMARKS)) {
        const shoulder = landmarks?.[side.shoulder];
        const elbow = landmarks?.[side.elbow];
        if (!visible(shoulder, visibility) || !visible(elbow, visibility)) {
            continue;
        }
        const length = distance2d(shoulder, elbow);
        if (length >= minLength) {
            armLengthsFound.push(length);
        }
    }
    if (armLengthsFound.length) return average(armLengthsFound);
    if (!allowLegFallback) return null;

    const legFallback = [];
    for (const side of Object.values(LANDMARKS)) {
        const knee = landmarks?.[side.knee];
        const ankle = landmarks?.[side.ankle];
        if (visible(knee, visibility) && visible(ankle, visibility)) {
            const shin = distance2d(knee, ankle);
            if (shin >= minLength) {
                legFallback.push(shin * 0.75);
                continue;
            }
        }
        const hip = landmarks?.[side.hip];
        if (visible(hip, visibility) && visible(knee, visibility)) {
            const thigh = distance2d(hip, knee);
            if (thigh >= minLength) {
                legFallback.push(thigh * 0.75);
            }
        }
    }
    return average(legFallback);
}

export function withinStillLimit(point, anchor, upperArmLength, maxRatio) {
    if (
        !point ||
        !anchor ||
        !Number.isFinite(upperArmLength) ||
        upperArmLength <= 0
    ) {
        return false;
    }
    return distance2d(point, anchor) < maxRatio * upperArmLength;
}

export function average(values) {
    return values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : null;
}

export function smoothedAngle(previous, current) {
    if (previous == null) return current;
    const delta = Math.abs(current - previous);
    if (delta < 1.5) return current;
    const alpha =
        delta >= FAST_MOVEMENT_DELTA ? FAST_MOVEMENT_ALPHA : SMOOTHING_ALPHA;
    return previous * (1 - alpha) + current * alpha;
}
