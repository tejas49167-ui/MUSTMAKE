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
const socialDialog = document.getElementById("socialDialog");
const socialUrlInput = document.getElementById("socialUrlInput");
const saveSocialLinkButton = document.getElementById("saveProfileSocial");
const safeSocialUrl = window.MUSTMAKE?.safeSocialUrl;
const profileDataHelpers = window.MUSTMAKE?.profileData;
const profileForm = document.getElementById("profileForm");
const submitButton = profileForm?.querySelector('button[type="submit"]');
const accountCreationLoader = document.getElementById("accountCreationLoader");
const accountCreationLoaderMessage = document.getElementById(
    "accountCreationLoaderMessage"
);
const isFirstSetupPage =
    document.body.id === "firstSetupPage" || Boolean(consentInput);
const maxSocialLinks = 10;
const PROFILE_LIMITS = {
    nameMin: 1,
    nameMax: 100,
    ageMin: 5,
    ageMax: 122,
    heightMin: 54,
    heightMax: 272,
    weightMin: 14,
    weightMax: 300,
    socialUrlMaxLength: 500
};
let pendingSignup = sessionStorage.getItem("pendingSignup") === "true";
let profileLoaded = pendingSignup;
let profileSaving = false;
let profileSaved = false;
let firstDetailsBackWarningActive = isFirstSetupPage && pendingSignup;

if (firstDetailsBackWarningActive) {
    window.history.pushState(
        { ...(window.history.state || {}), firstDetailsBackWarning: true },
        "",
        window.location.href
    );
    window.addEventListener("popstate", () => {
        if (!firstDetailsBackWarningActive) return;
        firstDetailsBackWarningActive = false;
        window.alert(
            "Going back may interrupt sign-in and cancel account setup. Stay on this page to finish."
        );
        window.history.back();
    });
}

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

function updateAccountCreationLoader(message) {
    if (!isFirstSetupPage || !accountCreationLoaderMessage) return;
    accountCreationLoaderMessage.textContent = message;
}

function setAccountCreationLoaderVisible(visible) {
    if (!isFirstSetupPage || !accountCreationLoader) return;
    accountCreationLoader.hidden = !visible;
    profileForm.setAttribute("aria-busy", String(visible));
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
    if (!socialLinksContainer || !socialLinksCount || !addSocialLinkButton)
        return;
    const count = getSocialLinksCount();
    socialLinksCount.textContent = `${count} of ${maxSocialLinks} links`;
    if (saveSocialLinkButton)
        saveSocialLinkButton.disabled = count >= maxSocialLinks;
}

function getSocialLinksCount() {
    return (
        socialLinksContainer?.querySelectorAll(".social-link-item").length || 0
    );
}

function addSocialLink(url = "") {
    if (!socialLinksContainer) return;
    if (getSocialLinksCount() >= maxSocialLinks) return;
    const safeUrl = safeSocialUrl?.(url);
    if (!safeUrl) return;

    const item = document.createElement("div");
    item.className = "social-link-item saved-social-link";

    const urlInput = document.createElement("input");
    urlInput.type = "hidden";
    urlInput.name = "socialUrl[]";
    urlInput.maxLength = PROFILE_LIMITS.socialUrlMaxLength;
    urlInput.value = safeUrl;

    const link = document.createElement("a");
    link.href = safeUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = safeUrl;
    link.title = safeUrl;

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "saved-social-remove";
    removeButton.setAttribute(
        "aria-label",
        `Remove social link ${getSocialLinksCount() + 1}`
    );
    removeButton.textContent = "×";
    removeButton.addEventListener("click", () => {
        item.remove();
        updateSocialLinksCount();
    });

    item.append(removeButton, link, urlInput);
    socialLinksContainer.appendChild(item);
    updateSocialLinksCount();
}

function openSocialDialog() {
    if (!socialDialog || !socialUrlInput) return;
    socialUrlInput.value = "";
    socialDialog.hidden = false;
    socialUrlInput.focus();
}

function closeSocialDialog() {
    if (!socialDialog) return;
    socialDialog.hidden = true;
    addSocialLinkButton?.focus();
}

