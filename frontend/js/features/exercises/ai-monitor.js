import { createExerciseDetector } from "./exercise-detectors.mjs";
import {
    MAX_PLANK_DURATION_SECONDS,
    getMaxReviewedValue,
    getReviewedField
} from "./exercise-limits.mjs";
import { createPoseRenderer } from "./pose-rendering.js";
import {
    createSmartCameraPreview,
    getSmartCameraPromptState
} from "./smart-camera-preview.js";
import { createWorkoutReview } from "./workout-review.js";
import { createMonitorFeedback } from "./ai-monitor-feedback.js";
import {
    MAX_REPETITIONS,
    restoreMonitorSession
} from "./ai-monitor-session.js";
import {
    getFrontViewPreference,
    getSmartCameraModePreference,
    getStrictAiPreference
} from "./camera-preference.js";
import { createAudioCues } from "./monitor/audio-cues.js";
import {
    createMonitorUi,
    getCameraDirectionHint,
    getMonitorElements
} from "./monitor/monitor-ui.js";
import { createCameraPoseController } from "./monitor/camera-pose-lifecycle.js";
import { createMonitorSessionState } from "./monitor/session-state.js";

export { getCameraDirectionHint, getSmartCameraPromptState };

/**
 * Mounts and orchestrates the AI exercise monitor for the given exercise root element.
 */
