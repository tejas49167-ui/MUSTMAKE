const safeSocialUrl = window.MUSTMAKE.safeSocialUrl;
const profileSessionCache = window.MUSTMAKE.sessionCache;
const profileSharing = window.MUSTMAKE.profileSharing;
const profileDataHelpers = window.MUSTMAKE.profileData;
const profileShareActions = document.getElementById("profileShareActions");
const profileShareButton = profileShareActions?.querySelector(
    ".public-profile-share-button"
);
const profileShareMenu = document.getElementById("profileShareMenu");

function optimizeCloudinaryImage(url) {
    if (!url) return url;
    return url.replace(
        /(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(?![^/]*\b(?:f_auto|q_auto)\b)/,
        "$1f_auto,q_auto,w_400,c_limit/"
    );
}

function getProfileCacheKey() {
    const user = window.MUSTMAKE.readCachedUser();
    const userId = user?._id ?? user?.id;
    return userId == null
        ? null
        : `mustmake_profile_${encodeURIComponent(String(userId))}`;
}

function readProfileCache() {
    const key = getProfileCacheKey();
    if (!key) return null;
    const data = profileSessionCache.read(key, "profile");
    return data?.user && typeof data.user === "object" ? data : null;
}

function writeProfileCache(data) {
    const key = getProfileCacheKey();
    profileSessionCache.write(key, data, "profile");
}

let profileData = null;

profileSharing.bindControls({
    button: profileShareButton,
    menu: profileShareMenu,
    getUrl: () => {
        const user = profileData?.user;
        return profileSharing.getProfileUrl(user?._id ?? user?.id);
    },
    closeButton: document.getElementById("closeProfileShare"),
    outsideElements: [profileShareActions],
    initialFocusSelector: ".profile-share-option",
    closeOnBackdrop: true
});

function renderProfile(data) {
    profileData = data;
    const user = data.user;
    document.getElementById("profileNameEdit").textContent = user.name;
    document.getElementById("profileNameEdit").disabled = false;
    document.getElementById("profileUsername").textContent =
        `@${user.username}`;

    const userId = user._id ?? user.id;
    const profileUrl = profileSharing.getProfileUrl(userId);
    if (profileShareActions && profileUrl) {
        profileSharing.setShareLinks(profileShareMenu, profileUrl);
        profileShareActions.hidden = false;
    } else if (profileShareActions) {
        profileShareActions.hidden = true;
    }

    const { age, hasAge, hasHeight, hasWeight } =
        profileDataHelpers.getMetrics(user);
    document.getElementById("profileAge").textContent = hasAge ? age : "";
    document.getElementById("profileAgeSection").hidden = !hasAge;

    document.getElementById("profileHeight").textContent = hasHeight
        ? user.height
        : "";
    document.getElementById("profileHeightSection").hidden = !hasHeight;

    document.getElementById("profileWeight").textContent = hasWeight
        ? user.weight
        : "";
    document.getElementById("profileWeightSection").hidden = !hasWeight;

    const hasProfileDetails = hasAge || hasHeight || hasWeight;
    document.getElementById("profileDetails").hidden = !hasProfileDetails;
    document.getElementById("profileIs").hidden = !hasProfileDetails;
    document.querySelectorAll("[data-profile-metric]").forEach(button => {
        button.disabled = false;
    });

    const photo = document.getElementById("profilePhoto");
    photo.src = user.profilePicture
        ? optimizeCloudinaryImage(user.profilePicture)
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&size=200`;
    document.getElementById("profilePhotoButton").disabled = false;

    const socialLinks = profileDataHelpers.getSocialLinks(user.socials);
    displaySocials(socialLinks);
    document.getElementById("addProfileSocial").disabled =
        socialLinks.filter(Boolean).length >= 10;
}

async function loadProfile() {
    const cachedProfile = readProfileCache();
    if (cachedProfile) renderProfile(cachedProfile);

    try {
        const response = await fetch(`${window.backend_url}/api/profile`);

        const data = await response.json().catch(() => null);

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        if (!response.ok) {
            throw new Error(
                data?.message ||
                    `Could not load profile (HTTP ${response.status}).`
            );
        }

        writeProfileCache(data);
        renderProfile(data);
    } catch (error) {
        console.error(error);
        window.showToast(
            cachedProfile
                ? "Could not refresh your profile. Showing saved details."
                : "Your profile could not be loaded.",
            {
                type: cachedProfile ? "warning" : "error",
                action: { label: "Try again", onClick: loadProfile }
            }
        );
    }
}

function displaySocials(links) {
    const container = document.getElementById("socialLinks");
    container.innerHTML = "";

    if (!links.length) {
        container.textContent = "";
        return;
    }

    let found = false;

    links.forEach(value => {
        const href = safeSocialUrl(value);
        if (href) {
            found = true;
            const link = document.createElement("a");
            link.href = href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = href;
            link.title = href;
            container.appendChild(link);
        }
    });

    if (!found) {
        container.textContent = "";
    }
}

window.MUSTMAKE.profilePage = {
    getData: () => profileData,
    render: renderProfile,
    writeCache: writeProfileCache
};

loadProfile();
