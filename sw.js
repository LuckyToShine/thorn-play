// Thorn offline: keeps the whole game in a cache, so an installed game opens
// with no connection. Each visit first asks the site whether any file changed.
// If one did, that same visit plays the new build. If the site does not answer,
// it plays the kept one.
// Nothing here needs a version bump when the game is rebuilt; edit CORE only
// when a file the game cannot start without is added, renamed or removed.
"use strict";

// One build. bridge.js and thorn.wasm must come from the same build, so these
// are stored and replaced together.
const CORE = [
    "index.html",
    "thorn.wasm",
    "gl.js",
    "audio.js",
    "bridge.js",
    "BigBlueTerm437.ttf",
    "logo.png",
];
// Big, and the game plays without them. Kept apart: each may be missing or
// fail alone, and they survive new builds. One is fetched again only when its
// size changes, so a new recording of the very same size needs a new name.
const MUSIC = [
    "music/rose.mp3",
    "music/rose_lowpass.mp3",
    "music/RestYouSingingGiant.mp3",
];

const CORE_PREFIX = "thorn-core-";
const MUSIC_CACHE = "thorn-music";
const ROOT = self.registration.scope;
// How long a visit waits for the site's answer before it plays the kept build.
const PATIENCE_MS = 3000;

// The build the open page started with, so another cannot mix into it.
let current = null;
// A build on its way: file -> promise of its response. The page is served from
// here while the cache fills, so nothing is downloaded twice.
let arriving = null;

const url = (file) => new URL(file, ROOT).href;
// Skip the browser's HTTP cache unless the server confirms it is still good.
const fresh = (file, method) =>
    new Request(url(file), { method: method || "GET", cache: "no-cache" });

const born = (name) => Number(name.slice(CORE_PREFIX.length));

async function builds() {
    const names = (await caches.keys()).filter((n) => n.startsWith(CORE_PREFIX));
    return names.sort((a, b) => born(b) - born(a));
}

// Newest complete build, or null. index.html is stored last, so where it is,
// the rest is too.
async function newestBuild() {
    for (const name of await builds()) {
        if (await (await caches.open(name)).match(url("index.html"))) return name;
    }
    return null;
}

// Start downloading a build. `files` gives each response as soon as it begins;
// `stored` settles once all of them are kept, or none.
function download() {
    const name = CORE_PREFIX + Date.now();
    const files = new Map();
    for (const file of CORE) {
        const response = fetch(fresh(file)).then((res) => {
            if (!res.ok) throw new Error(file + ": " + res.status);
            return { page: res, keep: res.clone() };
        });
        response.catch(() => {}); // reported through `stored`
        files.set(file, response);
    }
    const stored = (async () => {
        try {
            const cache = await caches.open(name);
            const keep = async (file) => cache.put(url(file), (await files.get(file)).keep);
            await Promise.all(CORE.filter((f) => f !== "index.html").map(keep));
            await keep("index.html");
        } catch (e) {
            await caches.delete(name);
            throw e;
        }
    })();
    return { name, files, stored };
}

