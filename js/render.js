/* ============================================================
   render.js — canvas renderer: background, equalizer, title,
   credits, bilingual lyrics (fade + scroll)
   ============================================================ */
(function (global) {
  'use strict';
  const S = global.SPS;
  const L = S.Lyrics;
  const R = (S.Renderer = {});

  let cv = null, ctx = null, W = 1920, H = 1080;

  /* ---- render scale: draw at logical W×H, back the canvas with less ----
     A 1920×1080 backing store redrawn 60×/s costs a phone a lot of GPU/heat
     even though the preview is only ~360 CSS px wide. The canvas is backed by
     W*scale px and all drawing keeps using logical coordinates. Export sets
     full resolution for the duration of the recording.                     */
  let displayScale = 1, fullRes = false;
  let plateSeq = 0;
  const plates = new Map();      // key -> { c, used }  (baked blur background)
  const shadows = new Map();     // key -> { c, pad, iw, ih } (soft photo shadow sprite)
  const grads = new Map();       // key -> CanvasGradient
  const pools = new Map();       // key -> Float32Array

  function curScale() { return fullRes ? 1 : displayScale; }

  function applySize() {
    const s = curScale();
    const pw = Math.max(160, Math.round(W * s));
    const ph = Math.max(90, Math.round(H * s));
    let changed = false;
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; changed = true; }
    ctx.setTransform(pw / W, 0, 0, ph / H, 0, 0);
    // resizing a canvas clears it — repaint so a window resize never leaves a blank preview
    if (changed && R.draw) R.draw((S.state && S.state.time) || 0);
  }

  R.init = function (canvas) {
    cv = canvas;
    ctx = cv.getContext('2d', { alpha: false });
    R.resize();
  };
  R.getCanvas = () => cv;
  R.size = () => ({ W, H });
  R.scale = () => curScale();

  /* 뮤직공방처럼 화면마다 다른 해상도로 그려야 할 때 (없으면 아래 기본값) */
  let RES = null;
  R.setResolution = function (map) {
    RES = map || null;
    if (cv) R.resize();
  };

  R.resize = function () {
    const st = S.state;
    /* 16:9 유튜브 가로 · 9:16 쇼츠 세로 · 1:1 정사각형 (시니어용 화면) */
    const custom = RES && RES[st.aspect];
    if (custom) { W = custom[0]; H = custom[1]; }
    else if (st.aspect === '9:16') { W = 1080; H = 1920; }
    else if (st.aspect === '1:1') { W = 1080; H = 1080; }
    else { W = 1920; H = 1080; }
    R.W = W; R.H = H;
    R.clearCaches();
    applySize();
  };

  /** shrink the preview backing store to what is actually shown */
  R.setDisplayScale = function (s) {
    s = S.clamp(s || 1, 0.3, 1);
    if (Math.abs(s - displayScale) < 0.06) return;
    displayScale = s;
    applySize();
  };

  /** full 1920×1080 for recording / thumbnails */
  R.setFullRes = function (on) {
    fullRes = !!on;
    applySize();
  };

  R.clearCaches = function () {
    plates.clear(); grads.clear(); shadows.clear();
  };

  /** drop baked bitmaps for a background image that is gone */
  R.forgetImage = function (id) {
    for (const k of Array.from(plates.keys())) if (k.split('|')[0] === String(id)) plates.delete(k);
    for (const k of Array.from(shadows.keys())) if (k.split('|')[0] === String(id)) shadows.delete(k);
  };

  function pool(key, n) {
    let a = pools.get(key + n);
    if (!a) { a = new Float32Array(n); pools.set(key + n, a); }
    return a;
  }

  function grad(key, make) {
    let g = grads.get(key);
    if (g) return g;
    if (grads.size > 80) grads.clear();   // slider drags must not pile up gradients
    g = make();
    grads.set(key, g);
    return g;
  }

  const K = () => (S.state.aspect === '9:16' ? 1.12 : S.state.aspect === '1:1' ? 1.04 : 1);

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

  function setFont(px, family, weight) {
    const f = S.FONTS[family] || S.FONTS.pretendard;
    ctx.font = `${weight || f.weight || 400} ${px}px ${f.stack}`;
  }

  /* ------------------------------------------------------------
     background
     ------------------------------------------------------------ */
  function fallbackGradient() {
    const g = grad('fb' + W + 'x' + H, () => {
      const gg = ctx.createLinearGradient(0, 0, W * 0.3, H);
      gg.addColorStop(0, '#2b1c18');
      gg.addColorStop(0.45, '#17141a');
      gg.addColorStop(1, '#080a0f');
      return gg;
    });
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const rg = grad('fb-r' + W + 'x' + H, () => {
      const r = ctx.createRadialGradient(W * 0.5, H * 0.72, 10, W * 0.5, H * 0.72, H * 0.85);
      r.addColorStop(0, 'rgba(255,150,90,.16)');
      r.addColorStop(1, 'rgba(255,150,90,0)');
      return r;
    });
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
  }

  /** tiny blurred copy used as the "blurred padding" backdrop (built once) */
  function ensureBlur(rec) {
    if (rec._blur) return rec._blur;
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180;
    const g = c.getContext('2d');
    const img = rec.img;
    const s = Math.max(c.width / img.width, c.height / img.height);
    g.filter = 'blur(9px)';
    g.drawImage(img, (c.width - img.width * s) / 2, (c.height - img.height * s) / 2, img.width * s, img.height * s);
    g.filter = 'none';
    rec._blur = c;
    return c;
  }

  /* Bake the blurred "blur padding" backdrop once per image and aspect.
     Without this the canvas runs `ctx.filter = 'blur(...)'` plus a 50px shadow
     blur on every frame — the single biggest GPU/battery cost in the app. */
  function plateFor(rec) {
    const key = rec.id + '|' + W + 'x' + H;
    let hit = plates.get(key);
    if (hit) { hit.used = ++plateSeq; return hit.c; }
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const img = rec.img;
    const bc = ensureBlur(rec);
    const s0 = Math.max(W / bc.width, H / bc.height) * 1.12;
    const bw = bc.width * s0, bh = bc.height * s0;
    g.save();
    g.filter = 'blur(2px) brightness(.62) saturate(1.05)';
    g.drawImage(bc, (W - bw) / 2, (H - bh) / 2, bw, bh);
    g.restore();
    // keep at most a few plates alive
    if (plates.size >= 3) {
      let oldKey = null, oldUsed = Infinity;
      plates.forEach((v, k) => { if (v.used < oldUsed) { oldUsed = v.used; oldKey = k; } });
      if (oldKey && oldKey !== key) plates.delete(oldKey);
    }
    hit = { c, used: ++plateSeq };
    plates.set(key, hit);
    return c;
  }

  /* Soft shadow under the framed photo, as a tiny sprite that is stretched to
     the photo's current size — so it follows zoom / pan instead of sitting
     frozen in the baked backdrop. */
  function shadowFor(rec) {
    const key = rec.id + '|' + W + 'x' + H;
    let s = shadows.get(key);
    if (s) return s;
    const img = rec.img;
    const fit = Math.min((W * 0.94) / img.width, (H * 0.94) / img.height);
    const iw = Math.max(8, img.width * fit), ih = Math.max(8, img.height * fit);
    const pad = Math.max(14, Math.min(iw, ih) * 0.07);
    const q = 0.3;
    const c = document.createElement('canvas');
    c.width = Math.max(6, Math.round((iw + pad * 2) * q));
    c.height = Math.max(6, Math.round((ih + pad * 2) * q));
    const g = c.getContext('2d');
    g.filter = 'blur(' + Math.max(2, pad * q * 0.9).toFixed(1) + 'px)';
    g.fillStyle = 'rgba(0,0,0,.6)';
    g.fillRect(pad * q, pad * q, iw * q, ih * q);
    s = { c, pad, iw, ih };
    if (shadows.size > 6) shadows.clear();
    shadows.set(key, s);
    return s;
  }

  /** background zoom / pan the user sets by pinch, drag, wheel or slider */
  function bgView() {
    const bg = S.state.bg;
    return {
      s: S.clamp(typeof bg.scale === 'number' ? bg.scale : 1, 0.4, 4),
      x: S.clamp(typeof bg.x === 'number' ? bg.x : 0, -1, 1),
      y: S.clamp(typeof bg.y === 'number' ? bg.y : 0, -1, 1)
    };
  }

  /* 사진 한 장마다 따로 저장하는 보기 설정 (뮤직공방의 채움/끼움 · 확대 · 이동).
     st.bg.photoView = { [이미지 id]: { fit, scale, x, y } } — 없으면 지금까지처럼
     st.bg 의 전역 값을 쓴다(기본 화면 index.html 은 이 값을 만들지 않는다). */
  function photoViewOf(rec) {
    const bg = S.state.bg;
    const pv = bg && bg.photoView;
    const v = pv && rec ? pv[rec.id] : null;
    return v && typeof v === 'object' ? v : null;
  }

  function viewOf(pv) {
    return {
      s: S.clamp(typeof pv.scale === 'number' ? pv.scale : 1, 0.4, 4),
      x: S.clamp(typeof pv.x === 'number' ? pv.x : 0, -1, 1),
      y: S.clamp(typeof pv.y === 'number' ? pv.y : 0, -1, 1)
    };
  }

  /** 사진이 틀 안에 남도록 위치를 잡아 준다 (끼움: 틀 안에서만, 채움: 빈 곳 없이) */
  function fitInside(p, size, box) {
    return size <= box ? S.clamp(p, 0, box - size) : S.clamp(p, box - size, 0);
  }

  /** prog: 0~1 (이 사진이 보이는 동안의 진행) · alpha: 페이드용 투명도 */
  function drawBgImage(rec, prog, alpha) {
    const st = S.state;
    const img = rec.img;
    if (!img || !img.complete || !img.naturalWidth) return false;
    const a = alpha == null ? 1 : S.clamp(alpha, 0, 1);
    if (a <= 0.003) return true;
    const pv = photoViewOf(rec);
    const contain = !!(pv && pv.fit === 'contain');
    const p = st.bg.kenBurns && !contain ? S.clamp(prog || 0, 0, 1) : 0.5;
    const zoom = st.bg.kenBurns && !contain ? 1 + 0.075 * p : 1;
    const drift = st.bg.kenBurns && !contain ? (p - 0.5) * 0.035 : 0;
    const v = pv ? viewOf(pv) : bgView();
    const ox = v.x * W, oy = v.y * H;

    ctx.save();
    ctx.globalAlpha = a;

    if (contain) {
      /* 끼움 — 사진 전체가 다 보이게 맞추고 남는 자리는 어둡게 깐 흐린 사진으로 채운다 */
      ctx.drawImage(plateFor(rec), 0, 0, W, H);
      ctx.fillStyle = 'rgba(0,0,0,.34)';
      ctx.fillRect(0, 0, W, H);
      const fit = Math.min(W / img.width, H / img.height) * v.s;
      const iw = img.width * fit, ih = img.height * fit;
      const px = fitInside((W - iw) / 2 + ox, iw, W);
      const py = fitInside((H - ih) / 2 + oy, ih, H);
      const sh = shadowFor(rec);
      const grow = iw / sh.iw;
      ctx.drawImage(sh.c, px - sh.pad * grow, py - sh.pad * grow,
        (sh.iw + sh.pad * 2) * grow, (sh.ih + sh.pad * 2) * grow);
      ctx.drawImage(img, px, py, iw, ih);
    } else if (st.bg.fit === 'blur') {
      ctx.drawImage(plateFor(rec), 0, 0, W, H);          // one blit, no filter
      const us = S.clamp(v.s, 0.4, 4);
      const fit = Math.min((W * 0.94) / img.width, (H * 0.94) / img.height) * zoom * us;
      const iw = img.width * fit, ih = img.height * fit;
      const px = (W - iw) / 2 + ox + drift * W * 0.2, py = (H - ih) / 2 + oy;
      const sh = shadowFor(rec);
      const grow = iw / sh.iw;
      ctx.drawImage(sh.c, px - sh.pad * grow, py - sh.pad * grow,
        (sh.iw + sh.pad * 2) * grow, (sh.ih + sh.pad * 2) * grow);
      ctx.drawImage(img, px, py, iw, ih);
    } else if (v.s < 0.995) {
      /* 손가락으로 줄인 사진 — '꽉 채우기'라도 축소를 허용한다.
         뒤는 흐린 사진으로 채우고 사진은 온전히 보이게 가운데 놓는다. */
      ctx.drawImage(plateFor(rec), 0, 0, W, H);
      const fit = Math.min(W / img.width, H / img.height) * zoom * v.s;
      const iw = img.width * fit, ih = img.height * fit;
      const px = (W - iw) / 2 + ox + drift * W * 0.2, py = (H - ih) / 2 + oy;
      ctx.drawImage(img, px, py, iw, ih);
    } else {
      const us = Math.max(1, v.s);                       // "꽉 채우기" never shows gaps
      const s = Math.max(W / img.width, H / img.height) * zoom * us;
      const iw = img.width * s, ih = img.height * s;
      /* The slow Ken Burns drift pans *inside* the photo's own overscan instead
         of sliding the photo across the frame. A photo that exactly fills the
         frame (a 16:9 photo in a 16:9 video) has no overscan, so it simply
         stays put; a larger one drifts as far as its edges allow. Panning by a
         fixed share of the frame used to push the photo off the frame and left
         a black band on the right/bottom for the first half of every video. */
      const slackX = Math.max(0, (iw - W) / 2), slackY = Math.max(0, (ih - H) / 2);
      const minX = Math.min(0, W - iw), minY = Math.min(0, H - ih);
      const px = S.clamp((W - iw) / 2 + ox + drift * 2 * slackX, minX, 0);
      const py = S.clamp((H - ih) / 2 + oy - drift * 1.2 * slackY, minY, 0);
      ctx.drawImage(img, px, py, iw, ih);
    }
    ctx.restore();
    return true;
  }

  /* ---------- 여러 장 사진 넘기기 (뮤직공방) ----------
     st.bg.photos = [이미지 id, …] 가 있으면 한 장에 photoDur(기본 4초)씩
     사진이 바뀌고, 끝에서 fade 초 동안 다음 사진이 겹쳐 올라온다.
     팬앤줌은 '사진마다' 그 사진이 보이는 시간을 기준으로 움직인다. */
  function photoList() {
    const bg = S.state.bg;
    if (!Array.isArray(bg.photos) || !bg.photos.length) return null;
    const list = bg.photos.map((id) => S.images.get(id)).filter((r) => r && r.img && r.img.naturalWidth);
    return list.length ? list : null;
  }

  function drawPhotoSlides(t, list) {
    const bg = S.state.bg;
    const dur = Math.max(1.5, Number(bg.photoDur) || 4);
    const n = list.length;
    const tt = Math.max(0, t);
    const round = Math.floor(tt / dur);
    const i = round % n;
    const local = tt - round * dur;
    const fade = (bg.fadeOn === false || n < 2)
      ? 0
      : Math.min(dur * 0.45, Number(bg.fade) > 0 ? Number(bg.fade) : 0.7);
    let ok = drawBgImage(list[i], local / dur, 1);
    if (fade > 0 && local > dur - fade) {
      const k = (local - (dur - fade)) / fade;
      drawBgImage(list[(i + 1) % n], 0, k);
    }
    return ok;
  }

  function drawBackground(t, act) {
    const st = S.state;
    const slides = photoList();
    let ok = false;
    if (slides) {
      ok = drawPhotoSlides(t, slides);
    } else {
      let imgId = (act && act.track.bgImageId) || st.bg.imageId;
      const rec = imgId ? S.images.get(imgId) : null;
      if (rec) ok = drawBgImage(rec, S.clamp(t / Math.max(1, S.tl.total), 0, 1), 1);
    }
    if (!ok) fallbackGradient();

    if (st.bg.dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${st.bg.dim})`;
      ctx.fillRect(0, 0, W, H);
    }
    // readable scrims (cached: they only depend on the canvas size)
    let g = grad('scrim-t' + W + 'x' + H, () => {
      const gg = ctx.createLinearGradient(0, 0, 0, H * 0.34);
      gg.addColorStop(0, 'rgba(0,0,0,.42)');
      gg.addColorStop(1, 'rgba(0,0,0,0)');
      return gg;
    });
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H * 0.34);

    g = grad('scrim-b' + W + 'x' + H, () => {
      const gg = ctx.createLinearGradient(0, H * 0.62, 0, H);
      gg.addColorStop(0, 'rgba(0,0,0,0)');
      gg.addColorStop(1, 'rgba(0,0,0,.55)');
      return gg;
    });
    ctx.fillStyle = g;
    ctx.fillRect(0, H * 0.62, W, H * 0.38);

    // vignette
    const vg = grad('vig' + W + 'x' + H, () => {
      const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,.34)');
      return v;
    });
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  /* ------------------------------------------------------------
     equalizer
     ------------------------------------------------------------ */
  function idleFreq(t, n) {
    const out = pool('idle', n);
    const beat = 0.8 + 0.2 * Math.sin(t * 2.05) * Math.sin(t * 0.77 + 1.1);
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      // broad musical spectrum: strong low-mid, gentle roll-off, small treble shimmer
      const shape = 0.34 + 0.62 * Math.exp(-Math.pow((f - 0.22) / 0.42, 2)) + 0.1 * Math.exp(-f * 6);
      const wob = 0.55
        + 0.26 * Math.sin(t * 3.1 + i * 0.41)
        + 0.12 * Math.sin(t * 5.3 + i * 0.17 + 1.7)
        + 0.07 * Math.sin(t * 1.3 + i * 0.83);
      const jitter = 0.9 + 0.1 * Math.sin(i * 12.9898 + t * 0.4);
      out[i] = S.clamp(shape * wob * jitter, 0.14, 1);
    }
    return out;
  }

  function getBars(n, t) {
    const lv = S.engine ? S.engine.levels() : null;
    const out = pool('bars', n);
    if (lv && lv.live && lv.freq) {
      const maxBin = Math.floor(lv.freq.length * 0.62);
      let max = 0;
      for (let i = 0; i < n; i++) {
        const idx = Math.min(maxBin, Math.floor(Math.pow(i / n, 1.55) * maxBin));
        out[i] = (lv.freq[idx] / 255) || 0;
        if (out[i] > max) max = out[i];
      }
      // gentle auto-gain so quiet mixes and soft high bands still show
      const gain = max > 0.04 ? Math.min(2.4, Math.max(1, 0.82 / max)) : 1;
      for (let i = 0; i < n; i++) out[i] = Math.pow(S.clamp(out[i] * gain, 0, 1.3), 0.88);
    } else {
      const f = idleFreq(t, n);
      for (let i = 0; i < n; i++) out[i] = f[i];
    }
    return out;
  }

  function eqColor() {
    return S.state.eq.color || '#ffffff';
  }

  function drawEqCenter(t) {
    const st = S.state, sens = st.eq.sensitivity;
    const N = 48;
    const bars = getBars(N, t);
    const square = st.aspect === '1:1';
    const areaW = W * (st.aspect === '9:16' ? 0.74 : square ? 0.52 : 0.42);
    const baseY = st.eq.y * H;
    const maxH = (st.aspect === '9:16' ? H * 0.085 : square ? H * 0.1 : H * 0.135);
    const slot = areaW / N;
    const bw = Math.max(2, slot * 0.52);
    const color = eqColor();

    // soft glow behind (cached per position/size)
    const rg = grad('eqg' + W + '|' + Math.round(baseY) + '|' + Math.round(areaW) + '|' + color + '|' + st.eq.opacity, () => {
      const r = ctx.createRadialGradient(W / 2, baseY, 4, W / 2, baseY, areaW * 0.62);
      r.addColorStop(0, hexA(color, 0.13 * st.eq.opacity));
      r.addColorStop(1, hexA(color, 0));
      return r;
    });
    ctx.fillStyle = rg;
    ctx.fillRect(W / 2 - areaW * 0.62, baseY - maxH * 1.9, areaW * 1.24, maxH * 3.8);

    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = st.eq.opacity;
    const cIdx = (N - 1) / 2;
    for (let i = 0; i < N; i++) {
      const c = cIdx;
      const win = 0.56 + 0.44 * Math.pow(Math.cos(((i - c) / c) * Math.PI * 0.5), 2);
      // mirror the spectrum around the centre: bass in the middle, air at the edges
      const k = Math.round((Math.abs(i - c) / c) * (N - 1));
      let v = Math.pow(S.clamp(bars[k] * sens, 0, 1.4), 1.12) * win;
      const h = Math.max(maxH * 0.055, v * maxH);
      const x = W / 2 - areaW / 2 + slot * i + (slot - bw) / 2;
      rr(x, baseY - h, bw, h * 2, bw / 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function waveData(t, n) {
    const lv = S.engine ? S.engine.levels() : null;
    const out = pool('wave', n);
    if (lv && lv.live && lv.wave) {
      const step = lv.wave.length / n;
      for (let i = 0; i < n; i++) out[i] = (lv.wave[Math.floor(i * step)] - 128) / 128;
    } else {
      for (let i = 0; i < n; i++) {
        const p = i / (n - 1);
        out[i] = 0.5 * Math.sin(p * Math.PI * 6 + t * 2.2) * Math.sin(t * 0.85 + p * 3.4)
          + 0.22 * Math.sin(p * Math.PI * 15 + t * 3.9)
          + 0.1 * Math.sin(p * Math.PI * 27 - t * 1.7);
      }
    }
    return out;
  }

  function drawEqWave(t) {
    const st = S.state;
    const N = 128;
    const pts = waveData(t, N);
    const areaW = W * 0.84;
    const baseY = st.eq.y * H;
    const amp = H * 0.052 * st.eq.sensitivity;
    const color = eqColor();
    const x0 = W / 2 - areaW / 2;
    const stepX = areaW / (N - 1);

    ctx.save();
    try {
      ctx.globalAlpha = st.eq.opacity;

      // soft ribbon fill between the mirrored curves
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const x = x0 + stepX * i;
        const y = baseY - pts[i] * amp;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let i = N - 1; i >= 0; i--) {
        ctx.lineTo(x0 + stepX * i, baseY + pts[i] * amp);
      }
      ctx.closePath();
      // NOTE: the local name must not shadow the cached-gradient helper grad()
      const ribbon = grad('eqw' + W + '|' + x0 + '|' + areaW + '|' + color, () => {
        const gg = ctx.createLinearGradient(x0, 0, x0 + areaW, 0);
        gg.addColorStop(0, hexA(color, 0));
        gg.addColorStop(0.18, hexA(color, 0.26));
        gg.addColorStop(0.82, hexA(color, 0.26));
        gg.addColorStop(1, hexA(color, 0));
        return gg;
      });
      ctx.fillStyle = ribbon;
      ctx.fill();

      // crisp mirrored strokes
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.6, W * 0.0015);
      ctx.lineJoin = 'round';
      ctx.shadowColor = hexA(color, 0.45);
      ctx.shadowBlur = 16;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i < N; i++) {
          const x = x0 + stepX * i;
          const y = baseY + dir * pts[i] * amp;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.globalAlpha = st.eq.opacity * (dir === -1 ? 0.95 : 0.55);
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  function drawEqRing(t) {
    const st = S.state;
    const N = 72;
    const bars = getBars(N, t);
    const cx = W / 2, cy = st.eq.y * H;
    const rBase = Math.min(W, H) * (st.aspect === '9:16' ? 0.085 : 0.078);
    const len = Math.min(W, H) * (st.aspect === '9:16' ? 0.055 : 0.048) * st.eq.sensitivity;
    const color = eqColor();

    ctx.save();
    ctx.globalAlpha = st.eq.opacity;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 - Math.PI / 2;
      const v = Math.pow(S.clamp(bars[i], 0, 1.2), 1.1);
      const r0 = rBase;
      const r1 = rBase + Math.max(3, v * len);
      ctx.lineWidth = Math.max(2, W * 0.0022);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
    // inner thin circle
    ctx.globalAlpha = st.eq.opacity * 0.4;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, rBase - 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawEqLine(t) {
    const st = S.state;
    const N = 140;
    const bars = getBars(N, t);
    const areaW = W * 0.46;
    const baseY = st.eq.y * H;
    const maxH = H * 0.018 * st.eq.sensitivity;
    const color = eqColor();

    ctx.save();
    ctx.globalAlpha = st.eq.opacity;
    ctx.fillStyle = color;
    for (let i = 0; i < N; i++) {
      const x = W / 2 - areaW / 2 + (areaW / N) * i;
      const h = Math.max(1.2, bars[i] * maxH);
      ctx.fillRect(x, baseY - h, Math.max(1.2, (areaW / N) * 0.6), h * 2);
    }
    ctx.globalAlpha = st.eq.opacity * 0.5;
    ctx.fillRect(W / 2 - areaW * 0.6, baseY - 0.7, areaW * 1.2, 1.4);
    ctx.restore();
  }

  function drawEqualizer(t) {
    const st = S.state;
    if (st.eq.style === 'off' || st.eq.opacity <= 0.02) return;
    /* 크기(size) · 가로 위치(x) — 뮤직공방 템플릿이 쓰는 값. 없으면 예전 그대로 가운데. */
    const sc = S.clamp(st.eq.size == null ? 1 : st.eq.size, 0.35, 2);
    const ex = st.eq.x == null ? 0.5 : st.eq.x;
    const shifted = (Math.abs(ex - 0.5) > 0.001 || Math.abs(sc - 1) > 0.001);
    ctx.save();
    if (shifted) {
      ctx.translate(W * (ex - 0.5), st.eq.y * H);
      ctx.scale(sc, sc);
      ctx.translate(0, -st.eq.y * H);
    }
    try {
      if (st.eq.style === 'center') drawEqCenter(t);
      else if (st.eq.style === 'wave') drawEqWave(t);
      else if (st.eq.style === 'ring') drawEqRing(t);
      else if (st.eq.style === 'line') drawEqLine(t);
    } finally {
      ctx.restore();
    }
  }

  /* ------------------------------------------------------------
     효과 — 눈(내리는 눈) · 반짝이(고정형). 프레임공방 방식.
     t 로만 움직여서 미리보기와 MP4 저장이 똑같이 나온다.
     ------------------------------------------------------------ */
  function hash01(n) {
    let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function drawFx(t) {
    const fx = S.state.fx;
    if (!fx) return;
    const unit = Math.min(W, H) / 1080;
    if (fx.snow) {
      const n = Math.round(56 * (fx.snowAmount == null ? 1 : fx.snowAmount));
      ctx.save();
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < n; i++) {
        const h1 = hash01(i * 3 + 1), h2 = hash01(i * 7 + 2), h3 = hash01(i * 11 + 5);
        const spd = 0.035 + h3 * 0.075;
        const sway = Math.sin(t * (0.5 + h3 * 0.7) + h1 * 6.28) * W * 0.022;
        const y = ((h2 * H + t * H * spd) % (H + 60)) - 30;
        const x = (h1 * W + sway + W) % W;
        const r = (1.4 + h3 * 3.4) * unit;
        ctx.globalAlpha = 0.35 + h2 * 0.55;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (fx.sparkle) {
      const n = Math.round(26 * (fx.sparkleAmount == null ? 1 : fx.sparkleAmount));
      ctx.save();
      for (let i = 0; i < n; i++) {
        const h1 = hash01(i * 13 + 3), h2 = hash01(i * 17 + 7), h3 = hash01(i * 23 + 11);
        const x = h1 * W, y = h2 * H;
        const tw = 0.55 + 0.45 * Math.sin(t * (0.8 + h3 * 1.6) + h1 * 6.28);
        const s = (5 + h3 * 11) * unit * (0.55 + tw * 0.55);
        ctx.globalAlpha = 0.25 + tw * 0.7;
        ctx.fillStyle = (i % 3 === 0) ? '#ffe9a8' : '#ffffff';
        ctx.beginPath();
        ctx.moveTo(x, y - s);
        ctx.quadraticCurveTo(x + s * 0.18, y - s * 0.18, x + s, y);
        ctx.quadraticCurveTo(x + s * 0.18, y + s * 0.18, x, y + s);
        ctx.quadraticCurveTo(x - s * 0.18, y + s * 0.18, x - s, y);
        ctx.quadraticCurveTo(x - s * 0.18, y - s * 0.18, x, y - s);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function hexA(hex, a) {
    const h = String(hex || '#ffffff').replace('#', '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full.slice(0, 6) || 'ffffff', 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return `rgba(${r},${g},${b},${a})`;
  }
  R.hexA = hexA;

  /* ------------------------------------------------------------
     title & credits
     ------------------------------------------------------------ */
  /** what the video shows as its title: the text the user typed, or the song
      name when that field is left blank (blank = "곡 이름 자동"). */
  R.titleText = function (act) {
    const ti = S.state.title || {};
    const raw = String(ti.main == null ? '' : ti.main);
    if (raw.trim()) return { text: raw, auto: false };
    const tr = (act && act.track) ? act.track : (S.activeTrack ? S.activeTrack() : null);
    const name = tr ? String(tr.displayTitle || tr.title || '').trim() : '';
    return { text: name || 'PLAYLIST', auto: true };
  };

  function drawTitle(t, act) {
    const st = S.state, ti = st.title;
    /* 뮤직공방의 글자 템플릿 3종 (감성 세리프 · 플리 크레딧 · 투톤 팝) */
    if (ti.tpl === 'serif' || ti.tpl === 'credits' || ti.tpl === 'pop') {
      drawTitleTpl(t, act);
      return;
    }
    const k = K();
    const size = ti.size * k;
    const color = ti.color || '#ffffff';
    const font = S.FONTS[ti.font] || S.FONTS.montserrat;
    const tt = R.titleText(act);
    const lines = tt.text.split('\n').map((s) => s.trim()).filter((s) => s.length);
    if (!lines.length) lines.push('PLAYLIST');
    const sub = String(ti.sub || '').trim();

    let y;
    if (typeof ti.posY === 'number') y = H * S.clamp(ti.posY, 0.02, 0.98);   // 템플릿이 정한 자리
    else if (ti.pos === 'center') y = H * 0.40;
    else if (ti.pos === 'bottom') y = H * 0.70;
    else y = H * (lines.length > 1 ? 0.145 : 0.175);

    const lh = size * 1.14;
    // bounds of everything the title block paints (logical px) — the preview
    // uses it so a tap on the title opens the title editor
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    const grow = (x, w, top, bot) => {
      bx0 = Math.min(bx0, x - w / 2); bx1 = Math.max(bx1, x + w / 2);
      by0 = Math.min(by0, top); by1 = Math.max(by1, bot);
    };

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    // 글꼴마다 글자 사이를 다르게 — 영문 세리프는 넓게, 한글 둥글체는 좁게
    const track = (font.track == null ? 0.17 : font.track);
    try { ctx.letterSpacing = `${Math.round(size * track)}px`; } catch (e) { /* older browsers */ }

    lines.forEach((line, i) => {
      let fs = size;
      // letter spacing shrinks with the font, so measure with the spacing the
      // line will actually use — otherwise a long title overflows the frame
      const applyFont = (f) => {
        setFont(f, ti.font, font.weight);
        try { ctx.letterSpacing = `${Math.round(f * track)}px`; } catch (e) { /* older browsers */ }
      };
      const maxW = W * 0.86;
      applyFont(fs);
      let m = ctx.measureText(line).width;
      for (let pass = 0; m > maxW && pass < 2; pass++) {
        fs = Math.max(8, Math.floor(fs * (maxW / m) * 0.995));
        applyFont(fs);
        m = ctx.measureText(line).width;
      }
      const ly = y + i * lh;
      grow(W / 2, m, ly - fs * 0.62, ly + fs * 0.62);
      ctx.shadowColor = 'rgba(0,0,0,.34)';
      ctx.shadowBlur = fs * 0.22;
      ctx.shadowOffsetY = fs * 0.03;
      ctx.fillText(line, W / 2, ly);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    });
    try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }

    let afterY = y + (lines.length - 1) * lh + lh * 0.72;

    // 가수 이름 — 영상 제목 바로 아래에 작게 (시니어용 '가수 이름' 칸)
    // 지금보다 2pt 정도 크게: 0.30 → 0.32 (제목 100px 기준 30px → 32px)
    const artist = String(ti.artist || '').trim();
    if (artist) {
      // 가수 이름 크기를 따로 정할 수 있게 (ti.artistSize, 캔버스 기준 px)
      const as = ti.artistSize > 0 ? ti.artistSize * k : size * 0.32;
      setFont(as, ti.font, font.weight);
      try { ctx.letterSpacing = `${Math.round(as * 0.12)}px`; } catch (e) { /* ignore */ }
      let am = ctx.measureText(artist).width;
      const maxAw = W * 0.84;
      if (am > maxAw) {
        setFont(Math.max(8, Math.floor(as * maxAw / am)), ti.font, font.weight);
        am = ctx.measureText(artist).width;
      }
      const ay = afterY + as * 0.15;
      grow(W / 2, am, ay - as * 0.7, ay + as * 0.7);
      ctx.globalAlpha = 0.92;
      ctx.fillText(artist, W / 2, ay);
      ctx.globalAlpha = 1;
      try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
      afterY = ay + as * 1.7;
    }

    if (sub) {
      const ss = size * 0.26;
      setFont(ss, ti.font, 400);
      const sm = ctx.measureText(sub).width;
      grow(W / 2, sm, afterY - ss * 0.7, afterY + ss * 0.7);
      ctx.globalAlpha = 0.86;
      ctx.fillText(sub, W / 2, afterY);
      ctx.globalAlpha = 1;
      afterY += ss * 1.9;
    }

    if (ti.nowPlaying && act && act.track && S.tl.total > 0) {
      const name = act.track.displayTitle || act.track.title;
      // don't print the song name twice when the title already is that name
      const dup = String(name).trim() === tt.text.trim();
      if (!dup) {
        const ss = size * (st.aspect === '9:16' ? 0.32 : 0.28);
        setFont(ss, ti.font, 400);
        ctx.globalAlpha = 0.9;
        try { ctx.letterSpacing = `${Math.round(ss * 0.12)}px`; } catch (e) { /* ignore */ }
        // little dot + title
        const txt = name;
        const tw = ctx.measureText(txt).width;
        grow(W / 2, tw + ss * 1.7, afterY - ss * 0.75, afterY + ss * 0.75);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(W / 2 - tw / 2 - ss * 0.75, afterY, ss * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(txt, W / 2, afterY);
        try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
    R.titleRect = (bx0 < bx1) ? { x0: bx0, x1: bx1, y0: by0, y1: by1 } : null;
  }

  /* ------------------------------------------------------------
     뮤직공방 글자 템플릿 3종
     - serif   감성 세리프 : 작은 부제 + 가운데 큰 명조 제목 + 가수 (참고 이미지 5·2)
     - credits 플리 크레딧 : 위쪽 반투명 바에 「제목 - 가수」 + 왼쪽 아래 크레딧 (이미지 3·4)
     - pop     투톤 팝     : 굵은 외곽선 흰 제목 + 노란 가수 (이미지 1)
     ------------------------------------------------------------ */
  function titleBits(ti, act) {
    const raw = String(ti.main == null ? '' : ti.main);
    let lines = raw.split('\n').map((s) => s.trim()).filter(Boolean);
    /* 비워 두면 지금 곡 이름을 제목으로 쓴다 (기본 제목처럼) */
    if (!lines.length && ti.tpl !== 'credits') {
      const tt = R.titleText(act);
      if (!tt.auto) lines = String(tt.text || '').split('\n').map((s) => s.trim()).filter(Boolean);
      else if (tt.text && tt.text !== 'PLAYLIST') lines = [String(tt.text)];
    }
    return {
      lines,
      artist: String(ti.artist || '').trim(),
      sub: String(ti.sub || '').trim()
    };
  }

  /* 글자가 프레임을 넘지 않게 크기를 줄여 가며 재고, 실제 쓸 크기와 폭을 돌려준다 */
  function fitText(text, fs, fontKey, weight, tracking, maxW) {
    const apply = (v) => {
      setFont(v, fontKey, weight);
      try { ctx.letterSpacing = Math.round(v * tracking) + 'px'; } catch (e) { /* ignore */ }
    };
    apply(fs);
    let f = fs, m = ctx.measureText(text).width;
    for (let pass = 0; pass < 3 && m > maxW; pass++) {
      f = Math.max(8, Math.floor(f * (maxW / m) * 0.995));
      apply(f);
      m = ctx.measureText(text).width;
    }
    return { fs: f, w: m };
  }

  function drawTitleTpl(t, act) {
    const st = S.state, ti = st.title;
    const tpl = ti.tpl;
    const k = K();
    const font = S.FONTS[ti.font] || S.FONTS.dandi;
    const size = Math.max(10, (ti.size || 96) * k);
    const color = ti.color || '#ffffff';
    const bits = titleBits(ti, act);
    const posY = S.clamp(ti.posY == null ? 0.46 : ti.posY, 0.03, 0.97);
    let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
    const grow = (cx, w, top, bot) => {
      bx0 = Math.min(bx0, cx - w / 2); bx1 = Math.max(bx1, cx + w / 2);
      by0 = Math.min(by0, top); by1 = Math.max(by1, bot);
    };
    const empty = !bits.lines.length && !bits.artist && !bits.sub;

    ctx.save();
    try {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (tpl === 'credits') {
        /* ---------- 플리 크레딧 ---------- */
        const name = bits.lines.join(' ');
        const label = name && bits.artist ? name + '   -   ' + bits.artist
          : (name || bits.artist);
        const barW = W * 0.9;
        const x0 = W * 0.05;
        const cy = H * posY;
        let barH = 0;
        if (label) {
          const fs0 = size * 0.58;
          const m = fitText(label, fs0, ti.font, font.weight || 400, 0.02, barW * 0.94);
          barH = Math.max(fs0 * 1.95, 36);
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,.28)';
          ctx.shadowBlur = barH * 0.35;
          ctx.fillStyle = 'rgba(255,255,255,.20)';
          ctx.beginPath();
          rr(x0, cy - barH / 2, barW, barH, barH * 0.16);
          ctx.fill();
          ctx.restore();
          setFont(m.fs, ti.font, font.weight || 400);
          try { ctx.letterSpacing = `${Math.round(m.fs * 0.02)}px`; } catch (e) { /* ignore */ }
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.96;
          ctx.shadowColor = 'rgba(0,0,0,.5)';
          ctx.shadowBlur = m.fs * 0.35;
          ctx.textAlign = 'left';
          ctx.fillText(label, x0 + W * 0.022, cy);
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
          bx0 = x0; bx1 = x0 + barW;
          by0 = cy - barH / 2; by1 = cy + barH / 2;
        }
        /* 작사·작곡 — 바 아래에 순서대로 */
        const cr = (ti.credits || []).map((s) => String(s || '').trim()).filter(Boolean).slice(0, 3);
        if (cr.length) {
          const cs = Math.max(10, size * 0.26);
          const lh = cs * 1.6;
          const top = cy + (barH ? barH / 2 : 0) + lh * 0.6;
          ctx.textAlign = 'left';
          ctx.shadowColor = 'rgba(0,0,0,.55)';
          ctx.shadowBlur = cs * 0.5;
          cr.forEach((line, i) => {
            const m = fitText(line, cs, ti.font, Math.min(400, font.weight || 400), 0.02, barW * 0.9);
            setFont(m.fs, ti.font, Math.min(400, font.weight || 400));
            try { ctx.letterSpacing = `${Math.round(m.fs * 0.02)}px`; } catch (e) { /* ignore */ }
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = color;
            ctx.fillText(line, x0 + W * 0.022, top + lh * i);
            grow(x0 + W * 0.022 + m.w / 2, m.w, top + lh * i - m.fs * 0.72, top + lh * i + m.fs * 0.72);
          });
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
          by1 = Math.max(by1, top + lh * (cr.length - 1) + cs * 0.8);
          bx0 = Math.min(bx0 === Infinity ? x0 : bx0, x0);
          bx1 = Math.max(bx1 === -Infinity ? x0 + barW : bx1, x0 + barW);
        }
      } else if (tpl === 'pop') {
        /* ---------- 투톤 팝 ---------- */
        const as = bits.artist ? Math.max(10, ti.artistSize > 0 ? ti.artistSize * k : size * 0.72) : 0;
        const lineH = size * 1.1;
        const titleH = bits.lines.length * lineH;
        const blockH = titleH + (as ? as * 1.42 : 0);
        let y = H * posY - blockH / 2;
        const outline = Math.max(3, size * 0.095);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.miterLimit = 2;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,.35)';
        ctx.shadowBlur = size * 0.16;
        ctx.shadowOffsetY = size * 0.02;
        ctx.strokeStyle = 'rgba(16,28,42,.95)';
        ctx.fillStyle = color;
        bits.lines.forEach((line, i) => {
          const m = fitText(line, size, ti.font, Math.max(600, font.weight || 700), 0.005, W * 0.88);
          const cy = y + lineH * (i + 0.5);
          ctx.lineWidth = outline * (m.fs / size);
          ctx.strokeText(line, W / 2, cy);
          ctx.fillText(line, W / 2, cy);
          grow(W / 2, m.w, cy - m.fs * 0.7, cy + m.fs * 0.7);
        });
        if (as) {
          const m = fitText(bits.artist, as, ti.font, Math.max(600, font.weight || 700), 0.005, W * 0.86);
          const cy = y + titleH + as * 0.72;
          ctx.lineWidth = Math.max(2.6, outline * 0.82 * (m.fs / Math.max(1, as)));
          ctx.strokeText(bits.artist, W / 2, cy);
          ctx.fillStyle = '#FFD451';
          ctx.fillText(bits.artist, W / 2, cy);
          grow(W / 2, m.w, cy - m.fs * 0.7, cy + m.fs * 0.7);
        }
        ctx.restore();
      } else {
        /* ---------- 감성 세리프 ---------- */
        const as = bits.artist ? Math.max(10, ti.artistSize > 0 ? ti.artistSize * k : size * 0.72) : 0;
        const lh = size * 1.16;
        const subH = bits.sub ? size * 0.72 : 0;
        const titleH = bits.lines.length * lh;
        const blockH = subH + titleH + (as ? as * 1.5 : 0);
        const top = H * posY - blockH / 2;

        ctx.fillStyle = color;
        if (bits.sub) {
          const m = fitText(bits.sub, size * 0.3, ti.font, 400, 0.26, W * 0.6);
          setFont(m.fs, ti.font, 400);
          try { ctx.letterSpacing = `${Math.round(m.fs * 0.26)}px`; } catch (e) { /* ignore */ }
          ctx.globalAlpha = 0.92;
          ctx.fillText(bits.sub, W / 2, top + subH * 0.52);
          ctx.globalAlpha = 1;
          grow(W / 2, m.w, top, top + subH);
        }
        ctx.shadowColor = 'rgba(0,0,0,.3)';
        ctx.shadowBlur = size * 0.16;
        bits.lines.forEach((line, i) => {
          const m = fitText(line, size, ti.font, font.weight || 400, 0.01, W * 0.88);
          setFont(m.fs, ti.font, font.weight || 400);
          try { ctx.letterSpacing = `${Math.round(m.fs * 0.01)}px`; } catch (e) { /* ignore */ }
          const cy = top + subH + lh * (i + 0.5);
          ctx.fillText(line, W / 2, cy);
          grow(W / 2, m.w, cy - m.fs * 0.62, cy + m.fs * 0.62);
        });
        ctx.shadowBlur = 0;
        if (as) {
          const m = fitText(bits.artist, as, ti.font, 300, 0.16, W * 0.84);
          setFont(m.fs, ti.font, 300);
          try { ctx.letterSpacing = `${Math.round(m.fs * 0.16)}px`; } catch (e) { /* ignore */ }
          const cy = top + subH + titleH + as * 0.72;
          ctx.globalAlpha = 0.94;
          ctx.fillText(bits.artist, W / 2, cy);
          ctx.globalAlpha = 1;
          grow(W / 2, m.w, cy - m.fs * 0.7, cy + m.fs * 0.7);
        }
      }
    } catch (e) {
      console.error('[render] title template failed', e);
    } finally {
      try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
      ctx.restore();
    }
    R.titleRect = (!empty && bx0 < bx1) ? { x0: bx0, x1: bx1, y0: by0, y1: by1 } : null;
  }

  function drawCredits() {
    const st = S.state;
    const k = K();
    const ti = st.title;
    /* 뮤직공방은 템플릿 안에서 크레딧을 그린다 — 화면 아래 왼쪽 크레딧은 끔 */
    if (ti.showCredits === false) return;
    const font = S.FONTS[ti.font] || S.FONTS.montserrat;
    const size = 30 * (st.aspect === '9:16' ? 0.98 : 1) * (ti.creditsScale || 1) * k;
    const lines = (st.title.credits || []).map((s) => String(s || '').trim()).filter(Boolean);
    if (!lines.length) return;
    const x = W * (st.aspect === '9:16' ? 0.075 : 0.055);
    const lh = size * 1.72;
    const bottom = H * (st.aspect === '9:16' ? 0.95 : 0.93);
    let y = bottom - (lines.length - 1) * lh;

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = size * 0.5;
    lines.forEach((line) => {
      let fs = size;
      setFont(fs, ti.font, Math.min(400, font.weight || 400));
      const maxW = W * (st.aspect === '9:16' ? 0.85 : 0.62);
      const m = ctx.measureText(line).width;
      if (m > maxW) {
        fs = Math.floor(fs * (maxW / m));
        setFont(fs, ti.font, Math.min(400, font.weight || 400));
      }
      ctx.fillText(line, x, y);
      y += lh;
    });
    ctx.restore();
  }

  /* ------------------------------------------------------------
     lyrics
     ------------------------------------------------------------ */
  function lyricStyles() {
    const ly = S.state.lyrics;
    const style = ly.style || 'gothic';
    const base = {
      weight: style === 'serif' ? 300 : style === 'shadow' ? 600 : style === 'box' ? 500 : 400,
      shadow: style === 'shadow',
      box: style === 'box'
    };
    if (style === 'serif') base.tracking = 0.06;
    else base.tracking = 0.02;
    return base;
  }

  /* Per-character advance widths of a line (cached). Karaoke needs to know where
     each letter ends so the fill lands letter by letter, not as a flat sweep. */
  const charCum = new Map();
  function charWidths(text, fs, fontKey, weight, tracking) {
    const key = fontKey + '|' + weight + '|' + fs + '|' + tracking + '|' + text;
    let hit = charCum.get(key);
    if (hit) return hit;
    setFont(fs, fontKey, weight);
    try { ctx.letterSpacing = `${Math.round(fs * tracking)}px`; } catch (e) { /* ignore */ }
    const n = text.length;
    const cum = new Float32Array(n + 1);
    for (let i = 1; i <= n; i++) cum[i] = ctx.measureText(text.slice(0, i)).width;
    try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
    if (charCum.size > 240) charCum.clear();
    charCum.set(key, cum);
    return cum;
  }

  /** where the karaoke fill stops inside one lyric line, in px from the line's left edge */
  function charCut(p, q, fontKey, weight, tracking) {
    const n = p.text.length;
    if (!n) return 0;
    const cum = charWidths(p.text, p.size, fontKey, weight, tracking);
    const full = cum[n] || p.w || 1;
    const reveal = S.clamp(q, 0, 1) * n;
    const k = Math.floor(reveal);
    let cut = full;
    if (k < n) cut = cum[k] + (cum[k + 1] - cum[k]) * (reveal - k);
    return cut * ((p.w || full) / full);
  }

  function drawLyricBlock(cue, cx, cy, size, alpha, hot, wipe) {
    const ly = S.state.lyrics;
    const sty = lyricStyles();
    const ko = cue.ko || '';
    const en = cue.en || '';
    const hasKo = ko.trim().length > 0;
    const hasEn = en.trim().length > 0;
    if (!hasKo && !hasEn) return;

    const baseSize = size * (hot ? 1 : 0.92);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // lines sizes
    let koSize = baseSize;
    let enSize = baseSize * 0.66;
    if (!hasKo && hasEn) enSize = baseSize * 0.92;

    const measure = (txt, fs, col, weight) => {
      setFont(fs, ly.font, weight);
      try { ctx.letterSpacing = `${Math.round(fs * sty.tracking)}px`; } catch (e) { /* ignore */ }
      let w = ctx.measureText(txt).width;
      const maxW = W * 0.9;
      if (w > maxW) {
        const ns = Math.floor(fs * maxW / w);
        setFont(ns, ly.font, weight);
        w = ctx.measureText(txt).width;
        return { w, fs: ns };
      }
      return { w, fs };
    };

    let y = cy;
    let totalH = 0;
    const parts = [];
    // karaoke fill colour (default: bright karaoke yellow)
    const kCol = ly.karaokeColor || '#ffe066';
    if (hasKo) {
      const m = measure(ko, koSize, ly.koColor, sty.weight);
      parts.push({ text: ko, size: m.fs, color: ly.koColor, w: m.w, yo: 0 });
      totalH += m.fs * 1.1;
    }
    if (hasEn) {
      const m = measure(en, enSize, ly.enColor, sty.weight);
      parts.push({ text: en, size: m.fs, color: ly.enColor, w: m.w, yo: hasKo ? koSize * 0.98 : 0 });
      totalH += m.fs * 1.05;
    }
    y = cy - totalH / 2 + (hasKo ? koSize * 0.55 : enSize * 0.55);

    // every visible line fills with the same cue progress: a bilingual cue is one
    // sung lyric, so Korean and English write out together instead of the Korean
    // line eating the first half of the cue and the English racing through the rest
    parts.forEach((p) => { p.c0 = 0; p.c1 = 1; });

    parts.forEach((p) => {
      if (sty.box) {
        const padX = p.size * 0.34, padY = p.size * 0.16;
        ctx.fillStyle = 'rgba(0,0,0,.42)';
        rr(cx - p.w / 2 - padX, y + p.yo - p.size * 0.52 - padY, p.w + padX * 2, p.size + padY * 2, p.size * 0.18);
        ctx.fill();
      }
      const paint = (color, a, glow, glowColor) => {
        ctx.globalAlpha = alpha * a;
        ctx.fillStyle = color;
        setFont(p.size, ly.font, sty.weight);
        try { ctx.letterSpacing = `${Math.round(p.size * sty.tracking)}px`; } catch (e) { /* ignore */ }
        if (glow) {
          ctx.shadowColor = glowColor || 'rgba(0,0,0,.62)';
          ctx.shadowBlur = p.size * 0.5;
          ctx.shadowOffsetY = 0;
        } else if (sty.shadow || hot) {
          ctx.shadowColor = 'rgba(0,0,0,.62)';
          ctx.shadowBlur = p.size * (sty.shadow ? 0.55 : 0.35);
          ctx.shadowOffsetY = p.size * 0.04;
        } else {
          ctx.shadowColor = 'rgba(0,0,0,.35)';
          ctx.shadowBlur = p.size * 0.25;
          ctx.shadowOffsetY = 0;
        }
        ctx.fillText(p.text, cx, y + p.yo);
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      };

      if (wipe == null) {
        paint(p.color, 1, false);
      } else {
        // karaoke: dim base line, then the already-sung characters painted in the
        // karaoke colour — the cut moves letter by letter, so the line is written
        // out one character at a time instead of a flat colour sweep
        paint(p.color, 0.34, false);
        const span = Math.max(0.0001, p.c1 - p.c0);
        const q = S.clamp((wipe - p.c0) / span, 0, 1);
        if (q > 0) {
          const pad = p.size * 0.18;
          const cut = charCut(p, q, ly.font, sty.weight, sty.tracking);
          ctx.save();
          ctx.beginPath();
          ctx.rect(cx - p.w / 2 - pad, y + p.yo - p.size * 1.15, Math.max(0.5, cut + pad), p.size * 2.3);
          ctx.clip();
          paint(kCol, 1, true, hexA(kCol, 0.55));
          ctx.restore();
        }
      }
    });
    try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
    ctx.restore();
  }

  function smoothstep(x) { x = S.clamp(x, 0, 1); return x * x * (3 - 2 * x); }

  function drawLyrics(t, act) {
    if (!act) return;
    const cues = act.track.cues;
    if (!cues || !cues.length) return;
    const lt = act.local;                       // track-local time
    const ly = S.state.lyrics;
    const k = K();
    const size = ly.size * k * (S.state.aspect === '9:16' ? 0.97 : 1);
    const cx = W / 2;
    const cy = ly.y * H;
    const bilingual = cues.some((c) => c.ko && c.en);

    /* 시니어용(ly.strict): 노래방·페이드는 지금 부르는 줄만 보여 준다.
       - 전주·간주처럼 지금 시간에 해당하는 가사가 없으면 아무것도 그리지 않음
       - 다음 줄을 미리 띄우지 않음
       위로 스크롤은 예전처럼 이전 가사가 함께 위로 올라가게 그린다(그래서 여기서 빼 둔다). */
    if (ly.strict && ly.anim !== 'scroll') {
      const ai = L.activeIndex(cues, lt);
      if (ai < 0) return;
      const c = cues[ai];
      const dur = Math.max(0.25, c.end - c.start);
      if (ly.anim === 'karaoke') {
        const speed = S.clamp(Number(ly.karaokeSpeed) || 1, 0.5, 1.5);
        const p = S.clamp(((lt - c.start) / dur) * speed, 0, 1);
        const fresh = Math.max(0, lt - c.start);
        const pop = 1 + 0.045 * Math.exp(-Math.pow(fresh / 0.16, 2) * 3);
        drawLyricBlock(c, cx, cy, size * pop, 1, true, p);
        return;
      }
      const fresh = Math.max(0, lt - c.start);
      const pop = 1 + 0.04 * Math.exp(-Math.pow(fresh / 0.18, 2) * 3);
      drawLyricBlock(c, cx, cy, size * pop, 1, true);
      return;
    }

    if (ly.anim === 'karaoke') {
      // floor index (not a strict hit test) so a line stays lit through the small
      // gap before the next cue instead of flashing back to dim
      let idx = -1;
      for (let i = 0; i < cues.length; i++) if (cues[i].start <= lt) idx = i;
      if (idx < 0) {
        drawLyricBlock(cues[0], cx, cy, size * 0.95, 0.3, false);
        return;
      }
      const c = cues[idx];
      const dur = Math.max(0.25, c.end - c.start);
      // ⏱ 채움 속도: 1× finishes the line with the cue, 0.5× trails behind, 1.5× leads
      const speed = S.clamp(Number(ly.karaokeSpeed) || 1, 0.5, 1.5);
      const p = S.clamp(((lt - c.start) / dur) * speed, 0, 1);
      const fresh = Math.max(0, lt - c.start);
      const pop = 1 + 0.045 * Math.exp(-Math.pow(fresh / 0.16, 2) * 3);
      drawLyricBlock(c, cx, cy, size * pop, 1, true, p);
      const nx = cues[idx + 1];
      if (nx) drawLyricBlock(nx, cx, cy + size * (bilingual ? 2.05 : 1.55), size * 0.7, 0.34, false);
      return;
    }

    if (ly.anim === 'fade') {
      const idx = L.activeIndex(cues, lt);
      if (idx < 0) return;
      const c = cues[idx];
      const dur = Math.max(0.2, c.end - c.start);
      const fin = Math.min(0.22, dur * 0.3), fout = Math.min(0.22, dur * 0.42);
      let a = 1;
      if (lt < c.start + fin) a = (lt - c.start) / fin;
      if (c.end - lt < fout) a = Math.min(a, (c.end - lt) / fout);
      drawLyricBlock(c, cx, cy, size, S.clamp(a, 0, 1), true);
      return;
    }

    // ---- scroll (lyric rolling) ----
    let idx = -1;
    for (let i = 0; i < cues.length; i++) if (cues[i].start <= lt) idx = i;
    const lineH = size * (bilingual ? 2.12 : 1.6);

    if (idx < 0) {
      // before the first line: it waits just below the fold
      drawLyricBlock(cues[0], cx, cy + lineH * 0.55, size * 0.9, 0.3, false);
      return;
    }
    const cur = cues[idx];
    const since = Math.max(0, lt - cur.start);
    const trans = smoothstep(since / 0.42);
    const curFloat = idx - 1 + trans;      // eases from previous slot into centre

    const from = Math.max(0, idx - 1), to = Math.min(cues.length - 1, idx + 1);
    for (let i = from; i <= to; i++) {
      const d = i - curFloat;
      const dist = Math.abs(d);
      const hot = dist < 0.5;
      const alpha = hot ? 1 : 0.52 * Math.exp(-Math.pow(dist - 0.5, 2) * 1.05);
      if (alpha < 0.035) continue;
      const y = cy + d * lineH;
      drawLyricBlock(cues[i], cx, y, size * (hot ? 1 : 0.9), alpha, hot);
    }
  }

  /* ------------------------------------------------------------
     frame
     ------------------------------------------------------------ */
  /* A layer that throws must not take the rest of the frame with it (a broken
     equalizer used to wipe out the title, credits and lyrics too). Each layer is
     isolated: the error is reported once and the remaining layers still draw. */
  const layerErrs = new Set();
  function layer(name, fn) {
    try {
      fn();
    } catch (e) {
      if (!layerErrs.has(name)) {
        layerErrs.add(name);
        console.error('[render] ' + name + ' failed', e);
      }
    }
  }
  R.layerErrors = () => Array.from(layerErrs);
  R.clearLayerErrors = () => layerErrs.clear();

  R.draw = function (t, opts) {
    if (!ctx) return;
    const st = S.state;
    const act = S.trackAt(t);
    ctx.save();
    try {
      ctx.clearRect(0, 0, W, H);
      layer('background', () => drawBackground(t, act));
      if (st.fx && (st.fx.snow || st.fx.sparkle)) layer('fx', () => drawFx(t));
      if (st.eq.style !== 'off') layer('equalizer', () => drawEqualizer(t));
      layer('title', () => drawTitle(t, act));
      layer('credits', () => drawCredits());
      layer('lyrics', () => drawLyrics(t, act));
    } finally {
      ctx.restore();
    }
  };

  R.frameDataURL = function () { return cv.toDataURL('image/png'); };

  R.thumbnailBlob = function (cb) {
    const tc = document.createElement('canvas');
    if (S.state.aspect === '9:16') { tc.width = 1080; tc.height = 1920; }
    else if (S.state.aspect === '1:1') { tc.width = 1080; tc.height = 1080; }
    else { tc.width = 1280; tc.height = 720; }
    const g = tc.getContext('2d');
    g.drawImage(cv, 0, 0, tc.width, tc.height);
    tc.toBlob(cb, 'image/png');
  };
})(window);
