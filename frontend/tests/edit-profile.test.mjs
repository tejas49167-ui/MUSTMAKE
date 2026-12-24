import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const sessionSource = await readFile(
    new URL("../js/shared/session.js", import.meta.url),
    "utf8"
);
const editProfileSource = await readFile(
    new URL("../js/features/profile/edit-profile.js", import.meta.url),
    "utf8"
);
const profileDataSource = await readFile(
    new URL("../js/shared/profile-data.js", import.meta.url),
    "utf8"
);
const editProfileHtml = await readFile(
    new URL("../pages/edit-profile.html", import.meta.url),
    "utf8"
);
const firstDetailsHtml = await readFile(
    new URL("../pages/firstdetails.html", import.meta.url),
    "utf8"
);

class FakeInput {
    constructor(
        id,
        { value = "", disabled = false, checked = false, files = [] } = {}
    ) {
        this.id = id;
        this.value = value;
        this.disabled = disabled;
        this.checked = checked;
        this.files = files;
        this.listeners = new Map();
        this.attributes = new Map();
    }

    setAttribute(name, value) {
        this.attributes.set(name, value);
    }

    removeAttribute(name) {
        this.attributes.delete(name);
    }

    addEventListener(type, fn) {
        const list = this.listeners.get(type) || [];
        list.push(fn);
        this.listeners.set(type, list);
    }

    async dispatch(type, event = {}) {
        for (const fn of this.listeners.get(type) || []) {
            await fn({ preventDefault() {}, ...event });
        }
    }
}

function runEditProfileScript({
    isFirstSetup = false,
    pendingSignup = false,
    cachedUser = { _id: "user-1", name: "Alex", username: "alexfit" },
    selectedPhoto,
    uploadPhotoImpl = async () => ({
        secure_url: "https://res.cloudinary.test/user-photo.jpg"
    }),
    fetchImpl
}) {
    const storage = new Map();
    if (cachedUser) storage.set("user", JSON.stringify(cachedUser));
    const session = new Map();
    if (pendingSignup) session.set("pendingSignup", "true");

    const nameInput = new FakeInput("name");
    const usernameInput = isFirstSetup ? null : new FakeInput("username");
    const ageInput = new FakeInput("age");
    const heightInput = new FakeInput("height");
    const weightInput = new FakeInput("weight");
    const consentInput = isFirstSetup ? new FakeInput("legalConsent") : null;
    const profilePictureInput = new FakeInput("profilePicture", {
        files: selectedPhoto ? [selectedPhoto] : []
    });
    const accountCreationLoader = isFirstSetup ? { hidden: true } : null;
    const accountCreationLoaderMessage = isFirstSetup
        ? { textContent: "" }
        : null;
    const submitButton = new FakeInput("submit", { disabled: true });
    const profileForm = new FakeInput("profileForm");
    profileForm.querySelector = selector =>
        selector === 'button[type="submit"]' ? submitButton : null;

    const elements = {
        name: nameInput,
        username: usernameInput,
        age: ageInput,
        height: heightInput,
        weight: weightInput,
        legalConsent: consentInput,
        profilePicture: profilePictureInput,
        accountCreationLoader,
        accountCreationLoaderMessage,
        profileForm
    };

    const toasts = [];
    const queuedToasts = [];
    const windowListeners = new Map();
    const alerts = [];
    let clearedCaches = 0;
    const redirects = [];

    const window = {
        backend_url: "https://api.example.test",
        location: { href: isFirstSetup ? "/first-details" : "/edit-profile" },
        history: {
            state: null,
            pushState(state) {
                this.state = state;
            },
            back() {
                this.backCalled = true;
            }
        },
        addEventListener(type, listener) {
            windowListeners.set(type, listener);
        },
        alert: message => alerts.push(message),
        clearPrivateCaches: () => {
            clearedCaches += 1;
        },
        saveAuthenticatedSession: user => {
            storage.set("user", JSON.stringify(user));
        },
        MUSTMAKE: {
            uploadCloudinaryImage: uploadPhotoImpl
        },
        showToast: (message, opts) => {
            const entry = { message, opts, dismissed: false, updates: [] };
            toasts.push(entry);
            return {
                dismiss: () => {
                    entry.dismissed = true;
                },
                update: (nextMessage, nextOpts) => {
                    entry.message = nextMessage;
                    entry.opts = nextOpts;
                    entry.updates.push({
                        message: nextMessage,
                        opts: nextOpts
                    });
                }
            };
        },
        queueToast: (message, type) => {
            queuedToasts.push({ message, type });
        },
        redirectAfterFirstDetails: () => {
            redirects.push("first-details-redirect");
        }
    };

    const context = vm.createContext({
        window,
        document: {
            body: { id: isFirstSetup ? "firstSetupPage" : "" },
            getElementById: id => elements[id] || null,
            querySelector: () => null,
            addEventListener() {}
        },
        localStorage: {
            getItem: key => (storage.has(key) ? storage.get(key) : null),
            setItem: (key, value) => storage.set(key, String(value)),
            removeItem: key => storage.delete(key)
        },
        sessionStorage: {
            getItem: key => (session.has(key) ? session.get(key) : null),
            removeItem: key => session.delete(key)
        },
        fetch: fetchImpl,
        setTimeout: fn => {
            fn();
            return 1;
        },
        console
    });

    vm.runInContext(sessionSource, context);
    vm.runInContext(profileDataSource, context);
    vm.runInContext(editProfileSource, context);

    return {
        elements,
        profilePictureInput,
        accountCreationLoader,
        accountCreationLoaderMessage,
        submitButton,
        storage,
        toasts,
        queuedToasts,
        redirects,
        windowListeners,
        alerts,
        getClearedCaches: () => clearedCaches,
        window
    };
}

