import { listVideos } from "@/lib/videos";

export async function buildTvHtml() {
  let videos: { id: string; name: string; url: string }[] = [];
  let error = "";

  try {
    const list = await listVideos();
    videos = list.map((v) => ({ id: v.id, name: v.name, url: v.url }));
  } catch (err) {
    error = err instanceof Error ? err.message : "Жагсаалт уншигдсангүй";
  }

  const payload = JSON.stringify({ videos, error }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="mn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
  <meta name="theme-color" content="#000000" />
  <title>LED TV</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0;
      width: 100vw; height: 100vh;
      background: #000; color: #fff;
      font-family: Arial, sans-serif;
      overflow: hidden;
    }
    #wrap {
      position: fixed; top: 0; left: 0;
      width: 100vw; height: 100vh;
      background: #000;
    }
    /* Keep BOTH opaque — opacity:0 breaks decode on many Android TV WebViews */
    #wrap video {
      position: absolute; top: 0; left: 0;
      width: 100vw; height: 100vh;
      object-fit: cover;
      object-position: center;
      background: #000;
      display: block;
    }
    #wrap video.idle { z-index: 0; }
    #wrap video.active { z-index: 1; }
    #badge {
      position: absolute; top: 12px; right: 12px; z-index: 2;
      background: rgba(0,0,0,.55); padding: 6px 10px;
      border-radius: 999px; font-size: 14px;
    }
    #progress {
      position: absolute; left: 0; right: 0; bottom: 0; z-index: 2;
      height: 3px;
      background: rgba(255,255,255,.18);
      pointer-events: none;
    }
    #progressFill {
      height: 100%;
      width: 0%;
      background: #5dffc2;
      transition: width 0.15s linear;
    }
    #progress.playing #progressFill {
      box-shadow: 0 0 6px rgba(93,255,194,.55);
    }
    #progress.paused #progressFill,
    #progress.stalled #progressFill {
      background: #ffc857;
      box-shadow: none;
      transition: none;
    }
    #msg, #tap {
      position: absolute; inset: 0; z-index: 3;
      display: none; align-items: center; justify-content: center;
      background: rgba(0,0,0,.75); text-align: center;
      padding: 24px; font-size: 28px; font-weight: 700;
      border: 0; color: #fff; width: 100%;
    }
    #msg button, #tap { cursor: pointer; }
    #msg button {
      margin-top: 16px; padding: 12px 20px; border-radius: 999px; border: 0;
      background: #5dffc2; color: #04130e; font-size: 18px; font-weight: 700;
    }
  </style>
