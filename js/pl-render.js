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

  const RES = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] };

  /* 글꼴 — 프레임공방과 같은 4종. 동글동글은 기본 글자가 작아 조금 크게 보정한다. */
  const FONT = {
    dandi:   { family: '"Dandi", "Nanum Myeongjo", serif', weight: 700, sizeScale: 1.0,  lineRatio: 1.72 },
    dongle:  { family: '"Dongle", "Pretendard", sans-serif', weight: 700, sizeScale: 1.3, lineRatio: 1.5 },
    ocarina: { family: '"SchoolSafetyOcarina", "Pretendard", cursive, sans-serif', weight: 400, sizeScale: 1.04, lineRatio: 1.68 },
    bawi:    { family: '"JeongMeokBawi", "Jeongmeokbawi", "Nanum Myeongjo", serif', weight: 400, sizeScale: 1.08, lineRatio: 1.68 }
  };
  R.FONT = FONT;

  R.selId = null;       // 선택된 글자/이퀄 id (미리보기에서만)
  R.showSel = false;

  function curScale() { return fullRes ? 1 : displayScale; }

  function applySize() {
    if (!cv) return;
    const s = curScale();
    const pw = Math.max(160, Math.round(W * s));
    const ph = Math.max(90, Math.round(H * s));
    if (cv.width !== pw || cv.height !== ph) {
      cv.width = pw; cv.height = ph;
      if (R.draw) R.draw((S.state && S.state.time) || 0);
    }
    ctx.setTransform(pw / W, 0, 0, ph / H, 0, 0);
  }

  R.init = function (canvas) {
    cv = canvas;
    ctx = cv.getContext('2d', { alpha: false });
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

  function fontOf() { return FONT[(S.state && S.state.font) || 'dandi'] || FONT.dandi; }

  function setFont(px) {
    const f = fontOf();
    ctx.font = `${f.weight} ${Math.max(8, px)}px ${f.family}`;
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

  /* ---------- 배경 사진 ---------- */
  function photoList() {
    const bg = S.state.bg || {};
    if (!Array.isArray(bg.photos) || !bg.photos.length) return null;
    const list = bg.photos.map((id) => S.images.get(id)).filter((r) => r && r.img && r.img.naturalWidth);
    return list.length ? list : null;
  }

  function drawOnePhoto(rec, t, alpha, view) {
    const img = rec.img;
    if (!img || !img.naturalWidth) return;
    const zoom = Math.max(1, (view && view.s) || 1);
    const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight) * zoom;
    const iw = img.naturalWidth * scale, ih = img.naturalHeight * scale;
    const ox = ((view && view.x) || 0) * (iw - W) / 2;
    const oy = ((view && view.y) || 0) * (ih - H) / 2;
    const px = S.clamp((W - iw) / 2 + ox, W - iw, 0);
    const py = S.clamp((H - ih) / 2 + oy, H - ih, 0);
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    try { ctx.drawImage(img, px, py, iw, ih); }
    catch (e) { /* ignore */ }
    ctx.restore();
  }

  function drawBackground(t) {
    const st = S.state;
    const bg = st.bg || {};
    const list = photoList();
    if (!list) {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#1B2440');
      g.addColorStop(0.55, '#2B2145');
      g.addColorStop(1, '#101726');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const dur = Math.max(1.5, Number(bg.photoDur) || 4);
    const n = list.length;
    const tt = Math.max(0, t);
    const round = Math.floor(tt / dur);
    const i = round % n;
    const local = tt - round * dur;
    const fade = n < 2 ? 0 : Math.min(dur * 0.45, Number(bg.fade) || 0.7);
    const view = (rec) => (bg.view && bg.view[rec.id]) || null;

    /* 배경은 늘 꽉 채우고, 사진마다 아주 천천히 다가가는 느낌 */
    const zoomCur = 1 + 0.06 * (local / dur);
    drawOnePhoto(list[i], t, 1, withZoom(view(list[i]), zoomCur));
    if (fade > 0 && local > dur - fade) {
      const k = (local - (dur - fade)) / fade;
      drawOnePhoto(list[(i + 1) % n], t, k, withZoom(view(list[(i + 1) % n]), 1));
    }
  }

  function withZoom(v, extra) {
    if (!extra || extra <= 1) return v;
    const base = v || { s: 1, x: 0, y: 0 };
    return { s: (base.s || 1) * extra, x: base.x || 0, y: base.y || 0 };
  }

  /* 어두운 결 — 글자가 잘 읽히게 */
  function drawDim() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(10,14,24,0.30)');
    g.addColorStop(0.45, 'rgba(10,14,24,0.12)');
    g.addColorStop(1, 'rgba(10,14,24,0.38)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /* ---------- 효과 (시간으로만 계산 — 저장한 영상과 똑같이 나온다) ---------- */
  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function drawSnow(t) {
    const N = 70;
    for (let i = 0; i < N; i++) {
      const r = 1.2 + hash(i + 3) * 3.4;
      const sp = 26 + hash(i + 9) * 54;
      const sway = 18 + hash(i + 5) * 40;
      const x = (hash(i) * W + Math.sin(t * 0.7 + i) * sway + t * 9) % (W + 40) - 20;
      const y = (hash(i + 1) * H + t * sp) % (H + 40) - 20;
      ctx.beginPath();
      ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.5 * hash(i + 7)})`;
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSparkle(t) {
    const N = 34;
    for (let i = 0; i < N; i++) {
      const x = hash(i + 21) * W;
      const y = hash(i + 33) * H;
      const tw = 0.5 + 0.5 * Math.sin(t * (1.6 + hash(i) * 1.6) + hash(i + 2) * 6.28);
      const r = (6 + hash(i + 4) * 16) * (0.55 + 0.45 * tw);
      const a = 0.25 + 0.7 * tw;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,248,214,${a})`);
      g.addColorStop(0.4, `rgba(255,236,170,${a * 0.5})`);
      g.addColorStop(1, 'rgba(255,236,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      /* 십자 반짝임 */
      ctx.strokeStyle = `rgba(255,255,255,${a * 0.8})`;
      ctx.lineWidth = Math.max(1, r * 0.09);
      ctx.beginPath();
      ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
      ctx.stroke();
    }
  }

  function drawBokeh(t) {
    const N = 16;
    for (let i = 0; i < N; i++) {
      const r = 40 + hash(i + 3) * 110;
      const x = (hash(i) * W + Math.sin(t * 0.25 + i * 2) * 40) % W;
      const y = H + 120 - ((hash(i + 1) * (H + 260) + t * (14 + hash(i + 5) * 22)) % (H + 260));
      const a = 0.07 + hash(i + 8) * 0.12;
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
    const kind = (S.state.fx && S.state.fx.kind) || 'none';
    if (kind === 'snow') drawSnow(t);
    else if (kind === 'sparkle') drawSparkle(t);
    else if (kind === 'bokeh') drawBokeh(t);
  }

  /* ---------- 이퀄라이저 ---------- */
  const bands = new Float32Array(64);

  function levels(t) {
    const lv = S.engine ? S.engine.levels() : null;
    if (lv && lv.freq && lv.freq.length) {
      const n = lv.freq.length;
      for (let i = 0; i < 64; i++) {
        /* 저음~고음 사이를 고르게 뽑고, 낮은 대역에 조금 더 힘을 준다 */
        const p = i / 63;
        const idx = Math.min(n - 1, Math.round(Math.pow(p, 1.7) * (n * 0.62)));
        bands[i] = lv.freq[idx] / 255;
      }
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
    const wide = st.aspect === '9:16' ? 0.78 : st.aspect === '1:1' ? 0.62 : 0.46;
    const w = W * wide * (el.scale || 1);
    const h = w * (st.aspect === '16:9' ? 0.20 : 0.17);
    return { cx: el.x * W, cy: el.y * H, w, h };
  }

  function drawEq(t) {
    const st = S.state;
    const style = (st.eq && st.eq.style) || 'bar';
    const b = levels(t);
    const { cx, cy, w, h } = eqRect();

    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = Math.max(4, h * 0.16);

    if (style === 'wave') {
      const N = 96;
      const amp = h * 0.5;
      const x0 = cx - w / 2;
      const stepX = w / (N - 1);
      const gp = levels(t);
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const p = i / (N - 1);
        const k = Math.round(Math.abs(p - 0.5) * 2 * 63);
        const v = Math.sin(p * Math.PI) * (0.25 + gp[k] * 0.95);
        const y = cy - v * amp + Math.sin(p * Math.PI * 8 + t * 2.6) * amp * 0.16 * gp[k];
        if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0 + stepX * i, y);
      }
      for (let i = N - 1; i >= 0; i--) {
        const p = i / (N - 1);
        const k = Math.round(Math.abs(p - 0.5) * 2 * 63);
        const v = Math.sin(p * Math.PI) * (0.25 + gp[k] * 0.95);
        const y = cy + v * amp - Math.sin(p * Math.PI * 8 + t * 2.6) * amp * 0.16 * gp[k];
        ctx.lineTo(x0 + stepX * i, y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();
    } else if (style === 'ring') {
      const r0 = Math.max(24, Math.min(w * 0.2, h * 0.78));
      const N = 40;
      const thick = Math.max(3, r0 * 0.22);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2 - Math.PI / 2;
        const v = b[Math.round(Math.abs(Math.sin(i / N * Math.PI)) * 63)];
        const len = thick + v * r0 * 0.95;
        const x0 = cx + Math.cos(a) * r0;
        const y0 = cy + Math.sin(a) * r0;
        const x1 = cx + Math.cos(a) * (r0 + len);
        const y1 = cy + Math.sin(a) * (r0 + len);
        ctx.strokeStyle = `rgba(255,255,255,${0.55 + v * 0.45})`;
        ctx.lineWidth = thick;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    } else {
      /* 막대 — 가운데가 가장 낮고 양쪽이 올라가는 모양 */
      const N = 42;
      const slot = w / N;
      const bw = Math.max(2, slot * 0.56);
      const c = (N - 1) / 2;
      for (let i = 0; i < N; i++) {
        const win = 0.5 + 0.5 * Math.pow(Math.cos(((i - c) / c) * Math.PI * 0.5), 2);
        const k = Math.round((Math.abs(i - c) / c) * 63);
        const v = S.clamp(b[k] * 1.15, 0, 1.2) * win;
        const hh = Math.max(h * 0.04, v * h);
        const x = cx - w / 2 + slot * i + (slot - bw) / 2;
        ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.42 * win})`;
        rr(x, cy - hh, bw, hh * 2, bw / 2);
        ctx.fill();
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
  function lyricSize() { return Math.min(W, H) * 0.046 * K(); }

  function drawTextBox(el, basePx, opts) {
    if (!el) return null;
    const text = String(el.text == null ? '' : el.text).trim();
    if (!text) return null;
    const f = fontOf();
    const px = Math.max(10, basePx * f.sizeScale * (el.scale || 1));
    const maxW = W * (opts.maxW || 0.88);
    const lines = wrapText(text, px, maxW);
    if (!lines.length) return null;
    const lh = px * f.lineRatio;
    const cx = (el.x == null ? 0.5 : el.x) * W;
    const cy = (el.y == null ? 0.5 : el.y) * H;
    const top = cy - ((lines.length - 1) * lh) / 2;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFont(px);
    ctx.fillStyle = el.color || '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = px * 0.26;
    ctx.shadowOffsetY = px * 0.02;
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    let widest = 0;
    lines.forEach((ln, i) => {
      ctx.fillText(ln, cx, top + i * lh);
      widest = Math.max(widest, ctx.measureText(ln).width);
    });
    ctx.restore();

    return {
      x0: cx - widest / 2 - px * 0.12,
      x1: cx + widest / 2 + px * 0.12,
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
    const f = fontOf();
    const px = Math.max(10, lyricSize() * f.sizeScale * (el.scale || 1));
    const maxW = W * 0.9;
    const lines = wrapText(cue.ko || cue.en || '', px, maxW);
    if (!lines.length) return null;
    const lh = px * f.lineRatio;
    const cx = (el.x == null ? 0.5 : el.x) * W;
    const cy = (el.y == null ? 0.8 : el.y) * H;

    /* 나타날 때 살짝 떠오르고, 끝날 때 부드럽게 사라진다 */
    const inT = Math.min(1, Math.max(0, (t - cue.start) / 0.28));
    const outT = Math.min(1, Math.max(0, (cue.end - t) / 0.32));
    const alpha = Math.min(inT, outT);
    const lift = (1 - inT) * px * 0.35;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFont(px);
    ctx.fillStyle = el.color || '#FFFFFF';
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = px * 0.3;
    const top = cy - ((lines.length - 1) * lh) / 2 + lift;
    let widest = 0;
    lines.forEach((ln, i) => {
      ctx.fillText(ln, cx, top + i * lh);
      widest = Math.max(widest, ctx.measureText(ln).width);
    });
    if (cue.en && cue.en.trim() && cue.en !== cue.ko) {
      const ep = px * 0.56;
      setFont(ep);
      ctx.font = `${f.weight} ${Math.max(8, ep)}px ${f.family}`;
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillText(cue.en, cx, top + (lines.length - 1) * lh + lh * 0.62);
    }
    ctx.restore();

    return { x0: cx - widest / 2 - px * 0.1, x1: cx + widest / 2 + px * 0.1, y0: top - px * 0.6, y1: top + lines.length * lh };
  }

  /* ---------- 선택 표시 ---------- */
  function drawSelection(rect, label) {
    if (!rect) return;
    const pad = Math.max(6, Math.min(W, H) * 0.006);
    ctx.save();
    ctx.setLineDash([Math.max(8, W * 0.008), Math.max(6, W * 0.006)]);
    ctx.lineWidth = Math.max(2, W * 0.0035);
    ctx.strokeStyle = 'rgba(251,194,70,0.95)';
    rr(rect.x0 - pad, rect.y0 - pad, (rect.x1 - rect.x0) + pad * 2, (rect.y1 - rect.y0) + pad * 2, pad * 1.6);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------- 그리기 ---------- */
  R.draw = function (t) {
    if (!ctx) return;
    const st = S.state;
    t = Math.max(0, t || 0);
    ctx.save();
    try {
      ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
      ctx.clearRect(0, 0, W, H);
      drawBackground(t);
      drawDim();
      drawFx(t);

      const rects = {};
      if (st.eq && st.eq.style !== 'off') {
        drawEq(t);
        const r = eqRect();
        rects.eq = { x0: r.cx - r.w / 2, x1: r.cx + r.w / 2, y0: r.cy - r.h, y1: r.cy + r.h };
      }

      const lr = drawLyrics(t);
      if (lr) rects.lyrics = lr;

      const tr = drawTextBox(st.els.title, titleSize(), { maxW: 0.9 });
      if (tr) rects.title = tr;
      const sr = drawTextBox(st.els.sub, subSize(), { maxW: 0.84 });
      if (sr) rects.sub = sr;

      (st.extras || []).forEach((ex) => {
        const r = drawTextBox(ex, extraSize(), { maxW: 0.86 });
        if (r) rects['x-' + ex.id] = r;
      });

      R.rects = rects;
      if (R.showSel && R.selId && rects[R.selId] && !fullRes) drawSelection(rects[R.selId]);
    } catch (e) {
      console.error('[pl-render] draw', e);
    } finally {
      ctx.restore();
    }
  };

  R.eqRect = eqRect;
  R.titleSize = titleSize;
  R.subSize = subSize;
  R.extraSize = extraSize;
  R.lyricSize = lyricSize;
  R.wrapText = wrapText;
})(window);
