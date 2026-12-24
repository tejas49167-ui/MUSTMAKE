const googleAuthPending = (() => {
    try {
        return (
            sessionStorage.getItem("mustmake_google_auth_pending") === "true"
        );
    } catch {
        return false;
    }
})();

function enforceAuth() {
    try {
        if (window.MUSTMAKE.hasSignedInUser()) return;

        if (typeof document !== "undefined" && document.documentElement) {
            document.documentElement.hidden = true;
        }
        window.location.replace(
            window.MUSTMAKE.isAccountDeleted()
                ? "/"
                : googleAuthPending
                  ? "/google-callback"
                  : "/"
        );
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
