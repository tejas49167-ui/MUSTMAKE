(function () {
    "use strict";

    const ACCOUNT_DELETED_KEY = "mustmake_account_deleted";
    const POST_DELETE_GUARD_STATE = "mustmakePostDeleteGuard";
    const ACCOUNT_PROTECTED_PATHS = new Set([
        "/today",
        "/profile",
        "/edit-profile",
        "/history",
        "/competition",
        "/first-details",
        "/settings",
        "/settings/delete-account"
    ]);
    let popstateGuardBound = false;

    function getSessionStorage() {
        try {
            if (window.sessionStorage) return window.sessionStorage;
            if (typeof sessionStorage !== "undefined") return sessionStorage;
        } catch {
            // Ignore storage access failures.
        }
        return null;
    }

    function normalizePath(pathname) {
        if (typeof pathname !== "string") return "";
        return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
    }

    function isPendingSignup() {
        try {
            return getSessionStorage()?.getItem?.("pendingSignup") === "true";
        } catch {
            return false;
        }
    }

    window.MUSTMAKE = window.MUSTMAKE || {};
    window.MUSTMAKE.readCachedUser = function () {
        try {
            return JSON.parse(localStorage.getItem("user") || "null");
        } catch {
            return null;
        }
    };
    window.MUSTMAKE.hasSignedInUser = function () {
        return Boolean(window.MUSTMAKE.readCachedUser());
    };
    window.MUSTMAKE.markAccountDeleted = function () {
        try {
            getSessionStorage()?.setItem?.(ACCOUNT_DELETED_KEY, "true");
        } catch {
            // Ignore storage access failures.
        }
    };
    window.MUSTMAKE.clearAccountDeleted = function () {
        try {
            getSessionStorage()?.removeItem?.(ACCOUNT_DELETED_KEY);
        } catch {
            // Ignore storage access failures.
        }
    };
    window.MUSTMAKE.isAccountDeleted = function () {
        try {
            return getSessionStorage()?.getItem?.(ACCOUNT_DELETED_KEY) === "true";
        } catch {
            return false;
        }
    };
    window.MUSTMAKE.clearSession = function () {
        window.clearPrivateCaches?.();
        localStorage.removeItem("user");
    };
    window.MUSTMAKE.logout = async function (options = {}) {
        const normalized = typeof options === "boolean"
            ? { reload: !options }
            : typeof options === "string"
                ? { redirectTo: options }
                : (options || {});
        const {
            redirectTo = "/login",
            replace = false,
            reload = false
        } = normalized;
        const baseUrl = window.backend_url || "";
        const fetchFn = typeof window.fetch === "function"
            ? window.fetch.bind(window)
            : fetch;

        try {
            const response = await fetchFn(`${baseUrl}/api/auth/logout`, {
                method: "POST",
                credentials: "include"
            });
            if (response && !response.ok && response.status !== 401) {
                console.warn("Could not end the server session.", response.status);
            }
        } catch (error) {
            console.warn("Could not end the server session.", error);
        } finally {
            window.MUSTMAKE.clearSession();
            if (reload) {
                window.location.reload();
            } else if (replace) {
                window.location.replace(redirectTo);
            } else {
                window.location.href = redirectTo;
            }
        }
    };

    function pushHomeGuardState() {
        if (!window.history?.pushState) return;
        const href = window.location?.href || "/";
        window.history.pushState(
            { ...(window.history?.state || {}), [POST_DELETE_GUARD_STATE]: true },
            "",
            href
        );
    }

    function guardPostDeleteNavigation() {
        if (window.MUSTMAKE.hasSignedInUser() || isPendingSignup()) {
            window.MUSTMAKE.clearAccountDeleted();
            return;
        }

        if (!window.MUSTMAKE.isAccountDeleted()) return;

        const path = normalizePath(window.location?.pathname);
        if (path === "/") {
            if (!window.history?.state?.[POST_DELETE_GUARD_STATE]) {
                pushHomeGuardState();
            }
            if (!popstateGuardBound) {
                popstateGuardBound = true;
                window.addEventListener?.("popstate", () => {
                    if (
                        !window.MUSTMAKE.hasSignedInUser() &&
                        window.MUSTMAKE.isAccountDeleted() &&
                        normalizePath(window.location?.pathname) === "/"
                    ) {
                        pushHomeGuardState();
                    }
                });
            }
            return;
        }

        if (ACCOUNT_PROTECTED_PATHS.has(path)) {
            if (typeof document !== "undefined" && document.documentElement) {
                document.documentElement.hidden = true;
            }
            window.location?.replace?.("/");
        }
    }

    guardPostDeleteNavigation();
    window.addEventListener?.("pageshow", () => {
        guardPostDeleteNavigation();
    });
})();
