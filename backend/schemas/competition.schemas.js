const mongoose = require("mongoose");
const { isPlainObject } = require("../utils/validation");

const DEFAULT_COMPETITORS_PAGE_SIZE = 20;
const MAX_COMPETITORS_PAGE_SIZE = 50;
const MAX_WORKOUTS_PER_COMPETITOR = 20;

function invalid(message) {
    return { valid: false, status: 400, message };
}

function parseAddCompetitor(body, userId) {
    if (!isPlainObject(body)) {
        return invalid("Competition data must be an object.");
    }

    const { competitorId } = body;
    if (!competitorId) {
        return invalid("Competitor ID is required.");
    }
    if (
        typeof competitorId !== "string" ||
        !mongoose.isValidObjectId(competitorId)
    ) {
        return invalid("Invalid competitor ID.");
    }

    const competitorObjectId = new mongoose.Types.ObjectId(competitorId);
    if (competitorObjectId.equals(userId)) {
        return invalid("You cannot add yourself.");
    }

    return { valid: true, competitorId, competitorObjectId };
}

function parseRemoveCompetitorId(userId) {
    if (!mongoose.isValidObjectId(userId)) {
        return invalid("Invalid competitor ID.");
    }
    return { valid: true, competitorId: userId };
}

function parsePositiveIntegerParam(rawValue, fieldName) {
    if (typeof rawValue === "number") {
        if (Number.isSafeInteger(rawValue) && rawValue >= 1) {
            return { valid: true, value: rawValue };
        }
        return invalid(`${fieldName} must be a positive whole number.`);
    }
    if (typeof rawValue !== "string" || !/^\d+$/.test(rawValue.trim())) {
        return invalid(`${fieldName} must be a positive whole number.`);
    }
    const parsed = Number(rawValue.trim());
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
        return invalid(`${fieldName} must be a positive whole number.`);
    }
    return { valid: true, value: parsed };
}

function parseCompetitionPagination(query = {}) {
    let page = 1;
    if (query.page !== undefined && query.page !== "") {
        const parsedPage = parsePositiveIntegerParam(query.page, "Page");
        if (!parsedPage.valid) return parsedPage;
        page = parsedPage.value;
    }

    let limit = DEFAULT_COMPETITORS_PAGE_SIZE;
    if (query.limit !== undefined && query.limit !== "") {
        const parsedLimit = parsePositiveIntegerParam(query.limit, "Limit");
        if (!parsedLimit.valid) return parsedLimit;
        limit = Math.min(parsedLimit.value, MAX_COMPETITORS_PAGE_SIZE);
    }

    return {
        valid: true,
        page,
        limit,
        skip: (page - 1) * limit
    };
}

module.exports = {
    DEFAULT_COMPETITORS_PAGE_SIZE,
    MAX_COMPETITORS_PAGE_SIZE,
    MAX_WORKOUTS_PER_COMPETITOR,
    parseAddCompetitor,
    parseRemoveCompetitorId,
    parseCompetitionPagination
};
