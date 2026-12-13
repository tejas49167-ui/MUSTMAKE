(function () {
    "use strict";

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
})();
