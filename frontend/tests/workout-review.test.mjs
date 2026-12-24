import test from "node:test";
import assert from "node:assert/strict";
import { createWorkoutReview } from "../js/features/exercises/workout-review.js";
import {
    getMaxReviewedValue,
    isAlignedToStep
} from "../js/features/exercises/exercise-limits.mjs";
import { isValidWorkoutWeight } from "../js/features/exercises/workout-save-flow.js";

function createElement() {
    const listeners = new Map();
    return {
        addEventListener: (type, callback) => listeners.set(type, callback),
        emit: (type, event = {}) => listeners.get(type)?.(event),
        focus() {
            this.focused = true;
        },
        setAttribute(name, value) {
            this[name] = value;
        }
    };
}

test("workout review opens on finish and validates the reviewed count", () => {
    let lifecycle = "running";
    let review;
    const summary = Object.assign(createElement(), {
        open: false,
        showModal() {
            this.open = true;
        },
        close() {
            this.open = false;
        }
    });
    const correction = Object.assign(createElement(), {
        value: "",
        disabled: false
    });
    const correctionError = { textContent: "" };
    const finishButton = createElement();
    const saveButton = createElement();
    const discardButton = createElement();

    review = createWorkoutReview({
        exercise: { name: "Squats" },
        isPlank: false,
        isJumpCount: false,
        maxPlankDuration: 360,
        minWeight: 0,
        maxWeight: 60,
        weightStep: 0.5,
        initialValue: 4,
        elements: {
            finishButton,
            summary,
            correction,
            correctionError,
            weightInput: null,
            signInPrompt: null,
            signInPromptMessage: null,
            saveButton,
            discardButton
        },
        signal: new AbortController().signal,
        getLifecycle: () => lifecycle,
        getSessionValues: () => ({
            rawCount: 6,
            elapsedMs: 12000,
            sessionStarted: true,
            soundEnabled: false
        }),
        isDisposed: () => false,
        isPreviewTransitioning: () => false,
        endSession() {},
        onResetSession() {},
        onStatus(state) {
            lifecycle = state;
            review.setStatus(state);
        },
        setFeedback() {}
    });

    finishButton.emit("click");

    assert.equal(lifecycle, "finished");
    assert.equal(summary.open, true);
    assert.equal(correction.value, "6");
    assert.equal(correction.focused, true);

    correction.value = "0";
    assert.equal(review.validate(), null);
    assert.equal(correctionError.textContent, "Cannot be zero.");
    assert.equal(correction["aria-invalid"], "true");

    correction.value = "12";
    assert.equal(review.validate(), 12);
    assert.equal(correctionError.textContent, "");
    assert.equal(correction["aria-invalid"], "false");
});

test("workout review enforces exercise-specific limits and floating-point-safe weight steps", () => {
    let lifecycle = "finished";
    let review;
    const summary = Object.assign(createElement(), {
        open: true,
        showModal() {
            this.open = true;
        },
        close() {
            this.open = false;
        }
    });
    const correction = Object.assign(createElement(), {
        value: "51",
        disabled: false
    });
    const correctionError = { textContent: "" };
    const finishButton = createElement();
    const saveButton = createElement();
    const discardButton = createElement();

    const pullUps = {
        slug: "pull-ups",
        name: "Pull-ups",
        fields: [{ name: "reps", min: 1, max: 50, step: 1 }]
    };
    const jumpingJacks = {
        slug: "jumping-jacks",
        name: "Jumping Jacks",
        fields: [{ name: "reps", min: 1, max: 300, step: 1 }]
    };
    const skippingRope = {
        slug: "skipping-rope",
        name: "Skipping Rope",
        fields: [{ name: "amount", min: 1, max: 10000, step: 1 }]
    };

    assert.equal(getMaxReviewedValue(pullUps), 50);
    assert.equal(getMaxReviewedValue(jumpingJacks), 300);
    assert.equal(getMaxReviewedValue(skippingRope), 10000);
    assert.equal(isAlignedToStep(0.3, 0, 0.1), true);
    assert.equal(isValidWorkoutWeight(0.3, 0, 30, 0.1), true);
    assert.equal(isValidWorkoutWeight(1.2, 0, 30, 0.5), false);

    review = createWorkoutReview({
        exercise: pullUps,
        isPlank: false,
        isJumpCount: false,
        maxPlankDuration: 360,
        maxReviewedValue: getMaxReviewedValue(pullUps),
        minWeight: 0,
        maxWeight: 50,
        weightStep: 0.5,
        initialValue: 10,
        elements: {
            finishButton,
            summary,
            correction,
            correctionError,
            weightInput: null,
            signInPrompt: null,
            signInPromptMessage: null,
            saveButton,
            discardButton
        },
        signal: new AbortController().signal,
        getLifecycle: () => lifecycle,
        getSessionValues: () => ({
            rawCount: 10,
            elapsedMs: 0,
            sessionStarted: true,
            soundEnabled: false
        }),
        isDisposed: () => false,
        isPreviewTransitioning: () => false,
        endSession() {},
        onResetSession() {},
        onStatus(state) {
            lifecycle = state;
            review.setStatus(state);
        },
        setFeedback() {}
    });

    correction.value = "51";
    assert.equal(review.validate(), null);
    assert.equal(correctionError.textContent, "Don't lie, enter truth.");
    correction.value = "50";
    assert.equal(review.validate(), 50);
});

test("workout review rejects empty weight input instead of treating blank as zero", async () => {
    const lifecycle = "finished";
    const summary = Object.assign(createElement(), {
        open: true,
        showModal() {
            this.open = true;
        },
        close() {
            this.open = false;
        }
    });
    const correction = Object.assign(createElement(), {
        value: "",
        disabled: false
    });
    const correctionError = { textContent: "" };
    const weightInput = Object.assign(createElement(), {
        value: "   ",
        customValidity: "",
        reported: false,
        setCustomValidity(message) {
            this.customValidity = message;
        },
        reportValidity() {
            this.reported = true;
            return this.customValidity === "";
        }
    });
    const finishButton = createElement();
    const saveButton = createElement();
    const discardButton = createElement();

    createWorkoutReview({
        exercise: { slug: "lateral-raises", name: "Lateral Raises" },
        isPlank: false,
        isJumpCount: false,
        maxPlankDuration: 360,
        maxReviewedValue: 50,
        minWeight: 0,
        maxWeight: 30,
        weightStep: 0.5,
        initialValue: 12,
        elements: {
            finishButton,
            summary,
            correction,
            correctionError,
            weightInput,
            signInPrompt: null,
            signInPromptMessage: null,
            saveButton,
            discardButton
        },
        signal: new AbortController().signal,
        getLifecycle: () => lifecycle,
        getSessionValues: () => ({
            rawCount: 12,
            elapsedMs: 0,
            sessionStarted: true,
            soundEnabled: false
        }),
        isDisposed: () => false,
        isPreviewTransitioning: () => false,
        endSession() {},
        onResetSession() {},
        onStatus() {},
        setFeedback() {}
    });

    await saveButton.emit("click");
    assert.equal(weightInput.reported, true);
    assert.match(weightInput.customValidity, /0 to 30 kg/);
});
