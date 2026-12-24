const { isLocalOrigin } = require("./urls");

const MIN_PRODUCTION_JWT_SECRET_LENGTH = 32;

function parseTrustProxy(rawValue) {
    const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";
    if (!trimmed) return { valid: true, value: null };
    if (trimmed === "true") return { valid: true, value: 1 };
    if (trimmed === "false") return { valid: true, value: false };
    if (/^\d+$/.test(trimmed)) {
        const proxyHops = Number(trimmed);
        if (Number.isSafeInteger(proxyHops) && proxyHops <= 5) {
            return { valid: true, value: proxyHops };
        }
    }
    return {
        valid: false,
        error: "TRUST_PROXY must be true, false, or a numeric hop count from 0 to 5."
    };
}

function isValidHttpUrl(
    value,
    { requireHttps = false, forbidLocal = false } = {}
) {
    let parsed;
    try {
        parsed = new URL(value);
    } catch {
        return false;
    }

    if (parsed.username || parsed.password) return false;
    if (requireHttps) {
        if (parsed.protocol !== "https:") return false;
    } else if (!["http:", "https:"].includes(parsed.protocol)) {
        return false;
    }

    if (forbidLocal && isLocalOrigin(parsed.origin)) {
        return false;
    }

    return true;
}

function validateStartupEnv(env = process.env) {
    const errors = [];
    const isProduction = env.NODE_ENV === "production";

    const mongoUri =
        typeof env.MONGO_URI === "string" ? env.MONGO_URI.trim() : "";
    if (!mongoUri) {
        errors.push("MONGO_URI is required.");
    } else if (!/^mongodb(?:\+srv)?:\/\/.+/.test(mongoUri)) {
        errors.push(
            "MONGO_URI must be a valid mongodb:// or mongodb+srv:// connection URI."
        );
    }

    const jwtSecret =
        typeof env.JWT_SECRET === "string" ? env.JWT_SECRET.trim() : "";
    if (!jwtSecret) {
        errors.push("JWT_SECRET is required.");
    } else if (
        isProduction &&
        jwtSecret.length < MIN_PRODUCTION_JWT_SECRET_LENGTH
    ) {
        errors.push(
            `JWT_SECRET must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters in production.`
        );
    }

    const googleClientId =
        typeof env.GOOGLE_CLIENT_ID === "string"
            ? env.GOOGLE_CLIENT_ID.trim()
            : "";
    if (!googleClientId) {
        errors.push("GOOGLE_CLIENT_ID is required.");
    }

    const googleClientSecret =
        typeof env.GOOGLE_CLIENT_SECRET === "string"
            ? env.GOOGLE_CLIENT_SECRET.trim()
            : "";
    if (!googleClientSecret) {
        errors.push("GOOGLE_CLIENT_SECRET is required.");
    }

    const trustProxyResult = parseTrustProxy(env.TRUST_PROXY);
    if (!trustProxyResult.valid) {
        errors.push(trustProxyResult.error);
    }

    const emailProvider =
        typeof env.EMAIL_PROVIDER === "string"
            ? env.EMAIL_PROVIDER.trim().toLowerCase()
            : "";
    if (emailProvider && !["resend", "gmail"].includes(emailProvider)) {
        errors.push("EMAIL_PROVIDER must be either resend or gmail.");
    }

    const backendUrl =
        typeof env.BACKEND_URL === "string" ? env.BACKEND_URL.trim() : "";
    if (
        backendUrl &&
        !isValidHttpUrl(backendUrl, {
            requireHttps: isProduction,
            forbidLocal: isProduction
        })
    ) {
        errors.push(
            isProduction
                ? "BACKEND_URL must be a valid non-local https:// URL in production."
                : "BACKEND_URL must be a valid http:// or https:// URL."
        );
    }

    const frontendUrl =
        typeof env.FRONTEND_URL === "string" ? env.FRONTEND_URL.trim() : "";
    if (
        frontendUrl &&
        !isValidHttpUrl(frontendUrl, {
            requireHttps: isProduction,
            forbidLocal: isProduction
        })
    ) {
        errors.push(
            isProduction
                ? "FRONTEND_URL must be a valid non-local https:// URL in production."
                : "FRONTEND_URL must be a valid http:// or https:// URL."
        );
    }

    const frontendOrigins =
        typeof env.FRONTEND_ORIGINS === "string"
            ? env.FRONTEND_ORIGINS.trim()
            : "";
    if (frontendOrigins) {
        for (const entry of frontendOrigins
            .split(",")
            .map(item => item.trim())
            .filter(Boolean)) {
            if (
                !isValidHttpUrl(entry, {
                    requireHttps: isProduction,
                    forbidLocal: isProduction
                })
            ) {
                errors.push(
                    isProduction
                        ? "FRONTEND_ORIGINS entries must be valid non-local https:// URLs in production."
                        : "FRONTEND_ORIGINS entries must be valid http:// or https:// URLs."
                );
                break;
            }
        }
    }

    const googleCallbackUrl =
        typeof env.GOOGLE_CALLBACK_URL === "string"
            ? env.GOOGLE_CALLBACK_URL.trim()
            : "";
    if (
        googleCallbackUrl &&
        !isValidHttpUrl(googleCallbackUrl, {
            requireHttps: isProduction,
            forbidLocal: isProduction
        })
    ) {
        errors.push(
            isProduction
                ? "GOOGLE_CALLBACK_URL must be a valid non-local https:// URL in production."
                : "GOOGLE_CALLBACK_URL must be a valid http:// or https:// URL."
        );
    }

    const cloudinaryUrl =
        typeof env.CLOUDINARY_URL === "string" ? env.CLOUDINARY_URL.trim() : "";
    if (cloudinaryUrl && !/^cloudinary:\/\/.+/.test(cloudinaryUrl)) {
        errors.push("CLOUDINARY_URL must be a valid cloudinary:// URI.");
    }

    const port = typeof env.PORT === "string" ? env.PORT.trim() : "";
    if (port) {
        const numericPort = Number(port);
        if (
            !/^\d+$/.test(port) ||
            !Number.isSafeInteger(numericPort) ||
            numericPort < 1 ||
            numericPort > 65535
        ) {
            errors.push("PORT must be an integer between 1 and 65535.");
        }
    }

    if (errors.length > 0) {
        throw new Error(
            `Invalid startup environment configuration:\n- ${errors.join("\n- ")}`
        );
    }

    return {
        isProduction,
        trustProxy: trustProxyResult.value
    };
}

module.exports = {
    MIN_PRODUCTION_JWT_SECRET_LENGTH,
    parseTrustProxy,
    validateStartupEnv
};
