import {
    acquireCameraStream,
    applyCameraZoom,
    attachCameraStream,
    cameraErrorMessage,
    detachCameraStream,
    stopCameraStream
} from "../camera-lifecycle.js";
import {
    INFERENCE_INTERVAL_MS,
    createPoseLandmarker,
    createPoseLandmarkerWithFallback,
    detectPoseFrame
} from "../pose-inference.js";

/**
 * Manages camera streaming, MediaPipe Pose lifecycle, and the RAF inference loop.
 */
export function createCameraPoseController({
    video,
    isPlank,
    processEveryFrame = false,
    smartCameraPreview,
    renderer,
    setCameraStatus,
    setStatus,
    setFeedback,
    updateClock,
    getLifecycle,
    isDisposed,
    isPageInactive,
    clearBackgroundPause,
    onStarted,
    onResumed,
    onCameraStopped,
    onPoseFrame,
    onFatalError,
    onTrackDisconnected
}) {
    let stream = null;
    let landmarker = null;
    let landmarkerDelegate = null;
    let animationFrame = null;
    let lastInferenceAt = 0;
    let lastTimestamp = 0;
    let cameraRequestId = 0;
    let cameraRestartPromise = null;
    let cameraEnded = false;

    function stopProcessing() {
        if (animationFrame != null) {
            cancelAnimationFrame(animationFrame);
            animationFrame = null;
        }
    }

    function releaseCamera() {
        cameraRequestId += 1;

        if (stream) {
            stopCameraStream(stream);
            stream = null;
        }

        detachCameraStream(video);
        smartCameraPreview.refresh();
        setCameraStatus("Camera off");
        onCameraStopped?.();

        renderer.clear();
    }

    function releaseStartStream(startStream) {
        if (!startStream) return;

        stopCameraStream(startStream);
        if (stream === startStream) {
            stream = null;
        }
        if (video.srcObject === startStream) {
            detachCameraStream(video);
        }
    }

    function closeLandmarker() {
        if (landmarker) {
            try {
                landmarker.close();
            } catch (error) {
                console.warn("Could not close pose detector cleanly.", error);
            }

            landmarker = null;
            landmarkerDelegate = null;
        }
    }

    function releaseMonitoring() {
        stopProcessing();
        releaseCamera();
        closeLandmarker();
    }

    function handleCameraTrackEnded() {
        if (!["initializing", "running"].includes(getLifecycle())) {
            return;
        }

        cameraEnded = true;
        onTrackDisconnected();
    }

    async function switchToCpuAfterInferenceError(error) {
        console.warn("GPU pose inference failed; switching to CPU.", error);

        const gpuLandmarker = landmarker;
        landmarker = null;
        landmarkerDelegate = null;

        try {
            gpuLandmarker?.close();
        } catch (closeError) {
            console.warn(
                "Could not close the GPU pose detector cleanly.",
                closeError
            );
        }

        try {
            landmarker = await createPoseLandmarker("CPU");
            landmarkerDelegate = "CPU";

            if (isDisposed() || getLifecycle() !== "running") {
                closeLandmarker();
                return;
            }

            lastInferenceAt = 0;
            lastTimestamp = 0;
            renderer.resize();
            smartCameraPreview.refresh();
            animationFrame = requestAnimationFrame(processFrames);
        } catch (cpuError) {
            if (isDisposed()) {
                releaseMonitoring();
                return;
            }

            console.error("CPU pose inference fallback failed:", cpuError);
            onFatalError(
                "AI paused. Finish session to review.",
                "Tracking stopped"
            );
        }
    }

    function processFrames(now) {
        if (isDisposed() || getLifecycle() !== "running" || document.hidden) {
            return;
        }

        if (
            (processEveryFrame ||
                now - lastInferenceAt >= INFERENCE_INTERVAL_MS) &&
            video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        ) {
            lastInferenceAt = now;

            const timestamp = Math.max(now, lastTimestamp + 1);

            lastTimestamp = timestamp;

            let result;
            try {
                result = detectPoseFrame(landmarker, video, timestamp);
            } catch (error) {
                if (landmarkerDelegate === "GPU") {
                    stopProcessing();
                    void switchToCpuAfterInferenceError(error);
                    return;
                }

                console.error("Pose inference error:", error);
                onFatalError(
                    "AI paused. Finish session to review.",
                    "Tracking stopped"
                );
                return;
            }

            const pose = result.landmarks?.[0] || null;
            onPoseFrame(pose);
        }

        if (isPlank) {
            updateClock();
        }

        animationFrame = requestAnimationFrame(processFrames);
    }

    async function resumeCamera() {
        if (
            cameraRestartPromise ||
            isDisposed() ||
            isPageInactive() ||
            getLifecycle() !== "running" ||
            stream
        ) {
            return;
        }

        const requestId = ++cameraRequestId;
        let resumedStream = null;
        setCameraStatus("Connecting…");
        cameraRestartPromise = (async () => {
            try {
                resumedStream = await acquireCameraStream();

                if (
                    requestId !== cameraRequestId ||
                    isDisposed() ||
                    isPageInactive() ||
                    getLifecycle() !== "running"
                ) {
                    stopCameraStream(resumedStream);
                    return;
                }

                stream = resumedStream;
                cameraEnded = false;
                const videoTrack = resumedStream.getVideoTracks()[0];
                await applyCameraZoom(videoTrack);

                if (
                    requestId !== cameraRequestId ||
                    isDisposed() ||
                    isPageInactive() ||
                    getLifecycle() !== "running"
                ) {
                    if (stream === resumedStream) releaseCamera();
                    return;
                }

                attachCameraStream(video, resumedStream);
                smartCameraPreview.refresh();
                await video.play();

                if (
                    requestId !== cameraRequestId ||
                    isDisposed() ||
                    isPageInactive() ||
                    getLifecycle() !== "running"
                ) {
                    if (stream === resumedStream) releaseCamera();
                    return;
                }

                videoTrack.onended = handleCameraTrackEnded;
                setCameraStatus("Camera connected");
                lastInferenceAt = 0;
                lastTimestamp = 0;
                renderer.resize();
                setFeedback("Welcome back.");
                onResumed?.();
                animationFrame = requestAnimationFrame(processFrames);
            } catch (error) {
                if (
                    requestId !== cameraRequestId ||
                    isDisposed() ||
                    isPageInactive() ||
                    getLifecycle() !== "running"
                ) {
                    if (stream === resumedStream) releaseCamera();
                    else stopCameraStream(resumedStream);
                    return;
                }

                if (stream === resumedStream) releaseCamera();
                const message = cameraErrorMessage(error);
                setCameraStatus("Camera off");
                setFeedback(message);
            } finally {
                cameraRestartPromise = null;
                if (
                    !isDisposed() &&
                    !isPageInactive() &&
                    getLifecycle() === "running" &&
                    !stream &&
                    requestId !== cameraRequestId
                ) {
                    void resumeCamera();
                }
            }
        })();

        await cameraRestartPromise;
    }

    async function startMonitoring() {
        if (
            isDisposed() ||
            isPageInactive() ||
            !["idle", "ready", "error"].includes(getLifecycle())
        ) {
            return;
        }

        clearBackgroundPause();
        const requestId = ++cameraRequestId;
        const isRequestCurrent = () =>
            requestId === cameraRequestId && !isDisposed() && !isPageInactive();
        let startStream = null;

        if (!window.isSecureContext) {
            const message = cameraErrorMessage({
                name: "SecurityError"
            });

            setStatus("error", message);
            setFeedback(message);
            return;
        }

        if (!navigator.mediaDevices?.getUserMedia) {
            const message = "Camera unsupported.";

            setStatus("error", message);
            setFeedback(message);
            return;
        }

        setStatus("initializing", "Starting AI.");
        setCameraStatus("Connecting…");
        setFeedback("Allow camera.");

        try {
            startStream = await acquireCameraStream();

            if (!isRequestCurrent()) {
                stopCameraStream(startStream);
                return;
            }

            stream = startStream;
            cameraEnded = false;

            const videoTrack = stream.getVideoTracks()[0];
            await applyCameraZoom(videoTrack);

            if (!isRequestCurrent()) {
                releaseStartStream(startStream);
                return;
            }

            attachCameraStream(video, stream);
            smartCameraPreview.refresh();

            await video.play();

            if (!isRequestCurrent()) {
                releaseStartStream(startStream);
                return;
            }

            renderer.updateAspectRatio();
            setCameraStatus("Camera connected");

            stream.getVideoTracks().forEach(track => {
                track.onended = handleCameraTrackEnded;
            });

            const initializedLandmarker =
                await createPoseLandmarkerWithFallback();

            if (!isRequestCurrent()) {
                try {
                    initializedLandmarker.landmarker?.close();
                } catch (error) {
                    console.warn(
                        "Could not close pose detector cleanly.",
                        error
                    );
                }
                releaseStartStream(startStream);
                return;
            }

            landmarker = initializedLandmarker.landmarker;
            landmarkerDelegate = initializedLandmarker.delegate;

            if (cameraEnded) {
                throw new Error(
                    "Camera connection ended while pose tracking was loading."
                );
            }

            smartCameraPreview.refresh();
            renderer.resize();
            onStarted();

            lastInferenceAt = 0;
            lastTimestamp = 0;

            animationFrame = requestAnimationFrame(processFrames);
        } catch (error) {
            if (!isRequestCurrent()) {
                releaseStartStream(startStream);
                return;
            }

            console.error("AI monitoring initialization error:", error);

            const message =
                error?.name === "SecurityError" ||
                error?.name === "NotAllowedError" ||
                error?.name === "NotFoundError" ||
                error?.name === "NotReadableError" ||
                error?.name === "OverconstrainedError"
                    ? cameraErrorMessage(error)
                    : "AI failed. Retry.";

            onFatalError(message, "Camera off");
        }
    }

    return {
        startMonitoring,
        resumeCamera,
        stopProcessing,
        releaseCamera,
        releaseMonitoring,
        hasLandmarker: () => Boolean(landmarker)
    };
}
