(() => {
    "use strict";

    function checkPostDeleteAccess() {
        try {
            const hasUser = Boolean(
                JSON.parse(localStorage.getItem("user") || "null")
            );
            if (hasUser || sessionStorage.getItem("pendingSignup") === "true") {
                sessionStorage.removeItem("mustmake_account_deleted");
                return;
            }
            if (sessionStorage.getItem("mustmake_account_deleted") === "true") {
                if (document.documentElement) {
                    document.documentElement.hidden = true;
                }
                window.location.replace("/");
            }
        } catch {
            // Ignore storage access failures.
        }
    }

    checkPostDeleteAccess();
    window.addEventListener?.("pageshow", event => {
        if (event?.persisted) {
            checkPostDeleteAccess();
        }
    });
})();
