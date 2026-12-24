(function () {
    "use strict";

    function hasValue(value) {
        return (
            value !== null &&
            value !== undefined &&
            String(value).trim() !== ""
        );
    }

    function getMetrics(user) {
        const age = Number.isInteger(user.age) ? user.age : null;
        return {
            age,
            hasAge: age !== null,
            hasHeight: hasValue(user.height),
            hasWeight: hasValue(user.weight)
        };
    }

    function getSocialLinks(socials) {
        return Array.isArray(socials) ? socials : Object.values(socials || {});
    }

    window.MUSTMAKE = window.MUSTMAKE || {};
    window.MUSTMAKE.profileData = Object.freeze({
        getMetrics,
        getSocialLinks
    });
})();
