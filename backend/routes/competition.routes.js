const express = require("express");
const auth = require("../middleware/auth");
const {
    competitionAddRateLimit,
    competitionRemoveRateLimit
} = require("../middleware/rate-limit");
const competitionController = require("../controllers/competition.controller");

const router = express.Router();

router.post(
    "/api/competition/add",
    auth,
    competitionAddRateLimit,
    competitionController.addCompetitor
);
router.delete(
    "/api/competition/:userId",
    auth,
    competitionRemoveRateLimit,
    competitionController.removeCompetitor
);
router.get("/api/competition", auth, competitionController.getCompetitors);

module.exports = router;
