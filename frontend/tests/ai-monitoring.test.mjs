import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";

// ---------------------------------------------------------------------------
// Minimal DOM & Browser Environment Harness (self-contained, no repo edits)
// ---------------------------------------------------------------------------

function createClassList(initial = []) {
    const classes = new Set(initial);
    return {
        add: (...names) => names.forEach(name => classes.add(name)),
        remove: (...names) => names.forEach(name => classes.delete(name)),
        contains: name => classes.has(name),
        toggle: (name, force) => {
            if (force === undefined) {
                if (classes.has(name)) {
                    classes.delete(name);
                    return false;
                }
                classes.add(name);
                return true;
            }
            if (force) classes.add(name);
            else classes.delete(name);
            return Boolean(force);
        },
        toArray: () => Array.from(classes)
    };
}

function createStyle() {
    const store = new Map();
    return new Proxy(
        {
            setProperty(name, value) {
                store.set(name, String(value));
            },
            getPropertyValue(name) {
                return store.get(name) ?? "";
            },
            removeProperty(name) {
                const prev = store.get(name) ?? "";
                store.delete(name);
                return prev;
            }
        },
        {
            get(target, prop) {
                if (prop in target) return target[prop];
                return store.get(String(prop)) ?? "";
            },
            set(_target, prop, value) {
                store.set(String(prop), String(value));
                return true;
            }
        }
    );
}

class FakeNode extends EventTarget {
    constructor(nodeType = 1) {
        super();
        this.nodeType = nodeType;
        this.parentNode = null;
        this.childNodes = [];
    }

    get parentElement() {
        return this.parentNode && this.parentNode.nodeType === 1
            ? this.parentNode
            : null;
    }

    remove() {
        this.parentNode?.removeChild(this);
    }

    removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx >= 0) {
            this.childNodes.splice(idx, 1);
            child.parentNode = null;
        }
        return child;
    }

    insertBefore(newNode, referenceNode) {
        if (newNode.parentNode) {
            newNode.parentNode.removeChild(newNode);
        }
        newNode.parentNode = this;
        if (!referenceNode) {
            this.childNodes.push(newNode);
            return newNode;
        }
        const idx = this.childNodes.indexOf(referenceNode);
        if (idx >= 0) {
            this.childNodes.splice(idx, 0, newNode);
        } else {
            this.childNodes.push(newNode);
        }
        return newNode;
    }

    append(...nodes) {
        for (const node of nodes) {
            this.insertBefore(node, null);
        }
    }

    get nextSibling() {
        if (!this.parentNode) return null;
        const siblings = this.parentNode.childNodes;
        const idx = siblings.indexOf(this);
        return idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : null;
    }
}

class FakeElement extends FakeNode {
    constructor(tagName = "div", { id = "", classes = [] } = {}) {
        super(1);
        this.tagName = tagName.toUpperCase();
        this.id = id;
        this.classList = createClassList(classes);
        this.style = createStyle();
        this.dataset = {};
        this.attributes = new Map();
        this.textContent = "";
        this.hidden = false;
        this.disabled = false;
        this.value = "";
        this.scrollTop = 0;
        this.scrollHeight = 0;
        this.clientHeight = 0;
        this._rect = { left: 0, top: 0, width: 320, height: 240 };
        this.focused = false;
        this.open = false;
        this.validityMessage = "";
        this.reportedValidity = false;
        this._context2d = null;
    }

    get offsetWidth() {
        return this._rect.width;
    }

    getBoundingClientRect() {
        return { ...this._rect };
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }

    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }

    focus() {
        this.focused = true;
    }

    showModal() {
        this.open = true;
    }

    close() {
        this.open = false;
    }

    setCustomValidity(message) {
        this.validityMessage = message;
    }

    reportValidity() {
        this.reportedValidity = true;
        return this.validityMessage === "";
    }

    matches(selector) {
        if (selector.startsWith("#")) return this.id === selector.slice(1);
        if (selector.startsWith("."))
            return this.classList.contains(selector.slice(1));
        return this.tagName.toLowerCase() === selector.toLowerCase();
    }

    querySelector(selector) {
        if (selector.includes(" ")) {
            const parts = selector.trim().split(/\s+/);
            let currentRoots = [this];
            for (const part of parts) {
                const next = [];
                for (const root of currentRoots) {
                    const match = root.querySelector(part);
                    if (match) next.push(match);
                }
                currentRoots = next;
            }
            return currentRoots[0] || null;
        }

        for (const child of this.childNodes) {
            if (child.nodeType !== 1) continue;
            if (child.matches(selector)) return child;
            const nested = child.querySelector(selector);
            if (nested) return nested;
        }
        return null;
    }

    closest(selector) {
        let current = this;
        while (current && current.nodeType === 1) {
            if (current.matches(selector)) return current;
            current = current.parentElement;
        }
        return null;
    }

    getContext(kind) {
        if (kind === "2d") return this._context2d;
        return null;
    }
}

function createFakeCanvasContext() {
    const calls = [];
    const ctx = {
        calls,
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        strokeStyle: "#000",
        fillStyle: "#000",
        setTransform(...args) {
            calls.push(["setTransform", ...args]);
        },
        clearRect(...args) {
            calls.push(["clearRect", ...args]);
        },
        save() {
            calls.push(["save"]);
        },
        restore() {
            calls.push(["restore"]);
        },
        beginPath() {
            calls.push(["beginPath"]);
        },
        moveTo(x, y) {
            calls.push(["moveTo", x, y]);
        },
        lineTo(x, y) {
            calls.push(["lineTo", x, y]);
        },
        stroke() {
            calls.push(["stroke", ctx.strokeStyle, ctx.lineWidth]);
        },
        arc(x, y, r, start, end) {
            calls.push(["arc", x, y, r, start, end]);
        },
        fill() {
            calls.push(["fill", ctx.fillStyle]);
        }
    };
    return ctx;
}

function createStorage() {
    const map = new Map();
    return {
        getItem: key => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => {
            map.set(String(key), String(value));
        },
        removeItem: key => {
            map.delete(String(key));
        },
        clear: () => map.clear(),
        _map: map
    };
}

