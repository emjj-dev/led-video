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
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <meta name="theme-color" content="#000000" />
  <title>LED TV</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; color: #fff; font-family: Arial, sans-serif; overflow: hidden; }
    #wrap { position: fixed; inset: 0; background: #000; }
    video { width: 100%; height: 100%; object-fit: contain; background: #000; display: block; }
    #badge { position: absolute; top: 12px; right: 12px; z-index: 2; background: rgba(0,0,0,.55); padding: 6px 10px; border-radius: 999px; font-size: 14px; }
    #msg, #tap {
      position: absolute; inset: 0; z-index: 3; display: none; align-items: center; justify-content: center;
      background: rgba(0,0,0,.75); text-align: center; padding: 24px; font-size: 28px; font-weight: 700; border: 0; color: #fff; width: 100%;
    }
    #msg button, #tap { cursor: pointer; }
    #msg button {
      margin-top: 16px; padding: 12px 20px; border-radius: 999px; border: 0; background: #5dffc2; color: #04130e; font-size: 18px; font-weight: 700;
    }
  </style>
</head>
<body>
  <div id="wrap">
    <div id="badge">0/0</div>
    <video id="player" playsinline webkit-playsinline muted autoplay preload="auto"></video>
    <button id="tap" type="button">Тоглуулах · Play</button>
    <div id="msg"><div id="msgText"></div><div><button type="button" id="reload">Дахин ачаалах</button></div></div>
  </div>
  <script>
    var DATA = ${payload};
    var videos = DATA.videos || [];
    var index = 0;
    var advancing = false;
    var player = document.getElementById('player');
    var badge = document.getElementById('badge');
    var tap = document.getElementById('tap');
    var msg = document.getElementById('msg');
    var msgText = document.getElementById('msgText');

    function showMsg(text) {
      msgText.textContent = text || '';
      msg.style.display = 'flex';
      tap.style.display = 'none';
    }
    function hideMsg() { msg.style.display = 'none'; }
    function updateBadge() {
      badge.textContent = videos.length ? ((index + 1) + '/' + videos.length) : '0/0';
    }
    function playAt(i) {
      if (!videos.length) {
        showMsg(DATA.error || 'Бичлэг байхгүй');
        return;
      }
      index = ((i % videos.length) + videos.length) % videos.length;
      updateBadge();
      hideMsg();
      player.muted = true;
      player.setAttribute('muted', '');
      player.src = videos[index].url;
      player.load();
      var p = player.play();
      if (p && p.catch) p.catch(function () { tap.style.display = 'flex'; });
    }
    function next() {
      if (advancing) return;
      advancing = true;
      if (videos.length <= 1) {
        player.currentTime = 0;
        player.play().catch(function () { tap.style.display = 'flex'; });
        setTimeout(function () { advancing = false; }, 800);
        return;
      }
      playAt(index + 1);
      setTimeout(function () { advancing = false; }, 800);
    }

    player.addEventListener('ended', next);
    player.addEventListener('timeupdate', function () {
      var d = player.duration, t = player.currentTime;
      if (!isFinite(d) || d < 1 || t <= 1) return;
      if (d - t <= 0.4) next();
    });
    player.addEventListener('playing', function () {
      tap.style.display = 'none';
      hideMsg();
    });
    player.addEventListener('error', function () { setTimeout(next, 1200); });
    tap.addEventListener('click', function () {
      tap.style.display = 'none';
      player.muted = true;
      player.play().catch(function () { tap.style.display = 'flex'; });
    });
    document.getElementById('reload').addEventListener('click', function () { location.reload(); });

    setInterval(function () {
      fetch('/api/videos', { cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          var list = (data && data.videos) || [];
          if (!list.length) return;
          var same = list.length === videos.length && list.every(function (v, i) {
            return videos[i] && videos[i].id === v.id;
          });
          if (same) return;
          var curId = videos[index] && videos[index].id;
          videos = list.map(function (v) { return { id: v.id, name: v.name, url: v.url }; });
          var found = -1;
          for (var i = 0; i < videos.length; i++) if (videos[i].id === curId) found = i;
          if (found >= 0) { index = found; updateBadge(); }
          else playAt(0);
        })
        .catch(function () {});
    }, 20000);

    if (!videos.length) showMsg(DATA.error || 'Бичлэг байхгүй');
    else {
      playAt(0);
      setTimeout(function () { if (player.paused) tap.style.display = 'flex'; }, 1500);
    }
  </script>
</body>
</html>`;
}

export function tvHtmlResponse(html: string) {
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}
