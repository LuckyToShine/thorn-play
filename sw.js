// Thorn offline: the whole game is served from a cache, and each visit looks
// for a newer build in the background. A new build plays from the next visit.
// Nothing here needs a version bump when the game is rebuilt; edit CORE only
// when a file the game needs is added, renamed or removed.
"use strict";

// One build. These are always stored and replaced together, because bridge.js
// and thorn.wasm must come from the same build.
const CORE = [
    "index.html",
    "thorn.wasm",
    "gl.js",
    "audio.js",
    "bridge.js",
    "BigBlueTerm437.ttf",
    "logo.png",
];
// 16 MB, so it is kept apart: it may fail without blocking the game, and it
// survives new builds. It is fetched again only when its size changes. A new
// song of the very same size needs a new file name.
const MUSIC = "music/RestYouSingingGiant.mp3";

const CORE_PREFIX = "thorn-core-";
const MUSIC_CACHE = "thorn-music";
const ROOT = self.registration.scope;

// The build the open page started with. Chosen on navigation, so a build that
// lands while a page is loading cannot mix into it.
let current = null;

const url = (file) => new URL(file, ROOT).href;
// Skip the browser's HTTP cache unless the server confirms it is still good.
const fresh = (file, method) =>
    new Request(url(file), { method: method || "GET", cache: "no-cache" });

async function builds() {
    const names = (await caches.keys()).filter((n) => n.startsWith(CORE_PREFIX));
    names.sort((a, b) => b.slice(CORE_PREFIX.length) - a.slice(CORE_PREFIX.length));
    return names;
}

// Newest complete build, or null. addAll() stores every file or none, so one
// file being there means they all are.
async function newestBuild() {
    for (const name of await builds()) {
        if (await (await caches.open(name)).match(url("index.html"))) return name;
    }
    return null;
}

async function storeBuild() {
    const name = CORE_PREFIX + Date.now();
    try {
        await (await caches.open(name)).addAll(CORE.map((f) => fresh(f)));
    } catch (e) {
        await caches.delete(name);
        throw e;
    }
}

// What identifies one version of a file. W/ only marks a compressed copy.
function mark(res) {
    const h = res.headers;
    return (h.get("etag") || h.get("last-modified") || "").replace(/^W\//, "");
}

async function refreshBuild() {
    const name = await newestBuild();
    if (!name) return storeBuild();
    const cache = await caches.open(name);
    const live = await Promise.all(CORE.map((f) => fetch(fresh(f, "HEAD"))));
    if (live.some((res) => res.status === 404)) {
        // The site no longer has a file listed here, so no full build can be
        // stored. Let the network serve the game rather than hold an old one.
        for (const n of await builds()) await caches.delete(n);
        current = null;
        return;
    }
    if (live.some((res) => !res.ok)) return;
    for (let i = 0; i < CORE.length; i++) {
        const kept = await cache.match(url(CORE[i]));
        if (!kept || !mark(live[i]) || mark(kept) !== mark(live[i])) return storeBuild();
    }
}

async function refreshMusic() {
    const cache = await caches.open(MUSIC_CACHE);
    const kept = await cache.match(url(MUSIC));
    if (kept) {
        const live = await fetch(fresh(MUSIC, "HEAD"));
        const size = live.headers.get("content-length");
        if (!live.ok || !size || live.headers.get("content-encoding")) return;
        const had = kept.headers.get("content-length") || (await kept.blob()).size;
        if (Number(size) === Number(had)) return;
    }
    await cache.add(fresh(MUSIC));
}

// Offline or a dropped download: keep what is stored and try on the next visit.
const running = new Map();
function quietly(job) {
    if (!running.has(job)) {
        running.set(job, job().catch(() => {}).then(() => running.delete(job)));
    }
    return running.get(job);
}

async function openPage(request) {
    current = await newestBuild();
    if (!current) return fetch(request);
    for (const name of await builds()) {
        if (Number(name.slice(CORE_PREFIX.length)) < Number(current.slice(CORE_PREFIX.length))) {
            await caches.delete(name);
        }
    }
    return coreFile("index.html", request);
}

async function coreFile(file, request) {
    const name = current || (await newestBuild());
    const hit = name && (await (await caches.open(name)).match(url(file)));
    return hit || fetch(request);
}

// Players ask for media in byte ranges, and Safari plays nothing unless the
// answer is a real 206.
async function musicFile(request) {
    const kept = await (await caches.open(MUSIC_CACHE)).match(url(MUSIC));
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
    event.waitUntil(storeBuild());
});

self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

// The page says this once it has loaded: on a first visit the worker is not
// there yet for the navigation, and the song should not hold up the install.
self.addEventListener("message", (event) => {
    if (event.data === "keep-music") event.waitUntil(quietly(refreshMusic));
});

self.addEventListener("fetch", (event) => {
    const request = event.request;
    const at = request.url.split(/[?#]/)[0];
    if (request.method !== "GET" || !at.startsWith(ROOT)) return;
    const file = at.slice(ROOT.length) || "index.html";

    if (file === "index.html" && request.mode === "navigate") {
        const page = openPage(request);
        event.respondWith(page);
        event.waitUntil(page.catch(() => {}).then(() =>
            Promise.all([quietly(refreshBuild), quietly(refreshMusic)])));
    } else if (file === MUSIC) {
        event.respondWith(musicFile(request));
    } else if (CORE.includes(file)) {
        event.respondWith(coreFile(file, request));
    }
    // Anything else on the site goes to the network untouched.
});