function createMonitorDom() {
    const root = new FakeElement("section", {
        classes: ["exercise-monitor-shell"]
    });
    const monitor = new FakeElement("div", { classes: ["exercise-monitor"] });
    const heading = new FakeElement("div", { classes: ["monitor-heading"] });
    const status = new FakeElement("span", { id: "monitorStatus" });
    const cameraStatus = new FakeElement("span", { id: "monitorCameraStatus" });
    heading.append(status, cameraStatus);

    const monitorStats = new FakeElement("div", { classes: ["monitor-stats"] });
    const countOutput = new FakeElement("span", { id: "monitorRepCount" });
    const timeOutput = new FakeElement("span", { id: "monitorSessionTime" });
    monitorStats.append(countOutput, timeOutput);

    const feedback = new FakeElement("div", { id: "monitorFeedback" });

    const previewSlot = new FakeElement("div", {
        classes: ["monitor-preview-slot"]
    });
    previewSlot._rect = { left: 10, top: 20, width: 320, height: 240 };

    const preview = new FakeElement("div", { classes: ["monitor-preview"] });
    preview._rect = { left: 10, top: 20, width: 320, height: 240 };

    const video = new FakeElement("video", { id: "monitorVideo" });
    video.videoWidth = 640;
    video.videoHeight = 480;
    video.readyState = 4;
    video.srcObject = null;
    video.paused = false;
    video.play = async () => {
        video.paused = false;
    };
    video.pause = () => {
        video.paused = true;
    };

    const canvas = new FakeElement("canvas", { id: "monitorCanvas" });
    canvas._context2d = createFakeCanvasContext();

    const placeholder = new FakeElement("div", {
        classes: ["monitor-preview-placeholder"]
    });
    const smartCameraPrompt = new FakeElement("div", {
        id: "monitorSmartScrollPrompt"
    });
    const smartOverlay = new FakeElement("div", {
        classes: ["monitor-smart-overlay"]
    });
    const directionHint = new FakeElement("div", {
        id: "monitorDirectionHint",
        classes: ["monitor-direction-hint"]
    });
    directionHint.hidden = true;
    const directionHintPill = new FakeElement("span", {
        classes: ["monitor-direction-hint-pill"]
    });
    directionHint.append(directionHintPill);

    preview.append(
        video,
        canvas,
        placeholder,
        smartCameraPrompt,
        smartOverlay,
        directionHint
    );
    previewSlot.append(preview);

    const monitorControls = new FakeElement("div", {
        classes: ["monitor-controls"]
    });
    const finishButton = new FakeElement("button", { id: "monitorFinish" });
    monitorControls.append(finishButton);

    const summary = new FakeElement("dialog", { id: "monitorSummary" });
    const correction = new FakeElement("input", { id: "monitorCorrection" });
    const correctionError = new FakeElement("div", {
        id: "monitorCorrectionError"
    });
    const weightInput = new FakeElement("input", { id: "workout-weight" });
    weightInput.value = "10";
    const saveButton = new FakeElement("button", { id: "monitorSave" });
    const discardButton = new FakeElement("button", { id: "monitorDiscard" });
    const signInPrompt = new FakeElement("div", { id: "monitorSignInPrompt" });
    const signInPromptSpan = new FakeElement("span");
    signInPrompt.append(signInPromptSpan);
    summary.append(
        correction,
        correctionError,
        weightInput,
        saveButton,
        discardButton,
        signInPrompt
    );

    monitor.append(
        heading,
        monitorStats,
        feedback,
        previewSlot,
        monitorControls,
        summary
    );
    root.append(monitor);

    return {
        root,
        monitor,
        heading,
        status,
        cameraStatus,
        monitorStats,
        countOutput,
        timeOutput,
        feedback,
        previewSlot,
        preview,
        video,
        canvas,
        placeholder,
        smartCameraPrompt,
        smartOverlay,
        directionHint,
        directionHintPill,
        monitorControls,
        finishButton,
        summary,
        correction,
        correctionError,
        weightInput,
        saveButton,
        discardButton,
        signInPrompt,
        signInPromptSpan
    };
}

function setupBrowserEnv() {
    const saved = {
        window: Object.getOwnPropertyDescriptor(globalThis, "window"),
        document: Object.getOwnPropertyDescriptor(globalThis, "document"),
        navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
        localStorage: Object.getOwnPropertyDescriptor(
            globalThis,
            "localStorage"
        ),
        sessionStorage: Object.getOwnPropertyDescriptor(
            globalThis,
            "sessionStorage"
        ),
        ResizeObserver: Object.getOwnPropertyDescriptor(
            globalThis,
            "ResizeObserver"
        ),
        requestAnimationFrame: Object.getOwnPropertyDescriptor(
            globalThis,
            "requestAnimationFrame"
        ),
        cancelAnimationFrame: Object.getOwnPropertyDescriptor(
            globalThis,
            "cancelAnimationFrame"
        ),
        HTMLMediaElement: Object.getOwnPropertyDescriptor(
            globalThis,
            "HTMLMediaElement"
        ),
        Audio: Object.getOwnPropertyDescriptor(globalThis, "Audio"),
        fetch: Object.getOwnPropertyDescriptor(globalThis, "fetch")
    };

    const windowTarget = new EventTarget();
    const visualViewport = new EventTarget();
    visualViewport.offsetLeft = 0;
    visualViewport.offsetTop = 0;
    visualViewport.width = 1280;
    visualViewport.height = 720;

    const toasts = [];
    const replacedUrls = [];
    let confirmResult = true;
    let clearCachesCalls = 0;
    const completedSoundFlags = [];

    const fakeWindow = Object.assign(windowTarget, {
        isSecureContext: true,
        innerWidth: 1280,
        innerHeight: 720,
        scrollY: 0,
        devicePixelRatio: 2,
        backend_url: "https://api.mustmake.test",
        visualViewport,
        getComputedStyle: () => ({ overflowY: "visible" }),
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        confirm: () => confirmResult,
        location: {
            replace: url => replacedUrls.push(url)
        },
        showToast: (message, options = {}) => {
            const entry = { message, options, updates: [] };
            toasts.push(entry);
            return {
                update: (nextMessage, nextOptions) => {
                    entry.updates.push({
                        message: nextMessage,
                        options: nextOptions
                    });
                }
            };
        },
        clearPrivateCaches: () => {
            clearCachesCalls += 1;
        },
        queueWorkoutCompletion: soundEnabled => {
            completedSoundFlags.push(soundEnabled);
        }
    });

    const documentElement = new FakeElement("html");
    const body = new FakeElement("body");
    documentElement.append(body);

    const documentTarget = new EventTarget();
    const fakeDocument = Object.assign(documentTarget, {
        body,
        documentElement,
        scrollingElement: documentElement,
        hidden: false,
        hasFocus: () => true,
        createComment: text =>
            Object.assign(new FakeNode(8), { textContent: text })
    });

    const resizeObservers = [];
    class FakeResizeObserver {
        constructor(callback) {
            this.callback = callback;
            this.observed = [];
            this.disconnected = false;
            resizeObservers.push(this);
        }
        observe(el) {
            this.observed.push(el);
        }
        disconnect() {
            this.disconnected = true;
        }
        trigger(entries) {
            if (!this.disconnected) this.callback(entries);
        }
    }

    let nextRafId = 1;
    const rafQueue = new Map();
    const fakeRequestAnimationFrame = callback => {
        const id = nextRafId++;
        rafQueue.set(id, callback);
        return id;
    };
    const fakeCancelAnimationFrame = id => {
        rafQueue.delete(id);
    };
    const flushRaf = (timestamp = performance.now()) => {
        const pending = Array.from(rafQueue.entries());
        rafQueue.clear();
        for (const [, cb] of pending) {
            cb(timestamp);
        }
    };

    const audioInstances = [];
    class FakeAudio {
        constructor(src) {
            this.src = src;
            this.preload = "";
            this.currentTime = 0;
            this.loaded = false;
            this.playCalls = 0;
            this.shouldRejectPlay = false;
            audioInstances.push(this);
        }
        load() {
            this.loaded = true;
        }
        play() {
            this.playCalls += 1;
            if (this.shouldRejectPlay) {
                return Promise.reject(new Error("autoplay blocked"));
            }
            return Promise.resolve();
        }
    }

    const localStorage = createStorage();
    const sessionStorage = createStorage();
    const fakeNavigator = {
        mediaDevices: {
            getUserMedia: async () => {
                throw new Error("getUserMedia mock not configured");
            }
        }
    };

    const assignGlobal = (key, value) => {
        Object.defineProperty(globalThis, key, {
            value,
            configurable: true,
            writable: true
        });
    };

    assignGlobal("window", fakeWindow);
    assignGlobal("document", fakeDocument);
    assignGlobal("navigator", fakeNavigator);
    assignGlobal("localStorage", localStorage);
    assignGlobal("sessionStorage", sessionStorage);
    assignGlobal("ResizeObserver", FakeResizeObserver);
    assignGlobal("requestAnimationFrame", fakeRequestAnimationFrame);
    assignGlobal("cancelAnimationFrame", fakeCancelAnimationFrame);
    assignGlobal("HTMLMediaElement", { HAVE_CURRENT_DATA: 2 });
    assignGlobal("Audio", FakeAudio);

    return {
        window: fakeWindow,
        document: fakeDocument,
        navigator: fakeNavigator,
        localStorage,
        sessionStorage,
        resizeObservers,
        rafQueue,
        flushRaf,
        audioInstances,
        toasts,
        replacedUrls,
        setConfirmResult: val => {
            confirmResult = val;
        },
        getClearCachesCalls: () => clearCachesCalls,
        completedSoundFlags,
        assignGlobal,
        restore() {
            for (const [key, descriptor] of Object.entries(saved)) {
                if (descriptor) {
                    Object.defineProperty(globalThis, key, descriptor);
                } else {
                    delete globalThis[key];
                }
            }
        }
    };
}

