const isLocalFrontend = ["localhost", "127.0.0.1"].includes(
    window.location.hostname
);
window.backend_url = isLocalFrontend
    ? `http://${window.location.hostname}:4000`
    : "";
window.frontend_url = window.location.origin;

try {
    localStorage.removeItem("token");
} catch (error) {
    console.warn("Could not clear the legacy authentication token.", error);
}

const SLOW_API_THRESHOLD_MS = 1500;
const originalFetch = window.fetch.bind(window);
const apiOrigin = new URL(window.backend_url || "/", window.location.href)
    .origin;
window.fetch = function (input, init = {}) {
    const requestUrl = input instanceof Request ? input.url : input;
    const url = new URL(requestUrl, window.location.href);
    if (url.origin !== apiOrigin || !url.pathname.startsWith("/api/")) {
        return originalFetch(input, init);
    }

    const headers = new Headers(
        input instanceof Request ? input.headers : undefined
    );
    new Headers(init.headers).forEach((value, name) =>
        headers.set(name, value)
    );
    headers.delete("Authorization");

    const fetchInit = {
        ...init,
        credentials: "include",
        headers
    };

    const networkToast = window.MUSTMAKE?.networkToast;
    if (typeof setTimeout !== "function" || !networkToast) {
        return originalFetch(input, fetchInit);
    }

    let isSlow = false;
    const slowTimer = setTimeout(() => {
        isSlow = true;
        networkToast.beginSlowRequest();
    }, SLOW_API_THRESHOLD_MS);

    const cleanup = () => {
        if (typeof clearTimeout === "function") {
            clearTimeout(slowTimer);
        }
        if (isSlow) {
            networkToast.endSlowRequest();
        }
    };

    try {
        return originalFetch(input, fetchInit).finally(cleanup);
    } catch (error) {
        cleanup();
        throw error;
    }
};
