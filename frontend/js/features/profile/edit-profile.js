const profilePictureInput = document.getElementById("profilePicture");
const photoPreview = document.getElementById("photoPreview");
const ageInput = document.getElementById("age");
const heightInput = document.getElementById("height");
const weightInput = document.getElementById("weight");
const nameInput = document.getElementById("name");
const usernameInput = document.getElementById("username");
const consentInput = document.getElementById("legalConsent");
const socialLinksContainer = document.getElementById("social-links-container");
const addSocialLinkButton = document.getElementById("add-social-link");
const socialLinksCount = document.getElementById("social-links-count");
const profileForm = document.getElementById("profileForm");
const submitButton = profileForm?.querySelector('button[type="submit"]');
const isFirstSetupPage =
    document.body.id === "firstSetupPage" || Boolean(consentInput);
const maxSocialLinks = 10;
const pendingSignup = sessionStorage.getItem("pendingSignup") === "true";
let profileLoaded = pendingSignup;
let profileSaving = false;
let profileSaved = false;

function updateSubmitButton() {
    if (!submitButton) return;
    const missingName = Boolean(nameInput && !nameInput.value.trim());
    const missingConsent = Boolean(consentInput && !consentInput.checked);
    submitButton.disabled =
        profileSaving ||
        profileSaved ||
        !profileLoaded ||
        missingName ||
        missingConsent;
}

if (!isFirstSetupPage && !pendingSignup) {
    const cachedUser = window.MUSTMAKE?.readCachedUser?.();
    if (cachedUser) {
        if (nameInput && !nameInput.value) {
            nameInput.value = cachedUser.name || "";
        }
        if (usernameInput && !usernameInput.value && cachedUser.username) {
            usernameInput.value = `@${cachedUser.username}`;
        }
    }
}

nameInput?.addEventListener("input", updateSubmitButton);
consentInput?.addEventListener("change", updateSubmitButton);
updateSubmitButton();

function updateSocialLinksCount() {
    if (!socialLinksContainer || !socialLinksCount || !addSocialLinkButton) return;
    const count = getSocialLinksCount();
    socialLinksCount.textContent = `${count} of ${maxSocialLinks} links`;
    addSocialLinkButton.disabled = count >= maxSocialLinks;
}

function getSocialLinksCount() {
    return socialLinksContainer?.querySelectorAll(".social-link-item").length || 0;
}

function addSocialLink(url = "") {
    if (!socialLinksContainer) return;
    if (getSocialLinksCount() >= maxSocialLinks) return;

    const item = document.createElement("div");
    item.className = "social-link-item";

    const urlInput = document.createElement("input");
    urlInput.type = "url";
    urlInput.name = "socialUrl[]";
    urlInput.placeholder = "https://example.com/you";
    urlInput.value = url;
    urlInput.setAttribute("aria-label", "Social link URL");

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-social-link";
    removeButton.setAttribute("aria-label", "Remove social link");
    removeButton.textContent = "×";
    removeButton.addEventListener("click", () => {
        item.remove();
        updateSocialLinksCount();
    });

    item.append(urlInput, removeButton);
    socialLinksContainer.appendChild(item);
    updateSocialLinksCount();
    urlInput.focus();
}

addSocialLinkButton?.addEventListener("click", () => addSocialLink());
updateSocialLinksCount();

profilePictureInput?.addEventListener("change", () => {
    const file = profilePictureInput.files[0];
    if (!file) return;

    try {
        window.MUSTMAKE.validateCloudinaryImage(file);
    } catch (error) {
        window.showToast(error.message, { type: "warning" });
        profilePictureInput.value = "";
        return;
    }

    const reader = new FileReader();
    reader.onload = event => {
        photoPreview.src = event.target.result;
    };
    reader.readAsDataURL(file);
});

