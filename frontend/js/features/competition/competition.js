const { escapeHTML, formatWorkoutDetails } = window.MUSTMAKE.presentation;
const sessionCache = window.MUSTMAKE.sessionCache;

function authHeaders() {
    return { "Content-Type": "application/json" };
}

const usernameSearch = document.getElementById("usernameSearch");
const searchResults = document.getElementById("searchResults");
const competitionList = document.getElementById("competitionList");
const searchControl = document.getElementById("peopleSearch");
const searchToggle = document.getElementById("searchToggle");
const competitionCacheKey = getCompetitionCacheKey();

function getCompetitionCacheKey() {
    const user = window.MUSTMAKE.readCachedUser();
    const userId = user?._id || user?.id || user?.username;
    return userId ? `mustmake_competition_${encodeURIComponent(userId)}` : null;
}

function readCompetitionCache() {
    const cached = sessionCache.read(competitionCacheKey, "competition data");
    return Array.isArray(cached) ? cached : null;
}

function writeCompetitionCache(competitions) {
    sessionCache.write(competitionCacheKey, competitions, "competition data");
}

function getCompetitorId(competitor) {
    return String(competitor.id ?? competitor._id ?? "");
}

const addedCompetitorIds = new Set(
    (readCompetitionCache() || []).map(getCompetitorId).filter(Boolean)
);

let searchTimer = null;
let searchGeneration = 0;
let searchToast = null;
let activeSearchController = null;

searchControl.classList.add("is-open");
searchToggle.addEventListener("click", () => usernameSearch.focus());

usernameSearch.addEventListener("input", () => {
    const username = usernameSearch.value.trim();
    clearTimeout(searchTimer);
    activeSearchController?.abort();
    activeSearchController = null;

    if (!username) {
        searchGeneration += 1;
        searchToast?.dismiss();
        searchToast = null;
        searchResults.replaceChildren();
        return;
    }

    searchGeneration += 1;
    searchToast?.dismiss();
    searchToast = null;
    searchResults.replaceChildren();

    searchTimer = setTimeout(() => {
        searchUsers(username);
    }, 300);
});

async function searchUsers(username, { showLoadingToast = true } = {}) {
    const generation = ++searchGeneration;
    activeSearchController?.abort();
    const controller = new AbortController();
    activeSearchController = controller;
    if (!showLoadingToast) {
        searchToast?.dismiss();
        searchToast = null;
    } else {
        searchToast = window.MUSTMAKE.updateOrShowToast(
            searchToast,
            "Searching users…",
            { type: "loading" }
        );
    }

    try {
        const response = await fetch(
            `${window.backend_url}/api/users/search?q=${encodeURIComponent(username)}`,
            { headers: authHeaders(), signal: controller.signal }
        );

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        if (!response.ok) {
            throw new Error("Search failed.");
        }

        const users = await response.json();
        const currentSearch = usernameSearch.value.trim();

        if (generation !== searchGeneration || currentSearch !== username)
            return;

        if (showLoadingToast) {
            searchToast?.dismiss();
            searchToast = null;
        }
        displaySearchResults(users);
    } catch (error) {
        if (error.name === "AbortError") return;
        console.error("Competition search error:", error);
        if (
            generation !== searchGeneration ||
            usernameSearch.value.trim() !== username
        )
            return;
        searchResults.replaceChildren();
        if (showLoadingToast) {
            searchToast?.update("Could not search users.", { type: "error" });
            searchToast = null;
        } else {
            window.showToast("Could not search users.", { type: "error" });
        }
    } finally {
        if (activeSearchController === controller) {
            activeSearchController = null;
        }
    }
}