// ---------------------------------------------------------------------------
// 1. Test pose-inference.js BEFORE installing the MediaPipe CDN loader mock
//    so we verify the real unmocked CDN failure behavior as well.
// ---------------------------------------------------------------------------

const mediaPipeControlBuffer = new SharedArrayBuffer(4);
const mediaPipeControlView = new Int32Array(mediaPipeControlBuffer);
Atomics.store(mediaPipeControlView, 0, 1); // Start in "CDN fail" mode for test 1

const mediaPipeLoaderSource = `
let controlView;
export function initialize({ buffer }) {
    controlView = new Int32Array(buffer);
}
export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision")) {
        const shouldFail = controlView && Atomics.load(controlView, 0) === 1;
        return {
            shortCircuit: true,
            url: shouldFail ? "mediapipe-mock://fail" : "mediapipe-mock://vision_bundle.mjs"
        };
    }
    return nextResolve(specifier, context);
}
export async function load(url, context, nextLoad) {
    if (url === "mediapipe-mock://fail") {
        throw new Error("Simulated MediaPipe CDN network failure");
    }
    if (url === "mediapipe-mock://vision_bundle.mjs") {
        return {
            shortCircuit: true,
            format: "module",
            source: \`
                export const FilesetResolver = {
                    forVisionTasks: (...args) => globalThis.__mediapipeMock.forVisionTasks(...args)
                };
                export const PoseLandmarker = {
                    createFromOptions: (...args) => globalThis.__mediapipeMock.createFromOptions(...args)
                };
            \`
        };
    }
    return nextLoad(url, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(mediaPipeLoaderSource)}`, {
    parentURL: import.meta.url,
    data: { buffer: mediaPipeControlBuffer },
    transferList: []
});

// Dynamically import browser-dependent modules after loader registration
const {
    INFERENCE_INTERVAL_MS,
    createPoseLandmarker,
    createPoseLandmarkerWithFallback,
    detectPoseFrame
} = await import("../js/features/exercises/pose-inference.js");

test("pose-inference exposes interval, delegates detectPoseFrame, and reports load errors", async () => {
    Atomics.store(mediaPipeControlView, 0, 1);
    assert.equal(INFERENCE_INTERVAL_MS, 110);

    const calls = [];
    const mockLandmarker = {
        detectForVideo(video, timestamp) {
            calls.push({ video, timestamp });
            return { landmarks: [[{ x: 0.5, y: 0.5 }]] };
        }
    };
    const fakeVideo = { id: "video" };
    const result = detectPoseFrame(mockLandmarker, fakeVideo, 1234);
    assert.deepEqual(result, { landmarks: [[{ x: 0.5, y: 0.5 }]] });
    assert.deepEqual(calls, [{ video: fakeVideo, timestamp: 1234 }]);

    await assert.rejects(
        () => createPoseLandmarker("CPU"),
        error =>
            error instanceof Error &&
            error.message.includes("Could not load the MediaPipe pose library.")
    );

    await assert.rejects(
        () => createPoseLandmarkerWithFallback(),
        error =>
            error instanceof Error &&
            error.message ===
                "Pose detection could not initialize on this device."
    );

    Atomics.store(mediaPipeControlView, 0, 0);
});
const { createMonitorFeedback, formatTime, roundedDuration } =
    await import("../js/features/exercises/ai-monitor-feedback.js");

const { MAX_REPETITIONS, restoreMonitorSession } =
    await import("../js/features/exercises/ai-monitor-session.js");

const {
    acquireCameraStream,
    applyCameraZoom,
    attachCameraStream,
    cameraErrorMessage,
    detachCameraStream,
    stopCameraStream
} = await import("../js/features/exercises/camera-lifecycle.js");

const { createPoseRenderer } =
    await import("../js/features/exercises/pose-rendering.js");

const { createSmartCameraPreview } =
    await import("../js/features/exercises/smart-camera-preview.js");

const {
    buildReviewedWorkoutPayload,
    isValidWorkoutWeight,
    saveReviewedWorkout
} = await import("../js/features/exercises/workout-save-flow.js");

const { getCameraDirectionHint, mountAiMonitor } =
    await import("../js/features/exercises/ai-monitor.js");

const {
    CAMERA_PREFERENCE_CHANGE_EVENT,
    EXERCISE_SOUND_CHANGE_EVENT,
    SMART_CAMERA_MODE_CHANGE_EVENT,
    setCameraMirrorPreference,
    setExerciseSoundPreference,
    setFrontViewPreference,
    setSmartCameraModePreference
} = await import("../js/features/exercises/camera-preference.js");

// ---------------------------------------------------------------------------
// 2. pose-inference.js mocked CDN initialization & CPU -> GPU fallback tests
// ---------------------------------------------------------------------------

test("pose-inference initializes CPU delegate or falls back from CPU to GPU", async () => {
    const forVisionCalls = [];
    const createCalls = [];
    const cpuLandmarker = { id: "cpu-landmarker" };
    const gpuLandmarker = { id: "gpu-landmarker" };

    globalThis.__mediapipeMock = {
        async forVisionTasks(wasmPath) {
            forVisionCalls.push(wasmPath);
            return { wasmPath };
        },
        async createFromOptions(fileset, options) {
            createCalls.push({ fileset, options });
            return options.baseOptions.delegate === "CPU"
                ? cpuLandmarker
                : gpuLandmarker;
        }
    };

    try {
        const cpuFirst = await createPoseLandmarkerWithFallback();
        assert.equal(cpuFirst.delegate, "CPU");
        assert.equal(cpuFirst.landmarker, cpuLandmarker);
        assert.match(
            forVisionCalls[0],
            /@mediapipe\/tasks-vision@1\.1\.1\/wasm$/
        );
        assert.equal(createCalls[0].options.runningMode, "VIDEO");
        assert.equal(createCalls[0].options.numPoses, 1);
        assert.equal(createCalls[0].options.minPoseDetectionConfidence, 0.55);

        // Now fail CPU so it falls back to GPU
        globalThis.__mediapipeMock.createFromOptions = async (
            _fileset,
            options
        ) => {
            if (options.baseOptions.delegate === "CPU") {
                throw new Error("CPU delegate unavailable");
            }
            return gpuLandmarker;
        };

        const fallbackResult = await createPoseLandmarkerWithFallback();
        assert.equal(fallbackResult.delegate, "GPU");
        assert.equal(fallbackResult.landmarker, gpuLandmarker);
    } finally {
        delete globalThis.__mediapipeMock;
    }
});

// ---------------------------------------------------------------------------
// 3. ai-monitor-feedback.js tests
// ---------------------------------------------------------------------------

