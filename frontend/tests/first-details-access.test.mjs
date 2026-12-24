import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const guardSource = await readFile(
    new URL("../js/core/guard-first-details.js", import.meta.url),
    "utf8"
);
const firstDetailsHtml = await readFile(
    new URL("../pages/firstdetails.html", import.meta.url),
    "utf8"
);

function runGuard({ user = null, pendingSignup = false } = {}) {
    const location = { replace: url => (location.redirectedTo = url) };
    const document = { documentElement: { hidden: false } };
    const context = {
        document,
        window: { location },
        localStorage: {
            getItem: key =>
                key === "user" && user ? JSON.stringify(user) : null
        },
        sessionStorage: {
            getItem: key =>
                key === "pendingSignup" && pendingSignup ? "true" : null
        }
    };
    vm.runInNewContext(guardSource, context);
    return { document, location };
}

test("first-details redirects signed-in users to the app", () => {
    const { document, location } = runGuard({ user: { id: "user-1" } });

    assert.equal(location.redirectedTo, "/today");
    assert.equal(document.documentElement.hidden, true);
});

test("first-details sends guests without a pending signup to the public home page", () => {
    const { document, location } = runGuard();

    assert.equal(location.redirectedTo, "/");
    assert.equal(document.documentElement.hidden, true);
});

test("first-details remains available to guests completing a pending signup", () => {
    const { document, location } = runGuard({ pendingSignup: true });

    assert.equal(location.redirectedTo, undefined);
    assert.equal(document.documentElement.hidden, false);
    assert.match(firstDetailsHtml, /guard-first-details\.js/);
});