// What identifies one version of a file. W/ only marks a compressed copy.
function mark(res) {
    const h = res.headers;
    return (h.get("etag") || h.get("last-modified") || "").replace(/^W\//, "");
}

// Does the site have another build than the cache `name`? Not when it is
// unreachable or a file is missing there: then the kept game is the good one.
async function changed(name) {
    try {
        const cache = await caches.open(name);
        const live = await Promise.all(CORE.map((f) => fetch(fresh(f, "HEAD"))));
        if (live.some((res) => !res.ok)) return false;
        const kept = await Promise.all(CORE.map((f) => cache.match(url(f))));
        return live.some((res, i) => !kept[i] || !mark(res) || mark(kept[i]) !== mark(res));
    } catch (e) {
        return false;
    }
}

async function keptPage(name) {
    current = name;
    for (const old of await builds()) {
        if (born(old) < born(name)) await caches.delete(old);
    }
    return (await caches.open(name)).match(url("index.html"));
}

async function newPage(event) {
    if (!arriving) {
        const build = download();
        arriving = build;
        event.waitUntil(build.stored.then(() => { current = build.name; }, () => {})
            .then(() => { arriving = null; }));
    }
    current = null;
    return (await arriving.files.get("index.html")).page.clone();
}

async function openPage(event) {
    const kept = await newestBuild();
    if (kept && !arriving) {
        const check = changed(kept);
        const late = new Promise((done) => setTimeout(done, PATIENCE_MS, "late"));
        const answer = await Promise.race([check, late]);
        if (answer === "late") {
            // Play now; a new build is kept for the next visit.
            event.waitUntil(check.then((yes) => yes && download().stored).catch(() => {}));
        }
        if (answer !== true) return keptPage(kept);
    }
    try {
        return await newPage(event);
    } catch (e) {
        return kept ? keptPage(kept) : fetch(event.request);
    }
}

async function coreFile(file, request) {
    if (arriving) {
        try { return (await arriving.files.get(file)).page.clone(); }
        catch (e) { return fetch(request); }
    }
    const name = current || (await newestBuild());
    const hit = name && (await (await caches.open(name)).match(url(file)));
    return hit || fetch(request);
}

async function refreshSong(cache, song) {
    const kept = await cache.match(url(song));
    if (kept) {
        const live = await fetch(fresh(song, "HEAD"));
        const size = live.headers.get("content-length");
        if (!live.ok || !size || live.headers.get("content-encoding")) return;
        const had = kept.headers.get("content-length") || (await kept.blob()).size;
        if (Number(size) === Number(had)) return;
    }
    await cache.add(fresh(song));
}

// One at a time, smallest wait first. A song that fails is tried next visit.
let refreshing = null;
function refreshMusic() {
    refreshing = refreshing || (async () => {
        const cache = await caches.open(MUSIC_CACHE);
        for (const song of MUSIC) await refreshSong(cache, song).catch(() => {});
    })().catch(() => {}).then(() => { refreshing = null; });
    return refreshing;
}

// Players ask for media in byte ranges, and Safari plays nothing unless the
// answer is a real 206.
async function musicFile(song, request) {
    const kept = await (await caches.open(MUSIC_CACHE)).match(url(song));
    if (!kept) return fetch(request);
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") || "");
    if (!range || (!range[1] && !range[2])) return kept;

    const blob = await kept.blob();
    const size = blob.size;
    let start = Number(range[1]);
    let end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (!range[1]) { // "bytes=-500": the last 500
        start = Math.max(0, size - Number(range[2]));
        end = size - 1;
    }
    if (start >= size || start > end) {
        return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
    }
    return new Response(blob.slice(start, end + 1), {
        status: 206,
        headers: {
            "Content-Type": kept.headers.get("content-type") || "audio/mpeg",
            "Content-Length": String(end - start + 1),
            "Content-Range": "bytes " + start + "-" + end + "/" + size,
            "Accept-Ranges": "bytes",
        },
    });
}

self.addEventListener("install", (event) => {
    self.skipWaiting();
    event.waitUntil(download().stored);
});

self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

// The page says this once it runs: on a first visit the worker was not there
// for the navigation, and the songs should not hold up the install.
self.addEventListener("message", (event) => {
    if (event.data === "keep-music") event.waitUntil(refreshMusic());
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    const at = request.url.split(/[?#]/)[0];
    if (request.method !== "GET" || !at.startsWith(ROOT)) return;
    const file = at.slice(ROOT.length) || "index.html";

    if (file === "index.html" && request.mode === "navigate") {
        event.respondWith(openPage(event));
    } else if (MUSIC.includes(file)) {
        event.respondWith(musicFile(file, request));
    } else if (CORE.includes(file)) {
        event.respondWith(coreFile(file, request));
    }
    // Anything else on the site goes to the network untouched.
});
