import { MAX_REPETITIONS } from "../ai-monitor-session.js";

/**
 * Manages monitor lifecycle state, session counters, snapshots, and background-pause transitions.
 */
export function createMonitorSessionState({
    isPlank,
    snapshot,
    pendingWorkout,
    detector,
    updateClock,
    onSessionStateChange
}) {
    let lifecycle = "idle";
    let windowFocused = typeof document.hasFocus !== "function" || document.hasFocus();
    let pausedInBackground = false;
    let disposed = false;

    let elapsedMs = Math.max(
        0,
        Number(snapshot?.elapsedMs) || 0
    );

    let rawCount = Math.max(
        0,
        Math.min(
            MAX_REPETITIONS,
            Number(snapshot?.rawCount) || 0
        )
    );

    let sessionStarted = Boolean(
        snapshot?.sessionStarted || snapshot?.finished
    );

    function isPageInactive() {
        return document.hidden || !windowFocused;
    }

    function endActiveInterval() {
        if (isPlank) {
            detector.pause();
            elapsedMs = detector.elapsedMs;
            updateClock();
        }
    }

    function markSessionStarted() {
        sessionStarted = true;
        onSessionStateChange?.(true);
    }

    function resetSession() {
        rawCount = 0;
        elapsedMs = 0;
        sessionStarted = false;
        onSessionStateChange?.(false);
        detector.reset();
    }

    function applyRestoredSession(restored) {
        rawCount = restored.rawCount;
        elapsedMs = restored.elapsedMs;
        sessionStarted = restored.sessionStarted;
    }

    function saveSnapshot(reviewedCount) {
        return {
            rawCount,
            elapsedMs: isPlank ? detector.elapsedMs : 0,
            finished: [
                "finished",
                "saving",
                "saved"
            ].includes(lifecycle),
            saved: lifecycle === "saved",
            sessionStarted,
            reviewedCount
        };
    }

    function bindVisibilityEvents({
        signal,
        setStatus,
        setFeedback,
        clearOverlay,
        stopProcessing,
        releaseCamera,
        releaseMonitoring,
        resumeCamera,
        startMonitoring
    }) {
        function pauseForBackground() {
            const alreadyPaused = pausedInBackground;
            pausedInBackground = true;

            if (lifecycle === "initializing") {
                releaseMonitoring();
                setStatus("idle", "Ready");
                setFeedback("Paused in background.");
                return;
            }

            if (lifecycle !== "running" || alreadyPaused) return;

            stopProcessing();
            clearOverlay();
            releaseCamera();

            if (isPlank) {
                detector.pause();
                elapsedMs = detector.elapsedMs;
                updateClock();
            } else {
                detector.loseTracking();
            }

            setFeedback("Paused in background.");
        }

        function resumeWhenActive() {
            if (disposed || isPageInactive()) return;

            if (lifecycle === "running" && pausedInBackground) {
                pausedInBackground = false;
                void resumeCamera();
                return;
            }

            if (lifecycle === "idle" && !snapshot?.finished && !pendingWorkout) {
                pausedInBackground = false;
                void startMonitoring();
            }
        }

        document.addEventListener(
            "visibilitychange",
            () => {
                if (document.hidden) {
                    pauseForBackground();
                } else {
                    resumeWhenActive();
                }
            },
            { signal }
        );

        window.addEventListener(
            "blur",
            () => {
                windowFocused = false;
                pauseForBackground();
            },
            { signal }
        );

        window.addEventListener(
            "focus",
            () => {
                windowFocused = true;
                resumeWhenActive();
            },
            { signal }
        );
    }

    return {
        getLifecycle: () => lifecycle,
        setLifecycle: state => {
            lifecycle = state;
        },
        isDisposed: () => disposed,
        markDisposed: () => {
            disposed = true;
        },
        isPageInactive,
        clearBackgroundPause: () => {
            pausedInBackground = false;
        },
        getRawCount: () => rawCount,
        setRawCount: value => {
            rawCount = value;
        },
        getElapsedMs: () => elapsedMs,
        setElapsedMs: value => {
            elapsedMs = value;
        },
        isSessionStarted: () => sessionStarted,
        getSessionValues: () => ({
            rawCount,
            elapsedMs,
            sessionStarted
        }),
        endActiveInterval,
        markSessionStarted,
        resetSession,
        applyRestoredSession,
        saveSnapshot,
        canSwitch: () => lifecycle !== "saving",
        bindVisibilityEvents
    };
}
