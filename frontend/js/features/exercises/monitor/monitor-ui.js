import {
    CAMERA_PREFERENCE_CHANGE_EVENT,
    EXERCISE_SOUND_CHANGE_EVENT,
    SMART_CAMERA_MODE_CHANGE_EVENT,
    getCameraMirrorPreference,
    getCameraMirrorPreferenceKey,
    getExerciseSoundPreferenceKey,
    getSmartCameraModePreference,
    getSmartCameraModePreferenceKey
} from "../camera-preference.js";
import { formatTime, roundedDuration } from "../ai-monitor-feedback.js";

/**
 * Queries all DOM elements required by the AI exercise monitor.
 */
export function getMonitorElements(root) {
    const status = root.querySelector("#monitorStatus");
    const signInPrompt = root.querySelector("#monitorSignInPrompt");

    return {
        video: root.querySelector("#monitorVideo"),
        canvas: root.querySelector("#monitorCanvas"),
        preview: root.querySelector(".monitor-preview"),
        previewSlot: root.querySelector(".monitor-preview-slot"),
        smartCameraPrompt: root.querySelector("#monitorSmartScrollPrompt"),
        smartOverlay: root.querySelector(".monitor-smart-overlay"),
        monitor: root.querySelector(".exercise-monitor"),
        placeholder: root.querySelector(".monitor-preview-placeholder"),
        status,
        heading: status?.closest(".monitor-heading") || null,
        cameraStatus: root.querySelector("#monitorCameraStatus"),
        feedback: root.querySelector("#monitorFeedback"),
        countOutput: root.querySelector("#monitorRepCount"),
        timeOutput: root.querySelector("#monitorSessionTime"),
        finishButton: root.querySelector("#monitorFinish"),
        monitorControls: root.querySelector(".monitor-controls"),
        weightInput: root.querySelector("#workout-weight"),
        saveButton: root.querySelector("#monitorSave"),
        discardButton: root.querySelector("#monitorDiscard"),
        correctionError: root.querySelector("#monitorCorrectionError"),
        summary: root.querySelector("#monitorSummary"),
        correction: root.querySelector("#monitorCorrection"),
        signInPrompt,
        signInPromptMessage: signInPrompt?.querySelector("span") || null,
        monitorStats: root.querySelector(".monitor-stats")
    };
}

/**
 * Coordinates monitor DOM updates and window/video preference bindings.
 */
export function createMonitorUi({
    elements,
    smartCameraPreview,
    isSessionStarted,
    setLifecycle,
    getReview
}) {
    function applyCameraMirrorPreference() {
        elements.preview.dataset.mirrored = String(getCameraMirrorPreference());
    }

    function setCameraStatus(text) {
        elements.cameraStatus.textContent = text;
    }

    function renderCount(value) {
        if (elements.countOutput) {
            elements.countOutput.textContent = String(value);
        }
    }

    function renderTime(elapsedMs) {
        if (elements.timeOutput) {
            elements.timeOutput.textContent = formatTime(
                roundedDuration(elapsedMs)
            );
        }
    }

    function setStatus(state, message) {
        setLifecycle(state);
        elements.status.dataset.state = state;
        elements.status.textContent = message;
        smartCameraPreview.setLifecycle(state);

        elements.finishButton.disabled =
            !["ready", "running"].includes(state) &&
            !(state === "error" && isSessionStarted());

        getReview()?.setStatus(state);
    }

    function bindEvents({
        signal,
        onPageHide,
        onVideoResize,
        onSoundChange,
        onSyncSoundPreference
    }) {
        window.addEventListener("pagehide", onPageHide, { signal });

        elements.video.addEventListener("loadedmetadata", onVideoResize, {
            signal
        });
        elements.video.addEventListener("resize", onVideoResize, { signal });

        window.addEventListener(
            CAMERA_PREFERENCE_CHANGE_EVENT,
            applyCameraMirrorPreference,
            { signal }
        );

        window.addEventListener(
            SMART_CAMERA_MODE_CHANGE_EVENT,
            event => smartCameraPreview.setEnabled(event.detail?.enabled),
            { signal }
        );

        window.addEventListener(
            EXERCISE_SOUND_CHANGE_EVENT,
            event => {
                onSoundChange(Boolean(event.detail?.enabled));
            },
            { signal }
        );

        window.addEventListener(
            "storage",
            event => {
                if (
                    event.key === "user" ||
                    event.key === getCameraMirrorPreferenceKey()
                ) {
                    applyCameraMirrorPreference();
                }
                if (
                    event.key === "user" ||
                    event.key === getSmartCameraModePreferenceKey()
                ) {
                    smartCameraPreview.setEnabled(
                        getSmartCameraModePreference()
                    );
                }
                if (
                    event.key === "user" ||
                    event.key === getExerciseSoundPreferenceKey()
                ) {
                    onSyncSoundPreference();
                }
            },
            { signal }
        );
    }

    return {
        applyCameraMirrorPreference,
        setCameraStatus,
        renderCount,
        renderTime,
        setStatus,
        bindEvents
    };
}
