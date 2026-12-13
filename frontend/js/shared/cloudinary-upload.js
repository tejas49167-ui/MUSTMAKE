(() => {
    "use strict";

    const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
    const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

    function validateCloudinaryImage(file) {
        if (!file || !ALLOWED_IMAGE_TYPES.has(file.type)) {
            throw new Error("Please select a JPG, PNG or WebP image.");
        }
        if (file.size > MAX_IMAGE_SIZE) {
            throw new Error("Profile photo must be smaller than 2 MB.");
        }
    }

    async function uploadCloudinaryImage(file) {
        validateCloudinaryImage(file);

        const signatureResponse = await fetch(
            `${window.backend_url}/api/profile/upload-signature`,
            { method: "POST" }
        );
        if (!signatureResponse.ok) {
            throw new Error("Could not authorize photo upload.");
        }

        const {
            signature,
            timestamp,
            apiKey,
            cloudName,
            folder,
            public_id,
            publicId,
            overwrite
        } = await signatureResponse.json();

        const formData = new FormData();
        formData.append("file", file);
        formData.append("api_key", apiKey);
        formData.append("timestamp", timestamp);
        formData.append("signature", signature);
        formData.append("folder", folder);

        const resolvedPublicId = public_id || publicId;
        if (resolvedPublicId) {
            formData.append("public_id", resolvedPublicId);
        }
        if (overwrite) {
            formData.append("overwrite", "true");
        }

        const uploadResponse = await fetch(
            `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
            { method: "POST", body: formData }
        );
        if (!uploadResponse.ok) {
            throw new Error("Photo upload failed.");
        }
        return uploadResponse.json();
    }

    window.MUSTMAKE = window.MUSTMAKE || {};
    window.MUSTMAKE.validateCloudinaryImage = validateCloudinaryImage;
    window.MUSTMAKE.uploadCloudinaryImage = uploadCloudinaryImage;
})();
