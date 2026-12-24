(function () {
    "use strict";

    function getProfileUrl(userId) {
        if (userId == null || !String(userId).trim()) return null;
        return `https://www.mustmake.site/user-profile?id=${encodeURIComponent(String(userId))}`;
    }

    function getShareOption(menu, type) {
        const names = {
            whatsapp: "WhatsApp",
            messages: "Messages",
            email: "Email",
            copy: "Copy"
        };
        return (
            menu.querySelector(`[data-profile-share="${type}"]`) ||
            menu.querySelector(`#profileShare${names[type]}`)
        );
    }

    function setShareLinks(menu, profileUrl) {
        if (!menu || !profileUrl) return;

        const links = {
            whatsapp: `https://wa.me/?text=${encodeURIComponent(`Check out my MUSTMAKE profile: ${profileUrl}`)}`,
            messages: `sms:?body=${encodeURIComponent(profileUrl)}`,
            email: `mailto:?subject=${encodeURIComponent("My MUSTMAKE profile")}&body=${encodeURIComponent(profileUrl)}`
        };

        Object.entries(links).forEach(([type, href]) => {
            const link = getShareOption(menu, type);
            if (link) link.href = href;
        });
    }

    async function copyProfileUrl(profileUrl) {
        try {
            if (!window.navigator?.clipboard?.writeText) {
                throw new Error(
                    "Copying the profile link is not supported in this browser."
                );
            }
            await window.navigator.clipboard.writeText(profileUrl);
            window.showToast("Profile link copied.", { type: "success" });
            return true;
        } catch (error) {
            console.error("Profile link copy error:", error);
            window.showToast(
                error.message || "Could not copy the profile link.",
                { type: "error" }
            );
            return false;
        }
    }

    function bindControls({
        button,
        menu,
        getUrl,
        closeButton,
        outsideElements = [],
        initialFocusSelector,
        closeOnBackdrop = false
    }) {
        if (!button || !menu) return;

        function close(restoreFocus = false) {
            menu.hidden = true;
            button.setAttribute("aria-expanded", "false");
            if (restoreFocus) button.focus?.();
        }

        function open() {
            const profileUrl = getUrl();
            if (!profileUrl) return;
            menu.hidden = false;
            button.setAttribute("aria-expanded", "true");
            menu.querySelector(initialFocusSelector)?.focus?.();
        }

        button.addEventListener("click", () => {
            if (menu.hidden) open();
            else close(true);
        });

        getShareOption(menu, "copy")?.addEventListener("click", async () => {
            const profileUrl = getUrl();
            if (!profileUrl) return;
            if (await copyProfileUrl(profileUrl)) close(true);
        });

        ["whatsapp", "messages", "email"].forEach(type => {
            getShareOption(menu, type)?.addEventListener("click", () =>
                close()
            );
        });

        closeButton?.addEventListener("click", () => close(true));
        menu.addEventListener("click", event => {
            if (closeOnBackdrop && event.target === menu) close(true);
        });

        document.addEventListener("click", event => {
            if (menu.hidden) return;
            const inside =
                button.contains(event.target) ||
                menu.contains(event.target) ||
                outsideElements.some(element => element?.contains(event.target));
            if (!inside) close();
        });

        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && !menu.hidden) close(true);
        });
    }

    window.MUSTMAKE = window.MUSTMAKE || {};
    window.MUSTMAKE.profileSharing = Object.freeze({
        getProfileUrl,
        setShareLinks,
        bindControls
    });
})();
