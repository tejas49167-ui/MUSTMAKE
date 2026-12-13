const mongoose = require("mongoose");
const { isPlainObject } = require("../utils/validation");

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

module.exports = {
    parseAddCompetitor,
    parseRemoveCompetitorId
};
