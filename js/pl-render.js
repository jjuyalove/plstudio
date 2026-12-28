/* ============================================================
   pl-render.js — 플리 공방 캔버스 그리기
   배경 사진 · 효과 · 이퀄라이저 · 가사 · 글자(큰제목/소제목/추가글자)
   글자마다 따로 위치(x,y)와 크기(scale)를 가진다.
   ============================================================ */
(function (global) {
  'use strict';
  const S = global.SPS;
  const L = S.Lyrics;
  const R = (S.Renderer = {});

  let cv = null, ctx = null, W = 1920, H = 1080;
  let fullRes = false, displayScale = 1;
  let exportSize = null;   // 저장용 — 720×1280 같은 목표 크기로 처음부터 바로 그린다 (미리보기는 그대로)
  let lastT = 0;   // 마지막으로 그린 시간 — 캔버스 크기가 바뀌어 다시 그릴 때 같은 순간을 그린다

  /* ---------- 그리기 캐시 (2026-12-10 저장 속도) ----------
     매 프레임 다시 만들던 두 가지를 한 번만 만들어 두고 붙이기만 한다.
       ① 어두운 결(drawDim) — 판 크기·밝은 결 여부마다 그라데이션 한 장
       ② 사진 — 정지 구간은 '사진+어두운 결'을 통째로 한 장, 팬·줌 구간은 사진을 최대 확대 배율로 한 장
     캐시는 판 크기(픽셀)가 바뀌면 모두 버린다 — 비율 변경·저장 시작/끝·미리보기 크기 변경이 여기에 해당한다. */
  const dimCache = { key: '', entry: null };
  const bakeCache = new Map();    // 정지 사진 + 어두운 결 = 화면 한 장
  const cropCache = new Map();    // 팬·줌용 사진 한 장 (최대 확대 배율)
  const CACHE_KEEP = 2;
  let cacheSeq = 0;
  const recTags = new WeakMap();  // 사진 레코드마다 고유 이름 — 캐시 키에 쓴다

  function recTag(rec) {
    let v = recTags.get(rec);
    if (!v) { v = 'r' + (++cacheSeq); recTags.set(rec, v); }
    return v;
  }

  function cachePut(map, key, val) {
    map.delete(key);
    map.set(key, val);
    while (map.size > CACHE_KEEP) {
      const k = map.keys().next().value;
      const old = map.get(k);
      map.delete(k);
      dropEntry(old);
    }
  }

  /* 캐시에서 밀려난 그림은 붙잡아 둔 메모리(ImageBitmap)까지 놓아준다 */
  function dropEntry(e) {
    if (!e) return;
    e.dropped = true;
    try { if (e.bmp && e.bmp.close) e.bmp.close(); } catch (err) { /* ignore */ }
    e.bmp = null; e.cv = null;
  }

  function clearRenderCaches() {
    dimCache.key = '';
    dropEntry(dimCache.entry);
    dimCache.entry = null;
    bakeCache.forEach(dropEntry);
    cropCache.forEach(dropEntry);
    bakeCache.clear(); cropCache.clear();
    clearTextCache();
  }
  R.clearCaches = clearRenderCaches;

  /* ---------- 글자 캐시 (2026-12-11 저장 속도) ----------
     제목·소제목·추가 글자·가사는 시간이 흘러도 모양이 그대로인 구간이 대부분인데,
     지금은 매 프레임 그림자(shadowBlur)까지 새로 그렸다. 모양이 그대로인 프레임은
     그림자까지 한 장으로 구워 두고 drawImage 한 번으로 붙인다.
     · 글자 모양이 1픽셀도 달라지지 않도록 '판 픽셀 좌표'에 그대로 굽는다 (정수 픽셀만큼 옮겨 굽고 붙인다)
     · R.textCacheOn 을 켠 화면(릴스)만 쓴다 — senior.html·index.html 은 예전 그대로 그린다
     · 투명도가 100%인 프레임만 캐시한다 (흐려지는 중에는 예전처럼 직접 그린다) */
  R.textCacheOn = false;
  const textCache = new Map();
  const TEXT_KEEP = 6;

  function clearTextCache() {
    textCache.forEach(dropEntry);
    textCache.clear();
  }
  R.clearTextCache = clearTextCache;

  function textCacheGet(key) {
    const e = textCache.get(key);
    if (!e) return null;
    textCache.delete(key);
    textCache.set(key, e);   // 최근에 쓴 것을 뒤로
    return e;
  }

  function textCacheSet(key, entry) {
    textCache.set(key, entry);
    while (textCache.size > TEXT_KEEP) {
      const k = textCache.keys().next().value;
      dropEntry(textCache.get(k));
      textCache.delete(k);
    }
  }

  /* 같은 글자가 같은 자리에 '두 번 연속' 요구될 때만 굽는다 — 글자를 끌어 옮기는 동안
     매 프레임 새로 굽는 일을 막는다 */
  const textPosGuard = new Map();
  function textPosStill(baseKey, pos) {
    const last = textPosGuard.get(baseKey);
    if (last === pos) return true;
    textPosGuard.delete(baseKey);
    textPosGuard.set(baseKey, pos);
    while (textPosGuard.size > 64) textPosGuard.delete(textPosGuard.keys().next().value);
    return false;
  }

  /* 지금 판(픽셀) 그대로 한 장에 굽는다. box 는 논리 좌표(W×H) 테두리.
     정수 픽셀만큼 옮겨 굽고 정수 자리에 붙이므로 글자 래스터가 그대로다. */
  function bakeTextLayer(box, paint) {
    if (!cv || !box) return null;
    const sx = cv.width / W, sy = cv.height / H;
    const dx0 = Math.max(0, Math.floor(box.x0 * sx));
    const dy0 = Math.max(0, Math.floor(box.y0 * sy));
    const dx1 = Math.min(cv.width, Math.ceil(box.x1 * sx));
    const dy1 = Math.min(cv.height, Math.ceil(box.y1 * sy));
    if (!(dx1 > dx0) || !(dy1 > dy0)) return null;
    let c;
    try { c = document.createElement('canvas'); } catch (e) { return null; }
    c.width = dx1 - dx0;
    c.height = dy1 - dy0;
    if (!c.width || !c.height) return null;
    const g = c.getContext('2d');
    if (!g) return null;
    g.setTransform(sx, 0, 0, sy, -dx0, -dy0);
    try { paint(g); } catch (e) { return null; }
    return promoteBitmap({ cv: c, bmp: null, dx: dx0, dy: dy0, w: c.width, h: c.height });
  }

  /* 구운 글자 한 장을 제자리에 붙인다 (붙일 때 픽셀 좌표로 — 다시 줄이거나 늘이지 않는다) */
  function blitTextLayer(entry) {
    const src = srcOf(entry);
    if (!src) return false;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'rgba(0,0,0,0)';
    try { ctx.drawImage(src, entry.dx, entry.dy); } catch (e) { ctx.restore(); return false; }
    ctx.restore();
    return true;
  }

  /* 글꼴이 뒤늦게 도착하면 구워 둔 글자는 옛(대체) 글꼴이다 — 한 번 비우고 다시 그린다 */
  try {
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!textCache.size) return;
        clearTextCache();
        if (R.draw) R.draw(lastT);
      });
    }
  } catch (e) { /* ignore */ }

  const RES = { '16:9': [1920, 1080], '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080] };

  /* 글꼴 — 프레임공방과 같은 4종. 동글동글은 기본 글자가 작아 조금 크게 보정한다. */
  const FONT = {
    dandi:   { family: '"Dandi", "Nanum Myeongjo", serif', weight: 700, sizeScale: 1.0,  lineRatio: 1.72 },
    dongle:  { family: '"Dongle", "Pretendard", sans-serif', weight: 700, sizeScale: 1.3, lineRatio: 1.5 },
    ocarina: { family: '"SchoolSafetyOcarina", "Pretendard", cursive, sans-serif', weight: 400, sizeScale: 1.04, lineRatio: 1.68 },
    bawi:    { family: '"JeongMeokBawi", "Jeongmeokbawi", "Nanum Myeongjo", serif', weight: 400, sizeScale: 1.08, lineRatio: 1.68 },
    /* 릴스 글꼴 12종 (2026-12-08) — 키는 reels.html 의 글꼴 단추와 같다 */
    pretendard:  { family: '"Pretendard", "Pretendard Variable", sans-serif', weight: 700, sizeScale: 1.0, lineRatio: 1.68 },
    paperlogy:   { family: '"Paperlogy", "Pretendard", sans-serif', weight: 700, sizeScale: 1.0, lineRatio: 1.66 },
    neujoh:      { family: '"Neujoh", "Pretendard", sans-serif', weight: 400, sizeScale: 1.05, lineRatio: 1.72 },
    memoment:    { family: '"memomentKkukKkuk", "Pretendard", cursive', weight: 400, sizeScale: 1.04, lineRatio: 1.70 },
    gamdasal:    { family: '"Gamdasal", "Pretendard", sans-serif', weight: 400, sizeScale: 1.0, lineRatio: 1.66 },
    heejoy:      { family: '"Heejoy", "Pretendard", cursive', weight: 400, sizeScale: 1.02, lineRatio: 1.70 },
    bookk:       { family: '"BookkMyungjo", "Nanum Myeongjo", serif', weight: 700, sizeScale: 1.04, lineRatio: 1.74 },
    chosungs:    { family: '"ChosunGs", "Nanum Myeongjo", serif', weight: 400, sizeScale: 1.06, lineRatio: 1.76 },
    kyobohand:   { family: '"KyoboHand", "Pretendard", cursive', weight: 400, sizeScale: 1.05, lineRatio: 1.70 },
    eulyoo:      { family: '"Eulyoo1945", "Nanum Myeongjo", serif', weight: 400, sizeScale: 1.06, lineRatio: 1.76 },
    /* 템플릿 글꼴 4종 (2026-12-09 — 사용자: "글자모양이 마땅한게 없으면 글꼴추가해도 되고")
       첨부 레퍼런스의 영문 제목·세리프·손글씨 느낌. 모두 구글 폰트 라틴 전용이라 가볍다. */
    anton:       { family: '"Anton", "Archivo Black", "Pretendard", sans-serif', weight: 400, sizeScale: 0.94, lineRatio: 1.10 },
    archivo:     { family: '"Archivo Black", "Anton", "Pretendard", sans-serif', weight: 400, sizeScale: 0.92, lineRatio: 1.14 },
    playfair:    { family: '"Playfair Display", "Nanum Myeongjo", serif', weight: 700, sizeScale: 1.0, lineRatio: 1.30 },
    caveat:      { family: '"Caveat", "KyoboHand", cursive', weight: 600, sizeScale: 1.18, lineRatio: 1.14 },
    /* 예전 글꼴 — senior.html·index.html 이 쓰는 키라 지우지 않는다 */
    maruburi:    { family: '"MaruBuri", "Nanum Myeongjo", serif', weight: 400, sizeScale: 1.06, lineRatio: 1.72 },
    gowundodum:  { family: '"Gowun Dodum", "Pretendard", sans-serif', weight: 400, sizeScale: 1.04, lineRatio: 1.70 },
    songmyung:   { family: '"Song Myung", "Nanum Myeongjo", serif', weight: 400, sizeScale: 1.05, lineRatio: 1.72 },
    nanumpen:    { family: '"Nanum Pen Script", "SchoolSafetyOcarina", cursive', weight: 400, sizeScale: 1.28, lineRatio: 1.60 }
  };
  R.FONT = FONT;

  R.selId = null;       // 선택된 글자/이퀄 id (미리보기에서만)
  R.showSel = false;
  R.editingId = null;   // 그 자리에서 글자를 고치는 중인 요소 (캔버스에는 그리지 않는다)

  function curScale() { return fullRes ? 1 : displayScale; }

  function applySize() {
    if (!cv) return;
    let pw, ph;
    if (exportSize) {
      /* 저장할 때는 목표 크기(OW×OH)로 바로 — 큰 캔버스에 그려 줄이는 복사가 없다 */
      pw = exportSize.w; ph = exportSize.h;
    } else {
      const s = curScale();
      pw = Math.max(160, Math.round(W * s));
      ph = Math.max(90, Math.round(H * s));
    }
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw; cv.height = ph;
      /* 판 크기가 바뀌면 미리 구워 둔 그림은 모두 쓸 수 없다 (옛 비율·옛 사진이 남지 않게) */
      clearRenderCaches();
      if (R.draw) R.draw(lastT);
    }
    ctx.setTransform(pw / W, 0, 0, ph / H, 0, 0);
  }

  R.init = function (canvas) {
    cv = canvas;
    ctx = cv.getContext('2d', { alpha: false });
    clearRenderCaches();
    R.resize();
  };
  R.getCanvas = () => cv;
  R.size = () => ({ W, H });

  R.resize = function () {
    const a = (S.state && S.state.aspect) || '16:9';
    const r = RES[a] || RES['16:9'];
    W = r[0]; H = r[1];
    R.W = W; R.H = H;
    applySize();
  };

  R.setFullRes = function (on) {
    fullRes = !!on;
    applySize();
    /* 미리보기로 돌아오면 블러 바탕 캐시를 놓아준다 (메모리 누수 방지) */
    if (!fullRes && !exportSize) clearBlurCache();
  };

  /* 저장 전용: 캔버스를 목표 크기로 직접 그린다. 인자 없이 부르면 미리보기 크기로 돌아간다.
     senior.html·index.html 은 이 함수를 부르지 않아 지금과 똑같이 동작한다. */
  R.setExportSize = function (w, h) {
    const nw = w ? Math.max(2, Math.round(w)) : 0;
    const nh = h ? Math.max(2, Math.round(h)) : 0;
    exportSize = (nw && nh) ? { w: nw, h: nh } : null;
    if (!exportSize) clearBlurCache();
    applySize();
  };

  R.setDisplayScale = function (s) {
    s = S.clamp(s || 1, 0.3, 1);
    if (Math.abs(s - displayScale) < 0.04) return;
    displayScale = s;
    applySize();
  };

  /* ---------- 작은 도움 함수 ---------- */
  const K = () => ((S.state && S.state.aspect === '9:16') ? 1.14 : (S.state && S.state.aspect === '1:1') ? 1.02 : 1);

  function rr(x, y, w, h, r) {
    const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  /* 글꼴 — 글자마다 따로 정한 글꼴(el.font)이 있으면 그것을 먼저 쓴다.
     2026-12-09 사용자: "템플릿은 글꼴이 달라도 되도록 예외를 줄게"
     (정하지 않은 글자는 늘 그랬듯 전역 st.font 를 따른다 → senior·index 는 그대로) */
  function fontOf(el) {
    const st = S.state || {};
    const k = el && el.font;
    if (k && FONT[k]) return FONT[k];
    return FONT[st.font || 'dandi'] || FONT.dandi;
  }

  /* 여러 줄일 때 줄 사이 — 2026-12-09 사용자 요청("줄간격 줄여")로 촘촘하게.
     한 줄일 때는 쓰이지 않으므로 한 줄 글자의 자리·크기는 예전 그대로다. */
  function tightLine(f, n) {
    const r = f.lineRatio || 1.6;
    if (!(n > 1)) return r;
    return Math.max(1.02, Math.min(r * 0.76, r - 0.34));
  }

  /* 글꼴·기울임·자간까지 한 번에 — 재는 글자와 그리는 글자가 같아야 줄바꿈이 맞는다 */
  function setFont(px, el) {
    const f = fontOf(el);
    const italic = el && el.italic ? 'italic ' : '';
    ctx.font = `${italic}${f.weight} ${Math.max(8, px)}px ${f.family}`;
    /* 자간(tracking) — 레퍼런스처럼 넓게 벌린 제목. 지원하지 않는 브라우저는 그냥 넘어간다 */
    const tr = el && typeof el.tracking === 'number' ? el.tracking : 0;
    try { if ('letterSpacing' in ctx) ctx.letterSpacing = tr ? (px * tr).toFixed(2) + 'px' : '0px'; } catch (e) { /* ignore */ }
  }

  /* 글자를 폭에 맞춰 줄바꿈 (한글은 글자 단위로도 끊는다) */
  function wrapText(text, px, maxW) {
    const src = String(text == null ? '' : text).replace(/\r/g, '');
    if (!src.trim()) return [];
    const out = [];
    src.split('\n').forEach((para) => {
      const words = para.split(/(\s+)/).filter((w) => w.length);
      let line = '';
      const push = () => { if (line.trim()) out.push(line.trim()); line = ''; };
      words.forEach((w) => {
        const next = line + w;
        if (ctx.measureText(next).width <= maxW || !line) {
          if (!line && ctx.measureText(w).width > maxW) {
            /* 아주 긴 낱말(공백 없는 가사)은 글자 단위로 끊는다 */
            let chunk = '';
            for (const ch of w) {
              if (ctx.measureText(chunk + ch).width > maxW && chunk) { out.push(chunk); chunk = ch; }
              else chunk += ch;
            }
            line = chunk;
          } else line = next;
        } else {
          push();
          line = w.replace(/^\s+/, '');
        }
      });
      push();
    });
    return out.length ? out : [src.trim()];
  }

  /* ---------- 배경 사진 · 영상 (2026-12-28) ----------
     영상도 사진과 같은 자리에 담는다. 사진은 bg.photoDur 초, 영상은 잘라 낸 길이
     (trim.end - trim.start) 만큼 한 바퀴에서 차지한다. 영상이 하나도 없으면
     시각 계산은 예전(photoDur 균일)과 똑같이 돈다. */
  function isVideoRec(rec) { return !!(rec && rec.kind === 'video'); }
  function mediaSrc(rec) { return isVideoRec(rec) ? (rec && rec.video) : (rec && rec.img); }
  function mediaReady(rec) {
    if (!rec) return false;
    if (isVideoRec(rec)) return !!(rec.video && rec.video.videoWidth > 0);
    return !!(rec.img && rec.img.naturalWidth > 0);
  }
  function photoDurNow() { return Math.max(1.5, Number((S.state.bg || {}).photoDur) || 4); }
  function mediaDur(rec) {
    if (isVideoRec(rec)) {
      const tr = rec.trim || {};
      const a = Math.max(0, Number(tr.start) || 0);
      const d0 = Math.max(0, Number(rec.duration) || 0);
      let b = Number(tr.end) > a ? Number(tr.end) : (d0 > 0 ? d0 : Number(tr.end) || 0);
      if (d0 > 0 && b > d0) b = d0;
      const d = b - a;
      return Math.max(0.05, d > 0 ? d : Math.max(0.05, d0));
    }
    return photoDurNow();
  }
  function mediaAt(list, t) {
    const n = list.length;
    const tt = Math.max(0, t);
    let anyVideo = false;
    for (let k = 0; k < n; k++) { if (isVideoRec(list[k])) { anyVideo = true; break; } }
    if (!anyVideo) {
      const dur = photoDurNow();
      const round = Math.floor(tt / dur);
      return { i: round % n, local: tt - round * dur, dur, cycle: dur * n };
    }
    let cycle = 0;
    for (let k = 0; k < n; k++) cycle += mediaDur(list[k]);
    if (!(cycle > 0)) cycle = 1;
    let p = tt % cycle;
    for (let i = 0; i < n; i++) {
      const d = mediaDur(list[i]);
      if (p < d - 1e-9 || i === n - 1) return { i, local: Math.max(0, Math.min(p, d)), dur: d, cycle };
      p -= d;
    }
    return { i: n - 1, local: 0, dur: mediaDur(list[n - 1]), cycle };
  }

  /* ---------- 배경 사진 ---------- */
  function photoList() {
    const bg = S.state.bg || {};
    if (!Array.isArray(bg.photos) || !bg.photos.length) return null;
    const list = bg.photos.map((id) => S.images.get(id)).filter((r) => mediaReady(r));
    return list.length ? list : null;
  }

  /** 지금 시각(t)에 화면에 나오는 미디어 — reels-app 이 영상 프레임을 맞추는 데 쓴다 */
  R.mediaAt = function (t) {
    const list = photoList();
    if (!list) return null;
    const at = mediaAt(list, t);
    return { index: at.i, local: at.local, dur: at.dur, cycle: at.cycle, rec: list[at.i], next: list[(at.i + 1) % list.length] };
  };
  R.mediaList = function () { return photoList(); };
  R.mediaDur = mediaDur;
  R.isVideoRec = isVideoRec;
  /** 이 미디어가 한 바퀴에서 시작하는 시각 (초) */
  R.mediaStart = function (rec) {
    const list = photoList();
    if (!list || !rec) return 0;
    let s = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i] === rec) return s;
      s += mediaDur(list[i]);
    }
    return s;
  };

  function drawOnePhoto(rec, t, alpha, view, opts) {
    const vid = isVideoRec(rec);
    const img = mediaSrc(rec);
    if (!img) return;
    const iw0 = vid ? (img.videoWidth || 0) : (img.naturalWidth || 0);
    const ih0 = vid ? (img.videoHeight || 0) : (img.naturalHeight || 0);
    if (!iw0 || !ih0) return;
    const bg = S.state.bg || {};
    const fit = (opts && opts.fit) || bg.fit || 'cover';
    const zoom = Math.max(0.4, (view && view.s) || 1);

    /* 팬·줌·전환 구간 — 미리 구워 둔 사진에서 '화면에 보이는 부분'만 잘라 붙인다.
       원본(12MP)을 매 프레임 줄이고 늘리던 일이 사라지고, 화면에 꼭 맞는 크기라 다시 줄이지도 않는다.
       영상은 구워 둔 사진이 없으니 늘 그 자리에서 그린다. */
    if (!vid && opts && opts.crop && fit === 'cover' && drawPhotoCrop(rec, alpha, view)) return;

    let base;
    if (fit === 'contain') base = Math.min(W / iw0, H / ih0);
    else if (fit === 'center') base = Math.min(1, Math.min(W / iw0, H / ih0));
    else base = Math.max(W / iw0, H / ih0);

    const scale = base * zoom;
    const iw = iw0 * scale, ih = ih0 * scale;
    /* x·y는 화면 폭에 대한 비율 — 끄는 만큼 1:1로 따라온다 */
    const ox = ((view && view.x) || 0) * W;
    const oy = ((view && view.y) || 0) * H;
    const px = (W - iw) / 2 + ox;
    const py = (H - ih) / 2 + oy;

    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    try { ctx.drawImage(img, px, py, iw, ih); }
    catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ---------- 팬·줌 구간용 사진 캐시 ----------
     사진 한 장을 '이 사진이 나오는 동안 가장 크게 확대되는 배율'로 오프스크린 캔버스에 한 번만 굽는다.
     그 위에 화면이 어느 부분을 보여 주든 그 부분만 잘라 1:1로 붙이면 된다.
     · 굽는 범위는 화면 + 팬으로 움직일 수 있는 여백까지만 — 파노라마처럼 큰 사진도 판 크기 안에서 끝난다
     · 확대 배율이 최대일 때(팬 우/좌는 늘 최대)는 원본 화소를 1:1로 그대로 옮긴다 */
  function bgEnvelope(bg) {
    const m = (bg && bg.panMode) || 'off';
    let zmax = 1, ox = 0, oy = 0;
    if (bg && bg.kenBurns) zmax = 1.06;
    if (m === 'in') zmax = 1.14;
    else if (m === 'right' || m === 'left') { zmax = 1.18; ox = 0.075; }
    return { zmax, ox, oy };
  }

  function isIdentityView(v) {
    if (!v) return true;
    return Math.abs((v.s || 1) - 1) < 0.001
      && Math.abs(v.x || 0) < 0.001 && Math.abs(v.y || 0) < 0.001;
  }

  function buildPhotoCrop(rec, fit, env) {
    const img = rec.img;
    const iw0 = img.naturalWidth, ih0 = img.naturalHeight;
    if (!iw0 || !ih0) return null;
    const base = Math.max(W / iw0, H / ih0);      // cover
    const z = env.zmax;
    const pw = Math.max(2, cv.width | 0), ph = Math.max(2, cv.height | 0);
    const dx = base * z * (pw / W);               // 사진 1px → 구운 그림 px
    const dy = base * z * (ph / H);
    /* 화면이 사진에서 차지하는 범위 + 움직일 수 있는 여백 */
    const cwI = Math.min(iw0, (W / (base * z)) * (1 + 2 * env.ox));
    const chI = Math.min(ih0, (H / (base * z)) * (1 + 2 * env.oy));
    const cw = Math.max(2, Math.ceil(cwI * dx));
    const ch = Math.max(2, Math.ceil(chI * dy));
    if (cw * ch > 8000000) return null;           // 메모리를 너무 많이 쓰는 그림은 만들지 않는다
    const x0 = (iw0 - cwI) / 2, y0 = (ih0 - chI) / 2;
    let c;
    try { c = document.createElement('canvas'); } catch (e) { return null; }
    c.width = cw; c.height = ch;
    const g = c.getContext('2d', { alpha: false });
    if (!g) return null;
    try {
      g.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
      g.drawImage(img, x0, y0, cwI, chI, 0, 0, cw, ch);
    } catch (e) { return null; }
    return promoteBitmap({
      cv: c, bmp: null, x0, y0, w: cw, h: ch,
      sx: cw / cwI, sy: ch / chI, base, iw0, ih0
    });
  }

  /* 만든 그림은 고정 이미지(ImageBitmap)로도 한 장 더 떠 둔다 —
     실기기(특히 아이폰·안드로이드 크롬)에서 저장 도중 캔버스가 비어 버리는 일이 있어서,
     블러 바탕 캐시와 같은 방식으로 그림 자체를 붙잡아 둔다. */
  function promoteBitmap(entry) {
    if (!entry || entry.bmp || typeof createImageBitmap !== 'function') return entry;
    try {
      createImageBitmap(entry.cv).then((b) => {
        if (entry.dropped) { try { if (b.close) b.close(); } catch (err) { /* ignore */ } return; }
        entry.bmp = b;
      }).catch(() => { /* 캔버스 그대로 쓴다 */ });
    } catch (e) { /* ignore */ }
    return entry;
  }

  function srcOf(entry) { return entry && (entry.bmp || entry.cv); }

  function photoCrop(rec, fit, env) {
    const pw = Math.max(2, cv.width | 0), ph = Math.max(2, cv.height | 0);
    const key = [pw, ph, W, H, recTag(rec), fit, env.zmax, env.ox, env.oy].join('|');
    const hit = cropCache.get(key);
    if (hit) { cropCache.delete(key); cropCache.set(key, hit); return hit; }
    const made = buildPhotoCrop(rec, fit, env);
    if (made) cachePut(cropCache, key, made);
    return made;
  }

  /* 잘라 붙이기 — 화면(0,0)~(W,H)에 해당하는 부분만 골라 낸다. 픽셀 좌표로 직접 그린다. */
  function drawPhotoCrop(rec, alpha, view) {
    const bg = S.state.bg || {};
    const k = photoCrop(rec, 'cover', bgEnvelope(bg));
    if (!k) return false;
    const z = Math.max(0.4, (view && view.s) || 1);
    const iw = k.iw0 * k.base * z, ih = k.ih0 * k.base * z;
    if (iw < W - 0.5 || ih < H - 0.5) return false;      // 화면을 다 덮지 않으면 그냥 원본으로 그린다
    const px = (W - iw) / 2 + ((view && view.x) || 0) * W;
    const py = (H - ih) / 2 + ((view && view.y) || 0) * H;
    /* 화면 왼쪽·위가 사진의 어느 화소인지 → 구운 그림 좌표 */
    const u0 = (-px * k.iw0) / iw, v0 = (-py * k.ih0) / ih;
    const uw = (W * k.iw0) / iw, vh = (H * k.ih0) / ih;
    const sx = (u0 - k.x0) * k.sx, sy = (v0 - k.y0) * k.sy;
    const sw = uw * k.sx, sh = vh * k.sy;
    const src = srcOf(k);
    if (!src) return false;
    const pw = k.w, ph = k.h;
    if (sx < -1 || sy < -1 || sx + sw > pw + 1 || sy + sh > ph + 1) return false;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    try {
      if (Math.abs(sw - cv.width) < 2 && Math.abs(sh - cv.height) < 2) {
        /* 화면과 1:1 — 화소를 그대로 복사한다 (늘리거나 줄이지 않아 가장 빠르고 가장 선명하다) */
        ctx.drawImage(src, Math.round(sx), Math.round(sy), cv.width, cv.height, 0, 0, cv.width, cv.height);
      } else {
        ctx.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      }
    } catch (e) { ctx.restore(); return false; }
    ctx.restore();
    return true;
  }

  /* 블러 바탕은 사진 한 장마다 한 번만 만들어 두고, 매 프레임은 그대로 붙이기만 한다.
     캐시는 화면 좌표(W×H) 크기로 만든다 — 예전에 매 프레임 만들던 그림과 같은 결과가 나오고,
     저장용 720×1280 으로 그릴 때는 그 한 장을 줄여 붙이기만 하면 된다.
     만든 그림은 고정 이미지(ImageBitmap)로 구워 둔다 — 저장 중에 캔버스가 비어 버려도 그림이 남는다. */
  const blurCache = { map: new Map(), max: 2, retryAt: 0 };
  function clearBlurCache() { blurCache.map.clear(); blurCache.retryAt = 0; }

  function blurKey(rec) {
    const img = mediaSrc(rec) || {};
    const iw = img.naturalWidth || img.videoWidth || 0, ih = img.naturalHeight || img.videoHeight || 0;
    return `${rec.id || img.src || 'img'}|${iw}x${ih}|${W}x${H}`;
  }

  /* 만든 그림이 비어 있지 않은지 가볍게 확인한다 — 비어 있으면 캐시하지 않고 그 자리에서 그린다 */
  function blurLooksBlank(c) {
    try {
      const g = c.getContext('2d');
      if (!g) return false;
      const pts = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.35], [0.5, 0.75]];
      let best = 0;
      for (const [fx, fy] of pts) {
        const d = g.getImageData(Math.round(c.width * fx), Math.round(c.height * fy), 1, 1).data;
        best = Math.max(best, d[0] + d[1] + d[2]);
      }
      return best <= 12;      /* 네 곳 모두 거의 검정이면 빈 그림 */
    } catch (e) { return false; }
  }

  /* 예전 방식 — 그 자리에서 블러를 먹인다 (캐시를 못 믿을 때만) */
  function drawBlurInline(img) {
    const iw0 = img.naturalWidth || img.videoWidth || 1, ih0 = img.naturalHeight || img.videoHeight || 1;
    const scale = Math.max(W / iw0, H / ih0);
    const iw = iw0 * scale, ih = ih0 * scale;
    const pad = Math.min(W, H) * 0.08;
    ctx.save();
    try {
      if ('filter' in ctx) ctx.filter = `blur(${Math.max(10, Math.min(W, H) * 0.035)}px)`;
      ctx.drawImage(img, (W - iw) / 2 - pad, (H - ih) / 2 - pad, iw + pad * 2, ih + pad * 2);
      ctx.filter = 'none';
    } catch (e) { /* ignore */ }
    ctx.restore();
    ctx.fillStyle = 'rgba(8,12,20,0.35)';
    ctx.fillRect(0, 0, W, H);
  }

  function buildBlurCanvas(img) {
    const iw0 = img.naturalWidth || img.videoWidth || 0, ih0 = img.naturalHeight || img.videoHeight || 0;
    if (!iw0 || !ih0) return null;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(W));
    c.height = Math.max(2, Math.round(H));
    const g = c.getContext('2d', { alpha: false });
    if (!g) return null;
    const scale = Math.max(W / iw0, H / ih0);
    const iw = iw0 * scale, ih = ih0 * scale;
    const pad = Math.min(W, H) * 0.08;
    try {
      if ('filter' in g) g.filter = `blur(${Math.max(10, Math.min(W, H) * 0.035)}px)`;
      g.drawImage(img, (W - iw) / 2 - pad, (H - ih) / 2 - pad, iw + pad * 2, ih + pad * 2);
      g.filter = 'none';
    } catch (e) { /* ignore */ }
    g.fillStyle = 'rgba(8,12,20,0.35)';
    g.fillRect(0, 0, W, H);
    return c;
  }

  function blurBackdrop(rec) {
    const key = blurKey(rec);
    const hit = blurCache.map.get(key);
    if (hit && (hit.bmp || hit.cv)) {
      /* 최근에 쓴 것을 뒤로 — 두 장이 바뀌는 구간에도 다시 만들지 않는다 */
      blurCache.map.delete(key);
      blurCache.map.set(key, hit);
      return hit;
    }
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
    if (now && now < blurCache.retryAt) return null;   /* 방금 비었으면 잠깐 쉰다 */
    const c = buildBlurCanvas(mediaSrc(rec));
    if (!c) return null;
    if (blurLooksBlank(c)) {
      blurCache.retryAt = now + 500;
      return null;
    }
    const e = { cv: c, bmp: null };
    blurCache.map.set(key, e);
    while (blurCache.map.size > blurCache.max) {
      const oldest = blurCache.map.keys().next().value;
      blurCache.map.delete(oldest);
    }
    if (typeof createImageBitmap === 'function') {
      try {
        createImageBitmap(c).then((b) => { e.bmp = b; e.cv = null; }).catch(() => { /* 캔버스 그대로 쓴다 */ });
      } catch (err) { /* ignore */ }
    }
    return e;
  }

  /* 끼우기·가운데일 때 사진 뒤를 채우는 바탕 (흰색 · 검정 · 블러)
     'blur-fallback' 이면 미리 만든 블러 그림이 아직 없어 그 자리에서 그렸다는 뜻이다 —
     그런 프레임은 한 장으로 굽지 않는다 (다음 프레임에 진짜 블러로 다시 굽는다). */
  function drawBackdrop(rec) {
    const kind = (S.state.bg && S.state.bg.bgKind) || 'black';
    if (kind === 'white') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);
      return 'ok';
    }
    const bimg = mediaSrc(rec);
    if (kind === 'blur' && bimg && (bimg.naturalWidth || bimg.videoWidth)) {
      const e = blurBackdrop(rec);
      const src = e ? (e.bmp || e.cv) : null;
      if (src) {
        try { ctx.drawImage(src, 0, 0, W, H); return 'ok'; } catch (err) { /* 직접 그리기로 */ }
      }
      drawBlurInline(bimg);
      return 'blur-fallback';
    }
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, W, H);
    return 'ok';
  }

  /* 사진을 아직 고르지 않았을 때의 바탕.
     2026-12-17 — 미리보기와 완성 영상의 바탕이 달라 보이던 것을 하나로 맞췄다.
     예전에는 미리보기(화면)에만 회색을 칠하고 저장 영상은 남색 그라데이션을 썼는데,
     본 대로 저장되지 않는 것처럼 느껴졌다(템플릿 썸네일·완성 영상은 남색).
     이제 미리보기·저장 모두 같은 남색 그라데이션이다. */
  function paintEmptyBg() {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#1B2440');
    g.addColorStop(0.55, '#2B2145');
    g.addColorStop(1, '#101726');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /* (예전에는 배경을 미리 구워 두면 실기기 저장에서 배경이 검게 나오는 일이 있어 캐시를 뻨다.
     2026-12-10 — 구운 그림을 고정 이미지(ImageBitmap)로도 떠 두고, 판 크기가 바뀌면 바로 버리도록
     만들어 그 문제를 피하면서 다시 켰다. 자세한 것은 위 makeBake·promoteBitmap 참고. */

  function drawBackground(t) {
    const st = S.state;
    const bg = st.bg || {};
    const list = photoList();
    if (!list) {
      paintEmptyBg();
      return false;
    }
    const n = list.length;
    const at = mediaAt(list, t);
    const i = at.i;
    const dur = at.dur;
    const local = at.local;
    const nextRec = list[(i + 1) % n];
    /* 영상은 프레임이 계속 바뀌므로 겹쳐 보이기(페이드)를 하지 않는다 —
       옛 프레임이 섞여 보이지 않게 사진끼리일 때만 페이드한다 */
    const fade = (n < 2 || isVideoRec(list[i]) || isVideoRec(nextRec)) ? 0 : Math.min(dur * 0.45, Number(bg.fade) || 0.7);
    const alpha = bg.opacity == null ? 1 : S.clamp(bg.opacity, 0.2, 1);
    const inFade = fade > 0 && local > dur - fade;

    /* ① 사진이 가만히 있는 구간 — '사진 + 어두운 결'을 한 장으로 구워 두고 매 프레임 한 번만 붙인다.
       (매 프레임 그라데이션으로 화면을 다 칠하고, 원본 사진을 저장 크기로 줄이던 일이 없어진다) */
    if (!inFade && !isVideoRec(list[i]) && !bg.kenBurns && !(bg.panMode && bg.panMode !== 'off')
        && isIdentityView((bg.view && bg.view[list[i].id]) || null)) {
      const key = [
        cv.width, cv.height, W, H, recTag(list[i]), list[i].img.naturalWidth, list[i].img.naturalHeight,
        bg.fit || 'cover', bg.bgKind || 'black', alpha, dimLight() ? 1 : 0
      ].join('|');
      const hit = bakeCache.get(key);
      if (hit) { blitFull(hit); return true; }
      const made = makeBake(list[i], alpha, bg);
      if (made) { cachePut(bakeCache, key, made); blitFull(made); return true; }
    }

    paintBgLayer(list, i, n, dur, local, fade, alpha, bg);
    return false;
  }

  /* 바탕(흰색·검정·블러) → 사진 → (전환 중이면) 다음 사진 */
  function paintBgLayer(list, i, n, dur, local, fade, alpha, bg) {
    const view = (rec) => (bg.view && bg.view[rec.id]) || null;
    if (bg.fit !== 'cover') drawBackdrop(list[i]);
    else {
      ctx.fillStyle = '#111418';
      ctx.fillRect(0, 0, W, H);
    }

    /* 팬줌(자동 확대·이동)은 켰을 때만 — 기본은 사진이 가만히 있다 */
    const zoomCur = bg.kenBurns ? 1 + 0.06 * (local / dur) : 1;
    /* 릴스의 팬줌 3종 — 한 장이 보이는 시간(사진 길이)에 맞춰 처음부터 끝까지 완주 */
    const pv = panView(bg.panMode, local, dur);
    /* 꽉 채우기 + 사진을 직접 끌거나 키우지 않은 사진은 미리 구운 그림에서 잘라 쓴다 */
    const cut = bg.fit === 'cover';
    const v0 = view(list[i]);
    drawOnePhoto(list[i], 0, alpha, mergeView(withZoom(v0, zoomCur), pv),
      { crop: cut && isIdentityView(v0) && !isVideoRec(list[i]) });
    if (fade > 0 && local > dur - fade) {
      const k = (local - (dur - fade)) / fade;
      const pvNext = panView(bg.panMode, 0, dur);
      const nrec = list[(i + 1) % n];
      const v1 = view(nrec);
      drawOnePhoto(nrec, 0, k * alpha, mergeView(withZoom(v1, 1), pvNext),
        { crop: cut && isIdentityView(v1) && !isVideoRec(nrec) });
    }
  }

  /* 팬줌 — 사진 한 장의 보이는 시간(local/dur)에 맞춰 움직인다.
     bg.panMode 는 릴스만 넣는 값이라 다른 화면은 예전 그대로다. */
  function panView(mode, local, dur) {
    if (!mode || mode === 'off') return null;
    const p = S.clamp(local / Math.max(0.5, dur), 0, 1);
    const e = p * p * (3 - 2 * p);           // 천천히 시작해 천천히 멈춘다
    if (mode === 'in') return { s: 1.03 + 0.11 * e, x: 0, y: 0 };
    if (mode === 'right') return { s: 1.18, x: -0.075 + 0.15 * e, y: 0 };
    if (mode === 'left') return { s: 1.18, x: 0.075 - 0.15 * e, y: 0 };
    return null;
  }
  function mergeView(base, pan) {
    if (!pan) return base;
    const b = base || { s: 1, x: 0, y: 0 };
    return { s: (b.s || 1) * pan.s, x: (b.x || 0) + pan.x, y: (b.y || 0) + pan.y };
  }

  function withZoom(v, extra) {
    if (!extra || extra <= 1) return v;
    const base = v || { s: 1, x: 0, y: 0 };
    return { s: (base.s || 1) * extra, x: base.x || 0, y: base.y || 0 };
  }

  /* 어두운 결 — 글자가 잘 읽히게 (흰 바탕일 때는 아주 옅게) */
  function dimLight() {
    const bg = S.state.bg || {};
    return bg.fit !== 'cover' && bg.bgKind === 'white';
  }

  /* 그라데이션 자체는 여기 한 곳에서만 만든다 (캐시 그림·직접 그리기가 같은 톤이게) */
  function dimGradient(g) {
    const gr = g.createLinearGradient(0, 0, 0, H);
    if (dimLight()) {
      gr.addColorStop(0, 'rgba(10,14,24,0.10)');
      gr.addColorStop(0.45, 'rgba(10,14,24,0.03)');
      gr.addColorStop(1, 'rgba(10,14,24,0.14)');
    } else {
      gr.addColorStop(0, 'rgba(10,14,24,0.30)');
      gr.addColorStop(0.45, 'rgba(10,14,24,0.12)');
      gr.addColorStop(1, 'rgba(10,14,24,0.38)');
    }
    return gr;
  }

  /* 어두운 결을 판 크기 그대로 한 번만 그려 둔다 — 매 프레임 createLinearGradient 를 다시 만들지 않게 */
  function dimCanvas() {
    const light = dimLight();
    const pw = Math.max(2, cv.width | 0), ph = Math.max(2, cv.height | 0);
    const key = pw + 'x' + ph + '|' + W + 'x' + H + (light ? 'L' : 'D');
    if (dimCache.key === key && dimCache.entry) return dimCache.entry;
    let c;
    try { c = document.createElement('canvas'); } catch (e) { return null; }
    c.width = pw; c.height = ph;
    const g = c.getContext('2d');
    if (!g) return null;
    g.setTransform(pw / W, 0, 0, ph / H, 0, 0);
    g.fillStyle = dimGradient(g);
    g.fillRect(0, 0, W, H);
    dimCache.key = key;
    dimCache.entry = promoteBitmap({ cv: c, bmp: null });
    return dimCache.entry;
  }

  /* 구운 그림 한 장을 화면에 1:1로 붙인다 (픽셀 좌표) */
  function blitFull(entry) {
    const src = srcOf(entry);
    if (!src) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    try { ctx.drawImage(src, 0, 0); } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* 그리는 대상을 잠깐 다른 캔버스로 바꿔 끼운다 (같은 그림을 한 장으로 굽기 위해) */
  function withCtx(target, fn) {
    const old = ctx;
    ctx = target;
    try {
      ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
      return fn();
    } finally { ctx = old; }
  }

  /* 사진이 가만히 있는 한 프레임 전체(바탕 + 사진) — 굽기 전용 */
  function paintStillBg(rec, alpha, bg) {
    if (bg.fit !== 'cover') {
      if (drawBackdrop(rec) === 'blur-fallback') return false;
    } else {
      ctx.fillStyle = '#111418';
      ctx.fillRect(0, 0, W, H);
    }
    drawOnePhoto(rec, 0, alpha, null, { noCrop: true });
    return true;
  }

  /* 정지 구간 — 바탕・사진・어두운 결을 한 장으로 굽는다 (매 프레임 drawImage 한 번) */
  function makeBake(rec, alpha, bg) {
    let c;
    try { c = document.createElement('canvas'); } catch (e) { return null; }
    const pw = Math.max(2, cv.width | 0), ph = Math.max(2, cv.height | 0);
    c.width = pw; c.height = ph;
    const g = c.getContext('2d', { alpha: false });
    if (!g) return null;
    const ok = withCtx(g, () => {
      if (!paintStillBg(rec, alpha, bg)) return false;
      g.fillStyle = dimGradient(g);
      g.fillRect(0, 0, W, H);
      return true;
    });
    return ok ? promoteBitmap({ cv: c, bmp: null }) : null;
  }

  function drawDim() {
    const c = dimCanvas();
    if (!c) {
      /* 캔버스를 못 만들면 예전처럼 그 자리에서 그린다 */
      ctx.fillStyle = dimGradient(ctx);
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const src = srcOf(c);
    if (!src) { blitFull(c); return; }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    try { ctx.drawImage(src, 0, 0); } catch (e) { /* ignore */ }
    ctx.restore();
  }

  /* ---------- 효과 (시간으로만 계산 — 저장한 영상과 똑같이 나온다) ---------- */
  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function fxAmount() {
    const a = S.state.fx && S.state.fx.amount;
    return S.clamp(a == null ? 0.6 : a, 0, 1);
  }

  /* 켜 둔 효과 목록 — 예전 저장(kind 하나)도 그대로 읽는다 */
  const FX_ORDER = ['snow', 'petal', 'rain', 'star', 'sparkle', 'bokeh'];
  function fxKinds() {
    const fx = S.state.fx || {};
    let list = fx.kinds;
    if (!Array.isArray(list)) list = (fx.kind && fx.kind !== 'none') ? [fx.kind] : [];
    return FX_ORDER.filter((k) => list.indexOf(k) >= 0);
  }
  function fxSpeed() {
    const v = S.state.fx && S.state.fx.speed;
    return S.clamp(v == null ? 1 : v, 0.3, 3);
  }
  function fxSize() {
    const v = S.state.fx && S.state.fx.size;
    return S.clamp(v == null ? 1 : v, 0.4, 2.5);
  }

  /* 눈발 — 겨울 감성 플레이리스트 영상처럼 (2026-12-10, 사용자 레퍼런스 youtu.be/k-uq_0nfM5U)
     · 대부분은 작고 촘촘한 미세 눈송이 · 사이사이 중간 크기 · 앞쪽에 가끔 큰 보케 눈송이
     · 가장자리가 은은하게 퍼지는 부드러운 원형 — 딱딱한 동그라미도 빗줄기도 아니다
     · 차분하고 느긋하게 내려오고 좌우로는 미세하게만 흔들린다 (눈비처럼 빠르지 않다)
     · 위치·크기는 시드로 한 번만 정해 두어 30fps 저장에서 프레임마다 흔들리지 않는다
     · 작은 눈송이도 저장 영상에 그대로 남도록, 그림(스프라이트) 대신 겹친 원으로 그린다
       (아주 작은 그림을 캔버스에 얹으면 기기에 따라 저장 영상에서 사라지는 일이 있었다) */
  const snowCache = { key: '', list: [] };

  /* share 비중 · r 반지름(1080 기준) · a 투명도 · v 낙하 px/s · sway 좌우 흔들림 · drift 바람 · freq 흔들림 속도 */
  const SNOW_LAYERS = [
    { share: 0.60, r0: 1.3, r1: 3.2, a0: 0.35, a1: 0.65, v0: 22, v1: 50, sway: 3.5, drift: 6, freq: 0.18 },
    { share: 0.28, r0: 3.4, r1: 5.8, a0: 0.45, a1: 0.70, v0: 45, v1: 85, sway: 6.0, drift: 9, freq: 0.22 },
    { share: 0.12, r0: 6.5, r1: 10.5, a0: 0.30, a1: 0.50, v0: 75, v1: 130, sway: 8.0, drift: 12, freq: 0.18 }
  ];

  function snowParticles() {
    const amt = fxAmount();
    const key = `${W}x${H}x${amt.toFixed(2)}`;
    if (snowCache.key === key) return snowCache.list;
    const n = Math.round(90 + 700 * amt);
    let seed = 20261210;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const S0 = Math.min(W, H) / 1080;
    const list = [];
    for (let li = 0; li < SNOW_LAYERS.length; li++) {
      const Ly = SNOW_LAYERS[li];
      const cnt = Math.max(1, Math.round(n * Ly.share));
      for (let i = 0; i < cnt; i++) {
        const t0 = rnd();                      // 겹 안에서도 작고 느린 쪽(0) ~ 큰 쪽(1)
        list.push({
          x0: rnd() * (W + 80) - 40,
          y0: rnd() * (H + 80) - 40,
          r: (Ly.r0 + (Ly.r1 - Ly.r0) * t0) * S0 * (0.9 + rnd() * 0.2),
          speed: (Ly.v0 + (Ly.v1 - Ly.v0) * t0) * S0 * (0.9 + rnd() * 0.2),
          sway: Ly.sway * S0 * (0.7 + rnd() * 0.6),
          swayFreq: Ly.freq * (0.8 + rnd() * 0.5),
          phase: rnd() * Math.PI * 2,
          drift: (rnd() < 0.5 ? -1 : 1) * Ly.drift * S0 * (0.5 + rnd()),
          alpha: Ly.a0 + (Ly.a1 - Ly.a0) * rnd(),
          bokeh: li === SNOW_LAYERS.length - 1
        });
      }
    }
    snowCache.key = key;
    snowCache.list = list;
    return list;
  }

  function snowDisc(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSnow(t) {
    const list = snowParticles();
    const spanX = W + 80, spanY = H + 80;
    const spd = fxSpeed(), sz = fxSize();
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,1)';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const y = (((p.y0 + t * p.speed * spd) % spanY) + spanY) % spanY - 40;
      const x = (((p.x0 + Math.sin(t * p.swayFreq * spd + p.phase) * p.sway + t * p.drift * spd) % spanX) + spanX) % spanX - 40;
      const r = Math.max(0.7, p.r * sz);
      const a = S.clamp(p.alpha, 0, 1);
      if (p.bokeh) {
        /* 앞쪽 큰 눈 — 테두리 없이 뭉개진 보케 */
        ctx.globalAlpha = a * 0.16; snowDisc(x, y, r);
        ctx.globalAlpha = a * 0.26; snowDisc(x, y, r * 0.72);
        ctx.globalAlpha = a * 0.40; snowDisc(x, y, r * 0.44);
      } else {
        ctx.globalAlpha = a * 0.40; snowDisc(x, y, r);
        ctx.globalAlpha = a * 0.72; snowDisc(x, y, r * 0.6);
        if (r > 2.4) { ctx.globalAlpha = a * 0.95; snowDisc(x, y, r * 0.3); }
      }
    }
    ctx.restore();
  }

  function drawSparkle(t) {
    const amt = fxAmount();
    const spd = fxSpeed(), sz = fxSize();
    const N = Math.round(10 + 44 * amt);
    for (let i = 0; i < N; i++) {
      const x = hash(i + 21) * W;
      const y = hash(i + 33) * H;
      const tw = 0.5 + 0.5 * Math.sin(t * (1.6 + hash(i) * 1.6) * spd + hash(i + 2) * 6.28);
      const r = (5 + hash(i + 4) * 14) * (0.55 + 0.45 * tw) * (0.7 + amt * 0.6) * (Math.min(W, H) / 1080) * sz;
      const a = (0.2 + 0.7 * tw) * (0.45 + amt * 0.55);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,248,214,${a})`);
      g.addColorStop(0.4, `rgba(255,236,170,${a * 0.5})`);
      g.addColorStop(1, 'rgba(255,236,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.8})`;
      ctx.lineWidth = Math.max(1, r * 0.07);
      ctx.beginPath();
      ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
      ctx.stroke();
    }
  }

  function drawBokeh(t) {
    const amt = fxAmount();
    const spd = fxSpeed(), sz = fxSize();
    const N = Math.round(6 + 22 * amt);
    for (let i = 0; i < N; i++) {
      const r = (38 + hash(i + 3) * 110) * (Math.min(W, H) / 1080) * sz;
      const x = (((hash(i) * W + Math.sin(t * 0.25 * spd + i * 2) * 40) % W) + W) % W;
      const y = H + 120 - ((hash(i + 1) * (H + 260) + t * (14 + hash(i + 5) * 22) * spd) % (H + 260));
      const a = (0.06 + hash(i + 8) * 0.11) * (0.5 + amt * 0.8);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,214,140,${a})`);
      g.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFx(t) {
    const kinds = fxKinds();
    if (!kinds.length) return;
    for (let i = 0; i < kinds.length; i++) {
      const k = kinds[i];
      if (k === 'snow') drawSnow(t);
      else if (k === 'petal') drawPetal(t);
      else if (k === 'rain') drawRain(t);
      else if (k === 'star') drawStar(t);
      else if (k === 'sparkle') drawSparkle(t);
      else if (k === 'bokeh') drawBokeh(t);
    }
  }

  /* 꽃잎 — 분홍 꽃잎이 날리며 천천히 떨어진다 */
  let petalSprite = null;
  function getPetalSprite() {
    if (petalSprite) return petalSprite;
    const s = 64;
    const c = document.createElement('canvas');
    c.width = s; c.height = s;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(s / 2, 6, s / 2, s - 6);
    grd.addColorStop(0, 'rgba(255, 209, 224, 0.98)');
    grd.addColorStop(1, 'rgba(247, 160, 186, 0.92)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(s / 2, 6);
    g.bezierCurveTo(s - 8, 18, s - 16, s - 12, s / 2, s - 6);
    g.bezierCurveTo(16, s - 12, 8, 18, s / 2, 6);
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(s / 2, 10);
    g.lineTo(s / 2, s - 10);
    g.stroke();
    petalSprite = c;
    return c;
  }

  function drawPetal(t) {
    const amt = fxAmount();
    const spd = fxSpeed(), sz = fxSize();
    const S0 = Math.min(W, H) / 1080;
    const sp = getPetalSprite();
    const n = Math.round(12 + 40 * amt);
    const spanY = H + 140, spanX = W + 100;
    ctx.save();
    for (let i = 0; i < n; i++) {
      const r1 = hash(i + 41), r2 = hash(i + 52), r3 = hash(i + 63), r4 = hash(i + 74);
      const size = (24 + r1 * 24) * S0 * (0.7 + amt * 0.5) * sz;
      const speed = (34 + r3 * 58) * S0 * spd;
      const y = ((r2 * spanY + t * speed) % spanY) - 70;
      const x = (((r1 * spanX + Math.sin(t * (0.6 + r4 * 0.9) * spd + i * 1.7) * 26 * S0) % spanX) + spanX) % spanX - 50;
      const rot = t * (0.7 + r3 * 1.3) * spd + i * 1.3;
      ctx.save();
      ctx.globalAlpha = 0.55 + r4 * 0.4;
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.drawImage(sp, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
    ctx.restore();
  }

  /* 비 — 가늘고 긴 빗줄기가 비스듬히 내린다 */
  function drawRain(t) {
    const amt = fxAmount();
    const spd = fxSpeed(), sz = fxSize();
    const S0 = Math.min(W, H) / 1080;
    const n = Math.round(30 + 100 * amt);
    const spanY = H + 200, spanX = W + 140;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const r1 = hash(i + 101), r2 = hash(i + 111), r3 = hash(i + 121), r4 = hash(i + 131);
      const len = (30 + r1 * 52) * S0 * sz;
      const speed = (760 + r2 * 680) * S0 * spd;
      const y = ((r3 * spanY + t * speed) % spanY) - 100;
      const x = (((r4 * spanX + t * 120 * S0 * spd * 0.18) % spanX) + spanX) % spanX - 70;
      ctx.globalAlpha = 0.26 + r2 * 0.44;
      ctx.strokeStyle = 'rgba(196, 226, 255, 0.9)';
      ctx.lineWidth = Math.max(0.9, (1.1 + r1 * 1.6) * sz);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.22, y + len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* 별빛 — 노란 금빛 별이 영롱하게 반짝인다 (2026-12-10: 흰색 → 노란색) */
  let starGlowSprite = null;
  function getStarGlow() {
    if (starGlowSprite) return starGlowSprite;
    const s = 128, h = s / 2;
    const c = document.createElement('canvas');
    c.width = s; c.height = s;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(h, h, 0, h, h, h);
    grd.addColorStop(0, 'rgba(255,253,226,1)');
    grd.addColorStop(0.14, 'rgba(255,240,150,0.92)');
    grd.addColorStop(0.34, 'rgba(255,214,64,0.46)');
    grd.addColorStop(0.62, 'rgba(255,196,32,0.16)');
    grd.addColorStop(1, 'rgba(255,190,20,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(h, h, h, 0, Math.PI * 2);
    g.fill();
    starGlowSprite = c;
    return c;
  }

  function drawStar(t) {
    const amt = fxAmount();
    const spd = fxSpeed(), sz = fxSize();
    const S0 = Math.min(W, H) / 1080;
    const n = Math.round(16 + 62 * amt);
    const glow = getStarGlow();
    ctx.save();
    for (let i = 0; i < n; i++) {
      const r1 = hash(i + 201), r2 = hash(i + 211), r3 = hash(i + 221), r4 = hash(i + 231), r5 = hash(i + 241);
      const x = r1 * W;
      const y = r2 * H;
      const tw = 0.5 + 0.5 * Math.sin(t * (1.1 + r3 * 2.1) * spd + r4 * 6.28);
      /* 크기를 제각각 — 큰 별 몇 개가 눈에 띄고 잔별이 곁을 채운다 */
      const r = (4 + r5 * r5 * 16) * S0 * sz * (0.55 + 0.5 * tw);
      const gr = r * 3.6;
      ctx.globalAlpha = S.clamp((0.12 + 0.60 * tw) * (0.45 + amt * 0.55), 0, 1);
      ctx.drawImage(glow, x - gr, y - gr, gr * 2, gr * 2);
      ctx.globalAlpha = S.clamp((0.50 + 0.50 * tw) * (0.50 + amt * 0.50), 0, 1);
      ctx.fillStyle = r > 10 * S0 * sz ? '#FFF7CE' : '#FFE066';
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.quadraticCurveTo(x + r * 0.16, y - r * 0.16, x + r, y);
      ctx.quadraticCurveTo(x + r * 0.16, y + r * 0.16, x, y + r);
      ctx.quadraticCurveTo(x - r * 0.16, y + r * 0.16, x - r, y);
      ctx.quadraticCurveTo(x - r * 0.16, y - r * 0.16, x, y - r);
      ctx.fill();
      /* 큰 별에는 가느다란 노란 빛살을 길게 */
      if (r > 9 * S0 * sz) {
        const ray = r * 2.3 * (0.7 + 0.5 * tw);
        ctx.globalAlpha = S.clamp(0.30 * (0.35 + tw), 0, 1);
        ctx.strokeStyle = 'rgba(255,226,110,1)';
        ctx.lineWidth = Math.max(1, r * 0.09);
        ctx.beginPath();
        ctx.moveTo(x - ray, y); ctx.lineTo(x + ray, y);
        ctx.moveTo(x, y - ray); ctx.lineTo(x, y + ray);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* ---------- 이퀄라이저 ---------- */
  const bands = new Float32Array(64);

  function levels(t) {
    const lv = S.engine ? S.engine.levels() : null;
    if (lv && lv.freq && lv.freq.length) {
      const n = lv.freq.length;
      const sr = (S.engine && S.engine.ctx && S.engine.ctx.sampleRate) || 48000;
      const fmin = 45;
      const fmax = Math.min(12000, sr / 2 - 500);
      let peak = 0;
      for (let i = 0; i < 64; i++) {
        /* 낮은음→높은음을 사람 귀에 고르게 (로그) 펼친다 */
        const f = fmin * Math.pow(fmax / fmin, i / 63);
        const bin = Math.min(n - 1, Math.max(1, Math.round((f / sr) * n)));
        let acc = 0, cnt = 0;
        for (let k = -1; k <= 1; k++) {
          const j = bin + k;
          if (j >= 0 && j < n) { acc += lv.freq[j]; cnt++; }
        }
        const v = cnt ? (acc / cnt) / 255 : 0;
        bands[i] = v;
        if (v > peak) peak = v;
      }
      /* 프레임마다 가장 큰 소리에 맞춰 펼쳐 준다 (조용한 곡도 막대가 살아 있게) */
      const gain = peak > 0.02 ? Math.min(2.8, 0.94 / peak) : 1.5;
      for (let i = 0; i < 64; i++) bands[i] = S.clamp(Math.pow(bands[i] * gain, 0.9), 0, 1);
      return bands;
    }
    for (let i = 0; i < 64; i++) {
      const p = i / 63;
      const v = 0.34 + 0.3 * Math.sin(t * 1.9 + p * 5.2) * Math.sin(t * 0.7 + p * 2.1)
        + 0.12 * Math.sin(p * 13 + t * 3.1);
      bands[i] = S.clamp(v, 0.05, 0.95);
    }
    return bands;
  }

  function eqRect() {
    const st = S.state;
    const el = st.els && st.els.eq ? st.els.eq : { x: 0.5, y: 0.62, scale: 1 };
    const wide = st.aspect === '9:16' ? 0.80 : st.aspect === '4:5' ? 0.74 : st.aspect === '1:1' ? 0.66 : 0.50;
    const w = W * wide * (el.scale || 1);
    const h = w * (st.aspect === '16:9' ? 0.15 : 0.14);
    return { cx: el.x * W, cy: el.y * H, w, h };
  }

  const ACCENT = '#FF7FA8';   // 재생된 구간 (참고 이미지의 분홍)

  /* 심장박동수(ECG) 파형 모양 — 평평한 선 위로 P·QRS·T 파가 뾰족하게 솟는다.
     2026-12-09 추가 (사용자: "이퀄라이저에 ... 심장박동수 표시되는것처럼 해줘").
     [가로 위치 0~1, 높이 -1~1] — 릴스는 이 모양을 reels-app.js 에서 색·크기를 입혀 그린다. */
  const ECG_SHAPE = [
    [0.000, 0], [0.070, 0], [0.100, 0.10], [0.130, 0.17], [0.160, 0.10], [0.190, 0],
    [0.280, 0], [0.312, -0.16], [0.332, 1.00], [0.352, -0.42], [0.374, 0.02], [0.400, 0],
    [0.540, 0], [0.590, 0.20], [0.640, 0.30], [0.692, 0.18], [0.740, 0], [1.000, 0]
  ];
  R.ECG_SHAPE = ECG_SHAPE;

  function bar(x, cy, bw, hh, color) {
    ctx.fillStyle = color;
    rr(x, cy - hh, bw, hh * 2, bw / 2);
    ctx.fill();
  }

  function drawEq(t) {
    const st = S.state;
    let style = (st.eq && st.eq.style) || 'progress';
    if (style === 'bar' || style === 'ring') style = 'progress';
    const b = levels(t);
    const { cx, cy, w, h } = eqRect();
    const total = S.tl.total || 0;
    const prog = total > 0 ? S.clamp(t / total, 0, 1) : 0;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.32)';
    ctx.shadowBlur = Math.max(2, h * 0.10);

    if (style === 'block') {
      /* ④ 블록 스펙트럼 — 작은 네모를 쌓아 올린다 */
      const N = 16;
      const rows = 8;
      const slot = w / N;
      const bw = Math.max(3, slot * 0.66);
      const rowH = (h * 1.8) / rows;
      const bh = Math.max(2, rowH * 0.64);
      for (let i = 0; i < N; i++) {
        const from = Math.round((i / N) * 63);
        const to = Math.max(from + 1, Math.round(((i + 1) / N) * 63));
        let acc = 0, cnt = 0;
        for (let k = from; k <= to && k < 64; k++) { acc += b[k]; cnt++; }
        const v = cnt ? acc / cnt : 0;
        const lit = Math.max(1, Math.round(v * rows));
        const x = cx - w / 2 + slot * i + (slot - bw) / 2;
        for (let r = 0; r < lit; r++) {
          const yy = cy + h * 0.80 - r * rowH;
          const k = r / Math.max(1, rows - 1);
          ctx.fillStyle = `rgba(${Math.round(244 - 40 * k)},${Math.round(150 - 20 * k)},${Math.round(210 + 30 * k)},0.96)`;
          rr(x, yy - bh, bw, bh, Math.min(3, bh / 2));
          ctx.fill();
        }
      }
    } else if (style === 'baseline') {
      /* ③ 바닥 막대 — 바닥선 위로 얇게 솓는다 */
      const N = 88;
      const slot = w / N;
      const bw = Math.max(1.4, slot * 0.40);
      const baseY = cy + h * 0.55;
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const v = b[Math.round(p * 63)];
        const hh = h * (0.04 + v * 1.05);
        const x = cx - w / 2 + slot * i + (slot - bw) / 2;
        ctx.fillStyle = p <= prog ? `rgba(255,255,255,${0.65 + v * 0.35})` : `rgba(255,255,255,${0.3 + v * 0.35})`;
        rr(x, baseY - hh, bw, hh, bw / 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = Math.max(1, h * 0.03);
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, baseY + h * 0.03);
      ctx.lineTo(cx + w / 2, baseY + h * 0.03);
      ctx.stroke();
    } else if (style === 'player') {
      /* ⑤ 플레이어 — 얇은 막대 + 재생바·동그라미 */
      const N = 64;
      const slot = w / N;
      const bw = Math.max(1.4, slot * 0.34);
      const midY = cy - h * 0.05;
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const v = b[Math.round(p * 63)];
        const shape = 0.35 + 0.65 * Math.sin(p * Math.PI);
        const hh = (h * 0.78) * (0.06 + v * 0.94) * shape;
        const x = cx - w / 2 + slot * i + (slot - bw) / 2;
        ctx.fillStyle = `rgba(255,255,255,${0.5 + v * 0.45})`;
        rr(x, midY - hh, bw, hh * 2, bw / 2);
        ctx.fill();
      }
      const lineY = cy + h * 0.92;
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = Math.max(1.5, h * 0.035);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, lineY);
      ctx.lineTo(cx + w / 2, lineY);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.moveTo(cx - w / 2, lineY);
      ctx.lineTo(cx - w / 2 + w * prog, lineY);
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx - w / 2 + w * prog, lineY, Math.max(3, h * 0.075), 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'wave') {
      /* ② 얇은 파형 — 가는 선으로 그린 파도 */
      const N = 110;
      const step = w / (N - 1);
      const x0 = cx - w / 2;
      const amp = h * 0.62;
      const shape = (p) => Math.sin(p * Math.PI);
      const yTop = [], yBot = [];
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const v = b[Math.round(Math.abs(p - 0.5) * 2 * 63)];
        const a = amp * (0.10 + v * 0.9) * (0.35 + 0.65 * Math.pow(shape(p), 1.4));
        yTop.push(cy - a);
        yBot.push(cy + a);
      }
      ctx.beginPath();
      ctx.moveTo(x0, yTop[0]);
      for (let i = 1; i < N; i++) ctx.lineTo(x0 + step * i, yTop[i]);
      for (let i = N - 1; i >= 0; i--) ctx.lineTo(x0 + step * i, yBot[i]);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = Math.max(2, Math.min(W, H) * 0.0026);
      ctx.lineJoin = 'round';
      ctx.stroke();
    } else if (style === 'heartbeat') {
      /* ⑥ 심장박동수 — 평평한 기준선 위로 심전도가 뾰족하게 뛴다 */
      const beats = 3;
      const bw = w / beats;
      let low = 0;
      for (let i = 0; i < 12; i++) low += b[i];
      low = S.clamp(low / 12, 0, 1.2);
      const spike = h * 1.25 * (0.62 + 0.55 * Math.min(1.15, low));
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = Math.max(2, Math.min(W, H) * 0.0034);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let n = 0; n < beats; n++) {
        const amp = spike * (0.80 + 0.20 * Math.sin(t * 2.1 + n * 1.7));
        for (let k = 0; k < ECG_SHAPE.length; k++) {
          const p = ECG_SHAPE[k];
          const x = cx - w / 2 + bw * (n + p[0]);
          const y = cy - p[1] * amp;
          if (n === 0 && k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    } else if (style === 'dotpulse') {
      /* ⑦ 점선 펄스 — 작은 점이 줄을 서 있다가 가운데가 캡슐로 솟아오른다 */
      const N = 30;
      const slot = w / N;
      const dot = Math.max(2.4, slot * 0.26);
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const env = 0.22 + 0.78 * Math.pow(Math.sin(p * Math.PI), 1.7);
        const v = b[Math.round(Math.abs(p - 0.5) * 2 * 63)] * env;
        const hh = Math.max(dot * 0.5, h * (0.02 + Math.pow(S.clamp(v, 0, 1.3), 1.12)));
        const grow = S.clamp((hh - dot) / (h * 0.85), 0, 1);
        const bw = dot * (1 + grow * 0.95);
        const x = cx - w / 2 + slot * i + (slot - bw) / 2;
        ctx.fillStyle = `rgba(255,255,255,${(0.52 + grow * 0.48).toFixed(3)})`;
        rr(x, cy - hh, bw, hh * 2, bw / 2);
        ctx.fill();
      }
    } else if (style === 'fadebars') {
      /* ⑧ 그라데이션 페이드 — 왼쪽 100% → 오른쪽 15% 로 옅어지는 캡슐 막대 */
      const N = 48;
      const slot = w / N;
      const bw = Math.max(2, slot * 0.46);
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const v = b[Math.round(p * 63)];
        const hh = h * (0.10 + Math.pow(S.clamp(v, 0, 1.3), 1.05) * 0.92);
        const x = cx - w / 2 + slot * i + (slot - bw) / 2;
        ctx.fillStyle = `rgba(255,255,255,${(1 - 0.85 * p).toFixed(3)})`;
        rr(x, cy - hh, bw, hh * 2, bw / 2);
        ctx.fill();
      }
    } else if (style === 'smoothwave') {
      /* ⑨ 연속 곡선 — 끊어지지 않는 하나의 부드러운 선 */
      const N = 40;
      const x0 = cx - w / 2;
      const step = w / (N - 1);
      const ys = [];
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const env = 0.34 + 0.66 * Math.pow(Math.sin(p * Math.PI), 0.75);
        const v = S.clamp(b[Math.round(p * 63)], 0, 1.3);
        const flow = Math.sin(p * Math.PI * 2.6 - t * 1.4 + 0.6);
        ys.push(cy + flow * env * h * 0.85 * (0.35 + 0.65 * v));
      }
      const curve = () => {
        ctx.beginPath();
        ctx.moveTo(x0, ys[0]);
        for (let i = 1; i < N - 1; i++) {
          ctx.quadraticCurveTo(x0 + step * i, ys[i], x0 + step * (i + 0.5), (ys[i] + ys[i + 1]) / 2);
        }
        ctx.lineTo(x0 + w, ys[N - 1]);
      };
      const lw = Math.max(2, Math.min(W, H) * 0.0032);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = lw * 3.2;
      curve();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.97)';
      ctx.lineWidth = lw;
      curve();
      ctx.stroke();
    } else if (style === 'dotmatrix') {
      /* ⑩ 도트 매트릭스 — 점이 격자로 쌓여 가운데에서 위아래로 자란다 */
      const cols = 20, rows = 6;
      const slot = w / cols;
      const r = Math.max(1.3, slot * 0.16);
      const rowH = (h * 1.75) / rows;
      for (let i = 0; i < cols; i++) {
        const from = Math.round((i / cols) * 63);
        const to = Math.max(from + 1, Math.round(((i + 1) / cols) * 63));
        let acc = 0, cnt = 0;
        for (let k = from; k <= to && k < 64; k++) { acc += b[k]; cnt++; }
        const v = cnt ? acc / cnt : 0;
        const lit = Math.max(1, Math.round(S.clamp(v, 0, 1.35) * rows));
        const x = cx - w / 2 + slot * i + slot / 2;
        for (let n = 0; n < rows; n++) {
          const row = n === 0 ? 0 : (n % 2 ? Math.ceil(n / 2) : -Math.ceil(n / 2));
          if (Math.abs(row) >= lit) continue;
          ctx.fillStyle = `rgba(255,255,255,${(1 - Math.min(1, Math.abs(row) / rows) * 0.5).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, cy + row * rowH, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (style === 'hills') {
      /* ⑪ 산봉우리 파동 — 2~3겹의 반투명 언덕이 겹쳐져 오르내린다 */
      const N = 56;
      const x0 = cx - w / 2;
      const step = w / N;
      const baseY = cy + h * 0.52;
      const layers = [
        { a: 0.20, k: 1.00, ph: 0.0, spd: 0.55, lift: 0.10 },
        { a: 0.42, k: 0.76, ph: 1.9, spd: 0.80, lift: 0.02 },
        { a: 0.84, k: 0.54, ph: 3.4, spd: 1.05, lift: -0.06 }
      ];
      for (const L of layers) {
        const ys = new Array(N + 1);
        for (let i = 0; i <= N; i++) {
          const p = i / N;
          const v = S.clamp(b[Math.round(p * 63)], 0, 1.3);
          const wave = 0.52
            + 0.40 * Math.sin(p * Math.PI * 2.2 + L.ph + t * L.spd)
            + 0.18 * Math.sin(p * Math.PI * 5.1 + L.ph * 1.7);
          const hump = Math.pow(Math.sin(p * Math.PI), 0.5);
          ys[i] = baseY - h * (0.34 + v * 1.5) * L.k * wave * hump + h * L.lift;
        }
        ctx.beginPath();
        ctx.moveTo(x0, ys[0]);
        for (let i = 1; i < N; i++) {
          ctx.quadraticCurveTo(x0 + step * i, ys[i], x0 + step * (i + 0.5), (ys[i] + ys[i + 1]) / 2);
        }
        ctx.lineTo(x0 + w, ys[N]);
        ctx.lineTo(x0 + w, baseY + h * 0.02);
        ctx.lineTo(x0, baseY + h * 0.02);
        ctx.closePath();
        ctx.fillStyle = `rgba(255,255,255,${L.a})`;
        ctx.fill();
      }
    } else {
      /* ① 진행 파형 — 재생된 곳은 분홍, 남은 곳은 흰색 */
      const N = 72;
      const slot = w / N;
      const bw = Math.max(2, slot * 0.34);
      const c = (N - 1) / 2;
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const v = b[Math.round(Math.abs(i - c) / c * 63)];
        const shape = 0.30 + 0.70 * Math.sin(p * Math.PI);
        const hh = (h * 0.85) * (0.08 + v * 0.95) * shape + h * 0.04;
        const x = cx - w / 2 + slot * i + (slot - bw) / 2;
        bar(x, cy, bw, hh, p <= prog ? ACCENT : 'rgba(255,255,255,0.92)');
      }
    }
    ctx.restore();
  }

  /* ---------- 글자 ---------- */
  function elOf(id) {
    const st = S.state;
    if (st.els && st.els[id]) return st.els[id];
    if (id === 'eq') return st.els.eq;
    return null;
  }

  function titleSize() { return Math.min(W, H) * 0.088 * K(); }
  function subSize() { return Math.min(W, H) * 0.040 * K(); }
  function extraSize() { return Math.min(W, H) * 0.044 * K(); }
  /* 가사(자막) 기본 크기 — state.lyricPt(pt)가 있으면 그 크기로, 없으면 예전 그대로.
     릴스(reels.html)는 15pt를 쓰고, 뮤직공방(senior.html)은 예전 크기를 그대로 쓴다.
     (pt → 캔버스: 폰 화면 390px 폭 = 캔버스 짧은 변. 15pt = 20 CSS px ≈ 55px) */
  function lyricSize() {
    const pt = S.state && S.state.lyricPt;
    if (pt > 0) return (pt * (96 / 72)) * (Math.min(W, H) / 390);
    return Math.min(W, H) * 0.046 * K();
  }

  function drawTextBox(el, basePx, opts) {
    if (!el) return null;
    const text = String(el.text == null ? '' : el.text).trim();
    if (!text) return null;
    const f = fontOf(el);
    const px = Math.max(10, basePx * f.sizeScale * (el.scale || 1));
    const maxW = W * (opts.maxW || 0.88);
    /* 재기 전에 이 글자의 글꼴·자간을 먼저 잡는다 (글자마다 글꼴이 다를 수 있다) */
    setFont(px, el);
    const lines = wrapText(text, px, maxW);
    if (!lines.length) return null;
    const lh = px * tightLine(f, lines.length);
    const cx = (el.x == null ? 0.5 : el.x) * W;
    const cy = (el.y == null ? 0.5 : el.y) * H;
    const top = cy - ((lines.length - 1) * lh) / 2;
    /* 정렬 — 템플릿의 좌측 정렬("WORK / DAY / GROOVE")을 위해 el.align 을 따른다.
       정하지 않았으면 늘 그랬듯 가운데. */
    const align = (el.align === 'left' || el.align === 'right') ? el.align : 'center';
    const color = el.color || '#FFFFFF';
    const alpha = opts.alpha == null ? 1 : opts.alpha;

    /* 글자 폭은 상자·캐시 자리에 쓴다 (예전에는 그리는 김에 쟀다 — 값은 같다) */
    let widest = 0;
    lines.forEach((ln) => { widest = Math.max(widest, ctx.measureText(ln).width); });

    const box = {
      x0: align === 'left' ? cx : align === 'right' ? cx - widest : cx - widest / 2,
      x1: 0, y0: top - px * 0.62, y1: top + (lines.length - 1) * lh + px * 0.62
    };
    box.x1 = box.x0 + widest;

    /* 모양이 그대로인 글자(투명도 100%)는 구워 둔 한 장을 붙인다 — 그림자까지 다시 그리지 않는다 */
    if (R.textCacheOn && alpha >= 0.999) {
      const baseKey = [cv.width, cv.height, W, H, 'box', text, px, lh, align, color,
        f.family, f.weight, el.italic ? 1 : 0, typeof el.tracking === 'number' ? el.tracking : 0,
        el.capsule ? 1 : 0].join('|');
      if (textPosStill(baseKey, cx + '|' + top)) {
        const key = baseKey + '|' + cx + '|' + top;
        let entry = textCacheGet(key);
        if (!entry) {
          /* 그림자·캡슐이 잘리지 않게 넉넉히 잡는다 */
          const padX = px * (el.capsule ? 1.0 : 0.55);
          const padY = px * 0.7;
          const area = {
            x0: box.x0 - padX,
            x1: box.x1 + padX,
            y0: box.y0 - padY,
            y1: box.y1 + padY
          };
          entry = bakeTextLayer(area, (g) => {
            g.textAlign = align;
            g.textBaseline = 'middle';
            g.font = `${el.italic ? 'italic ' : ''}${f.weight} ${px}px ${f.family}`;
            if (typeof el.tracking === 'number') {
              try { if ('letterSpacing' in g) g.letterSpacing = (px * el.tracking).toFixed(2) + 'px'; } catch (e) { /* ignore */ }
            }
            g.fillStyle = color;
            g.shadowColor = 'rgba(0,0,0,0.55)';
            g.shadowBlur = px * 0.26;
            g.shadowOffsetY = px * 0.02;
            lines.forEach((ln, i) => { g.fillText(ln, cx, top + i * lh); });
            if (el.capsule && lines.length === 1) {
              const rx = widest / 2 + px * 0.58;
              const ry = px * 0.62;
              const ccx = align === 'left' ? cx + widest / 2 : align === 'right' ? cx - widest / 2 : cx;
              g.shadowColor = 'rgba(0,0,0,0.35)';
              g.shadowBlur = px * 0.18;
              g.beginPath();
              g.ellipse(ccx, cy, rx, ry, 0, 0, Math.PI * 2);
              g.lineWidth = Math.max(1.2, px * 0.055);
              g.strokeStyle = color;
              g.stroke();
            }
          });
          if (entry) textCacheSet(key, entry);
        }
        if (entry && blitTextLayer(entry)) {
          try { if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
          return {
            x0: box.x0 - px * 0.12,
            x1: box.x0 + widest + px * 0.12,
            y0: box.y0,
            y1: box.y1
          };
        }
      }
    }

    ctx.save();
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    setFont(px, el);
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = px * 0.26;
    ctx.shadowOffsetY = px * 0.02;
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    lines.forEach((ln, i) => {
      ctx.fillText(ln, cx, top + i * lh);
    });
    /* 캡슐 라벨 — "Blue rain" 처럼 타원 테두리 안에 든 작은 이름 */
    if (el.capsule && lines.length === 1) {
      const rx = widest / 2 + px * 0.58;
      const ry = px * 0.62;
      const ccx = align === 'left' ? cx + widest / 2 : align === 'right' ? cx - widest / 2 : cx;
      ctx.globalAlpha = opts.alpha == null ? 1 : opts.alpha;
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = px * 0.18;
      ctx.beginPath();
      ctx.ellipse(ccx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.2, px * 0.055);
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    ctx.restore();
    /* 자간은 이 글자 안에서만 — 다음 그림(이퀄 등)에 남지 않게 되돌린다 */
    try { if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }

    const x0 = align === 'left' ? cx : align === 'right' ? cx - widest : cx - widest / 2;
    return {
      x0: x0 - px * 0.12,
      x1: x0 + widest + px * 0.12,
      y0: top - px * 0.62,
      y1: top + (lines.length - 1) * lh + px * 0.62
    };
  }

  /* ---------- 가사 ---------- */
  function cueAt(t) {
    const cues = (S.state.cues || []);
    if (!cues.length) return null;
    let lo = 0, hi = cues.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (t < cues[mid].start) hi = mid - 1;
      else if (t >= cues[mid].end) lo = mid + 1;
      else { idx = mid; break; }
    }
    return idx >= 0 ? { cue: cues[idx], index: idx } : null;
  }

  function drawLyrics(t) {
    const st = S.state;
    const el = st.els && st.els.lyrics;
    const hit = cueAt(t);
    if (!hit || !el) return null;
    const cue = hit.cue;
    const anim = st.anim || 'fade';
    const f = fontOf(el);
    const px = Math.max(10, lyricSize() * f.sizeScale * (el.scale || 1));
    const maxW = W * 0.9;
    setFont(px, el);
    const lines = wrapText(cue.ko || cue.en || '', px, maxW);
    if (!lines.length) return null;
    /* 두 줄 가사 — 2026-12-09 사용자 요청("가사 2줄일때 줄간격줄여")로 한 덩어리처럼 촘촘히 */
    const lh = px * tightLine(f, lines.length);
    const cx = (el.x == null ? 0.5 : el.x) * W;
    const cy = (el.y == null ? 0.8 : el.y) * H;

    const span = Math.max(0.2, cue.end - cue.start);
    const prog = S.clamp((t - cue.start) / span, 0, 1);
    const inT = Math.min(1, Math.max(0, (t - cue.start) / 0.28));
    const outT = Math.min(1, Math.max(0, (cue.end - t) / 0.32));
    const fade = Math.min(inT, outT);

    let alpha = fade;
    let lift = 0;
    let bob = 0;
    if (anim === 'updown') {
      /* 상하 — 위아래로 살짝 떠다니며 올라온다 */
      bob = Math.sin((t - cue.start) * 2.1) * px * 0.20;
      lift = (1 - inT) * px * 0.5;
      alpha = Math.min(1, Math.max(0, fade * 1.15));
    } else if (anim === 'karaoke') {
      lift = 0;
      alpha = Math.min(1, inT * 1.2, outT * 1.2);
    } else {
      lift = (1 - inT) * px * 0.35;
    }

    const top = cy - ((lines.length - 1) * lh) / 2 + lift + bob;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFont(px, el);
    const color = el.color || '#FFFFFF';
    /* 둘째 줄 색 — 따로 고르지 않았으면(color2 없음) 첫째 줄과 같게 그린다 */
    const color2 = el.color2 || color;
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = px * 0.3;
    let widest = 0;
    lines.forEach((ln, i) => {
      ctx.fillStyle = i === 0 ? color : color2;
      ctx.fillText(ln, cx, top + i * lh);
      widest = Math.max(widest, ctx.measureText(ln).width);
    });

    /* 노래방 — 지나간 글자를 노란색으로 채운다 */
    if (anim === 'karaoke') {
      const kColor = (st.els.lyrics && st.els.lyrics.karaokeColor) || '#FFE066';
      const totalChars = lines.reduce((a, ln) => a + ln.length, 0);
      let need = Math.round(totalChars * prog);
      if (need > 0) {
        ctx.save();
        ctx.fillStyle = kColor;
        ctx.globalAlpha = 1;
        for (let i = 0; i < lines.length && need > 0; i++) {
          const ln = lines[i];
          const take = Math.min(ln.length, need);
          if (take > 0) {
            const lw = ctx.measureText(ln).width;
            const partW = ctx.measureText(ln.slice(0, take)).width;
            const y = top + i * lh;
            ctx.save();
            ctx.beginPath();
            ctx.rect(cx - lw / 2, y - px * 0.95, Math.max(0.5, partW), px * 1.9);
            ctx.clip();
            ctx.fillText(ln, cx, y);
            ctx.restore();
            need -= take;
          }
        }
        ctx.restore();
      }
    }

    if (cue.en && cue.en.trim() && cue.en !== cue.ko) {
      const ep = px * 0.56;
      ctx.font = `${f.weight} ${Math.max(8, ep)}px ${f.family}`;
      ctx.fillStyle = color2;
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillText(cue.en, cx, top + (lines.length - 1) * lh + lh * 0.62);
    }
    ctx.restore();
    try { if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }

    return { x0: cx - widest / 2 - px * 0.1, x1: cx + widest / 2 + px * 0.1, y0: top - px * 0.6, y1: top + lines.length * lh };
  }

  /* ---------- 선택 표시 ---------- */
  function drawSelection(rect, label) {
    if (!rect) return null;
    const pad = Math.max(6, Math.min(W, H) * 0.006);
    const frame = {
      x0: rect.x0 - pad, y0: rect.y0 - pad,
      x1: rect.x1 + pad, y1: rect.y1 + pad
    };
    ctx.save();
    ctx.setLineDash([Math.max(8, W * 0.008), Math.max(6, W * 0.006)]);
    ctx.lineWidth = Math.max(2, W * 0.0035);
    ctx.strokeStyle = 'rgba(251,194,70,0.95)';
    rr(frame.x0, frame.y0, frame.x1 - frame.x0, frame.y1 - frame.y0, pad * 1.6);
    ctx.stroke();
    ctx.restore();
    return frame;
  }

  /* ---------- 그리기 ---------- */
  R.draw = function (t) {
    if (!ctx) return;
    const st = S.state;
    t = Math.max(0, t || 0);
    lastT = t;
    ctx.save();
    try {
      ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
      ctx.clearRect(0, 0, W, H);
      /* 그리는 차례 = 쌓이는 차례.
         배경 → 효과(눈·반짝이) → 이퀄라이저 → 가사(자막) → 제목·소제목·추가 글자.
         즉 가사가 이퀄라이저보다 위에 오고, 효과는 그 아래에 깔려 글자를 가리지 않는다. */
      const bgDone = drawBackground(t);
      if (!bgDone) drawDim();
      drawFx(t);

      const rects = {};
      if (st.eq && st.eq.style !== 'off') {
        drawEq(t);
        const r = eqRect();
        rects.eq = { x0: r.cx - r.w / 2, x1: r.cx + r.w / 2, y0: r.cy - r.h, y1: r.cy + r.h };
      }

      const lr = (R.editingId === 'lyrics') ? null : drawLyrics(t);
      if (lr) rects.lyrics = lr;

      const tr = (R.editingId === 'title') ? null : drawTextBox(st.els.title, titleSize(), { maxW: 0.9 });
      if (tr) rects.title = tr;
      const sr = (R.editingId === 'sub') ? null : drawTextBox(st.els.sub, subSize(), { maxW: 0.84 });
      if (sr) rects.sub = sr;

      (st.extras || []).forEach((ex) => {
        if (R.editingId === 'x-' + ex.id) return;
        const r = drawTextBox(ex, extraSize(), { maxW: 0.86 });
        if (r) rects['x-' + ex.id] = r;
      });

      R.rects = rects;
      R.selFrame = null;
      if (R.showSel && R.selId && rects[R.selId] && !fullRes && !exportSize) R.selFrame = drawSelection(rects[R.selId]);
    } catch (e) {
      console.error('[pl-render] draw', e);
    } finally {
      ctx.restore();
    }
  };

  R.getLastT = () => lastT;
  R.eqRect = eqRect;
  R.titleSize = titleSize;
  R.subSize = subSize;
  R.extraSize = extraSize;
  R.lyricSize = lyricSize;
  R.wrapText = wrapText;
})(window);
