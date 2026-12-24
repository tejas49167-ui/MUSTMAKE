import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const [authMechanicsSource, authSource, signupSource] = await Promise.all([
    readFile(
        new URL("../js/shared/auth-mechanics.js", import.meta.url),
        "utf8"
    ),
    readFile(new URL("../js/features/auth/auth.js", import.meta.url), "utf8"),
    readFile(new URL("../js/features/auth/signup.js", import.meta.url), "utf8")
]);

function makeStorage() {
    const values = new Map();
    return {
        getItem: key => (values.has(key) ? values.get(key) : null),
        setItem: (key, val) => values.set(key, String(val)),
        removeItem: key => values.delete(key)
    };
}

function createElement(extra = {}) {
    const listeners = new Map();
    const classes = new Set();
    const attributes = new Map();
    const el = {
        hidden: Boolean(extra.hidden),
        disabled: Boolean(extra.disabled),
        value: extra.value || "",
        textContent: extra.textContent || "",
        dataset: { ...(extra.dataset || {}) },
        focused: false,
        selected: false,
        classList: {
            toggle(name, force) {
                if (force === undefined) {
                    if (classes.has(name)) classes.delete(name);
                    else classes.add(name);
                    return classes.has(name);
                }
                if (force) classes.add(name);
                else classes.delete(name);
                return Boolean(force);
            },
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            contains: name => classes.has(name)
        },
        setAttribute: (name, val) => attributes.set(name, String(val)),
        addEventListener: (type, fn) => {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        focus() {
            el.focused = true;
        },
        select() {
            el.selected = true;
        },
        async emit(type, event = {}) {
            event.target ??= el;
            event.preventDefault ??= () => {
                event.defaultPrevented = true;
            };
            for (const fn of listeners.get(type) || []) {
                await fn(event);
            }
        }
    };
    return el;
}

function createToastTracker() {
    const toasts = [];
    const makeToast = (message, opts = {}) => {
        const entry = {
            message,
            type: opts.type || "info",
            element: {
                isConnected: true,
                classList: { contains: () => false }
            },
            dismiss() {
                entry.dismissed = true;
            },
            update(nextMessage, nextOpts = {}) {
                entry.message = nextMessage;
                entry.type = nextOpts.type || entry.type;
                toasts.push({ message: nextMessage, type: entry.type });
            }
        };
        toasts.push({ message, type: entry.type });
        return entry;
    };
    return { toasts, showToast: makeToast };
}

test("login OTP stays on the verification step when user enters an invalid code and lets them retry", async () => {
    const submitLoginButton = createElement();
    const submitOtpButton = createElement();
    const loginForm = createElement({ hidden: false });
    loginForm.querySelector = sel =>
        sel === 'button[type="submit"]' ? submitLoginButton : null;
    const otpLoginVerifyForm = createElement({ hidden: true });
    otpLoginVerifyForm.querySelector = sel =>
        sel === 'button[type="submit"]' ? submitOtpButton : null;

    const passwordModeBtn = createElement({
        dataset: { loginMode: "password" }
    });
    const otpModeBtn = createElement({ dataset: { loginMode: "otp" } });

    const elements = {
        loginForm,
        otpLoginVerifyForm,
        login: createElement({ value: "tejas@example.test" }),
        loginLabel: createElement(),
        password: createElement(),
        loginPasswordGroup: createElement(),
        passwordLabel: createElement(),
        loginSubmitButton: submitLoginButton,
        loginRestrictionStatus: createElement({ hidden: true }),
        otpLoginEmailLabel: createElement(),
        loginOtp: createElement(),
        loginOtpResend: createElement(),
        loginOtpResendStatus: createElement({ hidden: true }),
        changeOtpLoginEmail: createElement(),
        googleLoginLink: null,
        signupLink: null
    };

    const sessionStorage = makeStorage();
    const { toasts, showToast } = createToastTracker();
    const savedUsers = [];
    const redirects = [];
    const intervals = [];

    const fetchCalls = [];
    const fetch = async (url, init = {}) => {
        fetchCalls.push({
            url,
            body: init.body ? JSON.parse(init.body) : null
        });
        if (url.endsWith("/api/auth/login-rate-limit")) {
            return {
                ok: true,
                status: 200,
                json: async () => ({ restricted: false })
            };
        }
        if (url.endsWith("/api/auth/send-otp")) {
            return {
                ok: true,
                status: 202,
                json: async () => ({
                    success: true,
                    sentAt: 1_700_000_000_000,
                    challengeToken: "login-challenge-1"
                })
            };
        }
        if (url.endsWith("/api/auth/verify-otp")) {
            const payload = JSON.parse(init.body);
            if (payload.otp === "000000") {
                return {
                    ok: false,
                    status: 401,
                    json: async () => ({ message: "Invalid or expired code." })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    user: { id: "u1", username: "tejas" }
                })
            };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };

    const document = {
        visibilityState: "visible",
        body: { classList: createElement().classList },
        getElementById: id => elements[id] || null,
        querySelectorAll: sel =>
            sel === "[data-login-mode]" ? [passwordModeBtn, otpModeBtn] : [],
        addEventListener: () => {}
    };
    const window = {
        backend_url: "https://api.example.test",
        location: { search: "", replace: () => {} },
        sessionStorage,
        fetch,
        showToast,
        saveAuthenticatedSession: user => savedUsers.push(user),
        redirectAfterAuthentication: user => redirects.push(user),
        MUSTMAKE: {
            updateOrShowToast(toast, message, options = {}) {
                if (toast?.element?.isConnected) {
                    toast.update(message, options);
                    return toast;
                }
                return showToast(message, options);
            }
        },
        setInterval: fn => {
            const token = { fn };
            intervals.push(token);
            return token;
        },
        clearInterval: () => {},
        addEventListener: () => {}
    };

    const context = vm.createContext({
        window,
        document,
        sessionStorage,
        fetch,
        URLSearchParams,
        setInterval: window.setInterval,
        clearInterval: window.clearInterval,
        console: { log() {}, warn() {}, error() {} }
    });
    vm.runInContext(authMechanicsSource, context);
    vm.runInContext(authSource, context);

    // 1. Send login OTP -> enters OTP verification screen.
    await otpModeBtn.emit("click");
    elements.login.value = "tejas@example.test";
    await loginForm.emit("submit");
    assert.equal(loginForm.hidden, true);
    assert.equal(otpLoginVerifyForm.hidden, false);
    assert.equal(
        sessionStorage.getItem("pendingLoginOtpChallenge"),
        "login-challenge-1"
    );

    // 2. Submitting a wrong OTP keeps the user on otpLoginVerifyForm to retry.
    elements.loginOtp.value = "000000";
    await otpLoginVerifyForm.emit("submit");
    assert.equal(otpLoginVerifyForm.hidden, false);
    assert.equal(loginForm.hidden, true);
    assert.equal(
        sessionStorage.getItem("pendingLoginOtpEmail"),
        "tejas@example.test"
    );
    assert.equal(
        sessionStorage.getItem("pendingLoginOtpChallenge"),
        "login-challenge-1"
    );
    assert.equal(elements.loginOtp.selected, true);
    assert.equal(elements.loginOtp.focused, true);
    assert.equal(submitOtpButton.disabled, false);
    assert.equal(toasts.at(-1).type, "error");
    assert.equal(toasts.at(-1).message, "Invalid or expired code.");

    // 3. Entering the right OTP on the next try completes login.
    elements.loginOtp.value = "123456";
    await otpLoginVerifyForm.emit("submit");
    assert.equal(savedUsers.length, 1);
    assert.equal(redirects.length, 1);
    window.authMechanics = context.window.authMechanics;
});

test("signup OTP stays on the verification step when user enters an invalid code and lets them retry", async () => {
    const submitSignupButton = createElement();
    const submitOtpButton = createElement();
    const signupForm = createElement({ hidden: false });
    signupForm.querySelector = sel =>
        sel === 'button[type="submit"]' ? submitSignupButton : null;
    const signupOtpForm = createElement({ hidden: true });
    signupOtpForm.querySelector = sel =>
        sel === 'button[type="submit"]' ? submitOtpButton : null;

    const elements = {
        loginLink: null,
        googleSignupLink: null,
        signupForm,
        signupOtpForm,
        signupResend: createElement(),
        signupResendStatus: createElement({ hidden: true }),
        signupOtpEmail: createElement(),
        signupOtp: createElement(),
        editSignupDetails: createElement(),
        username: createElement({ value: "tejas" }),
        email: createElement({ value: "tejas@example.test" }),
        password: createElement({ value: "StrongPassword123!" })
    };

    const sessionStorage = makeStorage();
    const { toasts, showToast } = createToastTracker();
    const redirects = [];

    const fetch = async (url, init = {}) => {
        if (url.endsWith("/api/auth/send-otp")) {
            return {
                ok: true,
                status: 202,
                json: async () => ({
                    success: true,
                    sentAt: 1_700_000_000_000,
                    challengeToken: "signup-challenge-1"
                })
            };
        }
        if (url.endsWith("/api/auth/verify-otp")) {
            const payload = JSON.parse(init.body);
            if (payload.otp === "000000") {
                return {
                    ok: false,
                    status: 401,
                    json: async () => ({ message: "Invalid or expired code." })
                };
            }
            if (payload.otp === "999999") {
                return {
                    ok: false,
                    status: 409,
                    json: async () => ({
                        message:
                            "An account with this email already exists. Please log in."
                    })
                };
            }
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    pendingSignup: true
                })
            };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };

    const document = {
        body: { classList: createElement().classList },
        getElementById: id => elements[id] || null
    };
    const window = {
        backend_url: "https://api.example.test",
        location: { replace: url => redirects.push(url) },
        sessionStorage,
        fetch,
        showToast,
        saveAuthenticatedSession: () => {},
        redirectAfterAuthentication: () => {},
        MUSTMAKE: {
            updateOrShowToast(toast, message, options = {}) {
                if (toast?.element?.isConnected) {
                    toast.update(message, options);
                    return toast;
                }
                return showToast(message, options);
            }
        },
        setInterval: () => ({}),
        clearInterval: () => {},
        addEventListener: () => {}
    };

    const context = vm.createContext({
        window,
        document,
        sessionStorage,
        fetch,
        setInterval: window.setInterval,
        clearInterval: window.clearInterval,
        console: { log() {}, warn() {}, error() {} }
    });
    vm.runInContext(authMechanicsSource, context);
    vm.runInContext(signupSource, context);

    // 1. Submit signup form -> advances to OTP verification screen.
    await signupForm.emit("submit");
    assert.equal(signupForm.hidden, true);
    assert.equal(signupOtpForm.hidden, false);
    assert.equal(
        sessionStorage.getItem("pendingSignupOtpChallenge"),
        "signup-challenge-1"
    );

    // 2. Wrong OTP stays on signupOtpForm so user can enter again.
    elements.signupOtp.value = "000000";
    await signupOtpForm.emit("submit");
    assert.equal(signupOtpForm.hidden, false);
    assert.equal(signupForm.hidden, true);
    assert.equal(
        sessionStorage.getItem("pendingSignupEmail"),
        "tejas@example.test"
    );
    assert.equal(
        sessionStorage.getItem("pendingSignupOtpChallenge"),
        "signup-challenge-1"
    );
    assert.equal(elements.signupOtp.selected, true);
    assert.equal(elements.signupOtp.focused, true);
    assert.equal(submitOtpButton.disabled, false);
    assert.equal(toasts.at(-1).type, "error");
    assert.equal(toasts.at(-1).message, "Invalid or expired code.");

    // 3. Valid OTP on retry advances to /first-details.
    elements.signupOtp.value = "123456";
    await signupOtpForm.emit("submit");
    assert.deepEqual(redirects, ["/first-details"]);

    // 4. Genuine 409 conflict still returns user cleanly to signupForm.
    await signupForm.emit("submit");
    elements.signupOtp.value = "999999";
    await signupOtpForm.emit("submit");
    assert.equal(signupOtpForm.hidden, true);
    assert.equal(signupForm.hidden, false);
});