test("edit-profile and first-details pages render scientifically verified biometric input limits", async () => {
    assert.match(editProfileHtml, /id="name"[^>]*required/);
    assert.match(editProfileHtml, /id="username"[^>]*readonly/);
    assert.match(editProfileHtml, /aria-readonly="true"/);

    for (const html of [editProfileHtml, firstDetailsHtml]) {
        assert.match(html, /id="age"[^>]*min="5"[^>]*max="122"[^>]*step="1"/);
        assert.match(
            html,
            /id="height"[^>]*min="54"[^>]*max="272"[^>]*step="0\.1"/
        );
        assert.match(
            html,
            /id="weight"[^>]*min="14"[^>]*max="300"[^>]*step="0\.1"/
        );
    }

    const [profileHtml, signupHtml, loginHtml, competitionHtml] =
        await Promise.all([
            readFile(new URL("../pages/profile.html", import.meta.url), "utf8"),
            readFile(new URL("../pages/signup.html", import.meta.url), "utf8"),
            readFile(new URL("../pages/login.html", import.meta.url), "utf8"),
            readFile(
                new URL("../pages/competition.html", import.meta.url),
                "utf8"
            )
        ]);
    assert.match(profileHtml, /id="socialUrlInput"[^>]*maxlength="500"/);
    assert.match(
        signupHtml,
        /id="password"[^>]*minlength="6"[^>]*maxlength="72"/
    );
    assert.match(loginHtml, /id="login"[^>]*maxlength="254"/);
    assert.match(loginHtml, /id="password"[^>]*maxlength="72"/);
    assert.match(competitionHtml, /id="usernameSearch"[^>]*maxlength="100"/);
});

