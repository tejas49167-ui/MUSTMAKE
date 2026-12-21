(() => {
    let user = null;
    let pendingSignup = false;

    try {
        user = JSON.parse(localStorage.getItem("user") || "null");
    } catch {
        user = null;
    }

    try {
        pendingSignup = sessionStorage.getItem("pendingSignup") === "true";
    } catch {
        pendingSignup = false;
    }

    const redirectTo = user
        ? "/today"
        : pendingSignup
            ? null
            : "/";

    if (!redirectTo) return;

    if (document.documentElement) {
        document.documentElement.hidden = true;
    }
    window.location.replace(redirectTo);
})();
