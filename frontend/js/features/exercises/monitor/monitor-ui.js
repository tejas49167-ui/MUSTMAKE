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

const DIRECTION_HINT_DURATION_MS = 4200;

const SIDE_VIEW_EXERCISES = new Set([
    "squats",
    "plank",
    "biceps-curls",
    "triceps-extension"
]);

const FRONT_VIEW_EXERCISES = new Set([
    "shoulder-press",
    "lateral-raises",
    "jumping-jacks",
    "skipping-rope"
]);

const TOGGLEABLE_VIEW_EXERCISES = new Set(["push-ups", "pull-ups"]);

/**
 * Returns the camera orientation instruction for an AI exercise.
 */
export function getCameraDirectionHint(slug, frontView = false) {
    if (SIDE_VIEW_EXERCISES.has(slug)) {
        return "Turn side-on to the camera";
    }
    if (FRONT_VIEW_EXERCISES.has(slug)) {
        return "Face the camera";
    }
    if (TOGGLEABLE_VIEW_EXERCISES.has(slug)) {
        return frontView ? "Face the camera" : "Turn side-on to the camera";
    }
    return null;
}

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
        directionHint: root.querySelector("#monitorDirectionHint"),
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
    let hintTimeout = null;
    let hintCleanup = null;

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

    function hideDirectionHint() {
        if (hintTimeout != null) {
            clearTimeout(hintTimeout);
            hintTimeout = null;
        }
        if (hintCleanup) {
            hintCleanup();
            hintCleanup = null;
        }

        const hint = elements.directionHint;
        if (!hint) return;

        hint.classList.remove("is-animating");
        hint.hidden = true;
        const pill = hint.querySelector(".monitor-direction-hint-pill");
        if (pill) {
            pill.textContent = "";
        } else {
            hint.textContent = "";
        }
    }

    function showDirectionHint(message) {
        hideDirectionHint();

        const hint = elements.directionHint;
        if (!hint || !message) return;

        const pill = hint.querySelector(".monitor-direction-hint-pill");
        if (pill) {
            pill.textContent = message;
        } else {
            hint.textContent = message;
        }

        hint.hidden = false;
        hint.classList.remove("is-animating");
        void hint.offsetWidth;
        hint.classList.add("is-animating");

        const onAnimationEnd = () => hideDirectionHint();
        hint.addEventListener("animationend", onAnimationEnd);
        hintCleanup = () => {
            hint.removeEventListener("animationend", onAnimationEnd);
        };
        hintTimeout = window.setTimeout(
            hideDirectionHint,
            DIRECTION_HINT_DURATION_MS
        );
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
        showDirectionHint,
        hideDirectionHint,
        setStatus,
        bindEvents
    };
}