test("edit-profile details flow loads name and readonly username, validates name, and updates /api/profile without username", async () => {
    const requests = [];
    const env = runEditProfileScript({
        isFirstSetup: false,
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            if (!init.method || init.method === "GET") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        user: {
                            _id: "user-1",
                            name: "Alex",
                            username: "alexfit",
                            age: 25,
                            height: 175.5,
                            weight: 70.2
                        }
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: {
                        _id: "user-1",
                        name: "Alex Mercer",
                        username: "alexfit",
                        age: 26,
                        height: 176,
                        weight: 71
                    }
                })
            };
        }
    });

    // Wait for initial loadProfile() promise
    await new Promise(resolve => {
        setTimeout(resolve, 0);
    });

    assert.equal(env.elements.name.value, "Alex");
    assert.equal(env.elements.username.value, "@alexfit");
    assert.equal(env.elements.age.value, 25);
    assert.equal(env.elements.height.value, 175.5);
    assert.equal(env.elements.weight.value, 70.2);
    assert.equal(env.submitButton.disabled, false);

    // Clearing name disables Save details
    env.elements.name.value = "   ";
    await env.elements.name.dispatch("input");
    assert.equal(env.submitButton.disabled, true);

    env.elements.name.value = "Alex Mercer";
    await env.elements.name.dispatch("input");
    assert.equal(env.submitButton.disabled, false);

    env.elements.age.value = "26";
    env.elements.height.value = "176";
    env.elements.weight.value = "71";
    await env.elements.profileForm.dispatch("submit");

    assert.equal(requests.length, 2);
    assert.equal(requests[1].url, "https://api.example.test/api/profile");
    assert.equal(requests[1].init.method, "PUT");
    const sentBody = JSON.parse(requests[1].init.body);
    assert.deepEqual(sentBody, {
        age: "26",
        height: "176",
        weight: "71",
        name: "Alex Mercer"
    });
    assert.equal("username" in sentBody, false);
    assert.equal(env.getClearedCaches(), 1);
    assert.equal(JSON.parse(env.storage.get("user")).name, "Alex Mercer");
    assert.deepEqual(env.queuedToasts, [
        { message: "Profile saved.", type: "success" }
    ]);
    assert.equal(env.window.location.href, "/today");
});

test("first-details setup flow still uses /api/profile/first-details and redirectAfterFirstDetails", async () => {
    const requests = [];
    const env = runEditProfileScript({
        isFirstSetup: true,
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            if (!init.method || init.method === "GET") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        user: {
                            _id: "user-2",
                            name: "newuser",
                            username: "newuser",
                            age: null,
                            height: null,
                            weight: null
                        }
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: {
                        _id: "user-2",
                        name: "Jordan",
                        username: "newuser",
                        age: 24,
                        height: 170,
                        weight: 65
                    }
                })
            };
        }
    });

    await new Promise(resolve => {
        setTimeout(resolve, 0);
    });

    assert.equal(env.elements.name.value, "");
    assert.equal(env.submitButton.disabled, true);

    env.elements.name.value = "Jordan";
    await env.elements.name.dispatch("input");
    assert.equal(env.submitButton.disabled, true);

    env.elements.legalConsent.checked = true;
    await env.elements.legalConsent.dispatch("change");
    assert.equal(env.submitButton.disabled, false);

    env.elements.age.value = "24";
    env.elements.height.value = "170";
    env.elements.weight.value = "65";
    await env.elements.profileForm.dispatch("submit");

    assert.equal(
        requests[1].url,
        "https://api.example.test/api/profile/first-details"
    );
    assert.deepEqual(env.redirects, ["first-details-redirect"]);
    assert.equal(env.accountCreationLoader.hidden, false);
    assert.equal(
        env.accountCreationLoaderMessage.textContent,
        "Profile saved. Redirecting…"
    );
});

test("first-details warns once before leaving during pending signup", () => {
    const env = runEditProfileScript({
        isFirstSetup: true,
        pendingSignup: true
    });

    env.windowListeners.get("popstate")();

    assert.match(env.alerts[0], /Going back may interrupt sign-in/);
    assert.equal(env.window.history.backCalled, true);
});

test("profile photo upload shows an indefinite loading toast while the image uploads", async () => {
    const photo = { name: "avatar.png", type: "image/png", size: 1024 };
    const requests = [];
    const env = runEditProfileScript({
        selectedPhoto: photo,
        uploadPhotoImpl: async () => {
            const uploadToast = env.toasts[0].updates.at(-1);
            assert.equal(uploadToast.message, "Uploading profile photo…");
            assert.equal(uploadToast.opts.type, "loading");
            return { secure_url: "https://res.cloudinary.test/user-photo.png" };
        },
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            if (!init.method || init.method === "GET") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        user: {
                            _id: "user-1",
                            name: "Alex",
                            username: "alexfit"
                        }
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: {
                        _id: "user-1",
                        name: "Alex",
                        username: "alexfit",
                        profilePicture:
                            "https://res.cloudinary.test/user-photo.png"
                    }
                })
            };
        }
    });

    await new Promise(resolve => setTimeout(resolve, 0));
    await env.elements.profileForm.dispatch("submit");

    assert.equal(
        JSON.parse(requests.at(-1).init.body).profilePicture,
        "https://res.cloudinary.test/user-photo.png"
    );
    assert.equal(env.toasts[0].dismissed, true);
});

