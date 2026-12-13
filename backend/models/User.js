const mongoose = require("mongoose");
const { getDateString } = require("../utils/date");
const { getUserSearchGrams } = require("../utils/user-search");
const {
    MAX_SOCIAL_LINKS,
    MAX_SOCIAL_URL_LENGTH,
    coerceSocialsInput,
    parseSocialUrl
} = require("../utils/validation");

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },

        username: {
            type: String,
            unique: true,
            sparse: true,
            lowercase: true,
            trim: true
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
            trim: true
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
            min: 0,
            max: 120,
            default: null,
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
            default: null
        },

        weight: {
            type: Number,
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
                            (Array.isArray(links) && links.length <= MAX_SOCIAL_LINKS)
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

module.exports =
    mongoose.model("User", userSchema);