function displaySearchResults(users) {
    const availableUsers = (users || []).filter(
        user => !addedCompetitorIds.has(String(user._id))
    );

    if (availableUsers.length === 0) {
        searchResults.innerHTML = `<p class="search-status">Searched user acc is private or not exist or already added to your list </p>`;
        return;
    }

    searchResults.innerHTML = availableUsers
        .map(user => {
            const name = escapeHTML(user.name);
            const username = escapeHTML(user.username);

            return `
            <div class="competition-result">
                <a class="competition-user competition-user-link" href="/user-profile?id=${encodeURIComponent(user._id)}">
                    ${
                        user.profilePicture
                            ? `<img src="${escapeHTML(user.profilePicture)}" alt="" class="competition-avatar">`
                            : `<div class="competition-avatar placeholder">${name.charAt(0).toUpperCase()}</div>`
                    }
                    <div class="competition-user-info">
                        <strong>${name}</strong>
                        <span>@${username}</span>
                    </div>
                </a>
                <button class="main-button add-competitor-button" data-user-id="${user._id}">+</button>
            </div>
        `;
        })
        .join("");

    searchResults.querySelectorAll(".add-competitor-button").forEach(button => {
        button.addEventListener("click", () => {
            addCompetitor(button.dataset.userId, button);
        });
    });
}

async function addCompetitor(competitorId, button) {
    button.disabled = true;
    button.textContent = "...";

    try {
        const response = await fetch(
            `${window.backend_url}/api/competition/add`,
            {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({ competitorId })
            }
        );

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        const data = await response.json();

        if (!response.ok) {
            button.disabled = false;
            button.textContent = "Add";
            window.showToast(data.message || "Could not add competitor.", {
                type: "error"
            });
            return;
        }

        addedCompetitorIds.add(String(competitorId));
        await loadCompetition({ renderCache: false });
        if (usernameSearch.value.trim()) {
            searchUsers(usernameSearch.value.trim(), {
                showLoadingToast: false
            });
        }
    } catch (error) {
        console.error("Add competitor error:", error);
        button.disabled = false;
        button.textContent = "Add";
        window.showToast("Could not connect to server.", { type: "error" });
    }
}

async function removeCompetitor(competitorId, button) {
    button.disabled = true;
    button.textContent = "...";

    try {
        const response = await fetch(
            `${window.backend_url}/api/competition/${encodeURIComponent(competitorId)}`,
            {
                method: "DELETE",
                headers: authHeaders()
            }
        );

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        const data = await response.json();

        if (!response.ok) {
            button.disabled = false;
            button.textContent = "−";
            window.showToast(data.message || "Could not remove competitor.", {
                type: "error"
            });
            return;
        }

        addedCompetitorIds.delete(String(competitorId));
        searchResults
            .querySelectorAll(".add-competitor-button")
            .forEach(addButton => {
                if (addButton.dataset.userId === competitorId) {
                    addButton.textContent = "+";
                }
            });

        await loadCompetition({ renderCache: false });
        if (usernameSearch.value.trim()) {
            searchUsers(usernameSearch.value.trim(), {
                showLoadingToast: false
            });
        }
    } catch (error) {
        console.error("Remove competitor error:", error);
        button.disabled = false;
        button.textContent = "−";
        window.showToast("Could not connect to server.", { type: "error" });
    }
}

const COMPETITORS_PAGE_SIZE = 20;
let competitionItems = [];
let competitionPage = 1;
let competitionHasMore = false;
let competitionLoadingMore = false;

function normalizeCompetitionResponse(data) {
    if (Array.isArray(data)) {
        return {
            competitors: data,
            pagination: {
                page: 1,
                limit: data.length || COMPETITORS_PAGE_SIZE,
                total: data.length,
                hasMore: false
            }
        };
    }
    const competitors = Array.isArray(data?.competitors)
        ? data.competitors
        : [];
    const pagination = data?.pagination || {
        page: 1,
        limit: COMPETITORS_PAGE_SIZE,
        total: competitors.length,
        hasMore: false
    };
    return { competitors, pagination };
}