test("signup creates the account before uploading and attaching a selected profile photo", async () => {
    const requests = [];
    const uploads = [];
    const photo = { name: "avatar.png", type: "image/png", size: 1024 };
    const env = runEditProfileScript({
        isFirstSetup: true,
        pendingSignup: true,
        selectedPhoto: photo,
        uploadPhotoImpl: async file => {
            uploads.push(file);
            assert.equal(env.accountCreationLoader.hidden, false);
            assert.equal(
                env.accountCreationLoaderMessage.textContent,
                "Uploading your profile photo…"
            );
            return { secure_url: "https://res.cloudinary.test/user-photo.png" };
        },
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: {
                        _id: "user-3",
                        name: "Jordan",
                        username: "jordan",
                        ...(url.endsWith("/api/profile")
                            ? {
                                  profilePicture:
                                      "https://res.cloudinary.test/user-photo.png"
                              }
                            : {})
                    }
                })
            };
        }
    });

    env.elements.name.value = "Jordan";
    await env.elements.name.dispatch("input");
    env.elements.legalConsent.checked = true;
    await env.elements.legalConsent.dispatch("change");
    await env.elements.profileForm.dispatch("submit");

    assert.deepEqual(
        requests.map(request => request.url),
        [
            "https://api.example.test/api/auth/complete-signup",
            "https://api.example.test/api/profile"
        ]
    );
    assert.equal(requests[0].init.method, "PUT");
    assert.equal("profilePicture" in JSON.parse(requests[0].init.body), false);
    assert.deepEqual(uploads, [photo]);
    assert.equal(
        JSON.parse(requests[1].init.body).profilePicture,
        "https://res.cloudinary.test/user-photo.png"
    );
    assert.equal(env.accountCreationLoader.hidden, false);
    assert.equal(
        env.accountCreationLoaderMessage.textContent,
        "Profile saved. Redirecting…"
    );
    assert.equal(
        JSON.parse(env.storage.get("user")).profilePicture,
        "https://res.cloudinary.test/user-photo.png"
    );
    assert.equal(env.redirects.length, 1);
});

test("signup without a profile photo creates the account without an upload", async () => {
    const requests = [];
    let uploads = 0;
    const env = runEditProfileScript({
        isFirstSetup: true,
        pendingSignup: true,
        uploadPhotoImpl: async () => {
            uploads += 1;
            return { secure_url: "https://res.cloudinary.test/user-photo.png" };
        },
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: { _id: "user-4", name: "Jordan", username: "jordan" }
                })
            };
        }
    });

    env.elements.name.value = "Jordan";
    await env.elements.name.dispatch("input");
    env.elements.legalConsent.checked = true;
    await env.elements.legalConsent.dispatch("change");
    await env.elements.profileForm.dispatch("submit");

    assert.deepEqual(
        requests.map(request => request.url),
        ["https://api.example.test/api/auth/complete-signup"]
    );
    assert.equal("profilePicture" in JSON.parse(requests[0].init.body), false);
    assert.equal(uploads, 0);
    assert.equal(env.redirects.length, 1);
});