addSocialLinkButton?.addEventListener("click", () => openSocialDialog());
saveSocialLinkButton?.addEventListener("click", () => {
    const safeUrl = safeSocialUrl?.(socialUrlInput?.value.trim());
    if (!safeUrl) {
        window.showToast("Enter a valid URL.", { type: "warning" });
        socialUrlInput?.focus();
        return;
    }

    const existingUrls = [
        ...socialLinksContainer.querySelectorAll(".social-link-item")
    ].map(item => item.querySelector('[name="socialUrl[]"]').value);
    if (existingUrls.some(url => safeSocialUrl?.(url) === safeUrl)) {
        window.showToast("That link is already added.", { type: "warning" });
        return;
    }

    if (getSocialLinksCount() >= maxSocialLinks) {
        window.showToast(`You can add up to ${maxSocialLinks} social links.`, {
            type: "warning"
        });
        return;
    }

    addSocialLink(safeUrl);
    closeSocialDialog();
    window.showToast("Social link added.", { type: "success" });
});
socialDialog?.addEventListener("click", event => {
    if (event.target === socialDialog) closeSocialDialog();
});
socialUrlInput?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        event.preventDefault();
        saveSocialLinkButton?.click();
    } else if (event.key === "Escape") {
        closeSocialDialog();
    }
});
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && socialDialog && !socialDialog.hidden) {
        closeSocialDialog();
    }
});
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
            nameInput.value =
                isFirstSetupPage && user.name === user.username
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
            const savedSocialLinks = profileDataHelpers
                .getSocialLinks(user.socials)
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
    if (isFirstSetupPage) {
        updateAccountCreationLoader("Creating your account…");
        setAccountCreationLoaderVisible(true);
    }
    const saveToast = window.showToast("Saving your profile…", {
        type: "loading"
    });
    let signupCreated = false;

    try {
        const name = nameInput?.value.trim();
        if (
            nameInput &&
            (!name ||
                name.length < PROFILE_LIMITS.nameMin ||
                name.length > PROFILE_LIMITS.nameMax)
        ) {
            throw new Error(
                `Please enter a name between ${PROFILE_LIMITS.nameMin} and ${PROFILE_LIMITS.nameMax} characters.`
            );
        }

        const rawAge = String(ageInput.value ?? "").trim();
        if (rawAge !== "") {
            const age = Number(rawAge);
            if (
                !Number.isInteger(age) ||
                age < PROFILE_LIMITS.ageMin ||
                age > PROFILE_LIMITS.ageMax
            ) {
                throw new Error(
                    `Age must be a whole number between ${PROFILE_LIMITS.ageMin} and ${PROFILE_LIMITS.ageMax}.`
                );
            }
        }

        const rawHeight = heightInput
            ? String(heightInput.value ?? "").trim()
            : "";
        if (rawHeight !== "") {
            const height = Number(rawHeight);
            if (
                !Number.isFinite(height) ||
                height < PROFILE_LIMITS.heightMin ||
                height > PROFILE_LIMITS.heightMax
            ) {
                throw new Error(
                    `Height must be between ${PROFILE_LIMITS.heightMin} and ${PROFILE_LIMITS.heightMax} cm.`
                );
            }
        }

        const rawWeight = weightInput
            ? String(weightInput.value ?? "").trim()
            : "";
        if (rawWeight !== "") {
            const weight = Number(rawWeight);
            if (
                !Number.isFinite(weight) ||
                weight < PROFILE_LIMITS.weightMin ||
                weight > PROFILE_LIMITS.weightMax
            ) {
                throw new Error(
                    `Weight must be between ${PROFILE_LIMITS.weightMin} and ${PROFILE_LIMITS.weightMax} kg.`
                );
            }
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
            for (const item of socialLinksContainer.querySelectorAll(
                ".social-link-item"
            )) {
                const url = item
                    .querySelector('[name="socialUrl[]"]')
                    .value.trim();
                if (url) socialLinks.push(url);
            }
            if (socialLinks.length > maxSocialLinks) {
                throw new Error(
                    `You can add up to ${maxSocialLinks} social links.`
                );
            }
            payload.socials = socialLinks;
        }

        const selectedPhoto = profilePictureInput?.files?.[0];
        if (selectedPhoto && !pendingSignup) {
            updateAccountCreationLoader("Uploading your profile photo…");
            saveToast?.update("Uploading profile photo…", { type: "loading" });
            const uploadResult =
                await window.MUSTMAKE.uploadCloudinaryImage(selectedPhoto);
            payload.profilePicture = uploadResult.secure_url;
        }

        updateAccountCreationLoader(
            pendingSignup
                ? "Creating your account and saving your profile…"
                : "Saving your profile details…"
        );
        const profileEndpoint = pendingSignup
            ? "/api/auth/complete-signup"
            : isFirstSetupPage
              ? "/api/profile/first-details"
              : "/api/profile";
        const response = await fetch(
            `${window.backend_url}${profileEndpoint}`,
            {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            }
        );

        const data = await response.json();

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        if (!response.ok) {
            throw new Error(data.message || "Could not save profile.");
        }

        if (pendingSignup) {
            signupCreated = true;
            pendingSignup = false;
            firstDetailsBackWarningActive = false;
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

        if (signupCreated && selectedPhoto) {
            updateAccountCreationLoader("Uploading your profile photo…");
            saveToast?.update("Uploading profile photo…", { type: "loading" });
            const uploadResult =
                await window.MUSTMAKE.uploadCloudinaryImage(selectedPhoto);
            const photoResponse = await fetch(
                `${window.backend_url}/api/profile`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        profilePicture: uploadResult.secure_url
                    })
                }
            );
            const photoData = await photoResponse.json();
            if (!photoResponse.ok) {
                throw new Error(
                    photoData.message || "Could not save profile photo."
                );
            }
            window.saveAuthenticatedSession(photoData.user);
        }

        profileSaved = true;
        updateAccountCreationLoader("Profile saved. Redirecting…");
        saveToast?.dismiss();
        window.queueToast("Profile saved.", "success");
        setTimeout(() => {
            if (
                isFirstSetupPage &&
                typeof window.redirectAfterFirstDetails === "function"
            ) {
                window.redirectAfterFirstDetails();
                return;
            }
            window.location.href = "/today";
        }, 700);
    } catch (error) {
        console.error(error);
        const message = signupCreated
            ? "Your account was created, but we couldn't save your profile photo. Select Create account to retry."
            : error.message || "Could not save profile.";
        saveToast?.update(message, { type: "error" });
    } finally {
        profileSaving = false;
        if (!profileSaved) {
            setAccountCreationLoaderVisible(false);
        }
        updateSubmitButton();
    }
});

if (!pendingSignup) {
    loadProfile();
}
