const Competition = require("../models/Competition");
const User = require("../models/User");
const Workout = require("../models/Workout");
const connectDB = require("../config/database");
const { getDateString } = require("../utils/date");
const {
    MAX_WORKOUTS_PER_COMPETITOR,
    parseAddCompetitor,
    parseRemoveCompetitorId,
    parseCompetitionPagination
} = require("../schemas/competition.schemas");
const { logFailure } = require("../utils/safe-log");

const MAX_COMPETITORS_PER_USER = Competition.MAX_COMPETITORS_PER_USER || 50;

const addCompetitor = async (req, res) => {
    if (!req.userId) {
        return res.status(401).json({ message: "Authentication required." });
    }

    try {
        const parsed = parseAddCompetitor(req.body, req.userId);
        if (!parsed.valid) {
            return res.status(parsed.status).json({ message: parsed.message });
        }
        const { competitorId } = parsed;

        await connectDB();
        const competitor = await User.findById(competitorId);
        if (!competitor) {
            return res.status(404).json({ message: "User not found." });
        }

        if (
            competitor.isPrivate &&
            String(competitor._id) !== String(req.userId)
        ) {
            return res
                .status(403)
                .json({ message: "This account is private." });
        }

        const existing = await Competition.findOne({
            owner: req.userId,
            competitor: competitorId
        });
        if (existing) {
            return res.status(409).json({
                message: "User is already in your competition."
            });
        }

        const competitorCount = await Competition.countDocuments({
            owner: req.userId
        });
        if (competitorCount >= MAX_COMPETITORS_PER_USER) {
            return res.status(400).json({
                message: `You can add up to ${MAX_COMPETITORS_PER_USER} competitors.`
            });
        }

        const reserved = await User.findOneAndUpdate(
            {
                _id: req.userId,
                $or: [
                    { competitionCount: { $lt: MAX_COMPETITORS_PER_USER } },
                    { competitionCount: { $exists: false } }
                ]
            },
            { $inc: { competitionCount: 1 } },
            { returnDocument: "after" }
        );
        if (!reserved) {
            return res.status(400).json({
                message: `You can add up to ${MAX_COMPETITORS_PER_USER} competitors.`
            });
        }

        let competition;
        try {
            competition = await Competition.create({
                owner: req.userId,
                competitor: competitorId
            });
        } catch (error) {
            await User.updateOne(
                { _id: req.userId, competitionCount: { $gt: 0 } },
                { $inc: { competitionCount: -1 } }
            );
            throw error;
        }

        return res.status(201).json({
            success: true,
            message: "Competitor added successfully.",
            competition
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: "User is already in your competition."
            });
        }

        logFailure("Add competition failed.", error);
        return res.status(500).json({ message: "Could not add competitor." });
    }
};

const removeCompetitor = async (req, res) => {
    if (!req.userId) {
        return res.status(401).json({ message: "Authentication required." });
    }

    try {
        const parsed = parseRemoveCompetitorId(req.params.userId);
        if (!parsed.valid) {
            return res.status(parsed.status).json({ message: parsed.message });
        }

        await connectDB();
        const removed = await Competition.findOneAndDelete({
            owner: req.userId,
            competitor: parsed.competitorId
        });
        if (!removed) {
            return res.status(404).json({ message: "Competitor not found." });
        }

        await User.updateOne(
            { _id: req.userId, competitionCount: { $gt: 0 } },
            { $inc: { competitionCount: -1 } }
        );

        return res.json({ success: true });
    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({ message: "Invalid competitor ID." });
        }

        logFailure("Remove competition failed.", error);
        return res
            .status(500)
            .json({ message: "Could not remove competitor." });
    }
};

const getCompetitors = async (req, res) => {
    if (!req.userId) {
        return res.status(401).json({ message: "Authentication required." });
    }

    const pagination = parseCompetitionPagination(req.query);
    if (!pagination.valid) {
        return res
            .status(pagination.status)
            .json({ message: pagination.message });
    }
    const { page, limit, skip } = pagination;

    try {
        await connectDB();
        const total = await Competition.countDocuments({ owner: req.userId });

        let competitionQuery = Competition.find({ owner: req.userId })
            .populate("competitor", "name username profilePicture isPrivate")
            .sort({ createdAt: -1, _id: -1 });
        if (typeof competitionQuery.skip === "function") {
            competitionQuery = competitionQuery.skip(skip);
        }
        if (typeof competitionQuery.limit === "function") {
            competitionQuery = competitionQuery.limit(limit);
        }
        const competitions = await competitionQuery;

        const visibleCompetitions = competitions.filter(
            item => item.competitor && !item.competitor.isPrivate
        );
        const ids = visibleCompetitions
            .map(item => item.competitor._id)
            .filter(Boolean);

        const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
        const hasMore = skip + competitions.length < total;

        if (ids.length === 0) {
            return res.json({
                competitors: [],
                pagination: { page, limit, total, totalPages, hasMore }
            });
        }

        const today = getDateString();
        const workoutResults = await Promise.all(
            ids.map(id => {
                let workoutQuery = Workout.find({ user: id, date: today })
                    .select(
                        "user exercise variant reps sets weight amount duration unit date createdAt"
                    )
                    .sort({ createdAt: -1, _id: -1 });
                if (typeof workoutQuery.limit === "function") {
                    workoutQuery = workoutQuery.limit(
                        MAX_WORKOUTS_PER_COMPETITOR
                    );
                }
                return workoutQuery.lean();
            })
        );

        const workoutsByUser = new Map();
        ids.forEach((id, index) => {
            const records = Array.isArray(workoutResults[index])
                ? workoutResults[index].slice(0, MAX_WORKOUTS_PER_COMPETITOR)
                : [];
            workoutsByUser.set(id.toString(), records);
        });

        const competitors = visibleCompetitions.map(item => ({
            id: item.competitor._id,
            name: item.competitor.name,
            username: item.competitor.username,
            profilePicture: item.competitor.profilePicture,
            todayWorkouts:
                workoutsByUser.get(item.competitor._id.toString()) || []
        }));

        return res.json({
            competitors,
            pagination: { page, limit, total, totalPages, hasMore }
        });
    } catch (error) {
        logFailure("Load competition failed.", error);
        return res.status(500).json({ message: "Could not load competition." });
    }
};

module.exports = {
    addCompetitor,
    removeCompetitor,
    getCompetitors
};