test("ai-monitor-feedback formats times, manages tones/throttling, and updates plank clock", () => {
    assert.equal(formatTime(0), "00:00");
    assert.equal(formatTime(5), "00:05");
    assert.equal(formatTime(65), "01:05");
    assert.equal(formatTime(360), "06:00");

    assert.equal(roundedDuration(-250), 0);
    assert.equal(roundedDuration(999), 0);
    assert.equal(roundedDuration(1999), 1);
    assert.equal(roundedDuration(12000), 12);

    const feedbackEl = new FakeElement("div", { id: "monitorFeedback" });
    const timeOutput = new FakeElement("span", { id: "monitorSessionTime" });
    const detector = { elapsedMs: 0 };

    const { setFeedback, setExerciseFeedback, updateClock } =
        createMonitorFeedback({
            feedback: feedbackEl,
            timeOutput,
            detector,
            isPlank: true
        });

    setFeedback("Get set.");
    assert.equal(feedbackEl.textContent, "Get set.");
    assert.equal(feedbackEl.dataset.tone, "setup");
    assert.equal(feedbackEl.classList.contains("is-animating"), true);

    // Repeating same message does not re-trigger animation class removal/addition
    feedbackEl.classList.remove("is-animating");
    setFeedback("Get set.");
    assert.equal(feedbackEl.classList.contains("is-animating"), false);

    // Immediate tone updates within 350ms still update text/tone without re-animating
    setFeedback("Can't see knees.");
    assert.equal(feedbackEl.textContent, "Can't see knees.");
    assert.equal(feedbackEl.dataset.tone, "negative");
    assert.equal(feedbackEl.classList.contains("is-animating"), false);

    // Non-shared message while currently showing "Can't see ..." transitions to "Get set."
    setExerciseFeedback("Keep chest up.");
    assert.equal(feedbackEl.textContent, "Get set.");
    assert.equal(feedbackEl.dataset.tone, "setup");

    // "Nice jump." normalizes to "Nice rep." with positive tone
    setExerciseFeedback("Nice jump.");
    assert.equal(feedbackEl.textContent, "Nice rep.");
    assert.equal(feedbackEl.dataset.tone, "positive");

    // Ignored non-shared feedback when not in "Can't see ..." state
    setExerciseFeedback("Lower slightly.");
    assert.equal(feedbackEl.textContent, "Nice rep.");

    // Plank clock updates only when rounded second changes
    detector.elapsedMs = 1500;
    updateClock();
    assert.equal(timeOutput.textContent, "00:01");

    detector.elapsedMs = 1900;
    timeOutput.textContent = "STALE";
    updateClock();
    assert.equal(timeOutput.textContent, "STALE");

    detector.elapsedMs = 2100;
    updateClock();
    assert.equal(timeOutput.textContent, "00:02");

    // Non-plank does not touch timeOutput
    const nonPlankTime = new FakeElement("span");
    nonPlankTime.textContent = "00:00";
    const nonPlank = createMonitorFeedback({
        feedback: new FakeElement("div"),
        timeOutput: nonPlankTime,
        detector: { elapsedMs: 5000 },
        isPlank: false
    });
    nonPlank.updateClock();
    assert.equal(nonPlankTime.textContent, "00:00");
});

// ---------------------------------------------------------------------------
// 4. ai-monitor-session.js tests
// ---------------------------------------------------------------------------

test("ai-monitor-session restores finished, pendingWorkout, paused, and idle states", () => {
    const env = setupBrowserEnv();
    try {
        assert.equal(MAX_REPETITIONS, 10000);

        const makeHarness = () => {
            const statusCalls = [];
            const feedbackCalls = [];
            const sessionStateCalls = [];
            const detectorResets = [];
            const reviewedValues = [];
            const countOutput = new FakeElement("span");
            const timeOutput = new FakeElement("span");
            const weightInput = new FakeElement("input");
            return {
                statusCalls,
                feedbackCalls,
                sessionStateCalls,
                detectorResets,
                reviewedValues,
                elements: { countOutput, timeOutput, weightInput },
                detector: {
                    reset(val) {
                        detectorResets.push(val);
                    }
                },
                review: {
                    setReviewedValue(val) {
                        reviewedValues.push(val);
                    }
                },
                onStatus: (state, msg) => statusCalls.push({ state, msg }),
                setFeedback: msg => feedbackCalls.push(msg),
                onSessionStateChange: active => sessionStateCalls.push(active)
            };
        };

        // 1. Finished unsaved plank snapshot
        {
            const h = makeHarness();
            const restored = restoreMonitorSession({
                exercise: { slug: "plank" },
                snapshot: {
                    rawCount: 99999,
                    elapsedMs: 65400,
                    finished: true,
                    saved: false
                },
                pendingWorkout: null,
                ...h
            });
            assert.deepEqual(restored, {
                rawCount: 10000,
                elapsedMs: 65400,
                sessionStarted: true
            });
            assert.equal(h.elements.timeOutput.textContent, "01:05");
            assert.deepEqual(h.reviewedValues, [65]);
            assert.deepEqual(h.feedbackCalls, ["Review your time."]);
            assert.deepEqual(h.statusCalls, [
                { state: "finished", msg: "Session finished." }
            ]);
        }

        // 2. Finished saved rep snapshot
        {
            const h = makeHarness();
            restoreMonitorSession({
                exercise: { slug: "squats" },
                snapshot: {
                    rawCount: 12,
                    elapsedMs: 0,
                    finished: true,
                    saved: true,
                    reviewedCount: 14
                },
                pendingWorkout: null,
                ...h
            });
            assert.equal(h.elements.countOutput.textContent, "12");
            assert.deepEqual(h.reviewedValues, [14]);
            assert.deepEqual(h.statusCalls, [
                { state: "saved", msg: "Workout saved." }
            ]);
        }

        // 3. Pending workout after sign-in redirect (skipping-rope uses amount, reps uses reps, plank uses duration)
        {
            const h = makeHarness();
            env.toasts.length = 0;
            const restored = restoreMonitorSession({
                exercise: { slug: "biceps-curls" },
                snapshot: null,
                pendingWorkout: { reps: 18, weight: 12.5 },
                ...h
            });
            assert.deepEqual(restored, {
                rawCount: 18,
                elapsedMs: 0,
                sessionStarted: true
            });
            assert.deepEqual(h.detectorResets, [18]);
            assert.equal(h.elements.countOutput.textContent, "18");
            assert.equal(h.elements.weightInput.value, "12.5");
            assert.deepEqual(h.sessionStateCalls, [true]);
            assert.equal(env.toasts.length, 1);
            assert.equal(env.toasts[0].options.type, "info");
            assert.deepEqual(h.statusCalls, [
                { state: "finished", msg: "Workout ready to save." }
            ]);
        }

        {
            const h = makeHarness();
            const restored = restoreMonitorSession({
                exercise: { slug: "plank" },
                snapshot: null,
                pendingWorkout: { duration: 45 },
                ...h
            });
            assert.deepEqual(restored, {
                rawCount: 0,
                elapsedMs: 45000,
                sessionStarted: true
            });
            assert.deepEqual(h.detectorResets, [45000]);
            assert.equal(h.elements.timeOutput.textContent, "00:45");
        }

        {
            const h = makeHarness();
            const restored = restoreMonitorSession({
                exercise: { slug: "skipping-rope" },
                snapshot: null,
                pendingWorkout: { amount: 80 },
                ...h
            });
            assert.equal(restored.rawCount, 80);
            assert.equal(h.elements.countOutput.textContent, "80");
        }

        // 4. Non-finished snapshot -> paused
        {
            const h = makeHarness();
            restoreMonitorSession({
                exercise: { slug: "squats" },
                snapshot: {
                    rawCount: 5,
                    elapsedMs: 0,
                    sessionStarted: true,
                    finished: false
                },
                pendingWorkout: null,
                ...h
            });
            assert.deepEqual(h.statusCalls, [
                { state: "ready", msg: "Monitoring paused" }
            ]);
            assert.deepEqual(h.feedbackCalls, ["Count saved."]);
        }

        // 5. No snapshot / pendingWorkout -> idle
        {
            const h = makeHarness();
            const restored = restoreMonitorSession({
                exercise: { slug: "squats" },
                snapshot: null,
                pendingWorkout: null,
                ...h
            });
            assert.deepEqual(restored, {
                rawCount: 0,
                elapsedMs: 0,
                sessionStarted: false
            });
            assert.deepEqual(h.statusCalls, [{ state: "idle", msg: "Ready" }]);
        }
    } finally {
        env.restore();
    }
});

