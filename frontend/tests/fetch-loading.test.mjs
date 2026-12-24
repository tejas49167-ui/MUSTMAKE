import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("fetching placeholder texts are preserved and paired with the 2-chain loading animation", async () => {
    const pages = [
        {
            file: "../pages/index.html",
            pattern:
                /id="userWorkouts"[^>]*>\s*<p class="fetch-loading">\s*Keep working, it will make you feel good\s*<\/p>\s*<\/div>/
        },
        {
            file: "../pages/history.html",
            pattern:
                /id="history">\s*<p class="fetch-loading">\s*Discipline always surprises\s*<\/p>\s*<\/section>/
        },
        {
            file: "../pages/competition.html",
            pattern:
                /id="competitionList"[^>]*>\s*<p class="fetch-loading">\s*Work hard with good mindset\s*<\/p>\s*<\/div>/
        },
        {
            file: "../pages/profile.html",
            pattern:
                /id="history">\s*<p class="fetch-loading">\s*You can and you must\s*<\/p>\s*<\/div>/
        },
        {
            file: "../pages/user-profile.html",
            pattern:
                /<p class="no-workout fetch-loading">\s*You get only if you go and get\s*<\/p>/
        }
    ];

    const [styleAfterCss, settingsHtml, ...pageHtmls] = await Promise.all([
        readFile(
            new URL("../assets/css/style-after.css", import.meta.url),
            "utf8"
        ),
        readFile(new URL("../pages/settings.html", import.meta.url), "utf8"),
        ...pages.map(page =>
            readFile(new URL(page.file, import.meta.url), "utf8")
        )
    ]);

    pages.forEach((page, index) => {
        assert.match(
            pageHtmls[index],
            page.pattern,
            `${page.file} must keep its original loading text inside .fetch-loading`
        );
    });

    assert.match(
        settingsHtml,
        /<p\b(?=[^>]*id="reminderLoadingStatus")(?=[^>]*class="settings-loading-note")[^>]*>\s*Wait\s*<\/p>/s
    );
    assert.match(
        settingsHtml,
        /<p\b(?=[^>]*id="privacyLoadingStatus")(?=[^>]*class="settings-loading-note")[^>]*>\s*Wait\s*<\/p>/s
    );

    assert.match(
        styleAfterCss,
        /\.fetch-loading::after,\s*\.settings-loading-note::after/
    );
    assert.match(styleAfterCss, /--chain-loader-svg:/);
    assert.equal((styleAfterCss.match(/%3Cpath/g) || []).length, 2);
    assert.match(styleAfterCss, /@keyframes mustmake-chain-spin/);
    assert.match(
        styleAfterCss,
        /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.fetch-loading::after,\s*\.settings-loading-note::after/
    );
});