export function mountAiMonitor(
    root,
    exercise,
    snapshot = null,
    pendingWorkout = null,
    onSignInRequired = null,
    onWorkoutSaved = null,
    onSessionStateChange = null
) {
    const isPlank = exercise.slug === "plank";
    const isJumpCount = exercise.slug === "skipping-rope";
    const weightField = exercise.fields?.find(field => field.name === "weight");
    const minWeight = weightField?.min ?? 0;
    const maxWeight = weightField?.max ?? 60;
    const weightStep = weightField?.step ?? 0.5;
    const maxPlankDuration =
        exercise.fields?.find(field => field.name === "duration")?.max ??
        MAX_PLANK_DURATION_SECONDS;
    const maxReviewedValue = getMaxReviewedValue(exercise);
    const maxLiveCount =
        !isPlank && Number.isFinite(getReviewedField(exercise)?.max)
            ? Math.min(MAX_REPETITIONS, getReviewedField(exercise).max)
            : MAX_REPETITIONS;

    const frontView = getFrontViewPreference();
    const directionHint = getCameraDirectionHint(exercise.slug, frontView);
    const elements = getMonitorElements(root);
    const detector = createExerciseDetector(exercise.slug, {
        mode: getStrictAiPreference() ? "strict" : "forgiving",
        frontView
    });
    const { setFeedback, setExerciseFeedback, updateClock } =
        createMonitorFeedback({
            feedback: elements.feedback,
            timeOutput: elements.timeOutput,
            detector,
            isPlank
        });
    const listeners = new AbortController();
    const audioCues = createAudioCues();
    const sessionState = createMonitorSessionState({
        isPlank,
        snapshot,
        pendingWorkout,
        detector,
        updateClock,
        onSessionStateChange
    });

    let cameraPose;
    let renderer;
    let review;

    const smartCameraPreview = createSmartCameraPreview({
        preview: elements.preview,
        previewSlot: elements.previewSlot,
        prompt: elements.smartCameraPrompt,
        placeholder: elements.placeholder,
        monitor: elements.monitor,
        smartOverlay: elements.smartOverlay,
        overlayNodes: [
            elements.heading,
            elements.monitorStats,
            elements.feedback,
            elements.monitorControls
        ],
        resizeCanvas: () => renderer.resize(),
        getLifecycle: sessionState.getLifecycle,
        hasLandmarker: () => cameraPose.hasLandmarker(),
        isDisposed: sessionState.isDisposed,
        signal: listeners.signal
    });

    renderer = createPoseRenderer({
        canvas: elements.canvas,
        video: elements.video,
        preview: elements.preview,
        previewSlot: elements.previewSlot,
        isTransitioning: smartCameraPreview.isTransitioning,
        isDisposed: sessionState.isDisposed
    });

    const ui = createMonitorUi({
        elements,
        smartCameraPreview,
        isSessionStarted: sessionState.isSessionStarted,
        setLifecycle: sessionState.setLifecycle,
        getReview: () => review
    });

    ui.applyCameraMirrorPreference();
    smartCameraPreview.setEnabled(getSmartCameraModePreference());
    onSessionStateChange?.(sessionState.isSessionStarted());
    ui.renderCount(sessionState.getRawCount());
    ui.renderTime(sessionState.getElapsedMs());
    detector.reset(
        isPlank ? sessionState.getElapsedMs() : sessionState.getRawCount()
    );

    review = createWorkoutReview({
        exercise,
        isPlank,
        isJumpCount,
        maxPlankDuration,
        maxReviewedValue,
        minWeight,
        maxWeight,
        weightStep,
        initialValue: sessionState.getRawCount(),
        elements: {
            finishButton: elements.finishButton,
            summary: elements.summary,
            correction: elements.correction,
            correctionError: elements.correctionError,
            weightInput: elements.weightInput,
            signInPrompt: elements.signInPrompt,
            signInPromptMessage: elements.signInPromptMessage,
            saveButton: elements.saveButton,
            discardButton: elements.discardButton
        },
        signal: listeners.signal,
        getLifecycle: sessionState.getLifecycle,
        getSessionValues: () => ({
            ...sessionState.getSessionValues(),
            soundEnabled: audioCues.isSoundEnabled()
        }),
        isDisposed: sessionState.isDisposed,
        isPreviewTransitioning: smartCameraPreview.isTransitioning,
        endSession: () => {
            sessionState.endActiveInterval();
            cameraPose.releaseMonitoring();
        },
        onResetSession: () => {
            sessionState.resetSession();
            ui.renderCount(0);
            ui.renderTime(0);
        },
        onSessionStateChange,
        onStatus: ui.setStatus,
        setFeedback,
        onSignInRequired,
        onWorkoutSaved
    });

    function updateCurrentPose(landmarks) {
        const now = performance.now();

        if (!landmarks?.length) {
            renderer.clear();

            if (isPlank) {
                const result = detector.update(null, now);
                sessionState.setElapsedMs(result.elapsedMs);
                setExerciseFeedback(result.feedback);
                updateClock();
            } else {
                detector.loseTracking(now);
                setExerciseFeedback(detector.feedback);
            }

            return;
        }

        renderer.draw(landmarks);

        const previousCount = sessionState.getRawCount();
        const videoSize = {
            width: elements.video.videoWidth || 1,
            height: elements.video.videoHeight || 1
        };
        const result = detector.update(landmarks, now, videoSize);

        if (isPlank) {
            sessionState.setElapsedMs(result.elapsedMs);
            updateClock();
        } else {
            const nextCount = Math.min(maxLiveCount, result.count);
            sessionState.setRawCount(nextCount);
            ui.renderCount(nextCount);
            if (nextCount > previousCount) {
                audioCues.playRepSound();
            }
        }

        setExerciseFeedback(result.feedback);
    }

    cameraPose = createCameraPoseController({
        video: elements.video,
        isPlank,
        processEveryFrame: isJumpCount,
        smartCameraPreview,
        renderer,
        setCameraStatus: ui.setCameraStatus,
        setStatus: ui.setStatus,
        setFeedback,
        updateClock,
        getLifecycle: sessionState.getLifecycle,
        isDisposed: sessionState.isDisposed,
        isPageInactive: sessionState.isPageInactive,
        clearBackgroundPause: sessionState.clearBackgroundPause,
        onStarted: () => {
            detector.reset(
                isPlank
                    ? sessionState.getElapsedMs()
                    : sessionState.getRawCount()
            );
            sessionState.markSessionStarted();
            ui.setStatus("running", "Monitoring");
            setFeedback("Get set.");
            ui.showDirectionHint(directionHint);
        },
        onResumed: () => {
            ui.showDirectionHint(directionHint);
        },
        onCameraStopped: ui.hideDirectionHint,
        onPoseFrame: updateCurrentPose,
        onTrackDisconnected: () => {
            sessionState.endActiveInterval();
            cameraPose.releaseMonitoring();

            const message = "Camera disconnected.";
            setFeedback(message);
            ui.setStatus("error", message);
        },
        onFatalError: (message, cameraStatusText) => {
            sessionState.endActiveInterval();
            cameraPose.releaseMonitoring();

            ui.setCameraStatus(cameraStatusText);
            setFeedback(message);
            ui.setStatus("error", message);
        }
    });

    function saveSnapshot() {
        return sessionState.saveSnapshot(review.getReviewedValue());
    }

    function dispose() {
        if (sessionState.isDisposed()) {
            return null;
        }

        sessionState.endActiveInterval();
        sessionState.markDisposed();

        review.dispose();
        cameraPose.releaseMonitoring();
        ui.hideDirectionHint();

        listeners.abort();
        renderer.destroy();
        smartCameraPreview.dispose();

        return saveSnapshot();
    }

    sessionState.bindVisibilityEvents({
        signal: listeners.signal,
        setStatus: ui.setStatus,
        setFeedback,
        clearOverlay: renderer.clear,
        stopProcessing: cameraPose.stopProcessing,
        releaseCamera: cameraPose.releaseCamera,
        releaseMonitoring: cameraPose.releaseMonitoring,
        resumeCamera: cameraPose.resumeCamera,
        startMonitoring: cameraPose.startMonitoring
    });

    ui.bindEvents({
        signal: listeners.signal,
        onPageHide: dispose,
        onVideoResize: renderer.updateAspectRatio,
        onSoundChange: audioCues.setSoundEnabled,
        onSyncSoundPreference: audioCues.syncSoundPreference
    });

    renderer.resize();

    sessionState.applyRestoredSession(
        restoreMonitorSession({
            exercise,
            snapshot,
            pendingWorkout,
            detector,
            review,
            elements: {
                countOutput: elements.countOutput,
                timeOutput: elements.timeOutput,
                weightInput: elements.weightInput
            },
            onStatus: ui.setStatus,
            setFeedback,
            onSessionStateChange
        })
    );

    if (!snapshot?.finished && !pendingWorkout) {
        void cameraPose.startMonitoring();
    }

    return {
        dispose,
        snapshot: saveSnapshot,
        canSwitch: sessionState.canSwitch
    };
}
