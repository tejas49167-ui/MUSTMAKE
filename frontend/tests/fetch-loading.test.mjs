import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("fetching placeholder texts are preserved and paired with the 2-chain loading animation", async () => {
    const pages = [
        {
            file: "../pages/index.html",
            pattern:
                /id="userWorkouts"[^>]*><p class="fetch-loading">Keep working, it will make you feel good <\/p><\/div>/
        },
        {
            file: "../pages/history.html",
            pattern:
                /id="history"><p class="fetch-loading">Discipline always surprises<\/p><\/section>/
        },
        {
            file: "../pages/competition.html",
            pattern:
                /id="competitionList"[^>]*><p class="fetch-loading">Work hard with good mindset<\/p><\/div>/
        },
        {
            file: "../pages/profile.html",
            pattern:
                /id="history"><p class="fetch-loading">You can and you must<\/p><\/div>/
        },
        {
            file: "../pages/user-profile.html",
            pattern:
                /<p class="no-workout fetch-loading">You get only if you go and get <\/p>/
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
        /id="reminderLoadingStatus" class="settings-loading-note"[^>]*>Wait<\/p>/
    );
    assert.match(
        settingsHtml,
        /id="privacyLoadingStatus" class="settings-loading-note"[^>]*>Wait<\/p>/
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
