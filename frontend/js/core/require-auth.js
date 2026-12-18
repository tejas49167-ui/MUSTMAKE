const googleAuthPending = (() => {
    try {
        return sessionStorage.getItem("mustmake_google_auth_pending") === "true";
    } catch {
        return false;
    }
})();

function enforceAuth() {
    try {
        const isAuthenticated = Boolean(
            JSON.parse(localStorage.getItem("user") || "null")
        );
        if (isAuthenticated) {
            try {
                sessionStorage.removeItem("mustmake_account_deleted");
            } catch {
                // Ignore storage access failures.
            }
            return;
        }

        let accountDeleted = false;
        try {
            accountDeleted = sessionStorage.getItem("mustmake_account_deleted") === "true";
        } catch {
            accountDeleted = false;
        }

        if (typeof document !== "undefined" && document.documentElement) {
            document.documentElement.hidden = true;
        }
        window.location.replace(accountDeleted ? "/" : (googleAuthPending ? "/google-callback" : "/"));
    } catch {
        window.location.replace(googleAuthPending ? "/google-callback" : "/");
    }
}

enforceAuth();
window.addEventListener?.("pageshow", event => {
    if (event?.persisted) {
        enforceAuth();
    }
});
