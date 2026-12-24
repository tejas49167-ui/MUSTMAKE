const mongoose = require("mongoose");
const { getDateString } = require("../utils/date");
const { getUserSearchGrams } = require("../utils/user-search");
const {
    MAX_SOCIAL_LINKS,
    MAX_SOCIAL_URL_LENGTH,
    PROFILE_LIMITS,
    coerceSocialsInput,
    parseSocialUrl
} = require("../utils/validation");

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            minlength: PROFILE_LIMITS.NAME_MIN_LENGTH,
            maxlength: PROFILE_LIMITS.NAME_MAX_LENGTH
        },

        username: {
            type: String,
            unique: true,
            sparse: true,
            lowercase: true,
            trim: true,
            minlength: PROFILE_LIMITS.USERNAME_MIN_LENGTH,
            maxlength: PROFILE_LIMITS.USERNAME_MAX_LENGTH
        },

        searchGrams: {
            type: [String],
            default: [],
            select: false
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: PROFILE_LIMITS.EMAIL_MAX_LENGTH
        },

        passwordHash: {
            type: String,
            default: null
        },

        sessionVersion: {
            type: Number,
            min: 0,
            default: 0,
            select: false
        },

        legalConsentAt: {
            type: Date,
            default: null
        },

        emailVerifiedAt: {
            type: Date,
            default: null
        },

        emailPreferences: {
            enabled: {
                type: Boolean,
                default: false
            },
            dailyExerciseReminder: {
                type: Boolean,
                default: false
            },
            productUpdates: {
                type: Boolean,
                default: false
            },
            nextReminderAt: {
                type: Date,
                default: null
            }
        },

        googleId: {
            type: String
        },

        competitionCount: {
            type: Number,
            min: 0,
            default: 0,
            select: false
        },

        profilePicture: {
            type: String,
            default: null
        },

        streak: {
            type: Number,
            default: 0
        },

        lastWorkoutDate: {
            type: String,
            default: null
        },

        isPrivate: {
            type: Boolean,
            default: false
        },

        age: {
            type: Number,
            min: PROFILE_LIMITS.AGE_MIN,
            max: PROFILE_LIMITS.AGE_MAX,
            default: null,
            validate: {
                validator(value) {
                    return value == null || Number.isInteger(value);
                },
                message: `Age must be a whole number between ${PROFILE_LIMITS.AGE_MIN} and ${PROFILE_LIMITS.AGE_MAX}.`
            },
            get(value) {
                if (value === null || value === undefined) return value;

                const referenceYear = this.get("ageReferenceYear");
                if (!Number.isInteger(referenceYear)) return value;

                const currentYear = Number(getDateString().slice(0, 4));
                return value + currentYear - referenceYear;
            }
        },

        ageReferenceYear: {
            type: Number,
            default: null,
            select: false
        },

        height: {
            type: Number,
            min: PROFILE_LIMITS.HEIGHT_MIN_CM,
            max: PROFILE_LIMITS.HEIGHT_MAX_CM,
            default: null
        },

        weight: {
            type: Number,
            min: PROFILE_LIMITS.WEIGHT_MIN_KG,
            max: PROFILE_LIMITS.WEIGHT_MAX_KG,
            default: null
        },

        socials: {
            type: [
                {
                    type: String,
                    trim: true,
                    maxlength: MAX_SOCIAL_URL_LENGTH
                }
            ],
            default: () => [],
            set: coerceSocialsInput,
            validate: [
                {
                    validator(links) {
                        return (
                            links === null ||
                            links === undefined ||
                            (Array.isArray(links) &&
                                links.length <= MAX_SOCIAL_LINKS)
                        );
                    },
                    message: "You can add up to 10 social links."
                },
                {
                    validator(links) {
                        return (
                            links === null ||
                            links === undefined ||
                            (Array.isArray(links) &&
                                links.every(link => parseSocialUrl(link).valid))
                        );
                    },
                    message: "Social links must be valid HTTP or HTTPS URLs."
                }
            ]
        }
    },
    {
        timestamps: true,
        toJSON: { getters: true },
        toObject: { getters: true }
    }
);

const socialsPath = userSchema.path("socials");
const originalSocialsCast = socialsPath.cast.bind(socialsPath);
socialsPath.cast = function castSocials(value, doc, init, prev, options) {
    const coerced = coerceSocialsInput(value);
    if (!Array.isArray(coerced)) {
        throw new mongoose.Error.CastError("[String]", value, "socials");
    }
    return originalSocialsCast(coerced, doc, init, prev, options);
};

userSchema.index(
    { googleId: 1 },
    {
        unique: true,
        partialFilterExpression: { googleId: { $type: "string" } }
    }
);

userSchema.index(
    { "emailPreferences.nextReminderAt": 1 },
    {
        partialFilterExpression: {
            "emailPreferences.enabled": true,
            "emailPreferences.dailyExerciseReminder": true
        }
    }
);

userSchema.index({ searchGrams: 1 }, { name: "user_search_grams" });

userSchema.pre("validate", function updateSearchGrams() {
    this.searchGrams = getUserSearchGrams(this.name, this.username);
});

module.exports = mongoose.model("User", userSchema);
