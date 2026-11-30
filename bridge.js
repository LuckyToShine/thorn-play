// Thorn browser glue: the JS half of src/web.rs.
// A miniquad plugin; load after gl.js and audio.js, before load("thorn.wasm").
// Strings travel as UTF-8 bytes in wasm memory:
//   Rust -> JS: (ptr, len) arguments.
//   JS -> Rust: the call returns the byte length (-1 = None) and stages the
//   bytes; Rust allocates that many and calls thorn_read_out(ptr) to copy.
"use strict";

(function () {
    var canvas = document.getElementById("glcanvas");

    var enc = new TextEncoder(); // also turns lone surrogates into U+FFFD
    var dec = new TextDecoder("utf-8");
    var staged = null;
    function str(ptr, len) {
        return dec.decode(new Uint8Array(wasm_memory.buffer, ptr, len));
    }
    function ret(s) {
        if (s == null) { staged = null; return -1; }
        staged = enc.encode(s);
        return staged.length;
    }

    function el(tag, attrs, text) {
        var e = document.createElement(tag);
        for (var k in attrs) e.setAttribute(k, attrs[k]);
        if (text) e.textContent = text;
        return e;
    }

    // Keep keys, clipboard and drops inside our HTML widgets: gl.js listens on
    // the canvas (keys) and on window (paste/copy/cut/drop, which it
    // preventDefault()s, which would break pasting into the textarea).
    function isolate(node) {
        ["keydown", "keyup", "keypress", "paste", "copy", "cut", "drop", "dragover"]
            .forEach(function (t) {
                node.addEventListener(t, function (e) { e.stopPropagation(); });
            });
    }

    function refocusCanvas() {
        var a = document.activeElement;
        if (a && a !== canvas && a !== document.body && a.blur) a.blur();
        canvas.focus();
    }

    // ---------- styles (1-bit: black, white, monospace, square corners) ----------
    var style = el("style", {});
    style.textContent = [
        "#thorn-deck{position:fixed;inset:0;z-index:10;display:none;align-items:center;",
        "  justify-content:center;background:rgba(0,0,0,.75);padding:8px;box-sizing:border-box}",
        "#thorn-deck.open{display:flex}",
        "#thorn-deck .panel{background:#000;color:#fff;border:2px solid #fff;padding:16px;",
        "  width:100%;max-width:520px;max-height:100%;overflow:auto;box-sizing:border-box;",
        "  display:flex;flex-direction:column;gap:12px;outline:none}",
        "@font-face{font-family:BigBlue;src:url(BigBlueTerm437.ttf)}",
        "#thorn-deck *,#thorn-text{font-family:BigBlue,monospace;font-size:16px;color:#fff;",
        "  background:#000;border-radius:0;box-sizing:border-box}",
        "#thorn-deck h2{margin:0;font-size:20px;font-weight:bold}",
        "#thorn-deck input[type=file]{width:100%;border:2px solid #fff;padding:6px}",
        "#thorn-deck input[type=file]::file-selector-button{font:inherit;color:#fff;",
        "  background:#000;border:2px solid #fff;border-radius:0;padding:4px 8px;margin-right:8px}",
        "#thorn-deck textarea{width:100%;min-height:140px;border:2px solid #fff;padding:6px;",
        "  resize:vertical}",
        "#thorn-deck textarea::placeholder{color:#fff;opacity:.6}",
        "#thorn-deck .row{display:flex;gap:12px}",
        "#thorn-deck button{flex:1;border:2px solid #fff;padding:10px;cursor:pointer}",
        "#thorn-deck button:focus-visible,#thorn-deck textarea:focus,",
        "  #thorn-deck input:focus-visible{outline:2px dashed #fff;outline-offset:2px}",
        "#thorn-deck button:active{background:#fff;color:#000}",
        "#thorn-deck .hint{margin:0}",
        "#thorn-deck .msg{margin:0}",
        "#thorn-deck .msg:empty{display:none}",
        "#thorn-text{position:fixed;z-index:10;display:none;border:2px solid #fff;",
        "  padding:0 6px;outline:none;margin:0;transform-origin:0 0}",
        "body.thorn-force-landscape #glcanvas{transform-origin:0 0;transform:rotate(90deg)}",
    ].join("\n");
    document.head.appendChild(style);

    // ---------- deck loader ----------
    var deckQueue = [];
    var taken = null; // submission being read by thorn_deck_take
    var deck = el("div", { id: "thorn-deck" });
    var panel = el("div", { class: "panel", role: "dialog", "aria-modal": "true",
        "aria-labelledby": "thorn-deck-title", tabindex: "-1" });
    var title = el("h2", { id: "thorn-deck-title" }, "Load a deck");
    var file = el("input", { type: "file", accept: ".txt,.xml,.csv,.tsv",
        "aria-label": "Deck file" });
    var paste = el("textarea", { placeholder: "…or paste your questions here",
        "aria-label": "Paste questions", spellcheck: "false" });
    var row = el("div", { class: "row" });
    var loadBtn = el("button", { type: "button" }, "Load");
    var cancelBtn = el("button", { type: "button" }, "Cancel");
    var msg = el("p", { class: "msg", role: "alert" });
    var hint = el("p", { class: "hint" },
        "Formats: txt, xml, csv, tsv");
    row.append(loadBtn, cancelBtn);
    panel.append(title, file, paste, row, msg, hint);
    deck.appendChild(panel);
    isolate(deck);

    function deckIsOpen() { return deck.classList.contains("open"); }

    function deckOpen() {
        file.value = "";
        paste.value = "";
        msg.textContent = "";
        loadBtn.disabled = false;
        deck.classList.add("open");
        // Take focus off the canvas so keys stop reaching the game. Not the
        // textarea: on phones that would pop the keyboard over the dialog.
        panel.focus();
    }

    function deckClose() {
        if (!deckIsOpen()) return;
        deck.classList.remove("open");
        refocusCanvas();
    }

    function deckSubmit(name, text) {
        deckQueue.push({ name: name, text: text });
        deckClose();
    }

    loadBtn.addEventListener("click", function () {
        var f = file.files && file.files[0];
        if (f) {
            loadBtn.disabled = true;
            msg.textContent = "Reading " + f.name + "…";
            var reader = new FileReader();
            reader.onload = function () {
                loadBtn.disabled = false;
                if (String(reader.result).trim() === "") {
                    msg.textContent = "That file is empty.";
                    return;
                }
                deckSubmit(f.name, reader.result);
            };
            reader.onerror = function () {
                loadBtn.disabled = false;
                msg.textContent = "Could not read that file.";
            };
            reader.readAsText(f, "UTF-8");
        } else if (paste.value.trim() !== "") {
            deckSubmit(null, paste.value);
        } else {
            msg.textContent = "Choose a file or paste some questions first.";
        }
    });
    cancelBtn.addEventListener("click", deckClose);
    deck.addEventListener("keydown", function (e) {
        if (e.key === "Escape") deckClose();
    });

    // ---------- text input ----------
    var textQueue = [];
    var textEscape = false; // Escape pressed in the field, not yet taken
    var rect = null; // canvas-pixel rect while shown
    var text = el("input", { id: "thorn-text", type: "text", autocomplete: "off",
        autocorrect: "off", autocapitalize: "off", spellcheck: "false",
        enterkeyhint: "done", "aria-label": "Answer" });
    isolate(text);

    function placeText() {
        if (!rect) return;
        var r = canvas.getBoundingClientRect();
        // Rotated (forced landscape): the canvas' x runs down the screen and
        // its y runs right to left, so the field turns with it.
        var sx = (rotated ? r.height : r.width) / (canvas.width || 1);
        var sy = (rotated ? r.width : r.height) / (canvas.height || 1);
        var h = rect[3] * sy;
        if (rotated) {
            text.style.left = (r.right - rect[1] * sy) + "px";
            text.style.top = (r.top + rect[0] * sx) + "px";
        } else {
            text.style.left = (r.left + rect[0] * sx) + "px";
            text.style.top = (r.top + rect[1] * sy) + "px";
        }
        text.style.transform = rotated ? "rotate(90deg)" : "";
        text.style.width = (rect[2] * sx) + "px";
        text.style.height = h + "px";
        // >= 16px or iOS zooms the page when the field gets focus.
        text.style.fontSize = Math.max(16, Math.round(h * 0.55)) + "px";
    }

    text.addEventListener("keydown", function (e) {
        if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            textQueue.push(text.value);
        } else if (e.key === "Escape" && !e.isComposing) {
            e.preventDefault();
            textEscape = true;
        }
    });
    window.addEventListener("resize", placeText);

    document.body.append(deck, text);

    // ---------- audio ----------
    // macroquad's audio.js (quad-snd) creates its AudioContext in audio_init,
    // which runs at startup, before any user gesture: Chrome then warns and
    // keeps it suspended. So audio_init is deferred to the first gesture, and
    // every audio call is guarded: missing or broken audio must never stop
    // the game (a missing import would even fail instantiation).
    var AUDIO_DEFAULTS = {
        audio_init: undefined, audio_add_buffer: 0, audio_play_buffer: 0,
        audio_source_is_loaded: false, audio_source_set_volume: undefined,
        audio_source_stop: undefined, audio_source_delete: undefined,
        audio_playback_stop: undefined, audio_playback_set_volume: undefined,
    };
    var realAudioInit = null;
    var audioReady = false;
    function unlockAudio() {
        if (!audioReady && realAudioInit) {
            try { realAudioInit(); audioReady = true; }
            catch (e) { realAudioInit = null; console.warn("Thorn: no audio", e); }
        }
        // A gesture that doesn't count as activation (e.g. touchstart) leaves
        // it suspended; keep trying on later gestures.
        try {
            if (audioReady && audio_context && audio_context.state === "suspended") {
                audio_context.resume().catch(function () {});
            }
        } catch (e) { /* audio.js not loaded */ }
    }
    ["pointerdown", "pointerup", "mousedown", "touchend", "keydown", "click"]
        .forEach(function (t) { window.addEventListener(t, unlockAudio, true); });
    // A hidden tab stops the game loop but not Web Audio: hold the run music
    // until the tab is back.
    // The song is an <audio> element outside the context: hold it too, so it
    // stays in step with the intro's frozen clock.
    document.addEventListener("visibilitychange", function () {
        try {
            if (song && document.hidden && !song.paused && !songTimer) { // not mid fade-out
                song.pause();
                songHeld = true;
            } else if (song && !document.hidden && songHeld) {
                songHeld = false;
                var p0 = song.play();
                if (p0) p0.catch(function () {});
            }
        } catch (e) { /* no song */ }
        try {
            if (!audioReady || !audio_context) return;
            var p = document.hidden ? audio_context.suspend() : audio_context.resume();
            if (p) p.catch(function () {});
        } catch (e) { /* audio.js not loaded */ }
    });

    // The singer's song streams from an <audio> element (quad-snd would
    // decode all 8:45 into memory). It goes through a GainNode on audio.js'
    // context: iOS ignores element.volume, and the context is already unlocked.
    var song = null, songGain = null, songTimer = 0, songRamp = 0, songHeld = false;
    function songPlay(volume) {
        try {
            clearTimeout(songTimer);
            songTimer = 0;
            clearInterval(songRamp);
            songRamp = 0;
            if (!song) song = new Audio("music/RestYouSingingGiant.mp3");
            // Lazy: the context may unlock after the first play; route through
            // it then (a media element can be wired to a context only once).
            if (!songGain && audioReady && audio_context) {
                songGain = audio_context.createGain();
                audio_context.createMediaElementSource(song).connect(songGain);
                songGain.connect(audio_context.destination);
            }
            var v = Math.min(1, Math.max(0, volume || 0));
            if (songGain) {
                song.volume = 1;
                songGain.gain.cancelScheduledValues(audio_context.currentTime);
                songGain.gain.setValueAtTime(v, audio_context.currentTime);
            } else {
                song.volume = v;
            }
            song.currentTime = 0;
            var p = song.play();
            if (p) p.catch(function () {});
        } catch (e) { console.warn("Thorn: no song", e); }
    }
    function songStop() {
        if (!song) return;
        var FADE = 1.5;
        try {
            if (songGain) {
                var g = songGain.gain, now = audio_context.currentTime;
                g.cancelScheduledValues(now);
                g.setValueAtTime(g.value, now);
                g.linearRampToValueAtTime(0, now + FADE);
            } else {
                // No Web Audio: step element.volume down over the same fade.
                var v0 = song.volume, t0 = Date.now();
                clearInterval(songRamp);
                songRamp = setInterval(function () {
                    var k = Math.min(1, (Date.now() - t0) / (FADE * 1000));
                    song.volume = v0 * (1 - k);
                    if (k >= 1) { clearInterval(songRamp); songRamp = 0; }
                }, 50);
            }
        } catch (e) { /* pause below regardless */ }
        clearTimeout(songTimer);
        songHeld = false;
        songTimer = setTimeout(function () { songTimer = 0; song.pause(); }, FADE * 1000);
    }

    // Wrap the audio plugin's imports (call from register_plugin, after
    // audio.js registered). Until unlocked they do nothing.
    function guardAudio(env) {
        Object.keys(AUDIO_DEFAULTS).forEach(function (name) {
            var real = typeof env[name] === "function" ? env[name] : null;
            var fallback = AUDIO_DEFAULTS[name];
            if (name === "audio_init") {
                realAudioInit = real;
                env[name] = function () {}; // see unlockAudio
                return;
            }
            env[name] = function () {
                if (!real || !audioReady) return fallback;
                try { return real.apply(null, arguments); }
                catch (e) { return fallback; }
            };
        });
    }

    // ---------- fullscreen (Safari/WebKit-safe) ----------
    // gl.js calls canvas.requestFullscreen() from requestAnimationFrame:
    // WebKit lacks the unprefixed API or rejects it outside a gesture, and a
    // fullscreen canvas hides our HTML overlays. So: the whole page goes
    // fullscreen, prefixed APIs are tried too, and a request that didn't take
    // is retried inside the next gesture. iPhone Safari has no Fullscreen API
    // at all: there it only toggles the `thorn-ios-fs` class.
    var root = document.documentElement;
    // Calls from Rust run inside a wasm frame; a resize must not re-enter
    // wasm from there (miniquad panics), so it waits for the next task.
    function deferResize() {
        setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 0);
    }
    var pendingFs = null; // wanted state not reached yet
    var iosFs = false;
    function fsElement() {
        return document.fullscreenElement || document.webkitFullscreenElement || null;
    }
    function hasFsApi() {
        return !!(root.requestFullscreen || root.webkitRequestFullscreen);
    }
    function quiet(f) {
        try {
            var p = f();
            if (p && p.catch) p.catch(function () {});
        } catch (e) { /* refused: retried on the next gesture */ }
    }
    function applyFs(want) {
        if (!hasFsApi()) {
            pendingFs = null;
            iosFs = want;
            root.classList.toggle("thorn-ios-fs", want);
            window.scrollTo(0, 1);
            deferResize();
            return;
        }
        if (want === !!fsElement()) { pendingFs = null; return; }
        if (want) {
            quiet(function () {
                return root.requestFullscreen ? root.requestFullscreen()
                    : root.webkitRequestFullscreen ? root.webkitRequestFullscreen()
                    : root.webkitEnterFullscreen ? root.webkitEnterFullscreen() : null;
            });
        } else {
            quiet(function () {
                return document.exitFullscreen ? document.exitFullscreen()
                    : document.webkitExitFullscreen ? document.webkitExitFullscreen() : null;
            });
        }
    }
    function setFullscreen(want) {
        pendingFs = !!want;
        applyFs(pendingFs);
    }
    ["pointerup", "touchend", "click", "keydown"].forEach(function (t) {
        window.addEventListener(t, function () {
            if (pendingFs !== null) applyFs(pendingFs);
        }, true);
    });
    ["fullscreenchange", "webkitfullscreenchange"].forEach(function (t) {
        document.addEventListener(t, function () {
            if (pendingFs === !!fsElement()) pendingFs = null;
        });
    });

    // ---------- forced landscape ----------
    // Title and Chiming Tree are landscape only. Lock the orientation where
    // the browser allows it; else, while the viewport is portrait, turn the
    // canvas 90deg clockwise at the swapped size, and map input to match.
    var forceLandscape = false;
    var rotated = false;
    function layoutLandscape() {
        var want = forceLandscape && window.innerHeight > window.innerWidth;
        var st = canvas.style;
        if (want) {
            st.left = window.innerWidth + "px";
            st.top = "0px";
            st.width = window.innerHeight + "px";
            st.height = window.innerWidth + "px";
        } else if (rotated) {
            st.left = st.top = st.width = st.height = "";
        }
        if (want !== rotated) {
            rotated = want;
            document.body.classList.toggle("thorn-force-landscape", want);
            deferResize();
        }
        placeText();
    }
    function setLandscape(force) {
        force = !!force;
        if (force === forceLandscape) return;
        forceLandscape = force;
        var o = window.screen && screen.orientation;
        if (o) {
            if (force && o.lock) quiet(function () { return o.lock("landscape"); });
            if (!force && o.unlock) quiet(function () { return o.unlock(); });
        }
        layoutLandscape();
    }
    // Before gl.js' own onresize (registered later), so it sees the new size.
    window.addEventListener("resize", layoutLandscape);
    // gl.js maps clientX/Y with the canvas' bounding box; undo the rotation.
    var unrotatedPosition = mouse_relative_position;
    mouse_relative_position = function (clientX, clientY) {
        if (!rotated) return unrotatedPosition(clientX, clientY);
        var r = canvas.getBoundingClientRect();
        var s = dpi_scale();
        return { x: (clientY - r.top) * s, y: (r.right - clientX) * s };
    };

    // ---------- plugin ----------
    function register_plugin(importObject) {
        var env = importObject.env;
        env.thorn_read_out = function (ptr) {
            if (staged) new Uint8Array(wasm_memory.buffer, ptr, staged.length).set(staged);
            staged = null;
        };
        env.thorn_storage_get = function (kp, kl) {
            try { return ret(window.localStorage.getItem(str(kp, kl))); }
            catch (e) { return ret(null); }
        };
        env.thorn_storage_set = function (kp, kl, vp, vl) {
            try { window.localStorage.setItem(str(kp, kl), str(vp, vl)); return 1; }
            catch (e) { return 0; }
        };
        env.thorn_deck_open = deckOpen;
        env.thorn_deck_close = deckClose;
        env.thorn_deck_is_open = function () { return deckIsOpen() ? 1 : 0; };
        // Moves the oldest submission into `taken`; Rust then reads its parts.
        env.thorn_deck_take = function () {
            taken = deckQueue.shift() || null;
            return taken ? 1 : 0;
        };
        env.thorn_deck_name = function () { return ret(taken && taken.name); };
        env.thorn_deck_text = function () {
            var t = taken ? taken.text : null;
            taken = null;
            return ret(t);
        };
        env.thorn_text_show = function (x, y, w, h) {
            rect = [x, y, w, h];
            text.value = "";
            textQueue = [];
            textEscape = false;
            text.style.display = "block";
            placeText();
            text.focus();
        };
        env.thorn_text_hide = function () {
            if (!rect) return;
            rect = null;
            text.style.display = "none";
            textQueue = [];
            textEscape = false;
            refocusCanvas();
        };
        env.thorn_text_place = function (x, y, w, h) {
            if (!rect) return;
            rect = [x, y, w, h];
            placeText();
        };
        env.thorn_text_take_escape = function () {
            var e = textEscape;
            textEscape = false;
            return e ? 1 : 0;
        };
        env.thorn_text_value = function () { return ret(rect ? text.value : ""); };
        env.thorn_text_take = function () {
            return ret(textQueue.length ? textQueue.shift() : null);
        };
        env.thorn_audio_unlocked = function () { return audioReady ? 1 : 0; };
        guardAudio(env);
        env.sapp_is_fullscreen = function () { return (fsElement() || iosFs) ? 1 : 0; };
        env.sapp_set_fullscreen = setFullscreen;
        env.thorn_set_landscape = setLandscape;
        env.thorn_song_play = songPlay;
        env.thorn_song_stop = songStop;
        env.thorn_is_touch = function () {
            return (("ontouchstart" in window) || navigator.maxTouchPoints > 0) ? 1 : 0;
        };
    }

    miniquad_add_plugin({ register_plugin: register_plugin, name: "thorn_bridge", version: 1 });
})();
