(() => {
    "use strict";

    const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
    const ALLOWED_IMAGE_TYPES = new Set([
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp"
    ]);
    const ALLOWED_IMAGE_EXT = /\.(?:jpe?g|png|webp)$/i;

    function validateCloudinaryImage(file) {
        const normalizedType =
            typeof file?.type === "string"
                ? file.type.trim().toLowerCase()
                : "";
        if (!file || !ALLOWED_IMAGE_TYPES.has(normalizedType)) {
            throw new Error("Please select a JPG, PNG or WebP image.");
        }
        if (
            typeof file.name === "string" &&
            file.name.trim() !== "" &&
            !ALLOWED_IMAGE_EXT.test(file.name.trim())
        ) {
            throw new Error("Please select a JPG, PNG or WebP image.");
        }
        if (
            typeof file.size !== "number" ||
            !Number.isFinite(file.size) ||
            file.size <= 0
        ) {
            throw new Error("Please select a valid image file.");
        }
        if (file.size > MAX_IMAGE_SIZE) {
            throw new Error("Profile photo must be smaller than 2 MB.");
        }
    }

    async function uploadCloudinaryImage(file) {
        validateCloudinaryImage(file);

        const uploadMetadata = {
            fileType: file.type,
            fileSize: file.size
        };
        if (typeof file.name === "string" && file.name.trim() !== "") {
            uploadMetadata.fileName = file.name.trim();
        }

        const signatureResponse = await fetch(
            `${window.backend_url}/api/profile/upload-signature`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(uploadMetadata)
            }
        );
        if (!signatureResponse.ok) {
            const errorData = await signatureResponse
                .json?.()
                .catch(() => null);
            throw new Error(
                errorData?.message || "Could not authorize photo upload."
            );
        }

        const {
            signature,
            timestamp,
            apiKey,
            cloudName,
            folder,
            public_id,
            publicId,
            overwrite,
            upload_preset,
            uploadPreset,
            allowed_formats,
            allowedFormats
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
        const resolvedUploadPreset = upload_preset || uploadPreset;
        if (resolvedUploadPreset) {
            formData.append("upload_preset", resolvedUploadPreset);
        }
        const resolvedAllowedFormats = allowed_formats || allowedFormats;
        if (resolvedAllowedFormats) {
            formData.append("allowed_formats", resolvedAllowedFormats);
        }

        const uploadResponse = await fetch(
            `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
            { method: "POST", body: formData }
        );
        if (!uploadResponse.ok) {
            const errorData = await uploadResponse.json?.().catch(() => null);
            throw new Error(
                errorData?.error?.message || "Photo upload failed."
            );
        }
        const result = await uploadResponse.json();
        if (
            !result ||
            typeof result.secure_url !== "string" ||
            !result.secure_url
        ) {
            throw new Error("Photo upload failed.");
        }
        return result;
    }

    window.MUSTMAKE = window.MUSTMAKE || {};
    window.MUSTMAKE.validateCloudinaryImage = validateCloudinaryImage;
    window.MUSTMAKE.uploadCloudinaryImage = uploadCloudinaryImage;
})();