test("signup stays complete and allows retry when the post-signup photo step fails", async () => {
    const requests = [];
    let uploads = 0;
    const photo = { name: "avatar.png", type: "image/png", size: 1024 };
    const env = runEditProfileScript({
        isFirstSetup: true,
        pendingSignup: true,
        selectedPhoto: photo,
        uploadPhotoImpl: async () => {
            uploads += 1;
            return { secure_url: "https://res.cloudinary.test/user-photo.png" };
        },
        fetchImpl: async (url, init = {}) => {
            requests.push({ url, init });
            if (url.endsWith("/api/profile")) {
                return {
                    ok: false,
                    status: 503,
                    json: async () => ({
                        message: "Photo profile update unavailable."
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: { _id: "user-5", name: "Jordan", username: "jordan" }
                })
            };
        }
    });

    env.elements.name.value = "Jordan";
    await env.elements.name.dispatch("input");
    env.elements.legalConsent.checked = true;
    await env.elements.legalConsent.dispatch("change");
    await env.elements.profileForm.dispatch("submit");

    assert.equal(
        requests[0].url,
        "https://api.example.test/api/auth/complete-signup"
    );
    assert.equal(env.redirects.length, 0);
    assert.match(env.toasts.at(-1).message, /account was created.*retry/i);
    assert.equal(env.profilePictureInput.files[0], photo);
    assert.equal(env.accountCreationLoader.hidden, true);

    await env.elements.profileForm.dispatch("submit");

    assert.equal(
        requests.filter(request =>
            request.url.endsWith("/api/auth/complete-signup")
        ).length,
        1
    );
    assert.equal(
        requests.at(-1).url,
        "https://api.example.test/api/profile/first-details"
    );
    assert.equal(uploads, 2);
    assert.equal(env.redirects.length, 1);
});

test("edit-profile rejects out-of-range age, height, and weight before sending API requests", async () => {
    let putRequests = 0;
    const env = runEditProfileScript({
        isFirstSetup: false,
        fetchImpl: async (_url, init = {}) => {
            if (init.method === "PUT") {
                putRequests += 1;
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    user: {
                        _id: "user-1",
                        name: "Alex",
                        username: "alexfit",
                        age: 25,
                        height: 175,
                        weight: 70
                    }
                })
            };
        }
    });

    await new Promise(resolve => {
        setTimeout(resolve, 0);
    });

    env.elements.age.value = "4";
    await env.elements.profileForm.dispatch("submit");
    assert.equal(putRequests, 0);
    assert.match(
        env.toasts.at(-1).message,
        /Age must be a whole number between 5 and 122/
    );

    env.elements.age.value = "25";
    env.elements.height.value = "273";
    await env.elements.profileForm.dispatch("submit");
    assert.equal(putRequests, 0);
    assert.match(
        env.toasts.at(-1).message,
        /Height must be between 54 and 272 cm/
    );

    env.elements.height.value = "175";
    env.elements.weight.value = "301";
    await env.elements.profileForm.dispatch("submit");
    assert.equal(putRequests, 0);
    assert.match(
        env.toasts.at(-1).message,
        /Weight must be between 14 and 300 kg/
    );
});

