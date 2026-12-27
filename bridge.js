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

    // ---------- styles (the menus' terminal: colours from src/art/hub_art.rs) ----------
    var style = el("style", {});
    // Four offset shadows make a frame whose corners are cut by one art pixel.
    var STEPPED = "box-shadow:-2px 0 #0F3A73,2px 0 #0F3A73,0 -2px #0F3A73,0 2px #0F3A73;";
    style.textContent = [
        "@font-face{font-family:BigBlue;src:url(BigBlueTerm437.ttf)}",
        "#thorn-deck{position:fixed;inset:0;z-index:10;display:none;align-items:center;",
        "  justify-content:center;background:rgba(22,18,33,.8);box-sizing:border-box;",
        "  padding:max(8px,env(safe-area-inset-top)) max(8px,env(safe-area-inset-right))",
        "  max(8px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left))}",
        "#thorn-deck.open{display:flex}",
        "#thorn-deck *,#thorn-text{font-family:BigBlue,monospace;font-size:16px;color:#fff;",
        "  background:transparent;border-radius:0;box-sizing:border-box}",
        "#thorn-deck .panel{border:2px solid #0773B3;padding:16px;" + STEPPED,
        "  background:repeating-linear-gradient(rgba(140,251,255,.05) 0 1px,transparent 1px 4px),",
        "  rgba(33,28,46,.96);",
        "  width:100%;max-width:520px;max-height:100%;overflow:auto;",
        "  display:flex;flex-direction:column;gap:12px;outline:none}",
        "#thorn-deck.drop .panel{border-color:#FFCF5C}",
        "#thorn-deck h2{margin:0;padding-bottom:8px;font-size:20px;font-weight:bold;",
        "  color:#24E1FF;border-bottom:2px solid #0F3A73}",
        "#thorn-deck input[type=file],#thorn-deck textarea,#thorn-text{background:#161221;",
        "  border:2px solid #0773B3;caret-color:#FFCF5C}",
        "#thorn-deck input[type=file]{width:100%;flex-shrink:0;padding:4px}",
        "#thorn-deck button,#thorn-deck input[type=file]::file-selector-button{font:inherit;",
        "  min-height:44px;color:#8CFBFF;background:#0F3A73;border:2px solid #0773B3;",
        "  border-top-color:#24E1FF;border-radius:0;padding:8px 12px;cursor:pointer}",
        "#thorn-deck input[type=file]::file-selector-button{margin-right:8px}",
        // Gives up its height first when the keyboard leaves little room.
        "#thorn-deck textarea{width:100%;height:140px;min-height:64px;padding:6px;",
        "  resize:vertical;scroll-margin-bottom:72px}",
        "#thorn-deck textarea::placeholder{color:#8CFBFF;opacity:.75}",
        // Load and Cancel stay in view while the rest of the panel scrolls.
        "#thorn-deck .row{display:flex;flex-shrink:0;gap:12px;position:sticky;bottom:0;",
        "  background:#211C2E;margin:0 -6px;padding:6px}",
        "#thorn-deck button{flex:1;" + STEPPED + "}",
        "#thorn-deck button:disabled{background:#211C2E;cursor:default}",
        "#thorn-deck button:active:enabled{background:#24E1FF;color:#211C2E}",
        "#thorn-deck button:focus-visible,#thorn-deck textarea:focus,",
        "  #thorn-deck input:focus-visible{outline:2px solid #FFCF5C;outline-offset:2px}",
        "#thorn-deck .hint{margin:0;color:#8CFBFF}",
        "#thorn-deck a{align-self:flex-start;padding:12px 0;color:#8CFBFF}",
        "#thorn-deck .msg{margin:0;scroll-margin-bottom:72px}",
        "#thorn-deck .msg:empty{display:none}",
        "#thorn-text{position:fixed;z-index:10;display:none;",
        "  padding:0 6px;outline:none;margin:0;transform-origin:0 0}",
        "#thorn-text:focus{border-color:#FFCF5C}",
        "body.thorn-force-landscape #glcanvas{transform-origin:0 0;transform:rotate(90deg)}",
    ].join("\n");
    document.head.appendChild(style);

    // ---------- deck loader ----------
    // The same window also takes an exported save (importing = true).
    var deckQueue = [];
    var importQueue = [];
    var importing = false;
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
        "Formats: txt, xml, csv, tsv. You can also drop a file here.");
    row.append(loadBtn, cancelBtn);
    panel.append(title, file, paste, msg, row, hint);
    // The deck builder page is on the game's own site only: not in the Windows
    // app, nor where the game sits in another site's frame (itch.io).
    var builder = null;
    if (window.top === window && location.hostname !== "tauri.localhost") {
        builder = el("a", { href: "decks.html", target: "_blank", rel: "noopener" },
            "Build a deck");
        panel.append(builder);
    }
    deck.appendChild(panel);
    isolate(deck);

    function deckIsOpen() { return deck.classList.contains("open"); }

    function dialogOpen(forImport) {
        importing = forImport;
        title.textContent = importing ? "Import progress" : "Load a deck";
        file.setAttribute("accept", importing ? ".json" : ".txt,.xml,.csv,.tsv");
        file.setAttribute("aria-label", importing ? "Progress file" : "Deck file");
        paste.placeholder = importing ? "…or paste an exported save here"
            : "…or paste your questions here";
        paste.setAttribute("aria-label", importing ? "Paste an exported save" : "Paste questions");
        hint.textContent = importing ? "Choose a file that Export made. You can also drop it here."
            : "Formats: txt, xml, csv, tsv. You can also drop a file here.";
        if (builder) builder.hidden = importing;
        file.value = "";
        paste.value = "";
        askFirst(null);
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
        if (importing) importQueue.push(text);
        else deckQueue.push({ name: name, text: text });
        deckClose();
    }

    function say(t) {
        msg.textContent = t;
        msg.scrollIntoView({ block: "nearest" });
    }

    // Browsers keep about 5 MB per site, and decks are stored whole. Above this
    // size, warn and wait for a second press.
    var WARN_BYTES = 2 * 1024 * 1024;
    var bigDeck = null; // what the second press does
    function askFirst(go, bytes) {
        bigDeck = go;
        loadBtn.textContent = go ? "Load anyway" : "Load";
        if (go) {
            say("This deck is " + (bytes / 1048576).toFixed(1) + " MB. The browser keeps about "
                + "5 MB for the whole game, so your progress may not save. A smaller deck is safer.");
        } else {
            msg.textContent = "";
        }
    }
    // Another choice: the warning was about the last one.
    file.addEventListener("change", function () { askFirst(null); });
    paste.addEventListener("input", function () { askFirst(null); });

    // Spreadsheets and Notepad also save UTF-16 and Windows-1252; read as UTF-8
    // those lose their accents.
    function decode(buffer) {
        var b = new Uint8Array(buffer);
        if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder("utf-16le").decode(b);
        if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder("utf-16be").decode(b);
        try { return new TextDecoder("utf-8", { fatal: true }).decode(b); }
        catch (e) { return new TextDecoder("windows-1252").decode(b); }
    }

    function deckRead(f, sure) {
        if (!importing && !sure && f.size > WARN_BYTES) {
            askFirst(function () { deckRead(f, true); }, f.size);
            return;
        }
        loadBtn.disabled = true;
        say("Reading " + f.name + "…");
        var reader = new FileReader();
        reader.onload = function () {
            loadBtn.disabled = false;
            var read = decode(reader.result);
            if (read.trim() === "") {
                say("That file is empty.");
                return;
            }
            deckSubmit(f.name, read);
        };
        reader.onerror = function () {
            loadBtn.disabled = false;
            say("Could not read that file.");
        };
        reader.readAsArrayBuffer(f);
    }

    loadBtn.addEventListener("click", function () {
        var f = file.files && file.files[0];
        var text = paste.value;
        if (bigDeck) {
            var go = bigDeck;
            askFirst(null);
            go();
        } else if (f) {
            deckRead(f);
        } else if (text.trim() !== "") {
            var bytes = importing ? 0 : enc.encode(text).length;
            if (bytes > WARN_BYTES) askFirst(function () { deckSubmit(null, text); }, bytes);
            else deckSubmit(null, text);
        } else {
            say(importing ? "Choose a file or paste an exported save first."
                : "Choose a file or paste some questions first.");
        }
    });
    // isolate() hides drops from gl.js, so stop the browser opening the file
    // here. Dragged text still drops into the textarea as usual.
    ["dragover", "dragleave", "drop"].forEach(function (t) {
        deck.addEventListener(t, function (e) {
            if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
            e.preventDefault();
            deck.classList.toggle("drop", t === "dragover");
            var f = t === "drop" && e.dataTransfer.files[0];
            if (f && !loadBtn.disabled) deckRead(f);
        });
    });
    cancelBtn.addEventListener("click", deckClose);
    deck.addEventListener("keydown", function (e) {
        if (e.key === "Escape") deckClose();
    });

    // ---------- file download ----------
    function fileSave(name, text) {
        try {
            var link = el("a", { download: name });
            link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
            document.body.append(link); // Firefox ignores a click outside the page
            link.click();
            link.remove();
            // Safari reads the blob after the click returns.
            setTimeout(function () { URL.revokeObjectURL(link.href); }, 60000);
            return 1;
        } catch (e) {
            console.warn("Thorn: no download", e);
            return 0;
        }
    }

    // ---------- text input ----------
    var textQueue = [];
    var textEscape = false; // Escape pressed in the field, not yet taken
    var rect = null; // canvas-pixel rect while shown
    var text = el("input", { id: "thorn-text", type: "text", autocomplete: "off",
        autocorrect: "off", autocapitalize: "off", spellcheck: "false",
        enterkeyhint: "done", "aria-label": "Answer" });
    isolate(text);

    // The on-screen keyboard covers the page without resizing it (see the
    // viewport meta), so the canvas moves up until the field's row, which
    // also holds the game's Submit / OK button, is clear of it. Moving never
    // resizes, so wasm is not involved; gl.js reads the canvas' box per event.
    var lift = 0; // px the canvas is moved up
    function placeText() {
        var r = canvas.getBoundingClientRect();
        var was = lift;
        lift = 0;
        if (rect) {
            // Rotated (forced landscape): the canvas' x runs down the screen and
            // its y runs right to left, so the field turns with it.
            var sx = (rotated ? r.height : r.width) / (canvas.width || 1);
            var sy = (rotated ? r.width : r.height) / (canvas.height || 1);
            var w = rect[2] * sx, h = rect[3] * sy;
            var top = r.top + was + (rotated ? rect[0] * sx : rect[1] * sy);
            // The button is right of the field: rotated, that is below it, and
            // about as long.
            var end = Math.min(top + (rotated ? w * 2.25 : h) + 8, r.bottom + was);
            var v = window.visualViewport;
            if (v) {
                lift = Math.ceil(Math.max(0, Math.min(end - v.offsetTop - v.height,
                    top - 8 - v.offsetTop)));
            }
            text.style.left = (rotated ? r.right - rect[1] * sy : r.left + rect[0] * sx) + "px";
            text.style.top = (top - lift) + "px";
            text.style.transform = rotated ? "rotate(90deg)" : "";
            text.style.width = w + "px";
            text.style.height = h + "px";
            // >= 16px or iOS zooms the page when the field gets focus.
            text.style.fontSize = Math.max(16, Math.round(h * 0.55)) + "px";
        }
        canvas.style.top = lift ? -lift + "px" : "";
    }

    // Keep the dialog inside what the keyboard leaves visible.
    function fitView() {
        var v = window.visualViewport;
        deck.style.top = v.offsetTop + "px";
        deck.style.height = v.height + "px";
        placeText();
    }
    if (window.visualViewport) {
        visualViewport.addEventListener("scroll", fitView);
        visualViewport.addEventListener("resize", function () {
            fitView();
            if (document.activeElement === paste) paste.scrollIntoView({ block: "nearest" });
        });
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

    // The run music, when it is a file and not in the wasm, is fetched by
    // src/sound.rs through gl.js: music/rose.mp3 and music/rose_lowpass.mp3.
    // Keep both names here: the Windows build in thorn-play packs only the
    // files that the page or its scripts name.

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
    var lastWidth = window.innerWidth;
    function layoutLandscape(resized) {
        var want = forceLandscape && window.innerHeight > window.innerWidth;
        // Where the keyboard does shrink the page, only the height changes:
        // that is not the device turning.
        var focused = document.activeElement;
        if (resized && forceLandscape && window.innerWidth === lastWidth
            && (focused === text || focused === paste)) want = rotated;
        lastWidth = window.innerWidth;
        var st = canvas.style;
        if (want) {
            st.left = window.innerWidth + "px";
            st.width = window.innerHeight + "px";
            st.height = window.innerWidth + "px";
        } else if (rotated) {
            st.left = st.width = st.height = "";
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

    // ---------- safe area ----------
    // The notch and the home bar, as the browser reports them: read from the
    // padding of an empty element, whose computed style stays up to date.
    var insets = null;
    if (window.CSS && CSS.supports("padding-top", "env(safe-area-inset-top)")) {
        var probe = el("div", { style: "position:fixed;top:0;left:0;visibility:hidden;"
            + "pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) "
            + "env(safe-area-inset-bottom) env(safe-area-inset-left)" });
        document.body.append(probe);
        insets = getComputedStyle(probe);
    }
    var SIDES = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
    // side: 0 top, 1 right, 2 bottom, 3 left, of the picture the player sees.
    // Turned (forced landscape), the picture's top is on the screen's right.
    function safeArea(side) {
        if (!insets) return -1;
        var px = parseFloat(insets[SIDES[(side + (rotated ? 1 : 0)) % 4]]);
        return px >= 0 ? px : -1;
    }

    // ---------- first frame and crashes ----------
    // gl.js looks `animation` up again for every frame. If a frame throws, no
    // other follows, so the picture would freeze without a word.
    // thornReady and thornFail are in index.html.
    var drawFrame = animation;
    var firstFrame = true;
    animation = function () {
        try {
            drawFrame();
        } catch (e) {
            thornFail("The game stopped. Reload to start again. Saved progress is kept.");
            throw e;
        }
        if (firstFrame) {
            firstFrame = false;
            thornReady();
        }
    };

    // The browser can take the graphics away (a phone short of memory, a driver
    // reset). Every picture goes with them, shaders or not, and gl.js cannot
    // load them again: the screen would stay black while the game runs on.
    canvas.addEventListener("webglcontextlost", function () {
        thornFail("The browser dropped the game's graphics. Reload to go on. "
            + "Saved progress is kept.");
    });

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
        env.thorn_deck_open = function () { dialogOpen(false); };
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
        env.thorn_import_open = function () { dialogOpen(true); };
        env.thorn_import_take = function () {
            return ret(importQueue.length ? importQueue.shift() : null);
        };
        env.thorn_file_save = function (np, nl, tp, tl) {
            return fileSave(str(np, nl), str(tp, tl));
        };
        env.thorn_safe_area = safeArea;
        // The Current field takes digits only: phones show their number pad.
        // Set before focus(), which is what brings the keyboard up.
        function textShow(x, y, w, h, number) {
            text.setAttribute("inputmode", number ? "numeric" : "text");
            text.setAttribute("aria-label", number ? "Current" : "Answer");
            rect = [x, y, w, h];
            text.value = "";
            textQueue = [];
            textEscape = false;
            text.style.display = "block";
            placeText();
            text.focus();
        }
        env.thorn_text_show = function (x, y, w, h) { textShow(x, y, w, h, false); };
        env.thorn_text_show_number = function (x, y, w, h) { textShow(x, y, w, h, true); };
        env.thorn_text_hide = function () {
            if (!rect) return;
            rect = null;
            placeText(); // the canvas back down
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
