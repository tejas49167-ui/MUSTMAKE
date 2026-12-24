const backend_url =
    process.env.BACKEND_URL || "https://mustmakebackend.vercel.app";
const frontend_url = process.env.FRONTEND_URL || "https://mustmake.site";

const PRODUCTION_FRONTEND_ORIGINS = Object.freeze([
    "https://mustmake.site",
    "https://www.mustmake.site",
    "https://mustmake.vercel.app"
]);

const DEVELOPMENT_LOCAL_ORIGINS = Object.freeze([
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:4000",
    "http://127.0.0.1:4000"
]);

let cachedOriginsKey = null;
let cachedOriginsList = null;

function isLocalOrigin(origin) {
    if (typeof origin !== "string" || !origin.trim()) return false;
    try {
        const parsed = new URL(origin.trim());
        const hostname = parsed.hostname.toLowerCase();
        return (
            hostname === "localhost" ||
            hostname === "127.0.0.1" ||
            hostname === "[::1]" ||
            hostname === "::1" ||
            hostname.endsWith(".localhost")
        );
    } catch {
        return false;
    }
}

function normalizeAllowedOrigin(origin, { isProduction }) {
    if (typeof origin !== "string" || !origin.trim()) return null;
    let parsed;
    try {
        parsed = new URL(origin.trim());
    } catch {
        return null;
    }

    if (parsed.username || parsed.password) return null;

    if (isProduction) {
        if (parsed.protocol !== "https:") return null;
        if (isLocalOrigin(parsed.origin)) return null;
    } else if (!["http:", "https:"].includes(parsed.protocol)) {
        return null;
    }

    return parsed.origin;
}

function getFrontendOrigins() {
    const nodeEnv = process.env.NODE_ENV || "";
    const configuredUrl = process.env.FRONTEND_URL || "";
    const configuredList = process.env.FRONTEND_ORIGINS || "";
    const cacheKey = `${nodeEnv}|${configuredUrl}|${configuredList}`;

    if (cachedOriginsKey === cacheKey && cachedOriginsList) {
        return new Set(cachedOriginsList);
    }

    const isProduction = nodeEnv === "production";
    const allowed = new Set(PRODUCTION_FRONTEND_ORIGINS);

    if (!isProduction) {
        for (const origin of DEVELOPMENT_LOCAL_ORIGINS) {
            allowed.add(origin);
        }
    }

    const extraCandidates = [
        configuredUrl,
        ...configuredList.split(",").map(item => item.trim())
    ].filter(Boolean);

    for (const candidate of extraCandidates) {
        const normalized = normalizeAllowedOrigin(candidate, { isProduction });
        if (normalized) {
            allowed.add(normalized);
        }
    }

    cachedOriginsKey = cacheKey;
    cachedOriginsList = Array.from(allowed);
    return new Set(cachedOriginsList);
}

function getFrontendRedirect(path) {
    const currentFrontendUrl =
        process.env.FRONTEND_URL || "https://mustmake.site";
    let frontend;
    try {
        frontend = new URL(currentFrontendUrl);
    } catch {
        throw new Error("FRONTEND_URL must be a valid absolute URL.");
    }

    const allowedOrigins = getFrontendOrigins();

    if (
        !["http:", "https:"].includes(frontend.protocol) ||
        frontend.username ||
        frontend.password ||
        !allowedOrigins.has(frontend.origin) ||
        !path.startsWith("/") ||
        path.startsWith("//")
    ) {
        throw new Error("FRONTEND_URL is not an allowed redirect destination.");
    }

    return new URL(path, frontend.origin).toString();
}

module.exports = {
    backend_url,
    frontend_url,
    PRODUCTION_FRONTEND_ORIGINS,
    DEVELOPMENT_LOCAL_ORIGINS,
    frontend_origins: Array.from(getFrontendOrigins()),
    isLocalOrigin,
    getFrontendOrigins,
    getFrontendRedirect
};