test("first-details social links use the profile-style add dialog", async () => {
    const [firstDetailsHtml, styleCss] = await Promise.all([
        readFile(
            new URL("../pages/firstdetails.html", import.meta.url),
            "utf8"
        ),
        readFile(new URL("../assets/css/profiles.css", import.meta.url), "utf8")
    ]);

    assert.match(
        firstDetailsHtml,
        /<button\b(?=[^>]*\bid="add-social-link")(?=[^>]*\baria-label="Add social link")[^>]*>\s*\+\s*<\/button>/s
    );
    assert.doesNotMatch(firstDetailsHtml, />\+ Add<\/button>/);
    assert.ok(
        firstDetailsHtml.indexOf('id="social-links-container"') <
            firstDetailsHtml.indexOf('id="socialDialog"')
    );
    assert.match(
        firstDetailsHtml,
        /id="socialDialog" class="profile-interaction-overlay"/
    );
    assert.match(firstDetailsHtml, /id="socialUrlInput"/);
    assert.match(styleCss, /\.profile-social-dialog\s*\{/);
});

test("first-details opens the social link dialog and saves/removes valid links", () => {
    const createMockNode = (tagName = "div") => {
        const node = {
            tagName,
            className: "",
            type: "",
            name: "",
            value: "",
            textContent: "",
            children: [],
            listeners: {},
            attributes: new Map(),
            focused: false,
            hidden: true,
            open: false,
            disabled: false,
            setAttribute(k, v) {
                this.attributes.set(k, String(v));
            },
            addEventListener(event, fn) {
                (this.listeners[event] ||= []).push(fn);
            },
            dispatch(event) {
                for (const fn of this.listeners[event] || [])
                    fn({ target: this });
            },
            append(...items) {
                for (const item of items) {
                    item.parentNode = this;
                    this.children.push(item);
                }
            },
            appendChild(item) {
                item.parentNode = this;
                this.children.push(item);
            },
            querySelectorAll(sel) {
                return sel === ".social-link-item"
                    ? this.children.filter(c =>
                          c.className.includes("social-link-item")
                      )
                    : [];
            },
            querySelector(sel) {
                return sel === '[name="socialUrl[]"]'
                    ? this.children.find(
                          child => child.name === "socialUrl[]"
                      ) || null
                    : null;
            },
            remove() {
                this.parentNode?.children.splice(
                    this.parentNode.children.indexOf(this),
                    1
                );
            },
            click() {
                this.dispatch("click");
            },
            focus() {
                this.focused = true;
            }
        };
        return node;
    };

    const socialLinksContainer = createMockNode("div");
    const addButton = createMockNode("button");
    const socialLinksCount = createMockNode("small");
    const socialDialog = createMockNode("div");
    const socialUrlInput = createMockNode("input");
    const saveSocialLinkButton = createMockNode("button");
    const consentInput = createMockNode("input");
    const submitButton = createMockNode("button");
    const profileForm = createMockNode("form");
    profileForm.querySelector = sel =>
        sel === 'button[type="submit"]' ? submitButton : null;

    const elements = {
        "social-links-container": socialLinksContainer,
        "add-social-link": addButton,
        "social-links-count": socialLinksCount,
        socialDialog,
        socialUrlInput,
        saveProfileSocial: saveSocialLinkButton,
        legalConsent: consentInput,
        profileForm
    };

    const toasts = [];
    const context = vm.createContext({
        URL,
        window: {
            backend_url: "https://api.example.test",
            location: { href: "/first-details" },
            history: { state: null, pushState() {}, back() {} },
            addEventListener() {},
            alert() {},
            MUSTMAKE: {
                safeSocialUrl(value) {
                    try {
                        const url = new URL(value);
                        return ["http:", "https:"].includes(url.protocol)
                            ? url.href
                            : null;
                    } catch {
                        return null;
                    }
                }
            },
            showToast: (message, options) => toasts.push({ message, options })
        },
        document: {
            body: { id: "firstSetupPage" },
            getElementById: id => elements[id] || null,
            querySelector: () => null,
            createElement: tag => createMockNode(tag),
            addEventListener() {}
        },
        localStorage: {
            getItem: () => null,
            setItem: () => {},
            removeItem: () => {}
        },
        sessionStorage: {
            getItem: key => (key === "pendingSignup" ? "true" : null),
            removeItem: () => {}
        },
        fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
        console
    });

    vm.runInContext(sessionSource, context);
    vm.runInContext(profileDataSource, context);
    vm.runInContext(editProfileSource, context);

    assert.equal(
        socialLinksContainer.querySelectorAll(".social-link-item").length,
        0
    );
    addButton.dispatch("click");
    assert.equal(socialDialog.hidden, false);
    assert.equal(socialUrlInput.focused, true);

    socialUrlInput.value = "javascript:alert(1)";
    saveSocialLinkButton.dispatch("click");
    assert.equal(
        socialLinksContainer.querySelectorAll(".social-link-item").length,
        0
    );
    assert.equal(toasts.at(-1).message, "Enter a valid URL.");

    socialUrlInput.value = "https://example.com/alex";
    saveSocialLinkButton.dispatch("click");
    assert.equal(socialDialog.hidden, true);
    assert.equal(
        socialLinksContainer.querySelectorAll(".social-link-item").length,
        1
    );
    assert.equal(
        socialLinksContainer.children[0].children[1].href,
        "https://example.com/alex"
    );
    assert.equal(socialLinksCount.textContent, "1 of 10 links");

    socialLinksContainer.children[0].children[0].dispatch("click");
    assert.equal(
        socialLinksContainer.querySelectorAll(".social-link-item").length,
        0
    );
    assert.equal(socialLinksCount.textContent, "0 of 10 links");
});
