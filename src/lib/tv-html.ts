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
    #wrap video {
      position: absolute; top: 0; left: 0;
      width: 100vw; height: 100vh;
      object-fit: cover;
      object-position: center;
      background: #000;
      display: block;
    }
    #wrap video.idle {
      opacity: 0;
      pointer-events: none;
      z-index: 0;
    }
    #wrap video.active {
      opacity: 1;
      z-index: 1;
    }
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
      transform-origin: left center;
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
    var active = 0; // 0 = A, 1 = B
    var players = [
      document.getElementById('playerA'),
      document.getElementById('playerB')
    ];
    var badge = document.getElementById('badge');
    var progress = document.getElementById('progress');
    var progressFill = document.getElementById('progressFill');
    var tap = document.getElementById('tap');
    var msg = document.getElementById('msg');
    var msgText = document.getElementById('msgText');
    var warmNextTimer = null;
    var lastProgressTs = 0;
    var lastProgressTime = 0;
    var bootDone = false; // after first successful play, never show Play overlay on swaps

    function cur() { return players[active]; }
    function idle() { return players[1 - active]; }

    function hideTap() { tap.style.display = 'none'; }

    /** Only show Play overlay before the playlist has successfully started once. */
    function showTapIfNeeded() {
      if (bootDone || advancing) return;
      tap.style.display = 'flex';
    }

    function safePlay(el, token) {
      muteEl(el);
      var p = el.play();
      if (p && p.catch) {
        p.catch(function () {
          if (token !== playToken) return;
          // Retry quietly — do NOT flash Play overlay between clips
          setTimeout(function () {
            if (token !== playToken || el !== cur()) return;
            muteEl(el);
            el.play().catch(function () {
              if (token !== playToken) return;
              showTapIfNeeded();
            });
          }, 250);
        });
      }
    }

    function setProgress(pct, state) {
      var p = Math.max(0, Math.min(100, pct || 0));
      progressFill.style.width = p + '%';
      progress.className = state || '';
    }

    function updateProgressBar() {
      var el = cur();
      var d = el.duration;
      var t = el.currentTime;
      if (!isFinite(d) || d <= 0) {
        setProgress(0, el.paused ? 'paused' : 'stalled');
        return;
      }
      var pct = (t / d) * 100;
      var now = Date.now();
      var moving = Math.abs(t - lastProgressTime) > 0.05;
      if (moving) {
        lastProgressTime = t;
        lastProgressTs = now;
      }
      var stalled = !el.paused && now - lastProgressTs > 1800;
      if (el.paused) setProgress(pct, 'paused');
      else if (stalled) setProgress(pct, 'stalled');
      else setProgress(pct, 'playing');
    }

    function clearStall() {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    }

    function armStall(token) {
      clearStall();
      stallTimer = setTimeout(function () {
        if (token !== playToken) return;
        next(true);
      }, 10000);
    }

    function showMsg(text) {
      msgText.textContent = text || '';
      msg.style.display = 'flex';
      tap.style.display = 'none';
    }
    function hideMsg() { msg.style.display = 'none'; }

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

    /** Prefetch next clip into standby player (load only — do not play). */
    function warmNext() {
      if (videos.length < 2) return;
      if (warmNextTimer) {
        clearTimeout(warmNextTimer);
        warmNextTimer = null;
      }
      var nextIdx = (index + 1) % videos.length;
      var url = videos[nextIdx].url;
      var el = idle();
      muteEl(el);
      if (el.getAttribute('data-url') === url && el.readyState >= 2) return;

      try { el.pause(); } catch (e) {}
      el.setAttribute('data-url', url);
      el.preload = 'auto';
      el.src = url;
      try { el.load(); } catch (e) {}
    }

    function retire(el) {
      try { el.pause(); } catch (e) {}
      // Drop src so a late 'ended' from the old clip cannot skip the new one
      try {
        el.removeAttribute('src');
        el.removeAttribute('data-url');
        el.load();
      } catch (e) {}
    }

    function playAt(i, useIdleIfReady) {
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
      var el = cur();
      var standby = idle();

      // Seamless path: start standby first, keep current frame until it plays
      if (
        useIdleIfReady &&
        standby.getAttribute('data-url') === url &&
        standby.readyState >= 2
      ) {
        var prev = el;
        muteEl(standby);
        try { standby.currentTime = 0; } catch (e) {}

        function revealStandby() {
          if (token !== playToken) return;
          setActive(1 - active);
          retire(prev);
          armStall(token);
          warmNextTimer = setTimeout(warmNext, 500);
        }

        var pSwap = standby.play();
        if (pSwap && pSwap.then) {
          pSwap.then(function () {
            revealStandby();
          }).catch(function () {
            // Fall back: hard switch without flashing Play overlay
            setActive(1 - active);
            safePlay(cur(), token);
            retire(prev);
            armStall(token);
            warmNextTimer = setTimeout(warmNext, 500);
          });
        } else {
          revealStandby();
          safePlay(cur(), token);
        }
        return;
      }

      muteEl(el);
      el.setAttribute('data-url', url);
      el.src = url;
      try { el.load(); } catch (e) {}

      safePlay(el, token);

      armStall(token);
      warmNextTimer = setTimeout(warmNext, 800);
    }

    function next(force) {
      var now = Date.now();
      if (!force && advancing) return;
      if (!force && now - lastAdvance < 800) return;
      advancing = true;
      lastAdvance = now;
      clearStall();
      hideTap();

      if (videos.length <= 1) {
        try {
          var one = cur();
          one.currentTime = 0;
          safePlay(one, playToken);
        } catch (e) {}
        setTimeout(function () { advancing = false; }, 800);
        return;
      }

      playAt(index + 1, true);
      setTimeout(function () { advancing = false; }, 800);
    }

    function onPlaying(ev) {
      if (ev.target !== cur()) return;
      bootDone = true;
      clearStall();
      hideTap();
      hideMsg();
      lastProgressTs = Date.now();
      lastProgressTime = ev.target.currentTime || 0;
      updateProgressBar();
    }

    function onEnded(ev) {
      // Only the visible player may advance — idle/old ended was cutting next short
      if (ev.target !== cur()) return;
      setProgress(100, 'playing');
      next(true);
    }

    function onTimeUpdate(ev) {
      if (ev.target !== cur()) return;
      updateProgressBar();
    }

    function onError(ev) {
      if (ev.target !== cur()) {
        warmNextTimer = setTimeout(warmNext, 1500);
        return;
      }
      clearStall();
      setProgress(0, 'stalled');
      setTimeout(function () { next(true); }, 400);
    }

    players.forEach(function (el) {
      el.addEventListener('playing', onPlaying);
      el.addEventListener('ended', onEnded);
      el.addEventListener('timeupdate', onTimeUpdate);
      el.addEventListener('error', onError);
      el.addEventListener('pause', function (ev) {
        if (ev.target === cur()) updateProgressBar();
      });
      el.addEventListener('waiting', function (ev) {
        if (ev.target === cur()) setProgress(
          (isFinite(el.duration) && el.duration > 0)
            ? (el.currentTime / el.duration) * 100
            : 0,
          'stalled'
        );
      });
    });

    setInterval(updateProgressBar, 500);

    tap.addEventListener('click', function () {
      hideTap();
      bootDone = true;
      muteEl(cur());
      cur().play().catch(function () { showTapIfNeeded(); });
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
      playAt(0, false);
      // Only prompt once at boot if autoplay was blocked — never between clips
      setTimeout(function () {
        if (!bootDone && cur().paused) showTapIfNeeded();
      }, 2000);
    });

    setInterval(function () {
      loadPlaylist(function () {
        if (index >= videos.length) playAt(0, false);
        else {
          updateBadge();
          reportNowPlaying();
          warmNext();
        }
      });
    }, 15000);

    // Keep main page "now playing" fresh while the same clip runs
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
