import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(
    new URL("../js/features/profile/user-profile.js", import.meta.url),
    "utf8"
);
const profileSharingSource = await readFile(
    new URL("../js/shared/profile-sharing.js", import.meta.url),
    "utf8"
);
const profileDataSource = await readFile(
    new URL("../js/shared/profile-data.js", import.meta.url),
    "utf8"
);

class FakeElement {
    constructor() {
        this.listeners = new Map();
        this.attributes = new Map();
        this.hidden = false;
        this.dataset = {};
        this.children = [];
    }

    addEventListener(type, listener) {
        this.listeners.set(type, listener);
    }

    async dispatch(type, event = {}) {
        return this.listeners.get(type)?.({
            target: this,
            currentTarget: this,
            ...event
        });
    }

    setAttribute(name, value) {
        this.attributes.set(name, value);
    }

    contains() {
        return false;
    }

    appendChild(child) {
        this.children.push(child);
    }

    remove() {}

    querySelector() {
        return null;
    }
}

async function loadProfile({ cachedUserId, profileId }) {
    const profileRoot = new FakeElement();
    const workoutList = new FakeElement();
    const photoButton = new FakeElement();
    const photoImage = new FakeElement();
    photoButton.querySelector = () => photoImage;
    const photoDialog = new FakeElement();
    const photoPreview = new FakeElement();
    const shareButton = new FakeElement();
    const shareMenu = new FakeElement();
    shareMenu.hidden = true;
    const shareOptions = new Map(
        ["whatsapp", "messages", "email", "copy"].map(type => [
            type,
            new FakeElement()
        ])
    );
    shareMenu.querySelector = selector => {
        const match = selector.match(/data-profile-share="([^"]+)"/);
        return match ? shareOptions.get(match[1]) || null : null;
    };
    const toasts = [];
    const copiedLinks = [];
    const window = {
        location: {
            search: `?id=${encodeURIComponent(profileId)}`,
            href: "https://www.mustmake.site/user-profile"
        },
        history: { state: {}, pushState() {}, back() {} },
        navigator: {
            clipboard: { writeText: async value => copiedLinks.push(value) }
        },
        addEventListener() {},
        MUSTMAKE: {
            presentation: {
                escapeHTML: value => String(value),
                formatDate: value => value,
                formatWorkoutDetails: () => ""
            },
            safeSocialUrl: () => null,
            readCachedUser: () => ({ _id: cachedUserId })
        },
        showToast: (message, options) => toasts.push({ message, options })
    };
    const document = {
        getElementById: id =>
            ({
                publicProfile: profileRoot,
                publicPhotoDialog: photoDialog,
                publicPhotoPreview: photoPreview
            })[id] || null,
        addEventListener() {}
    };
    profileRoot.querySelector = selector => {
        if (selector === ".public-workout-list") return workoutList;
        if (selector === ".public-profile-photo-button") return photoButton;
        if (selector === ".public-profile-share-button") return shareButton;
        if (selector === ".profile-share-menu") return shareMenu;
        const match = selector.match(/^\[data-profile-share="([^"]+)"\]$/);
        return match ? shareOptions.get(match[1]) : null;
    };

    const context = vm.createContext({
        URL,
        URLSearchParams,
        encodeURIComponent,
        console,
        document,
        location: window.location,
        window,
        fetch: async () => ({
            status: 200,
            ok: true,
            json: async () => ({
                user: { _id: profileId, name: "Alex", username: "alex" },
                workoutHistory: []
            })
        })
    });
    vm.runInContext(profileSharingSource, context);
    vm.runInContext(profileDataSource, context);
    vm.runInContext(source, context);
    await new Promise(resolve => setTimeout(resolve, 0));

    return {
        profileRoot,
        shareButton,
        shareMenu,
        shareOptions,
        copiedLinks,
        toasts
    };
}

test("own profile offers app sharing and copies a link using only the account ID", async () => {
    const id = "6af46edb89a02caa61f4cc2f";
    const profileUrl = `https://www.mustmake.site/user-profile?id=${id}`;
    const env = await loadProfile({ cachedUserId: id, profileId: id });

    assert.match(env.profileRoot.innerHTML, /public-profile-share-button/);
    assert.equal(
        env.shareOptions.get("whatsapp").href,
        `https://wa.me/?text=${encodeURIComponent(`Check out my MUSTMAKE profile: ${profileUrl}`)}`
    );
    assert.equal(
        env.shareOptions.get("messages").href,
        `sms:?body=${encodeURIComponent(profileUrl)}`
    );
    assert.equal(
        env.shareOptions.get("email").href,
        `mailto:?subject=My%20MUSTMAKE%20profile&body=${encodeURIComponent(profileUrl)}`
    );
    for (const type of ["whatsapp", "messages", "email"]) {
        assert.ok(
            decodeURIComponent(env.shareOptions.get(type).href).includes(
                profileUrl
            )
        );
    }

    await env.shareButton.dispatch("click");
    assert.equal(env.shareMenu.hidden, false);
    assert.equal(env.shareButton.attributes.get("aria-expanded"), "true");
    await env.shareOptions.get("copy").dispatch("click");
    assert.deepEqual(env.copiedLinks, [profileUrl]);
    assert.equal(env.toasts[0].message, "Profile link copied.");
    assert.equal(env.toasts[0].options.type, "success");
});

test("another user's profile keeps the competitor action instead of the own-profile share icon", async () => {
    const env = await loadProfile({
        cachedUserId: "another-user",
        profileId: "6af46edb89a02caa61f4cc2f"
    });

    assert.doesNotMatch(
        env.profileRoot.innerHTML,
        /public-profile-share-button/
    );
    assert.match(env.profileRoot.innerHTML, /public-profile-competitor-button/);
});
