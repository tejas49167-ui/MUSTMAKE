(() => {
    const user = (() => {
        try {
            return JSON.parse(localStorage.getItem("user") || "null");
        } catch {
            return null;
        }
    })();
    const pendingSignup = (() => {
        try {
            return sessionStorage.getItem("pendingSignup") === "true";
        } catch {
            return false;
        }
    })();

    const redirectTo = user ? "/today" : pendingSignup ? null : "/";

    if (!redirectTo) return;

    if (document.documentElement) {
        document.documentElement.hidden = true;
    }
    window.location.replace(redirectTo);
})();