// ---------------------------------------------------------------------------
// 5. camera-lifecycle.js tests
// ---------------------------------------------------------------------------

test("camera-lifecycle acquires, configures zoom, attaches, stops, and maps errors", async () => {
    const env = setupBrowserEnv();
    try {
        const mediaCalls = [];
        const fakeTrack = {
            stopped: false,
            onended: () => {},
            applied: [],
            getCapabilities: () => ({ zoom: { min: 1, max: 4 } }),
            applyConstraints: async constraints => {
                fakeTrack.applied.push(constraints);
            },
            stop() {
                this.stopped = true;
            }
        };
        const fakeStream = {
            getTracks: () => [fakeTrack],
            getVideoTracks: () => [fakeTrack]
        };

        env.navigator.mediaDevices.getUserMedia = async constraints => {
            mediaCalls.push(constraints);
            return fakeStream;
        };

        const stream = await acquireCameraStream();
        assert.equal(stream, fakeStream);
        assert.deepEqual(mediaCalls[0], {
            video: {
                facingMode: "user",
                width: { ideal: 1280, max: 1280 },
                height: { ideal: 720, max: 720 },
                zoom: { ideal: 1 }
            },
            audio: false
        });

        await applyCameraZoom(fakeTrack);
        assert.deepEqual(fakeTrack.applied, [{ zoom: { exact: 1 } }]);

        // Failing applyConstraints should warn and resolve cleanly
        await applyCameraZoom({
            getCapabilities: () => ({ zoom: { min: 0.5 } }),
            applyConstraints: async () => {
                throw new Error("zoom unsupported");
            }
        });
        await applyCameraZoom({ getCapabilities: () => ({}) });

        const video = new FakeElement("video");
        video.hidden = true;
        video.pauseCalls = 0;
        video.pause = () => {
            video.pauseCalls += 1;
        };

        attachCameraStream(video, fakeStream);
        assert.equal(video.srcObject, fakeStream);
        assert.equal(video.hidden, false);

        stopCameraStream(fakeStream);
        assert.equal(fakeTrack.onended, null);
        assert.equal(fakeTrack.stopped, true);

        detachCameraStream(video);
        assert.equal(video.pauseCalls, 1);
        assert.equal(video.srcObject, null);
        assert.equal(video.hidden, true);

        // Error message mappings
        env.window.isSecureContext = false;
        assert.equal(
            cameraErrorMessage({ name: "NotAllowedError" }),
            "Use HTTPS."
        );

        env.window.isSecureContext = true;
        assert.equal(
            cameraErrorMessage({ name: "NotAllowedError" }),
            "Allow camera access."
        );
        assert.equal(
            cameraErrorMessage({ name: "SecurityError" }),
            "Allow camera access."
        );
        assert.equal(
            cameraErrorMessage({ name: "NotFoundError" }),
            "No camera found."
        );
        assert.equal(
            cameraErrorMessage({ name: "DevicesNotFoundError" }),
            "No camera found."
        );
        assert.equal(
            cameraErrorMessage({ name: "NotReadableError" }),
            "Camera in use."
        );
        assert.equal(
            cameraErrorMessage({ name: "TrackStartError" }),
            "Camera in use."
        );
        assert.equal(
            cameraErrorMessage({ name: "OverconstrainedError" }),
            "Try another camera."
        );
        assert.equal(
            cameraErrorMessage({ name: "AbortError" }),
            "Camera unavailable."
        );
    } finally {
        env.restore();
    }
});

// ---------------------------------------------------------------------------
// 6. pose-rendering.js tests
// ---------------------------------------------------------------------------

test("pose-rendering resizes with DPR, draws visible pose landmarks/connections, and cleans up", () => {
    const env = setupBrowserEnv();
    try {
        const canvas = new FakeElement("canvas");
        const ctx = createFakeCanvasContext();
        canvas._context2d = ctx;
        const video = new FakeElement("video");
        video.videoWidth = 640;
        video.videoHeight = 480;
        const preview = new FakeElement("div");
        const previewSlot = new FakeElement("div");

        let transitioning = false;
        let disposed = false;

        const renderer = createPoseRenderer({
            canvas,
            video,
            preview,
            previewSlot,
            isTransitioning: () => transitioning,
            isDisposed: () => disposed
        });

        assert.equal(env.resizeObservers.length, 1);
        assert.deepEqual(env.resizeObservers[0].observed, [canvas]);

        // Trigger ResizeObserver with 400x300 bounds at DPR = 2
        env.resizeObservers[0].trigger([
            { contentRect: { width: 400, height: 300 } }
        ]);
        assert.equal(canvas.width, 800);
        assert.equal(canvas.height, 600);

        // Transitioning skips resize
        transitioning = true;
        env.window.devicePixelRatio = 3;
        renderer.resize();
        assert.equal(canvas.width, 800);

        transitioning = false;
        env.window.devicePixelRatio = 2;

        // updateAspectRatio sets style and triggers rAF resize
        renderer.updateAspectRatio();
        assert.equal(preview.style.aspectRatio, "640 / 480");
        assert.equal(previewSlot.style.aspectRatio, "640 / 480");
        env.flushRaf();

        // Draw pose with visible shoulders/elbows/wrists and one occluded wrist
        ctx.calls.length = 0;
        const landmarks = Array.from({ length: 33 }, () => ({
            x: 0.5,
            y: 0.5,
            visibility: 0.1
        }));
        landmarks[11] = { x: 0.4, y: 0.3, visibility: 0.9 };
        landmarks[12] = { x: 0.6, y: 0.3, visibility: 0.9 };
        landmarks[13] = { x: 0.35, y: 0.45, visibility: 0.4 }; // visible for line (>=0.35), hidden for dot (<0.45)

        renderer.draw(landmarks);
        const strokes = ctx.calls.filter(call => call[0] === "stroke");
        const arcs = ctx.calls.filter(call => call[0] === "arc");
        // Connections: [11,12] and [11,13] both endpoints >= 0.35
        assert.equal(strokes.length, 2);
        // Points: landmarks 11 and 12 have visibility >= 0.45
        assert.equal(arcs.length, 2);

        // Empty landmarks clears canvas without drawing strokes
        ctx.calls.length = 0;
        renderer.draw([]);
        assert.equal(ctx.calls.filter(call => call[0] === "stroke").length, 0);
        assert.equal(
            ctx.calls.filter(call => call[0] === "clearRect").length,
            1
        );

        disposed = true;
        renderer.destroy();
        assert.equal(env.resizeObservers[0].disconnected, true);
    } finally {
        env.restore();
    }
});

// ---------------------------------------------------------------------------
// 7. smart-camera-preview.js tests
// ---------------------------------------------------------------------------