async function loadCompetition({ renderCache = true, page = 1 } = {}) {
    const isAppend = page > 1;
    const cachedCompetition =
        !isAppend && renderCache ? readCompetitionCache() : null;
    if (cachedCompetition) renderCompetition(cachedCompetition);

    try {
        const query = new URLSearchParams({
            page: String(page),
            limit: String(COMPETITORS_PAGE_SIZE)
        });
        const response = await fetch(
            `${window.backend_url}/api/competition?${query}`,
            {
                headers: authHeaders()
            }
        );

        if (response.status === 401) {
            await window.MUSTMAKE.logout();
            return;
        }

        if (!response.ok) {
            throw new Error("Could not load competition.");
        }

        const payload = await response.json();
        const { competitors, pagination } =
            normalizeCompetitionResponse(payload);

        if (isAppend) {
            const seen = new Set(competitionItems.map(getCompetitorId));
            for (const item of competitors) {
                const id = getCompetitorId(item);
                if (id && !seen.has(id)) {
                    seen.add(id);
                    competitionItems.push(item);
                }
            }
        } else {
            competitionItems = competitors;
            addedCompetitorIds.clear();
        }

        competitionPage = pagination.page || page;
        competitionHasMore = Boolean(pagination.hasMore);

        competitionItems.forEach(competitor => {
            const competitorId = getCompetitorId(competitor);
            if (competitorId) addedCompetitorIds.add(competitorId);
        });
        writeCompetitionCache(competitionItems);
        renderCompetition(competitionItems, { hasMore: competitionHasMore });
    } catch (error) {
        console.error("Load competition error:", error);
        if (!isAppend && !cachedCompetition) {
            competitionList.replaceChildren();
            window.showToast(error.message || "Could not load competition.", {
                type: "error"
            });
        } else if (!isAppend) {
            window.showToast(
                "Could not refresh the competition list. Showing saved data.",
                { type: "warning" }
            );
        } else {
            window.showToast("Could not load more competitors.", {
                type: "error"
            });
        }
    }
}

async function loadMoreCompetitors(button) {
    if (competitionLoadingMore || !competitionHasMore) return;
    competitionLoadingMore = true;
    button.disabled = true;
    button.textContent = "Loading…";
    try {
        await loadCompetition({
            renderCache: false,
            page: competitionPage + 1
        });
    } finally {
        competitionLoadingMore = false;
    }
}

function renderCompetition(competitions, { hasMore = false } = {}) {
    if (competitions.length === 0) {
        competitionList.innerHTML = `<p class="no-workout">It's you vs you </p>`;
        return;
    }

    competitionList.innerHTML = "";

    for (const competitor of competitions) {
        const card = document.createElement("div");
        card.className = "competition-card";

        const safeName = escapeHTML(competitor.name);
        const photo = competitor.profilePicture
            ? `<img src="${escapeHTML(competitor.profilePicture)}" alt="" class="competition-avatar">`
            : `<div class="competition-avatar placeholder">${safeName.charAt(0).toUpperCase()}</div>`;
        const todayWorkouts = competitor.todayWorkouts || [];
        const workoutsMarkup = todayWorkouts.length
            ? todayWorkouts
                  .map(workout => {
                      const details = formatWorkoutDetails(workout);
                      return `<p class="recent-workouts"><strong>${escapeHTML(workout.exercise)}</strong>${details ? ` · ${escapeHTML(details)}` : ""}</p>`;
                  })
                  .join("")
            : '<p class="recent-workouts">No workouts recorded today.</p>';

        card.innerHTML = `
            <div class="competition-card-header">
                <a class="competition-card-profile competition-user-link" href="/user-profile?id=${encodeURIComponent(competitor.id)}">
                    ${photo}
                    <div class="competition-user-info">
                        <h3>${safeName}</h3>
                    </div>
                </a>
                <button type="button" class="main-button remove-competitor-button" data-user-id="${encodeURIComponent(competitor.id)}" aria-label="Remove competitor" title="Remove competitor">−</button>
            </div>
            <div class="today-workouts">${workoutsMarkup}</div>
        `;

        card.querySelector(".remove-competitor-button").addEventListener(
            "click",
            event => {
                removeCompetitor(
                    event.currentTarget.dataset.userId,
                    event.currentTarget
                );
            }
        );

        competitionList.appendChild(card);
    }

    if (hasMore) {
        const loadMoreButton = document.createElement("button");
        loadMoreButton.type = "button";
        loadMoreButton.className = "main-button competition-load-more";
        loadMoreButton.textContent = "Load more competitors";
        loadMoreButton.addEventListener("click", () => {
            void loadMoreCompetitors(loadMoreButton);
        });
        competitionList.appendChild(loadMoreButton);
    }
}

if (!window.MUSTMAKE.hasSignedInUser()) {
    window.location.href = "/login";
} else {
    loadCompetition();
}
