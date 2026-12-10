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
    #player {
      position: absolute; top: 0; left: 0;
      width: 100vw; height: 100vh;
      object-fit: cover;           /* fill whole TV — no side bars */
      object-position: center;
      background: #000;
      display: block;
    }
    #badge {
      position: absolute; top: 12px; right: 12px; z-index: 2;
      background: rgba(0,0,0,.55); padding: 6px 10px;
      border-radius: 999px; font-size: 14px;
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
    <video id="player" playsinline webkit-playsinline muted autoplay preload="auto"></video>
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
    var player = document.getElementById('player');
    var badge = document.getElementById('badge');
    var tap = document.getElementById('tap');
    var msg = document.getElementById('msg');
    var msgText = document.getElementById('msgText');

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
        // TV WebView often fails silently on 4K/High profile — skip ahead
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

    function normalize(list) {
      return (list || []).map(function (v) {
        return { id: String(v.id), name: v.name || '', url: v.url };
      }).filter(function (v) { return !!v.url; });
    }

    function playAt(i) {
      if (!videos.length) {
        showMsg('Бичлэг байхгүй');
        return;
      }
      index = ((i % videos.length) + videos.length) % videos.length;
      updateBadge();
      hideMsg();
      tap.style.display = 'none';

      player.muted = true;
      player.defaultMuted = true;
      player.setAttribute('muted', 'muted');
      player.setAttribute('playsinline', 'true');
      player.setAttribute('webkit-playsinline', 'true');

      playToken += 1;
      var token = playToken;
      clearStall();

      // Absolute blob URL — no query params (breaks some TVs)
      player.src = videos[index].url;
      try { player.load(); } catch (e) {}

      var p = player.play();
      if (p && p.catch) {
        p.catch(function () { tap.style.display = 'flex'; });
      }

      armStall(token);

      // Prefetch next into browser cache
      var nextIdx = (index + 1) % videos.length;
      if (videos.length > 1 && videos[nextIdx]) {
        try {
          var link = document.createElement('link');
          link.rel = 'prefetch';
          link.href = videos[nextIdx].url;
          link.as = 'video';
          document.head.appendChild(link);
        } catch (e) {}
      }
    }

    function next(force) {
      var now = Date.now();
      if (!force && advancing) return;
      if (!force && now - lastAdvance < 900) return;
      advancing = true;
      lastAdvance = now;
      clearStall();

      if (videos.length <= 1) {
        try {
          player.currentTime = 0;
          player.play().catch(function () { tap.style.display = 'flex'; });
        } catch (e) {}
        setTimeout(function () { advancing = false; }, 900);
        return;
      }

      playAt(index + 1);
      setTimeout(function () { advancing = false; }, 900);
    }

    player.addEventListener('ended', function () { next(true); });
    player.addEventListener('timeupdate', function () {
      var d = player.duration, t = player.currentTime;
      if (!isFinite(d) || d < 1 || t <= 1) return;
      if (d - t <= 0.45) next(false);
    });
    player.addEventListener('playing', function () {
      clearStall();
      tap.style.display = 'none';
      hideMsg();
    });
    player.addEventListener('error', function () {
      clearStall();
      // Skip unplayable file (codec) and continue playlist
      setTimeout(function () { next(true); }, 800);
    });

    tap.addEventListener('click', function () {
      tap.style.display = 'none';
      player.muted = true;
      player.play().catch(function () { tap.style.display = 'flex'; });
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

    // Always refresh from API first so TV gets all 3 videos (not stale 1/1)
    videos = normalize(BOOT.videos);
    updateBadge();
    showMsg('Жагсаалт ачаалж байна…');

    loadPlaylist(function () {
      if (!videos.length) {
        showMsg(BOOT.error || 'Бичлэг байхгүй');
        return;
      }
      hideMsg();
      playAt(0);
      setTimeout(function () {
        if (player.paused) tap.style.display = 'flex';
      }, 1600);
    });

    setInterval(function () {
      loadPlaylist(function () {
        // if current index out of range after refresh
        if (index >= videos.length) playAt(0);
        else updateBadge();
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
