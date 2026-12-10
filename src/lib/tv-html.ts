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
      position: absolute; left: 12px; right: 12px; bottom: 14px; z-index: 2;
      display: flex; align-items: center; gap: 10px;
      max-width: calc(100vw - 24px);
      background: rgba(0,0,0,.62); padding: 10px 14px;
      border-radius: 12px; font-size: 18px; line-height: 1.3;
      pointer-events: none;
    }
    #badge .now {
      flex: 0 0 auto;
      background: #5dffc2; color: #04130e;
      font-weight: 800; font-size: 14px;
      padding: 4px 8px; border-radius: 8px;
      letter-spacing: 0.02em;
    }
    #badge .meta {
      min-width: 0; flex: 1 1 auto;
      display: flex; flex-direction: column; gap: 2px;
    }
    #badge .idx {
      font-size: 13px; opacity: 0.8; font-weight: 600;
    }
    #badge .name {
      font-size: 18px; font-weight: 700;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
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
    <div id="badge">
      <span class="now">NOW</span>
      <span class="meta">
        <span class="idx" id="badgeIdx">0/0</span>
        <span class="name" id="badgeName">—</span>
      </span>
    </div>
    <video id="playerA" class="active" playsinline webkit-playsinline muted autoplay preload="auto"></video>
    <video id="playerB" class="idle" playsinline webkit-playsinline muted preload="auto"></video>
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
    var badgeIdx = document.getElementById('badgeIdx');
    var badgeName = document.getElementById('badgeName');
    var tap = document.getElementById('tap');
    var msg = document.getElementById('msg');
    var msgText = document.getElementById('msgText');
    var warmNextTimer = null;

    function cur() { return players[active]; }
    function idle() { return players[1 - active]; }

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

    function displayName(name) {
      var n = String(name || '').replace(/^\d+-/, '');
      n = n.replace(/_/g, ' ').replace(/\.mp4$/i, '').trim();
      return n || 'Бичлэг';
    }

    function updateBadge() {
      if (!videos.length) {
        badgeIdx.textContent = '0/0';
        badgeName.textContent = 'Бичлэг байхгүй';
        return;
      }
      var v = videos[index] || {};
      badgeIdx.textContent = (index + 1) + ' / ' + videos.length;
      badgeName.textContent = displayName(v.name);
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
      hideMsg();
      tap.style.display = 'none';

      playToken += 1;
      var token = playToken;
      clearStall();

      var url = videos[index].url;
      var el = cur();
      var standby = idle();

      // Seamless path: standby already buffered the next clip
      if (
        useIdleIfReady &&
        standby.getAttribute('data-url') === url &&
        standby.readyState >= 2
      ) {
        var prev = el;
        setActive(1 - active);
        el = cur();
        muteEl(el);
        try { el.currentTime = 0; } catch (e) {}
        var pSwap = el.play();
        if (pSwap && pSwap.catch) {
          pSwap.catch(function () { tap.style.display = 'flex'; });
        }
        retire(prev);
        armStall(token);
        warmNextTimer = setTimeout(warmNext, 500);
        return;
      }

      muteEl(el);
      el.setAttribute('data-url', url);
      el.src = url;
      try { el.load(); } catch (e) {}

      var p = el.play();
      if (p && p.catch) {
        p.catch(function () { tap.style.display = 'flex'; });
      }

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

      if (videos.length <= 1) {
        try {
          var one = cur();
          one.currentTime = 0;
          one.play().catch(function () { tap.style.display = 'flex'; });
        } catch (e) {}
        setTimeout(function () { advancing = false; }, 800);
        return;
      }

      playAt(index + 1, true);
      setTimeout(function () { advancing = false; }, 800);
    }

    function onPlaying(ev) {
      if (ev.target !== cur()) return;
      clearStall();
      tap.style.display = 'none';
      hideMsg();
    }

    function onEnded(ev) {
      // Only the visible player may advance — idle/old ended was cutting next short
      if (ev.target !== cur()) return;
      next(true);
    }

    function onError(ev) {
      if (ev.target !== cur()) {
        warmNextTimer = setTimeout(warmNext, 1500);
        return;
      }
      clearStall();
      setTimeout(function () { next(true); }, 400);
    }

    players.forEach(function (el) {
      el.addEventListener('playing', onPlaying);
      el.addEventListener('ended', onEnded);
      el.addEventListener('error', onError);
    });

    tap.addEventListener('click', function () {
      tap.style.display = 'none';
      muteEl(cur());
      cur().play().catch(function () { tap.style.display = 'flex'; });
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
      setTimeout(function () {
        if (cur().paused) tap.style.display = 'flex';
      }, 1600);
    });

    setInterval(function () {
      loadPlaylist(function () {
        if (index >= videos.length) playAt(0, false);
        else {
          updateBadge();
          warmNext();
        }
      });
    }, 15000);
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