test("smart-camera-preview manages overlay relocation, scroll/wheel fullscreen, and disposal", () => {
    const env = setupBrowserEnv();
    try {
        const dom = createMonitorDom();
        let lifecycle = "idle";
        let hasLandmarker = false;
        let disposed = false;
        let resizeCalls = 0;
        const ac = new AbortController();

        const overlayNodes = [
            dom.heading,
            dom.monitorStats,
            dom.feedback,
            dom.monitorControls
        ];
        const previewCtrl = createSmartCameraPreview({
            preview: dom.preview,
            previewSlot: dom.previewSlot,
            prompt: dom.smartCameraPrompt,
            placeholder: dom.placeholder,
            monitor: dom.monitor,
            smartOverlay: dom.smartOverlay,
            overlayNodes,
            resizeCanvas: () => {
                resizeCalls += 1;
            },
            getLifecycle: () => lifecycle,
            hasLandmarker: () => hasLandmarker,
            isDisposed: () => disposed,
            signal: ac.signal
        });

        assert.equal(dom.monitor.dataset.smartCameraMode, "false");

        // Enable smart camera mode: overlay nodes move into smartOverlay, prompt shows preparing
        previewCtrl.setEnabled(true);
        assert.equal(dom.monitor.dataset.smartCameraMode, "true");
        assert.equal(dom.preview.dataset.smartCameraMode, "true");
        assert.equal(dom.smartOverlay.childNodes.includes(dom.feedback), true);
        assert.equal(dom.smartCameraPrompt.textContent, "Preparing camera...");
        assert.equal(dom.smartCameraPrompt.hidden, false);
        assert.equal(dom.placeholder.hidden, false);

        // Running state switches prompt to "Scroll ↓"
        lifecycle = "running";
        hasLandmarker = true;
        previewCtrl.setLifecycle("running");
        assert.equal(dom.smartCameraPrompt.textContent, "Scroll ↓");
        assert.equal(dom.smartCameraPrompt.hidden, false);

        // Scroll down enters fullscreen transition
        env.window.scrollY = 40;
        env.window.dispatchEvent(new Event("scroll"));
        env.flushRaf();

        assert.equal(previewCtrl.isTransitioning(), true);
        assert.equal(dom.preview.classList.contains("is-fixed"), true);
        assert.equal(dom.preview.classList.contains("is-fullscreen"), true);
        assert.equal(dom.smartCameraPrompt.hidden, true);
        assert.equal(dom.placeholder.hidden, true);

        // Complete transition via transitionend
        dom.preview.dispatchEvent(
            Object.assign(new Event("transitionend"), {
                propertyName: "transform"
            })
        );
        assert.equal(previewCtrl.isTransitioning(), false);
        assert.equal(
            env.document.body.classList.contains("smart-camera-fullscreen"),
            true
        );
        assert.ok(resizeCalls >= 1);

        // Wheel up exits fullscreen immediately back to slot
        env.document.dispatchEvent(
            Object.assign(new Event("wheel"), { deltaY: -10, ctrlKey: false })
        );
        assert.equal(dom.preview.classList.contains("is-fullscreen"), false);
        assert.equal(dom.preview.classList.contains("is-fixed"), false);
        assert.equal(dom.preview.parentNode, dom.previewSlot);
        assert.equal(
            env.document.body.classList.contains("smart-camera-fullscreen"),
            false
        );

        // Disable restores overlay nodes to their original markers
        previewCtrl.setEnabled(false);
        assert.equal(dom.monitor.dataset.smartCameraMode, "false");
        assert.equal(dom.feedback.parentNode, dom.monitor);
        assert.equal(dom.smartOverlay.childNodes.includes(dom.feedback), false);

        disposed = true;
        previewCtrl.dispose();
        ac.abort();
    } finally {
        env.restore();
    }
});

// ---------------------------------------------------------------------------
// 8. workout-save-flow.js tests
// ---------------------------------------------------------------------------

test("workout-save-flow validates weights, builds payloads, and handles server responses", async () => {
    const env = setupBrowserEnv();
    try {
        assert.equal(isValidWorkoutWeight(0, 0, 60, 0.5), true);
        assert.equal(isValidWorkoutWeight(12.5, 0, 60, 0.5), true);
        assert.equal(isValidWorkoutWeight(60, 0, 60, 0.5), true);
        assert.equal(isValidWorkoutWeight(12.3, 0, 60, 0.5), false);
        assert.equal(isValidWorkoutWeight(-1, 0, 60, 0.5), false);
        assert.equal(isValidWorkoutWeight(65, 0, 60, 0.5), false);
        assert.equal(isValidWorkoutWeight(NaN, 0, 60, 0.5), false);

        assert.deepEqual(
            buildReviewedWorkoutPayload({
                exerciseName: "Plank",
                isPlank: true,
                isJumpCount: false,
                reviewedValue: 45,
                weight: null
            }),
            { exercise: "Plank", duration: 45 }
        );
        assert.deepEqual(
            buildReviewedWorkoutPayload({
                exerciseName: "Skipping Rope",
                isPlank: false,
                isJumpCount: true,
                reviewedValue: 120,
                weight: null
            }),
            { exercise: "Skipping Rope", amount: 120, unit: "jumps" }
        );
        assert.deepEqual(
            buildReviewedWorkoutPayload({
                exerciseName: "Biceps Curls",
                isPlank: false,
                isJumpCount: false,
                reviewedValue: 12,
                weight: 10
            }),
            { exercise: "Biceps Curls", reps: 12, sets: 1, weight: 10 }
        );
        assert.deepEqual(
            buildReviewedWorkoutPayload({
                exerciseName: "Squats",
                isPlank: false,
                isJumpCount: false,
                reviewedValue: 20,
                weight: null
            }),
            { exercise: "Squats", reps: 20, sets: 1 }
        );

        // 401 unauthorized
        env.assignGlobal("fetch", async () => ({ status: 401 }));
        assert.deepEqual(
            await saveReviewedWorkout({
                payload: { exercise: "Squats", reps: 10, sets: 1 },
                exerciseName: "Squats",
                isPlank: false,
                isJumpCount: false,
                reviewedValue: 10,
                weight: null,
                hasWeight: false
            }),
            { status: 401 }
        );

        // Unreadable JSON
        env.assignGlobal("fetch", async () => ({
            status: 500,
            ok: false,
            json: async () => {
                throw new SyntaxError("Unexpected token");
            }
        }));
        await assert.rejects(
            () =>
                saveReviewedWorkout({
                    payload: { exercise: "Squats", reps: 10, sets: 1 },
                    exerciseName: "Squats",
                    isPlank: false,
                    isJumpCount: false,
                    reviewedValue: 10,
                    weight: null,
                    hasWeight: false
                }),
            /unreadable response/
        );

        // Non-ok response with message
        env.assignGlobal("fetch", async () => ({
            status: 400,
            ok: false,
            json: async () => ({ message: "Invalid workout entry." })
        }));
        await assert.rejects(
            () =>
                saveReviewedWorkout({
                    payload: { exercise: "Squats", reps: 10, sets: 1 },
                    exerciseName: "Squats",
                    isPlank: false,
                    isJumpCount: false,
                    reviewedValue: 10,
                    weight: null,
                    hasWeight: false
                }),
            /Invalid workout entry\./
        );

        // Mismatched confirmation payload
        env.assignGlobal("fetch", async () => ({
            status: 201,
            ok: true,
            json: async () => ({ exercise: "Squats", reps: 99, sets: 1 })
        }));
        await assert.rejects(
            () =>
                saveReviewedWorkout({
                    payload: { exercise: "Squats", reps: 10, sets: 1 },
                    exerciseName: "Squats",
                    isPlank: false,
                    isJumpCount: false,
                    reviewedValue: 10,
                    weight: null,
                    hasWeight: false
                }),
            /did not confirm this workout/
        );

        // Successful confirmation
        const fetchCalls = [];
        env.assignGlobal("fetch", async (url, init) => {
            fetchCalls.push({ url, init });
            return {
                status: 201,
                ok: true,
                json: async () => ({
                    _id: "w1",
                    exercise: "Biceps Curls",
                    reps: 12,
                    sets: 1,
                    weight: 10
                })
            };
        });
        const saved = await saveReviewedWorkout({
            payload: {
                exercise: "Biceps Curls",
                reps: 12,
                sets: 1,
                weight: 10
            },
            exerciseName: "Biceps Curls",
            isPlank: false,
            isJumpCount: false,
            reviewedValue: 12,
            weight: 10,
            hasWeight: true
        });
        assert.equal(saved.status, 201);
        assert.equal(saved.data._id, "w1");
        assert.equal(
            fetchCalls[0].url,
            "https://api.mustmake.test/api/workouts"
        );
        assert.equal(fetchCalls[0].init.method, "POST");
    } finally {
        env.restore();
    }
});