async function loadProfile() {
    try {
        const response = await fetch(`${window.backend_url}/api/profile`);

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.message || "Could not load profile.");
        }

        const user = data.user;

        if (usernameInput) {
            usernameInput.value = user.username ? `@${user.username}` : "";
        }

        if (nameInput) {
            nameInput.value = isFirstSetupPage && user.name === user.username
                ? ""
                : user.name || "";
        }

        ageInput.value = user.age ?? "";

        if (heightInput) heightInput.value = user.height ?? "";
        if (weightInput) weightInput.value = user.weight ?? "";

        if (photoPreview) {
            if (user.profilePicture) {
                photoPreview.src = user.profilePicture;
            } else {
                photoPreview.src =
                    "https://ui-avatars.com/api/?name=" +
                    encodeURIComponent(user.name) +
                    "&size=200";
            }
        }

        if (socialLinksContainer) {
            const savedSocialLinks = (Array.isArray(user.socials)
                ? user.socials
                : Object.values(user.socials || {}))
                .filter(url => typeof url === "string" && url.trim())
                .slice(0, maxSocialLinks);
            socialLinksContainer.replaceChildren();
            if (savedSocialLinks.length) {
                savedSocialLinks.forEach(url => addSocialLink(url));
            }
        }
        profileLoaded = true;
        updateSubmitButton();
    } catch (error) {
        console.error(error);
        window.showToast("Your profile details could not be loaded.", {
            type: "error",
            action: { label: "Try again", onClick: loadProfile }
        });
    }
}

profileForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (profileSaving || !profileLoaded) return;
    profileSaving = true;
    updateSubmitButton();
    const saveToast = window.showToast("Saving your profile…", { type: "loading" });

    try {
        const name = nameInput?.value.trim();
        if (nameInput && (!name || name.length > 100)) {
            throw new Error("Please enter a name between 1 and 100 characters.");
        }

        const payload = {
            age: ageInput.value,
            height: heightInput ? heightInput.value : "",
            weight: weightInput ? weightInput.value : ""
        };

        if (consentInput) {
            payload.legalConsent = Boolean(consentInput.checked);
        }

        if (nameInput) {
            payload.name = name;
        }

        if (socialLinksContainer) {
            const socialLinks = [];
            for (const item of socialLinksContainer.querySelectorAll(".social-link-item")) {
                const url = item.querySelector('[name="socialUrl[]"]').value.trim();
                if (url) socialLinks.push(url);
            }
            if (socialLinks.length > maxSocialLinks) {
                throw new Error(`You can add up to ${maxSocialLinks} social links.`);
            }
            payload.socials = socialLinks;
        }

        const selectedPhoto = profilePictureInput?.files?.[0];
        if (selectedPhoto) {
            const uploadResult = await window.MUSTMAKE.uploadCloudinaryImage(selectedPhoto);
            payload.profilePicture = uploadResult.secure_url;
        }

        const profileEndpoint = pendingSignup
            ? "/api/auth/complete-signup"
            : isFirstSetupPage
                ? "/api/profile/first-details"
                : "/api/profile";
        const response = await fetch(`${window.backend_url}${profileEndpoint}`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        if (!response.ok) {
            throw new Error(data.message || "Could not save profile.");
        }

        profileSaved = true;
        if (pendingSignup) {
            sessionStorage.removeItem("pendingSignup");
            window.saveAuthenticatedSession(data.user);
        } else {
            window.clearPrivateCaches?.();
            const storedUser = window.MUSTMAKE?.readCachedUser?.();
            const storedId = storedUser?._id ?? storedUser?.id;
            const updatedId = data.user?._id ?? data.user?.id;
            const mergedUser =
                storedUser &&
                storedId != null &&
                updatedId != null &&
                String(storedId) === String(updatedId)
                    ? { ...storedUser, ...data.user }
                    : data.user;
            localStorage.setItem("user", JSON.stringify(mergedUser));
        }

        saveToast?.dismiss();
        window.queueToast("Profile saved.", "success");
        setTimeout(() => {
            if (isFirstSetupPage && typeof window.redirectAfterFirstDetails === "function") {
                window.redirectAfterFirstDetails();
                return;
            }
            window.location.href = "/today";
        }, 700);
    } catch (error) {
        console.error(error);
        saveToast?.update(error.message || "Could not save profile.", { type: "error" });
    } finally {
        profileSaving = false;
        updateSubmitButton();
    }
});

if (!pendingSignup) {
    loadProfile();
}
