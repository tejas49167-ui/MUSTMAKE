import { getExerciseSoundPreference } from "../camera-preference.js";

/**
 * Manages rep-completion audio cues and sound preference state.
 */
export function createAudioCues() {
    const repSound = typeof Audio !== "undefined"
        ? new Audio("/assets/nice_rep.mp3")
        : null;
    if (repSound) {
        repSound.preload = "auto";
        repSound.load();
    }

    let soundEnabled = getExerciseSoundPreference();

    function playRepSound() {
        if (!soundEnabled || !repSound) return;
        repSound.currentTime = 0;
        repSound.play().catch(error => {
            console.warn("Could not play the rep sound.", error);
        });
    }

    function setSoundEnabled(enabled) {
        soundEnabled = Boolean(enabled);
    }

    function syncSoundPreference() {
        soundEnabled = getExerciseSoundPreference();
    }

    function isSoundEnabled() {
        return soundEnabled;
    }

    return {
        playRepSound,
        setSoundEnabled,
        syncSoundPreference,
        isSoundEnabled
    };
}