// ---------------------------------------------------------------------------
// 9. ai-monitor.js (mountAiMonitor) end-to-end orchestration tests
// ---------------------------------------------------------------------------

function makeSquatPose(angle) {
    const landmarks = Array.from({ length: 33 }, () => ({
        x: 0.5,
        y: 0.5,
        visibility: 0.95
    }));
    const hip =
        angle === 180
            ? { x: 0.5, y: 0.35 }
            : angle === 90
              ? { x: 0.7, y: 0.55 }
              : { x: 0.65, y: 0.397 };
    landmarks[23] = { ...hip, visibility: 0.95 };
    landmarks[25] = { x: 0.5, y: 0.55, visibility: 0.95 };
    landmarks[27] = { x: 0.5, y: 0.75, visibility: 0.95 };
    return landmarks;
}

const flushMicrotasks = async (cycles = 8) => {
    for (let i = 0; i < cycles; i += 1) {
        await Promise.resolve();
    }
};

test("mountAiMonitor runs lifecycle, processes pose reps, handles GPU->CPU fallback, background pause, and dispose", async () => {
    const env = setupBrowserEnv();
    const originalPerfNow = performance.now.bind(performance);
    let fakeNow = 1000;
    performance.now = () => fakeNow;
    try {
        const dom = createMonitorDom();
        const sessionStates = [];

        const makeTrack = () => ({
            stopped: false,
            onended: null,
            getCapabilities: () => ({}),
            stop() {
                this.stopped = true;
            }
        });
        let activeTrack = makeTrack();
        env.navigator.mediaDevices.getUserMedia = async () => {
            activeTrack = makeTrack();
            return {
                getTracks: () => [activeTrack],
                getVideoTracks: () => [activeTrack]
            };
        };

        const squatSequence = () => [
            makeSquatPose(180),
            makeSquatPose(180),
            makeSquatPose(180),
            makeSquatPose(140),
            makeSquatPose(140),
            makeSquatPose(90),
            makeSquatPose(90),
            makeSquatPose(90),
            makeSquatPose(140),
            makeSquatPose(140),
            makeSquatPose(180),
            makeSquatPose(180),
            makeSquatPose(180)
        ];
        let poseQueue = squatSequence();
        let throwOnGpu = false;
        let gpuClosed = false;
        let cpuClosed = false;

        globalThis.__mediapipeMock = {
            async forVisionTasks() {
                return { wasm: true };
            },
            async createFromOptions(_fileset, options) {
                if (options.baseOptions.delegate === "CPU" && !throwOnGpu) {
                    // Force initial selection to GPU on first mount by failing CPU once
                    throw new Error("Prefer GPU first");
                }
                if (options.baseOptions.delegate === "GPU") {
                    return {
                        close() {
                            gpuClosed = true;
                        },
                        detectForVideo() {
                            if (throwOnGpu) {
                                throw new Error("GPU delegate error");
                            }
                            const next = poseQueue.shift() || null;
                            return { landmarks: next ? [next] : [] };
                        }
                    };
                }
                return {
                    close() {
                        cpuClosed = true;
                    },
                    detectForVideo() {
                        const next = poseQueue.shift() || null;
                        return { landmarks: next ? [next] : [] };
                    }
                };
            }
        };

        const controller = mountAiMonitor(
            dom.root,
            { slug: "squats", name: "Squats", fields: [] },
            null,
            null,
            null,
            null,
            active => sessionStates.push(active)
        );

        // Wait for async getUserMedia + video.play + landmarker init
        await flushMicrotasks(15);

        assert.equal(dom.status.dataset.state, "running");
        assert.equal(dom.status.textContent, "Monitoring");
        assert.equal(dom.cameraStatus.textContent, "Camera connected");
        assert.equal(dom.feedback.textContent, "Get set.");
        assert.equal(dom.directionHint.hidden, false);
        assert.equal(
            dom.directionHintPill.textContent,
            "Turn side-on to the camera"
        );
        assert.equal(
            dom.directionHint.classList.contains("is-animating"),
            true
        );
        assert.equal(controller.canSwitch(), true);
        assert.deepEqual(sessionStates, [false, true]);

        // Direction hint hides once animation finishes and does not restart per frame/rep
        dom.directionHint.dispatchEvent(new Event("animationend"));
        assert.equal(dom.directionHint.hidden, true);
        assert.equal(
            dom.directionHint.classList.contains("is-animating"),
            false
        );

        const pumpFrames = count => {
            for (let i = 0; i < count; i += 1) {
                fakeNow += 120;
                env.flushRaf(fakeNow);
            }
        };

        // Drive frames >= 110ms apart to complete 1 squat rep
        pumpFrames(poseQueue.length);

        assert.equal(dom.countOutput.textContent, "1");
        assert.equal(env.audioInstances[0].playCalls, 1);
        assert.equal(dom.directionHint.hidden, true);

        // Preference change events update preview & smart camera mode
        setCameraMirrorPreference(false);
        assert.equal(dom.preview.dataset.mirrored, "false");
        setSmartCameraModePreference(true);
        assert.equal(dom.monitor.dataset.smartCameraMode, "true");
        setExerciseSoundPreference(false);

        // GPU inference error triggers switchToCpuAfterInferenceError
        throwOnGpu = true;
        fakeNow += 120;
        env.flushRaf(fakeNow);
        await flushMicrotasks(15);
        assert.equal(gpuClosed, true);
        assert.equal(dom.status.dataset.state, "running");

        // Feed another squat cycle on CPU fallback with sound disabled
        poseQueue = squatSequence();
        pumpFrames(poseQueue.length);
        assert.equal(dom.countOutput.textContent, "2");
        assert.equal(env.audioInstances[0].playCalls, 1);

        // Background pause via visibilitychange stops stream, hides hint, and updates feedback
        env.document.hidden = true;
        env.document.dispatchEvent(new Event("visibilitychange"));
        assert.equal(activeTrack.stopped, true);
        assert.equal(dom.feedback.textContent, "Paused in background.");
        assert.equal(dom.directionHint.hidden, true);

        // Resume when visible again reacquires camera, replays hint once, and sets "Welcome back."
        env.document.hidden = false;
        env.document.dispatchEvent(new Event("visibilitychange"));
        await flushMicrotasks(15);
        assert.equal(dom.cameraStatus.textContent, "Camera connected");
        assert.equal(dom.feedback.textContent, "Welcome back.");
        assert.equal(dom.directionHint.hidden, false);
        assert.equal(
            dom.directionHint.classList.contains("is-animating"),
            true
        );

        // Snapshot reflects live session state
        assert.deepEqual(controller.snapshot(), {
            rawCount: 2,
            elapsedMs: 0,
            finished: false,
            saved: false,
            sessionStarted: true,
            reviewedCount: "0"
        });

        // Disconnecting active track moves lifecycle to error, stops camera, and hides hint
        activeTrack.onended();
        assert.equal(dom.status.dataset.state, "error");
        assert.equal(dom.status.textContent, "Camera disconnected.");
        assert.equal(dom.finishButton.disabled, false);
        assert.equal(dom.directionHint.hidden, true);

        const disposedSnapshot = controller.dispose();
        assert.equal(cpuClosed, true);
        assert.equal(disposedSnapshot.rawCount, 2);
        assert.equal(controller.dispose(), null);

        // Verify preference events after dispose no longer mutate DOM
        env.window.dispatchEvent(
            new CustomEvent(CAMERA_PREFERENCE_CHANGE_EVENT)
        );
        env.window.dispatchEvent(
            new CustomEvent(SMART_CAMERA_MODE_CHANGE_EVENT, {
                detail: { enabled: false }
            })
        );
        env.window.dispatchEvent(
            new CustomEvent(EXERCISE_SOUND_CHANGE_EVENT, {
                detail: { enabled: true }
            })
        );
        assert.equal(dom.monitor.dataset.smartCameraMode, "true");
    } finally {
        performance.now = originalPerfNow;
        delete globalThis.__mediapipeMock;
        env.restore();
    }
});

