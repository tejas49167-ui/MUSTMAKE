import js from "@eslint/js";
import globals from "globals";

const browserScriptFiles = [
    "js/core/**/*.js",
    "js/shared/**/*.js",
    "js/features/auth/**/*.js",
    "js/features/competition/**/*.js",
    "js/features/profile/**/*.js",
    "js/features/workouts/**/*.js",
    "js/features/exercises/exercise-detail.js",
    "js/features/exercises/exercise-library.js",
    "js/features/exercises/exercise-page-shell.js"
];

export default [
    {
        ignores: ["node_modules/**", "pages/exercises/**"]
    },
    js.configs.recommended,
    {
        files: ["**/*.js", "**/*.mjs"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: globals.browser
        },
        rules: {
            "no-unused-vars": [
                "error",
                {
                    argsIgnorePattern: "^_",
                    caughtErrorsIgnorePattern: "^_",
                    ignoreRestSiblings: true
                }
            ]
        }
    },
    {
        files: browserScriptFiles,
        languageOptions: {
            sourceType: "script",
            globals: globals.browser
        }
    },
    {
        files: ["js/shared/timezone-config.js"],
        languageOptions: {
            sourceType: "script",
            globals: {
                ...globals.browser,
                module: "readonly"
            }
        }
    },
    {
        files: ["scripts/**/*.mjs", "tests/**/*.test.mjs", "eslint.config.js"],
        languageOptions: {
            sourceType: "module",
            globals: {
                ...globals.node,
                ...globals.browser
            }
        }
    }
];