</head>
<body>
  <div id="wrap">
    <div id="badge">...</div>
    <video id="playerA" class="active" playsinline webkit-playsinline muted autoplay preload="auto"></video>
    <video id="playerB" class="idle" playsinline webkit-playsinline muted preload="auto"></video>
    <div id="progress" aria-hidden="true"><div id="progressFill"></div></div>
    <button id="tap" type="button">Тоглуулах · Play</button>
    <div id="msg">
      <div>
        <div id="msgText"></div>
        <button type="button" id="reload">Дахин ачаалах</button>
      </div>
    </div>
  </div>
  <script>
    var BOOT = ${payload};
    var videos = [];
    var index = 0;
    var advancing = false;
    var lastAdvance = 0;
    var stallTimer = null;
    var playToken = 0;
    var bootDone = false;
    var active = 0;
    var players = [
      document.getElementById('playerA'),
      document.getElementById('playerB')
    ];
    var badge = document.getElementById('badge');
    var progressFill = document.getElementById('progressFill');
    var progress = document.getElementById('progress');
    var tap = document.getElementById('tap');
    var msg = document.getElementById('msg');
    var msgText = document.getElementById('msgText');
    var lastProgressTs = 0;
    var lastProgressTime = 0;

    function cur() { return players[active]; }
    function idle() { return players[1 - active]; }

    function setProgress(pct, state) {
      progressFill.style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
      progress.className = state || '';
    }

    function updateProgressBar() {
      var el = cur();
      var d = el.duration, t = el.currentTime;
      if (!isFinite(d) || d <= 0) {
        setProgress(0, el.paused ? 'paused' : 'stalled');
        return;
      }
      var pct = (t / d) * 100;
      var now = Date.now();
      if (Math.abs(t - lastProgressTime) > 0.05) {
        lastProgressTime = t;
        lastProgressTs = now;
      }
      if (el.paused) setProgress(pct, 'paused');
      else if (now - lastProgressTs > 2000) setProgress(pct, 'stalled');
      else setProgress(pct, 'playing');
    }

    function clearStall() {
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
    }

    function armStall(token) {
      clearStall();
      stallTimer = setTimeout(function () {
        if (token !== playToken) return;
        next(true);
      }, 15000);
    }

    function showMsg(text) {
      msgText.textContent = text || '';
      msg.style.display = 'flex';
      tap.style.display = 'none';
    }
    function hideMsg() { msg.style.display = 'none'; }
    function hideTap() { tap.style.display = 'none'; }

    function updateBadge() {
      badge.textContent = videos.length ? ((index + 1) + '/' + videos.length) : '0/0';
    }

    function reportNowPlaying() {
      if (!videos.length || !videos[index]) return;
      try {
        fetch('/api/now-playing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: videos[index].id,
            name: videos[index].name || '',
            index: index,
            total: videos.length
          }),
          keepalive: true
        }).catch(function () {});
      } catch (e) {}
    }

    function normalize(list) {
      return (list || []).map(function (v) {
        return { id: String(v.id), name: v.name || '', url: v.url };
      }).filter(function (v) { return !!v.url; });
    }

    function muteEl(el) {
      el.muted = true;
      el.defaultMuted = true;
      el.setAttribute('muted', 'muted');
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');
    }

    function setActive(which) {
      active = which;
      players[0].className = which === 0 ? 'active' : 'idle';
      players[1].className = which === 1 ? 'active' : 'idle';
    }

    function ensurePlay(el, token, allowTap) {
      muteEl(el);
      hideTap();
      var tries = 0;
      function attempt() {
        if (token !== playToken) return;
        if (!el.paused && !el.ended) { hideTap(); return; }
        var p = el.play();
        if (p && p.then) {
          p.then(function () { hideTap(); bootDone = true; }).catch(function () {
            tries += 1;
            if (tries < 10) setTimeout(attempt, 200 + tries * 150);
            else if (allowTap) tap.style.display = 'flex';
            else setTimeout(attempt, 1200);
          });
        }
      }
      attempt();
    }

    function warmNext() {
      if (videos.length < 2) return;
      var nextIdx = (index + 1) % videos.length;
      var url = videos[nextIdx].url;
      var el = idle();
      if (el.getAttribute('data-url') === url && el.readyState >= 2) return;
      muteEl(el);
      try { el.pause(); } catch (e) {}
      el.setAttribute('data-url', url);
      el.preload = 'auto';
      el.src = url;
      try { el.load(); } catch (e) {}
    }

    function playAt(i) {
      if (!videos.length) {
        showMsg('Бичлэг байхгүй');
        return;
      }

      index = ((i % videos.length) + videos.length) % videos.length;
      updateBadge();
      reportNowPlaying();
      hideMsg();
      hideTap();
      setProgress(0, 'stalled');
      lastProgressTs = Date.now();
      lastProgressTime = 0;

      playToken += 1;
      var token = playToken;
      clearStall();

      var url = videos[index].url;
      var nextEl = idle();
      var prev = cur();
      var nextWhich = 1 - active;

      muteEl(nextEl);

      // Prefer already-warmed standby
      if (nextEl.getAttribute('data-url') !== url) {
        nextEl.setAttribute('data-url', url);
        nextEl.src = url;
        try { nextEl.load(); } catch (e) {}
      }

      function go() {
        if (token !== playToken) return;
        try { nextEl.currentTime = 0; } catch (e) {}
        setActive(nextWhich);
        ensurePlay(nextEl, token, !bootDone);
        armStall(token);
        // Free previous after swap (keeps last frame until then)
        setTimeout(function () {
          if (token !== playToken) return;
          try { prev.pause(); } catch (e) {}
          try {
            if (prev.getAttribute('data-url')) {
              prev.removeAttribute('src');
              prev.removeAttribute('data-url');
              prev.load();
            }
          } catch (e) {}
          warmNext();
        }, 400);
      }

      // If standby ready, swap immediately; else wait briefly for data
      if (nextEl.readyState >= 2) {
        go();
        return;
      }

      var done = false;
      function ready() {
        if (done || token !== playToken) return;
        done = true;
        nextEl.removeEventListener('loadeddata', ready);
        nextEl.removeEventListener('canplay', ready);
        go();
      }
      nextEl.addEventListener('loadeddata', ready);
      nextEl.addEventListener('canplay', ready);
      setTimeout(ready, 2500); // don't hang forever
      ensurePlay(nextEl, token, false); // start buffering/play ASAP under current layer
    }

    function next(force) {
      var now = Date.now();
      if (!force && advancing) return;
      if (!force && now - lastAdvance < 700) return;
      advancing = true;
      lastAdvance = now;
      clearStall();

      if (videos.length <= 1) {
        try {
          var one = cur();
          one.currentTime = 0;
          ensurePlay(one, playToken, false);
        } catch (e) {}
        setTimeout(function () { advancing = false; }, 700);
        return;
      }

      playAt(index + 1);
      setTimeout(function () { advancing = false; }, 700);
    }

    function onPlaying(ev) {
      if (ev.target !== cur()) return;
      // Clear load-stall only — do NOT re-arm or long clips get cut at 15s
      clearStall();
      hideTap();
      hideMsg();
      bootDone = true;
      lastProgressTs = Date.now();
      lastProgressTime = ev.target.currentTime || 0;
      updateProgressBar();
    }

    function onEnded(ev) {
      if (ev.target !== cur()) return;
      setProgress(100, 'playing');
      next(true);
    }

    function onTimeUpdate(ev) {
      if (ev.target !== cur()) return;
      updateProgressBar();
      // Near end — prepare next under the current layer
      var d = ev.target.duration, t = ev.target.currentTime;
      if (isFinite(d) && d > 2 && t > 1 && d - t < 3) warmNext();
    }

    function onError(ev) {
      if (ev.target !== cur()) {
        setTimeout(warmNext, 1000);
        return;
      }
      clearStall();
      setProgress(0, 'stalled');
      setTimeout(function () { next(true); }, 500);
    }

    players.forEach(function (el) {
      el.addEventListener('playing', onPlaying);
      el.addEventListener('ended', onEnded);
      el.addEventListener('timeupdate', onTimeUpdate);
      el.addEventListener('error', onError);
    });

    setInterval(updateProgressBar, 500);

    setInterval(function () {
      if (!videos.length || !bootDone) return;
      var el = cur();
      if (el.paused && !el.ended) ensurePlay(el, playToken, false);
      // Mid-clip freeze: time not moving while "playing"
      if (!el.paused && !el.ended && lastProgressTs && Date.now() - lastProgressTs > 20000) {
        next(true);
      }
    }, 2000);

    tap.addEventListener('click', function () {
      hideTap();
      bootDone = true;
      ensurePlay(cur(), playToken, true);
    });
    document.getElementById('reload').addEventListener('click', function () {
      location.reload();
    });

    function loadPlaylist(done) {
      fetch('/api/videos?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          var list = normalize(data && data.videos);
          if (list.length) videos = list;
          else if (!videos.length) videos = normalize(BOOT.videos);
          updateBadge();
          if (done) done(null);
        })
        .catch(function (err) {
          if (!videos.length) videos = normalize(BOOT.videos);
          updateBadge();
          if (done) done(err);
        });
    }

    videos = normalize(BOOT.videos);
    updateBadge();
    showMsg('Жагсаалт ачаалж байна…');

    loadPlaylist(function () {
      if (!videos.length) {
        showMsg(BOOT.error || 'Бичлэг байхгүй');
        return;
      }
      hideMsg();
      setActive(0);
      // First clip on playerA directly
      index = 0;
      updateBadge();
      reportNowPlaying();
      playToken += 1;
      var token = playToken;
      var el = cur();
      muteEl(el);
      el.setAttribute('data-url', videos[0].url);
      el.src = videos[0].url;
      try { el.load(); } catch (e) {}
      ensurePlay(el, token, true);
      armStall(token);
      setTimeout(warmNext, 1000);
      setTimeout(function () {
        if (!bootDone && cur().paused) tap.style.display = 'flex';
      }, 3000);
    });

    setInterval(function () {
      loadPlaylist(function () {
        if (index >= videos.length) playAt(0);
        else {
          updateBadge();
          reportNowPlaying();
          warmNext();
        }
      });
    }, 20000);

    setInterval(function () {
      if (videos.length) reportNowPlaying();
    }, 10000);
  </script>
</body>
</html>`;
}

export function tvHtmlResponse(html: string) {
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
    },
  });
}