test("mountAiMonitor handles insecure context, unsupported mediaDevices, camera permission denial, and saving status", async () => {
    const env = setupBrowserEnv();
    try {
        // 1. Insecure context
        env.window.isSecureContext = false;
        const dom1 = createMonitorDom();
        const c1 = mountAiMonitor(dom1.root, {
            slug: "squats",
            name: "Squats",
            fields: []
        });
        assert.equal(dom1.status.dataset.state, "error");
        assert.equal(dom1.status.textContent, "Use HTTPS.");
        c1.dispose();

        // 2. Missing getUserMedia
        env.window.isSecureContext = true;
        env.navigator.mediaDevices = {};
        const dom2 = createMonitorDom();
        const c2 = mountAiMonitor(dom2.root, {
            slug: "squats",
            name: "Squats",
            fields: []
        });
        assert.equal(dom2.status.dataset.state, "error");
        assert.equal(dom2.status.textContent, "Camera unsupported.");
        c2.dispose();

        // 3. Camera permission denied (NotAllowedError)
        env.navigator.mediaDevices = {
            getUserMedia: async () => {
                const err = new Error("Permission denied");
                err.name = "NotAllowedError";
                throw err;
            }
        };
        const dom3 = createMonitorDom();
        const c3 = mountAiMonitor(dom3.root, {
            slug: "squats",
            name: "Squats",
            fields: []
        });
        await flushMicrotasks(10);
        assert.equal(dom3.status.dataset.state, "error");
        assert.equal(dom3.status.textContent, "Allow camera access.");
        assert.equal(dom3.cameraStatus.textContent, "Camera off");
        c3.dispose();

        // 4. Restored finished snapshot prevents auto-start and supports canSwitch() while saving
        const dom4 = createMonitorDom();
        env.localStorage.setItem("user", JSON.stringify({ id: "u1" }));
        let resolveSaveFetch;
        env.assignGlobal(
            "fetch",
            () =>
                new Promise(resolve => {
                    resolveSaveFetch = resolve;
                })
        );
        const c4 = mountAiMonitor(
            dom4.root,
            { slug: "squats", name: "Squats", fields: [] },
            {
                rawCount: 7,
                elapsedMs: 0,
                finished: true,
                saved: false,
                sessionStarted: true
            }
        );
        assert.equal(dom4.status.dataset.state, "finished");
        assert.equal(dom4.summary.open, true);

        dom4.saveButton.dispatchEvent(new Event("click"));
        assert.equal(dom4.status.dataset.state, "saving");
        assert.equal(c4.canSwitch(), false);

        resolveSaveFetch({
            status: 201,
            ok: true,
            json: async () => ({
                exercise: "Squats",
                reps: 7,
                sets: 1,
                weight: 10
            })
        });
        await flushMicrotasks(10);
        assert.deepEqual(env.replacedUrls, ["/today"]);
        c4.dispose();
    } finally {
        env.restore();
    }
});

test("getCameraDirectionHint matches every exercise and frontView preference", () => {
    for (const slug of [
        "squats",
        "plank",
        "biceps-curls",
        "triceps-extension"
    ]) {
        assert.equal(
            getCameraDirectionHint(slug, false),
            "Turn side-on to the camera"
        );
        assert.equal(
            getCameraDirectionHint(slug, true),
            "Turn side-on to the camera"
        );
    }

    for (const slug of [
        "shoulder-press",
        "lateral-raises",
        "jumping-jacks",
        "skipping-rope"
    ]) {
        assert.equal(getCameraDirectionHint(slug, false), "Face the camera");
        assert.equal(getCameraDirectionHint(slug, true), "Face the camera");
    }

    for (const slug of ["push-ups", "pull-ups"]) {
        assert.equal(
            getCameraDirectionHint(slug, false),
            "Turn side-on to the camera"
        );
        assert.equal(getCameraDirectionHint(slug, true), "Face the camera");
    }

    assert.equal(getCameraDirectionHint("running", false), null);
});

test("mountAiMonitor shows front-view hint when enabled and processes every frame for skipping-rope", async () => {
    const env = setupBrowserEnv();
    const originalPerfNow = performance.now.bind(performance);
    let fakeNow = 1000;
    performance.now = () => fakeNow;
    try {
        const track = {
            stopped: false,
            onended: null,
            getCapabilities: () => ({}),
            stop() {
                this.stopped = true;
            }
        };
        env.navigator.mediaDevices.getUserMedia = async () => ({
            getTracks: () => [track],
            getVideoTracks: () => [track]
        });

        let detectCalls = 0;
        globalThis.__mediapipeMock = {
            async forVisionTasks() {
                return { wasm: true };
            },
            async createFromOptions() {
                return {
                    close() {},
                    detectForVideo() {
                        detectCalls += 1;
                        return { landmarks: [] };
                    }
                };
            }
        };

        // 1. Front View push-ups shows "Face the camera" inside .monitor-preview (outside video & canvas)
        setFrontViewPreference(true);
        const pushUpDom = createMonitorDom();
        const pushUpMonitor = mountAiMonitor(pushUpDom.root, {
            slug: "push-ups",
            name: "Push-ups",
            fields: []
        });
        await flushMicrotasks(15);
        assert.equal(pushUpDom.directionHint.parentNode, pushUpDom.preview);
        assert.notEqual(pushUpDom.directionHint.parentNode, pushUpDom.video);
        assert.notEqual(pushUpDom.directionHint.parentNode, pushUpDom.canvas);
        assert.equal(
            pushUpDom.directionHintPill.textContent,
            "Face the camera"
        );
        assert.equal(pushUpDom.directionHint.hidden, false);

        // Non-skipping exercise still throttles frames < 110ms apart
        detectCalls = 0;
        for (let i = 0; i < 4; i += 1) {
            fakeNow += 16;
            env.flushRaf(fakeNow);
        }
        assert.equal(detectCalls, 1);
        pushUpMonitor.dispose();
        assert.equal(pushUpDom.directionHint.hidden, true);

        // 2. Skipping rope shows "Face the camera" and processes every RAF frame (even 16ms apart)
        setFrontViewPreference(false);
        const skipDom = createMonitorDom();
        const skipMonitor = mountAiMonitor(skipDom.root, {
            slug: "skipping-rope",
            name: "Skipping Rope",
            fields: []
        });
        await flushMicrotasks(15);
        assert.equal(skipDom.directionHintPill.textContent, "Face the camera");

        detectCalls = 0;
        for (let i = 0; i < 4; i += 1) {
            fakeNow += 16;
            env.flushRaf(fakeNow);
        }
        assert.equal(detectCalls, 4);
        skipMonitor.dispose();

        // 3. Verify exercise-detail.js renders the direction hint inside .monitor-preview with role="status"
        const detailSource = await readFile(
            new URL(
                "../js/features/exercises/exercise-detail.js",
                import.meta.url
            ),
            "utf8"
        );
        const previewBlock = detailSource.match(
            /<div class="monitor-preview">([\s\S]*?)<p class="monitor-privacy-note">/
        )?.[1];
        assert.ok(previewBlock);
        assert.match(previewBlock, /id="monitorDirectionHint"/);
        assert.match(previewBlock, /role="status"/);
        assert.ok(
            previewBlock.indexOf('id="monitorDirectionHint"') >
                previewBlock.indexOf("</canvas>")
        );
    } finally {
        performance.now = originalPerfNow;
        delete globalThis.__mediapipeMock;
        env.restore();
    }
});
