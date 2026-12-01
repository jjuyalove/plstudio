/* ============================================================
   senior-app.js — 👵 쉬운 플리 만들기 (시니어용)
   1. 배경 · 2. 음악 · 3. 가사 · 4. 디자인 → 미리보기/사진/영상 저장
   기존 plstudio 의 render.js · audio.js · lyrics.js 엔진을 그대로 씁니다.
   ============================================================ */
(function () {
  'use strict';
  const S = window.SPS;
  const L = S.Lyrics;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const st = S.state;

  const PREFS_KEY = 'pls.senior.prefs.v1';
  const THEME_KEY = 'pls.senior.theme';

  const ASPECTS = {
    '16:9': { w: 1920, h: 1080, name: '가로 169' },
    '1:1': { w: 1080, h: 1080, name: '정사각형 11' },
    '9:16': { w: 1080, h: 1920, name: '세로 916' }
  };


  /* 가사 설정: 어느 곡에 어떤 방식으로 넣을지 */
  const lyr = { mode: 'none', targetId: null, text: '', lead: 5, srtName: '', srtCues: [] };

  let step = 1;
  let rafId = null;
  let exporting = null;
  let playBusy = false;
  let tlSec = -1;

  /* ============================================================
     boot
     ============================================================ */
  document.addEventListener('DOMContentLoaded', init);

  function init() {
    applySeniorDefaults();
    applyTheme(readTheme());
    S.engine = new S.AudioEngine();
    S.Renderer.init($('#sr-canvas'));

    bindTheme();
    bindSteps();
    bindAspect();
    bindPhoto();
    bindStageGestures();
    bindSongs();
    bindLyrics();
    bindAiSrt();
    bindDesign();
    bindPlay();
    bindSave();
    bindVisibility();

    restorePrefs();
    S.recalc();
    refreshAll();
    fitStage();
    draw();

    window.addEventListener('resize', fitStage);
    window.addEventListener('orientationchange', () => setTimeout(fitStage, 250));
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => fitStage());
      ro.observe($('#sr-stage'));
    }
    window.addEventListener('beforeunload', (e) => {
      if (exporting) { e.preventDefault(); e.returnValue = ''; }
    });

    drawWhenFontReady();
  }

  /** 시니어 화면의 기본값: 복잡한 기능은 끄고 큰 글씨·굵은 글씨로 */
  function applySeniorDefaults() {
    S.FONTS.seniorTitle = {
      label: '굵은 고딕',
      stack: S.FONTS.pretendard.stack,
      weight: 700
    };
    st.aspect = '16:9';
    st.tracks = [];
    st.activeId = null;
    st.crossfade = 0;
    st.bg = { imageId: null, fit: 'cover', dim: 0.22, kenBurns: false, scale: 1, x: 0, y: 0 };
    st.eq = { style: 'center', color: '#ffffff', opacity: 0.88, y: 0.5, sensitivity: 1 };
    st.lyrics = {
      anim: 'karaoke', koColor: '#ffffff', enColor: '', karaokeColor: '#ffe066',
      karaokeSpeed: 1, font: 'dandi', style: 'shadow', size: 78, y: 0.72,
      strict: true               // 지금 부르는 줄만 (전주·간주에는 가사 숨김)
    };
    st.title = {
      main: '', sub: '', artist: '', nowPlaying: false, credits: [],
      font: 'dandi', size: 100, color: '#ffffff', pos: 'top'
    };
    st.time = 0;
  }

  function drawWhenFontReady() {
    if (!document.fonts || !document.fonts.load) return;
    // 단디체는 캔버스에서도 먼저 불러 놓아야 글자가 바른 모양으로 그려진다
    Promise.all([
      document.fonts.load('700 48px "Dandi"').catch(() => {}),
      document.fonts.load('700 48px "Pretendard Variable"').catch(() => {}),
      document.fonts.ready
    ]).then(() => draw()).catch(() => {});
    if (document.fonts.addEventListener) {
      document.fonts.addEventListener('loadingdone', () => draw());
    }
  }

  function draw() { S.Renderer.draw(st.time || 0); }

  /* ============================================================
     공통 UI 도우미
     ============================================================ */
  function toast(msg, kind) { S.toast(msg, kind); }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** 한 그룹 안에서 하나만 켜기 (+ aria-pressed) */
  function pickOne(btn) {
    if (!btn) return;
    const group = btn.parentElement;
    $$('.is-on', group).forEach((b) => {
      b.classList.remove('is-on');
      b.setAttribute('aria-pressed', 'false');
    });
    btn.classList.add('is-on');
    btn.setAttribute('aria-pressed', 'true');
  }

  /* ============================================================
     화면 크기 / 테마
     ============================================================ */
  function fitStage() {
    const stage = $('#sr-stage');
    const shell = $('#sr-shell');
    if (!stage || !shell) return;
    const cs = getComputedStyle(stage);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const aw = Math.max(120, stage.clientWidth - padX - 2);
    const ah = Math.max(90, stage.clientHeight - padY - 2);
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    const ar = A.w / A.h;
    let w = aw, h = w / ar;
    if (h > ah) { h = ah; w = h * ar; }
    shell.style.width = Math.floor(w) + 'px';
    shell.style.height = Math.floor(h) + 'px';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const need = (Math.floor(w) * dpr) / (S.Renderer.W || 1920);
    S.Renderer.setDisplayScale(Math.min(1, Math.max(0.3, need)));
  }

  function readTheme() {
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === 'light' || t === 'dark') return t;
    } catch (e) { /* ignore */ }
    return 'light';                     // 어르신 기본은 밝고 깨끗한 화면
  }

  function applyTheme(t) {
    const v = t === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', v);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', v === 'dark' ? '#111318' : '#f7f5ef');
    const ico = $('#btn-theme-ico');
    if (ico) ico.textContent = v === 'dark' ? '☀️' : '🌙';
    const btn = $('#btn-theme');
    if (btn) btn.setAttribute('aria-pressed', v === 'dark' ? 'true' : 'false');
  }

  function bindTheme() {
    $('#btn-theme').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
    });
  }

  /* ============================================================
     1 · 배경 — 화면 모양 / 사진
     ============================================================ */
  function bindSteps() {
    $$('.sr-stepbtn').forEach((b) => {
      b.addEventListener('click', () => gotoStep(Number(b.dataset.goto)));
    });
  }

  function gotoStep(n) {
    if (n >= 3 && !st.tracks.length) {
      toast('먼저 「2. 음악」에서 노래를 골라 주세요.', 'err');
      n = 2;
    }
    step = n;
    $$('.sr-step').forEach((s) => s.classList.toggle('is-off', Number(s.dataset.step) !== n));
    $$('.sr-stepbtn').forEach((b) => {
      const on = Number(b.dataset.goto) === n;
      b.classList.toggle('is-on', on);
      if (on) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    const panel = $('#sr-panel');
    if (panel) panel.scrollTop = 0;
    if (n === 3) syncLyricsUI();
    if (n === 4) syncDesignUI();
    savePrefs();
  }

  function bindAspect() {
    $$('[data-aspect]').forEach((b) => {
      b.addEventListener('click', () => setAspect(b.dataset.aspect));
    });
  }

  function setAspect(a) {
    if (!ASPECTS[a] || st.aspect === a) return;
    st.aspect = a;
    S.Renderer.resize();
    st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0;   // 새 프레임에 맞춰 사진 위치 초기화
    fitStage();
    draw();
    syncAspectUI();
    savePrefs();
  }

  function syncAspectUI() {
    $$('[data-aspect]').forEach((b) => b.classList.toggle('is-on', b.dataset.aspect === st.aspect));
    fitStage();
  }

  function bindPhoto() {
    const input = $('#file-photo');
    $('#btn-photo').addEventListener('click', () => input.click());
    $('#btn-photo-change').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (file) await setPhoto(file);
    });
    $$('[data-fit]').forEach((b) => {
      b.addEventListener('click', () => {
        pickOne(b);
        st.bg.fit = b.dataset.fit === 'blur' ? 'blur' : 'cover';
        if (st.bg.fit === 'cover') { st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0; }
        draw();
        savePrefs();
      });
    });

    // 배경 어둡기 (글씨·가사가 잘 보이게)
    const dim = $('#sr-dim');
    if (dim) {
      dim.value = String(st.bg.dim);
      const val = $('#sr-dim-val');
      if (val) val.textContent = Math.round(st.bg.dim * 100) + '%';
      dim.addEventListener('input', () => {
        st.bg.dim = S.clamp(Number(dim.value) || 0, 0, 0.8);
        if (val) val.textContent = Math.round(st.bg.dim * 100) + '%';
        draw();
        savePrefs();
      });
    }

    // 사진 크기 버튼 (핀치줌이 어려울 때)
    const zi = $('#btn-zoom-in');
    if (zi) zi.addEventListener('click', () => setBgView({ scale: (st.bg.scale || 1) * 1.12 }));
    const zo = $('#btn-zoom-out');
    if (zo) zo.addEventListener('click', () => setBgView({ scale: (st.bg.scale || 1) / 1.12 }));
    const zr = $('#btn-photo-reset');
    if (zr) zr.addEventListener('click', () => resetBgView());
  }

  /* ============================================================
     배경 사진 확대 · 위치 (핀치줌 · 끌기 · 버튼)
     ============================================================ */
  function photoRec() {
    return st.bg.imageId ? S.images.get(st.bg.imageId) : null;
  }

  function hasPhoto() {
    const rec = photoRec();
    return !!(rec && rec.img && rec.img.naturalWidth);
  }

  function bgScaleRange() {
    return st.bg.fit === 'cover' ? [1, 3] : [0.4, 3];
  }

  /** 사진을 밀었을 때 가장자리가 보이지 않는 한도 */
  function bgOffsetBounds() {
    const rec = photoRec();
    const W = (S.Renderer && S.Renderer.W) || 1920;
    const H = (S.Renderer && S.Renderer.H) || 1080;
    if (!rec || !rec.img || !rec.img.naturalWidth) return { x: 0.5, y: 0.5 };
    const iw = rec.img.naturalWidth, ih = rec.img.naturalHeight;
    const us = Math.max(0.4, st.bg.scale || 1);
    if (st.bg.fit === 'cover') {
      const sc = Math.max(W / iw, H / ih) * Math.max(1, us);
      return { x: Math.max(0, (iw * sc - W) / 2 / W), y: Math.max(0, (ih * sc - H) / 2 / H) };
    }
    const fit = Math.min((W * 0.94) / iw, (H * 0.94) / ih) * us;
    return {
      x: Math.max(0.04, (W - iw * fit) / 2 / W + 0.06),
      y: Math.max(0.04, (H - ih * fit) / 2 / H + 0.06)
    };
  }

  let bgRaf = 0;
  function drawSoon() {
    if (bgRaf) return;
    bgRaf = requestAnimationFrame(() => { bgRaf = 0; draw(); });
  }

  function setBgView(patch, opts) {
    const bg = st.bg;
    const [lo, hi] = bgScaleRange();
    if (patch.scale != null) bg.scale = S.clamp(patch.scale, lo, hi);
    const b = bgOffsetBounds();
    if (patch.x != null) bg.x = S.clamp(patch.x, -b.x, b.x);
    if (patch.y != null) bg.y = S.clamp(patch.y, -b.y, b.y);
    if (!opts || opts.draw !== false) drawSoon();
    savePrefs();
  }

  function resetBgView() {
    st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0;
    draw();
    savePrefs();
    toast('사진을 처음 크기·위치로 돌렸어요.');
  }

  /** 미리보기에서 두 손가락으로 벌리면 커지고, 끌면 옮겨진다 */
  function bindStageGestures() {
    const stage = $('#sr-stage');
    if (!stage) return;
    const pts = new Map();
    let mode = null;
    let base = null;
    const snap = () => ({ scale: st.bg.scale || 1, x: st.bg.x || 0, y: st.bg.y || 0 });
    const local = (ev) => {
      const r = stage.getBoundingClientRect();
      return {
        x: ev.clientX - r.left, y: ev.clientY - r.top,
        cx: (ev.clientX - r.left) / Math.max(1, r.width),
        cy: (ev.clientY - r.top) / Math.max(1, r.height)
      };
    };
    const stats = () => {
      const list = Array.from(pts.values());
      if (list.length < 2) return null;
      const [a, b] = list;
      return {
        dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
        cx: (a.cx + b.cx) / 2,
        cy: (a.cy + b.cy) / 2
      };
    };
    const end = () => {
      mode = null; base = null; pts.clear();
      stage.classList.remove('sr-touch');
    };

    stage.addEventListener('pointerdown', (ev) => {
      if (!hasPhoto()) return;
      if (ev.pointerType === 'mouse' && ev.button > 0) return;
      if (ev.target.closest('button, a, input, textarea, select')) return;
      const p = local(ev);
      pts.set(ev.pointerId, p);
      try { stage.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      stage.classList.add('sr-touch');
      if (pts.size === 1) {
        mode = 'pan';
        base = Object.assign({ px: p.x, py: p.y, w: stage.clientWidth || 1, h: stage.clientHeight || 1 }, snap());
      } else {
        const s = stats();
        mode = 'pinch';
        base = Object.assign({ dist: s.dist, cx: s.cx, cy: s.cy }, snap());
      }
      ev.preventDefault();
    });

    stage.addEventListener('pointermove', (ev) => {
      if (!pts.has(ev.pointerId) || !base) return;
      const p = local(ev);
      pts.set(ev.pointerId, p);
      ev.preventDefault();
      if (mode === 'pan' && pts.size === 1) {
        setBgView({
          x: base.x + (p.x - base.px) / Math.max(1, base.w),
          y: base.y + (p.y - base.py) / Math.max(1, base.h)
        }, { draw: true });
      } else if (mode === 'pinch' && pts.size >= 2) {
        const s = stats();
        const want = S.clamp(base.scale * (s.dist / Math.max(1, base.dist)), bgScaleRange()[0], bgScaleRange()[1]);
        const k = want / Math.max(0.0001, base.scale);
        setBgView({
          scale: want,
          x: k * base.x + (1 - k) * (base.cx - 0.5) + (s.cx - base.cx),
          y: k * base.y + (1 - k) * (base.cy - 0.5) + (s.cy - base.cy)
        }, { draw: true });
      }
    });

    const release = (ev) => {
      if (!pts.has(ev.pointerId)) return;
      pts.delete(ev.pointerId);
      try { stage.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      if (!pts.size) { end(); return; }
      const [only] = Array.from(pts.values());
      mode = 'pan';
      base = Object.assign({ px: only.x, py: only.y, w: stage.clientWidth || 1, h: stage.clientHeight || 1 }, snap());
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('lostpointercapture', release);

    // PC: 마우스 휠로도 커지고 작아진다
    stage.addEventListener('wheel', (ev) => {
      if (!hasPhoto()) return;
      ev.preventDefault();
      const r = stage.getBoundingClientRect();
      const cur = st.bg.scale || 1;
      const step = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.045 : 0.0017));
      const want = S.clamp(cur * step, bgScaleRange()[0], bgScaleRange()[1]);
      const k = want / Math.max(0.0001, cur);
      const fx = (ev.clientX - r.left) / Math.max(1, r.width) - 0.5;
      const fy = (ev.clientY - r.top) / Math.max(1, r.height) - 0.5;
      setBgView({
        scale: want,
        x: k * (st.bg.x || 0) + (1 - k) * fx,
        y: k * (st.bg.y || 0) + (1 - k) * fy
      }, { draw: true });
    }, { passive: false });
  }

  async function setPhoto(file) {
    const okType = /^image\//.test(file.type || '') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name || '');
    if (!okType) { toast('사진 파일(사진첩)을 골라 주세요.', 'err'); return; }
    let url = null;
    try {
      url = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('image'));
        im.src = url;
      });
      const rec = { id: S.uid(), name: file.name || '사진', url, img, w: img.naturalWidth, h: img.naturalHeight };
      S.images.set(rec.id, rec);
      const old = st.bg.imageId;
      st.bg.imageId = rec.id;
      st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0;
      if (old && old !== rec.id) dropImage(old);
      syncPhotoUI();
      draw();
      toast('배경 사진을 넣었어요.', 'ok');
    } catch (e) {
      console.warn('[senior] photo failed', e);
      if (url) URL.revokeObjectURL(url);
      toast('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.', 'err');
    }
  }

  function dropImage(id) {
    const rec = S.images.get(id);
    if (!rec) return;
    S.Renderer.forgetImage(id);
    S.images.delete(id);
    try { URL.revokeObjectURL(rec.url); } catch (e) { /* ignore */ }
    st.tracks.forEach((t) => { if (t.bgImageId === id) t.bgImageId = null; });
  }

  function syncPhotoUI() {
    const rec = st.bg.imageId ? S.images.get(st.bg.imageId) : null;
    const box = $('#sr-photo');
    const fit = $('#sr-fit');
    const field = $('#sr-photo-field');
    field.classList.toggle('has-photo', !!rec);
    const edit = $('#sr-photo-edit');
    if (edit) edit.hidden = !rec;
    const dim = $('#sr-dim');
    if (dim) {
      dim.value = String(st.bg.dim);
      const dv = $('#sr-dim-val');
      if (dv) dv.textContent = Math.round(st.bg.dim * 100) + '%';
    }
    if (!rec) { box.hidden = true; fit.hidden = true; return; }
    box.hidden = false;
    fit.hidden = false;
    $('#sr-photo-img').src = rec.url;
    $('#sr-photo-name').textContent = rec.name;
  }

  /* ============================================================
     2 · 음악
     ============================================================ */
  function bindSongs() {
    const input = $('#file-audio');
    $('#btn-audio').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.value = '';
      if (files.length) await addSongs(files);
    });
  }

  async function addSongs(files) {
    const list = files.filter((f) => /^audio\//.test(f.type || '') || /\.(mp3|wav|m4a|ogg|flac|aac|aiff?)$/i.test(f.name || ''));
    if (!list.length) { toast('노래 파일(MP3·WAV)을 골라 주세요.', 'err'); return; }
    toast(list.length > 1 ? `${list.length}곡을 준비하는 중…` : '노래를 준비하는 중…');
    let ok = 0, fail = 0;
    for (const f of list) {
      try {
        const buffer = await S.engine.decode(f);
        if (!buffer || !(buffer.duration > 0.05)) throw new Error('empty audio');
        const title = S.prettyName(f.name);
        st.tracks.push({
          id: S.uid(), name: f.name, title, displayTitle: title,
          file: f, url: null, buffer, duration: buffer.duration,
          cues: [], bgImageId: null, srtName: ''
        });
        ok++;
      } catch (e) {
        console.error('[senior] decode failed', f && f.name, e);
        fail++;
      }
    }
    if (ok && !st.activeId) st.activeId = st.tracks[0].id;
    if (S.engine.playing) { S.engine.stop(); stopLoop(); st.time = 0; }
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    applyLyrics();
    refreshAll();
    if (ok) toast(`${ok}곡을 넣었어요${fail ? ` (${fail}곡은 열지 못했어요)` : ''}`, 'ok');
    else toast('노래를 열지 못했어요. MP3·WAV 파일인지 확인해 주세요.', 'err');
  }

  function removeSong(id) {
    const i = st.tracks.findIndex((t) => t.id === id);
    if (i < 0) return;
    if (S.engine.playing) { S.engine.stop(); stopLoop(); st.time = 0; }
    st.tracks.splice(i, 1);
    if (st.activeId === id) st.activeId = st.tracks[0] ? st.tracks[0].id : null;
    if (lyr.targetId === id) lyr.targetId = st.tracks[0] ? st.tracks[0].id : null;
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    applyLyrics();
    refreshAll();
  }

  function renderSongs() {
    const wrap = $('#sr-songs');
    wrap.innerHTML = '';
    st.tracks.forEach((tr, i) => {
      const li = document.createElement('li');
      li.className = 'sr-song';
      li.innerHTML =
        `<span class="n">${i + 1}</span>` +
        `<div class="t"><b>${escapeHtml(tr.displayTitle || tr.title)}</b><em>${S.fmtClock(tr.duration)}</em></div>` +
        `<button class="del" type="button" aria-label="${i + 1}번 노래 지우기">✕ 지우기</button>`;
      li.querySelector('.del').addEventListener('click', () => removeSong(tr.id));
      wrap.appendChild(li);
    });
    $('#sr-songs-empty').hidden = st.tracks.length > 0;
    const sum = $('#sr-songsum');
    if (st.tracks.length) {
      sum.hidden = false;
      sum.textContent = `${st.tracks.length}곡 · 모두 ${S.fmtClock(S.tl.total)}`;
    } else {
      sum.hidden = true;
    }
  }

  /* ============================================================
     3 · 가사
     ============================================================ */
  function bindLyrics() {
    bindSrtFile();
    bindLyricEditor();

    $$('[data-lmode]').forEach((b) => {
      b.addEventListener('click', () => {
        const want = b.dataset.lmode;
        if (want === 'srt' && !lyr.srtCues.length) {
          toast('먼저 「📂 SRT 파일 올리기」로 자막 파일을 골라 주세요.', 'err');
          return;
        }
        lyr.mode = want;
        if (lyr.mode !== 'none' && !st.tracks.length) {
          toast('먼저 「2. 음악」에서 노래를 골라 주세요.', 'err');
          lyr.mode = 'none';
          gotoStep(2);
        }
        syncLyricsUI();
        applyLyrics();
        savePrefs();
      });
    });

    $('#ta-lyrics').addEventListener('input', (e) => {
      lyr.text = e.target.value;
      applyLyrics();
    });

    $$('[data-lead]').forEach((b) => {
      b.addEventListener('click', () => {
        pickOne(b);
        lyr.lead = Number(b.dataset.lead) || 0;
        applyLyrics();
        savePrefs();
      });
    });

    $$('[data-lstyle]').forEach((b) => {
      b.addEventListener('click', () => {
        pickOne(b);
        st.lyrics.anim = b.dataset.lstyle === 'scroll' ? 'scroll' : 'karaoke';
        draw();
        savePrefs();
      });
    });
  }

  /** 📂 SRT 파일 올리기 — AI가 만든 .srt(또는 시간 줄이 있는 .txt)를 바로 넣는다 */
  function bindSrtFile() {
    const btn = $('#btn-srt-file');
    const input = $('#file-srt');
    if (!btn || !input) return;

    btn.addEventListener('click', () => {
      if (!st.tracks.length) {
        toast('먼저 「2. 음악」에서 노래를 골라 주세요.', 'err');
        gotoStep(2);
        return;
      }
      input.click();
    });

    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      try {
        const text = await f.text();
        // AI 답을 그대로 저장한 파일도 알아보게 (코드블록·인사말 정리)
        const res = (S.AISrt && S.AISrt.cuesFromAI)
          ? S.AISrt.cuesFromAI(text)
          : { cues: L.cuesFromSRT(text) };
        const cues = (res.cues || []).map((c) => ({ start: c.start, end: c.end, ko: c.ko, en: c.en }));
        if (!cues.length) {
          toast('자막을 못 알아봤어요. .srt 파일인지 확인해 주세요.', 'err');
          return;
        }
        lyr.srtCues = cues;
        lyr.srtName = f.name;
        lyr.mode = 'srt';
        applyLyrics();
        savePrefs();
        toast(`${cues.length}줄 자막을 넣었어요 ✨`, 'ok');
      } catch (e) {
        console.error('[senior] srt file', e);
        toast('파일을 읽지 못했어요. .srt 파일인지 확인해 주세요.', 'err');
      }
    });
  }

  /* ============================================================
     ✏️ 가사 수정 — 올린 자막을 줄마다(시간·글) 바로 고친다
     ============================================================ */
  const pad2 = (n) => String(n).padStart(2, '0');

  /** 5.3초 → '0:05.3' (선생님이 읽기 쉬운 모양, 0.1초 단위) */
  function fmtCueTime(sec) {
    const tot = Math.round((Number(sec) || 0) * 10);   // 0.1초 단위 정수로 계산해 반올림 오차를 막는다
    const m = Math.floor(tot / 600);
    const rem = tot - m * 600;
    return `${m}:${pad2(Math.floor(rem / 10))}.${rem % 10}`;
  }

  /** '0:05.3' · '0:05' · '5.3' · '00:00:05,300' → 초 (못 읽으면 null) */
  function parseCueTime(str) {
    const t = String(str == null ? '' : str).trim().replace(',', '.');
    if (!t) return null;
    let m = t.match(/^\d{1,3}:\d{1,2}:\d{1,2}(?:\.\d{1,3})?$/);
    if (m) {
      const p = t.split(':');
      return Number(p[0]) * 3600 + Number(p[1]) * 60 + Number(p[2]);
    }
    m = t.match(/^(\d{1,3}):(\d{1,2}(?:\.\d{1,2})?)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    m = t.match(/^(\d{1,5}(?:\.\d{1,3})?)$/);
    if (m) return Number(m[1]);
    return null;
  }

  function bindLyricEditor() {
    const modal = $('#lyr-edit-modal');
    const list = $('#ledit-list');
    const openBtn = $('#btn-edit-lyrics');
    if (!modal || !list || !openBtn) return;

    const autoGrow = (el) => {
      el.style.height = 'auto';
      el.style.height = `${Math.max(46, el.scrollHeight)}px`;
    };

    function timeInput(sec, label, aria) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'sr-cue-t';
      inp.value = fmtCueTime(sec);
      inp.setAttribute('aria-label', aria);
      inp.dataset.k = label;
      return inp;
    }

    function buildRows(cues) {
      list.innerHTML = '';
      cues.forEach((c, i) => {
        const row = document.createElement('div');
        row.className = 'sr-cue-row';

        const top = document.createElement('div');
        top.className = 'sr-cue-top';
        const num = document.createElement('span');
        num.className = 'sr-cue-n';
        num.textContent = String(i + 1);
        const times = document.createElement('div');
        times.className = 'sr-cue-times';
        const tilde = document.createElement('span');
        tilde.textContent = '~';
        times.appendChild(timeInput(c.start, 'start', `${i + 1}번 줄 시작 시간`));
        times.appendChild(tilde);
        times.appendChild(timeInput(c.end, 'end', `${i + 1}번 줄 끝 시간`));
        top.appendChild(num);
        top.appendChild(times);
        row.appendChild(top);

        const ta = document.createElement('textarea');
        ta.className = 'sr-cue-ta';
        ta.rows = 1;
        ta.value = c.ko || '';
        ta.setAttribute('aria-label', `${i + 1}번 줄 가사`);
        ta.addEventListener('input', () => autoGrow(ta));
        row.appendChild(ta);

        if (String(c.en || '').trim()) {
          const en = document.createElement('input');
          en.type = 'text';
          en.className = 'sr-cue-en';
          en.value = c.en;
          en.setAttribute('aria-label', `${i + 1}번 줄 번역`);
          row.appendChild(en);
        }

        list.appendChild(row);
        autoGrow(ta);
      });
      const hint = $('#ledit-hint');
      if (hint) {
        hint.innerHTML = `모두 <b>${cues.length}줄</b>이에요. 시간은 <b>0:05.0</b> 처럼 적으면 돼요.`;
      }
    }

    function open() {
      const t = targetTrack();
      const cues = (t && t.cues) || [];
      if (!cues.length) {
        toast('먼저 SRT 파일을 올리거나 가사를 써 주세요.', 'err');
        return;
      }
      buildRows(cues);
      list.scrollTop = 0;
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      document.body.classList.add('ai-modal-open');
    }

    function close() {
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('ai-modal-open');
    }

    function save() {
      const t = targetTrack();
      if (!t) { close(); return; }
      const rows = Array.from(list.children);
      const out = [];
      let bad = 0;

      rows.forEach((row, i) => {
        const old = t.cues[i] || { start: 0, end: 1, ko: '', en: '' };
        const sIn = row.querySelector('.sr-cue-t[data-k="start"]');
        const eIn = row.querySelector('.sr-cue-t[data-k="end"]');
        const ta = row.querySelector('.sr-cue-ta');
        const enI = row.querySelector('.sr-cue-en');

        let start = parseCueTime(sIn.value);
        let end = parseCueTime(eIn.value);
        sIn.classList.remove('is-bad');
        eIn.classList.remove('is-bad');
        row.classList.remove('is-bad');

        if (start == null) { start = old.start; sIn.classList.add('is-bad'); row.classList.add('is-bad'); bad++; }
        if (end == null) { end = old.end; eIn.classList.add('is-bad'); row.classList.add('is-bad'); bad++; }
        // 건드리지 않은 시간은 0.1초로 반올림하지 않고 원래 값을 그대로 둔다
        if (Math.abs(start - old.start) < 0.05) start = old.start;
        if (Math.abs(end - old.end) < 0.05) end = old.end;
        if (end <= start + 0.15) {
          end = start + Math.max(0.6, (old.end - old.start) || 1);
          eIn.value = fmtCueTime(end);
        } else {
          eIn.value = fmtCueTime(end);
        }
        sIn.value = fmtCueTime(start);

        out.push({
          start,
          end,
          ko: String(ta.value || '').replace(/\s*\n+\s*/g, ' ').trim(),
          en: enI ? String(enI.value || '').trim() : String(old.en || '')
        });
      });

      out.sort((a, b) => a.start - b.start);
      t.cues = out;

      // 지금 쓰는 방식에도 고친 내용을 기억시켜 둔다
      if (lyr.mode === 'srt') {
        lyr.srtCues = out.map((c) => ({ start: c.start, end: c.end, ko: c.ko, en: c.en }));
      } else if (lyr.mode === 'text') {
        lyr.text = out.map((c) => c.ko).filter((s) => s).join('\n');
        const ta = $('#ta-lyrics');
        if (ta) ta.value = lyr.text;
      }

      syncLyricsUI();
      draw();
      savePrefs();
      close();
      if (bad) toast('시간을 못 읽은 줄은 원래대로 뒀어요. 0:05.0 처럼 적어 주세요.', 'err');
      else toast(`${out.length}줄 가사를 고쳤어요 ✏️`, 'ok');
    }

    openBtn.addEventListener('click', open);
    $('#ledit-save').addEventListener('click', save);
    $('#ledit-cancel').addEventListener('click', close);
    $('#ledit-close').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) close();
    });
  }

  /* ============================================================
     ✨ AI로 SRT 만들기 (Gemini / Google AI Studio)
     ============================================================ */
  function bindAiSrt() {
    if (!S.AISrt) return;
    S.AISrt.bind({
      // 시니어용은 프롬프트를 길게 쓰지 않고 딱 한 줄만 (붙여넣기 칸 없이 안내만)
      simple: true,
      prompt: S.AISrt.PROMPT_SIMPLE,
      targetLabel() {
        if (!st.tracks.length) return '먼저 「2. 음악」에서 노래를 골라 주세요.';
        const t = targetTrack();
        const i = st.tracks.indexOf(t) + 1;
        return `「${i}. ${(t && (t.displayTitle || t.title)) || '노래'}」에 자막을 넣어요.`;
      },
      onCues(cues, name) {
        if (!st.tracks.length) {
          toast('먼저 「2. 음악」에서 노래를 골라 주세요.', 'err');
          gotoStep(2);
          return false;
        }
        lyr.srtCues = cues;
        lyr.srtName = name || 'AI 자막';
        lyr.mode = 'srt';
        syncLyricsUI();
        applyLyrics();
        savePrefs();
        return true;
      }
    });
  }

  function targetTrack() {
    if (!st.tracks.length) return null;
    if (lyr.targetId) {
      const t = st.tracks.find((x) => x.id === lyr.targetId);
      if (t) return t;
    }
    lyr.targetId = st.tracks[0].id;
    return st.tracks[0];
  }

  /** 가사 줄을 전주(lead) 뒤부터 곡이 끝날 때까지 골고루 배분 */
  function distribute(lines, lead, duration) {
    const n = lines.length;
    if (!n) return [];
    const d = Math.max(1, duration || 0);
    const tail = Math.min(2, d * 0.04);
    const start0 = Math.min(Math.max(0, lead || 0), Math.max(0, d - tail - 0.5));
    const usable = Math.max(0.5, d - start0 - tail);
    const stepLen = usable / n;
    const out = [];
    for (let i = 0; i < n; i++) {
      const start = start0 + stepLen * i;
      const end = Math.min(d - 0.05, start + Math.max(0.6, stepLen * 0.96));
      out.push({
        start: Math.round(start * 100) / 100,
        end: Math.round(Math.max(end, start + 0.5) * 100) / 100,
        ko: lines[i],
        en: ''
      });
    }
    return out;
  }

  function applyLyrics() {
    const target = targetTrack();
    st.tracks.forEach((t) => {
      if (lyr.mode === 'none' || !target || t.id !== target.id) t.cues = [];
    });
    if (target && lyr.mode === 'text') {
      target.cues = distribute(L.splitLines(lyr.text), lyr.lead, target.duration);
    } else if (target && lyr.mode === 'srt') {
      target.cues = lyr.srtCues.map((c) => ({ start: c.start, end: c.end, ko: c.ko, en: c.en }));
      target.srtName = lyr.srtName;
    }
    syncLyricsUI();
    draw();
  }

  function syncLyricsUI() {
    const srtBtn = $('#btn-lmode-srt');
    if (srtBtn) srtBtn.hidden = !lyr.srtCues.length;     // 올린 SRT가 있을 때만 보임
    // 가사가 들어간 곡이면 「✏️ 가사 수정」 버튼을 보여 준다
    const editField = $('#sr-lyr-edit-field');
    if (editField) {
      const tr = targetTrack();
      editField.hidden = !(lyr.mode !== 'none' && tr && tr.cues && tr.cues.length);
    }
    $$('[data-lmode]').forEach((b) => b.classList.toggle('is-on', b.dataset.lmode === lyr.mode));
    $$('[data-lead]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.lead) === lyr.lead));
    $$('[data-lstyle]').forEach((b) => {
      const want = b.dataset.lstyle === 'scroll' ? 'scroll' : 'karaoke';
      b.classList.toggle('is-on', st.lyrics.anim === want);
    });
    $('#sr-lyr-text').hidden = lyr.mode !== 'text';
    const none = $('#sr-lyr-none');
    if (none) none.hidden = lyr.mode !== 'none';
    $('#sr-lyr-srt').hidden = lyr.mode !== 'srt';
    const songBox = $('#sr-lyr-song');
    songBox.hidden = !(st.tracks.length > 1 && lyr.mode !== 'none');

    const ta = $('#ta-lyrics');
    if (ta.value !== lyr.text) ta.value = lyr.text;

    // 어느 노래 가사인지 고르는 칩 (2곡 이상일 때만)
    const chips = $('#sr-songpick');
    chips.innerHTML = '';
    if (st.tracks.length > 1) {
      const target = targetTrack();
      st.tracks.forEach((tr, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sr-chip' + (target && target.id === tr.id ? ' is-on' : '');
        b.textContent = `${i + 1}. ${tr.displayTitle || tr.title}`;
        b.addEventListener('click', () => {
          lyr.targetId = tr.id;
          applyLyrics();
        });
        chips.appendChild(b);
      });
    }

    // 줄 수 · 안내
    const lines = L.splitLines(lyr.text);
    const info = $('#sr-lyr-count');
    const target = targetTrack();
    if (lyr.mode === 'text') {
      if (!lines.length) {
        info.textContent = '가사를 한 줄에 한 줄씩 써 보세요.';
      } else if (!target) {
        info.textContent = `${lines.length}줄 (노래를 먼저 골라 주세요)`;
      } else {
        const start0 = Math.min(lyr.lead, Math.max(0, target.duration - 2));
        const per = Math.max(0, (target.duration - start0 - Math.min(2, target.duration * 0.04)) / lines.length);
        info.textContent = `${lines.length}줄 · ${S.fmtClock(start0)}부터 ${per > 0 ? per.toFixed(1) + '초마다' : ''} 한 줄씩 나와요`
          + (per > 0 && per < 1.1 ? ' (가사가 많아 조금 빨라요)' : '');
      }
    }
    if (lyr.mode === 'srt') {
      $('#sr-srt-name').textContent = lyr.srtCues.length
        ? `${lyr.srtName} · ${lyr.srtCues.length}줄`
        : 'AI가 만든 자막이 적힌 시간에 맞춰 나와요.';
    }
    const aiStat = $('#sr-ai-status');
    if (aiStat) {
      if (lyr.srtCues.length) {
        aiStat.hidden = false;
        aiStat.textContent = lyr.mode === 'srt'
          ? `✅ 지금 이 노래 자막: ${lyr.srtName} · ${lyr.srtCues.length}줄`
          : `✅ 올린 자막: ${lyr.srtName} · ${lyr.srtCues.length}줄 (「📄 올린 SRT」를 누르면 다시 써요)`;
      } else {
        aiStat.hidden = true;
        aiStat.textContent = '';
      }
    }
  }

  /* ============================================================
     4 · 디자인 (제목 · 막대 · 색)
     ============================================================ */
  function bindDesign() {
    $('#inp-title').addEventListener('input', (e) => {
      st.title.main = e.target.value;
      draw();
    });
    const artist = $('#inp-artist');
    if (artist) {
      artist.addEventListener('input', () => {
        st.title.artist = artist.value;
        draw();
        savePrefs();
      });
    }
    bindFineSliders();
  }

  /* 미세 조정 슬라이더 — 가사 크기 · 가사 위치 · 이퀄라이저 위치 */
  const SIZE_MIN = 54, SIZE_MAX = 112, SIZE_BASE = 78;   // 78 = 100%

  function bindFineSliders() {
    bindFineSlider('#sr-size', '#sr-size-val',
      (v) => { st.lyrics.size = S.clamp(v, SIZE_MIN, SIZE_MAX); },
      (v) => `${Math.round(v / SIZE_BASE * 100)}%`);

    bindFineSlider('#sr-lyrpos', '#sr-lyrpos-val',
      (v) => { st.lyrics.y = S.clamp(v / 100, 0.25, 0.90); },
      (v) => `${Math.round(v)}%`);

    bindFineSlider('#sr-eqpos', '#sr-eqpos-val',
      (v) => { st.eq.y = S.clamp(v / 100, 0.15, 0.85); },
      (v) => `${Math.round(v)}%`);
  }

  /** 슬라이더 하나: 값 반영 + 숫자 표시 + 다시 그리기 (손을 떼면 기억) */
  function bindFineSlider(inputSel, outSel, apply, fmt) {
    const input = $(inputSel);
    const out = $(outSel);
    if (!input) return;
    const put = () => {
      const n = Number(input.value);
      apply(n);
      if (out) out.textContent = fmt(n);
    };
    input.addEventListener('input', () => { put(); draw(); });
    input.addEventListener('change', () => { put(); draw(); savePrefs(); });
  }

  function syncDesignUI() {
    const ti = $('#inp-title');
    if (ti && ti.value !== (st.title.main || '')) ti.value = st.title.main || '';
    const ar = $('#inp-artist');
    if (ar && ar.value !== (st.title.artist || '')) ar.value = st.title.artist || '';

    const size = $('#sr-size');
    if (size) {
      const v = Math.round(S.clamp(st.lyrics.size, SIZE_MIN, SIZE_MAX));
      size.value = String(v);
      const out = $('#sr-size-val');
      if (out) out.textContent = `${Math.round(v / SIZE_BASE * 100)}%`;
    }
    const lp = $('#sr-lyrpos');
    if (lp) {
      const v = Math.round(st.lyrics.y * 100);
      lp.value = String(v);
      const out = $('#sr-lyrpos-val');
      if (out) out.textContent = `${v}%`;
    }
    const ep = $('#sr-eqpos');
    if (ep) {
      const v = Math.round(st.eq.y * 100);
      ep.value = String(v);
      const out = $('#sr-eqpos-val');
      if (out) out.textContent = `${v}%`;
    }
  }

  /* ============================================================
     미리보기 재생
     ============================================================ */
  function bindPlay() {
    $('#btn-play').addEventListener('click', togglePlay);
  }

  async function togglePlay() {
    if (!st.tracks.length) {
      toast('먼저 「2. 음악」에서 노래를 골라 주세요.', 'err');
      gotoStep(2);
      return;
    }
    if (S.engine.playing) { pauseAll(); return; }
    if (playBusy) return;
    playBusy = true;
    try {
      await S.engine.resume();
      let t = st.time || 0;
      if (t >= S.tl.total - 0.2) t = 0;
      st.time = t;
      S.engine.play(t);
      startLoop();
      syncPlayUI();
    } catch (e) {
      console.error(e);
      toast('소리를 켜지 못했어요. 다시 한 번 눌러 주세요.', 'err');
    } finally {
      playBusy = false;
    }
  }

  function pauseAll() {
    st.time = S.engine.pause();
    stopLoop();
    draw();
    syncPlayUI();
  }

  function toggleStepPlay() { togglePlay(); }

  function startLoop() {
    if (rafId) return;
    const stepFn = () => {
      rafId = null;
      if (!S.engine.playing) return;          // 멈추면 rAF 를 더 걸지 않음 (발열 방지)
      rafId = requestAnimationFrame(stepFn);
      const t = S.engine.currentTime();
      st.time = t;
      S.Renderer.draw(t);
      tickTime(t);
      if (t >= S.tl.total - 0.04) endPlay();
    };
    rafId = requestAnimationFrame(stepFn);
  }

  function stopLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function endPlay() {
    S.engine.pause();
    st.time = 0;
    stopLoop();
    S.Renderer.draw(0);
    syncPlayUI();
    tickTime(0, true);
  }

  function tickTime(t, force) {
    const s = Math.floor(t);
    if (!force && s === tlSec) return;
    tlSec = s;
    $('#sr-cur').textContent = S.fmtClock(t);
  }

  function syncPlayUI() {
    const playing = !!(S.engine && S.engine.playing);
    const btn = $('#btn-play');
    btn.classList.toggle('is-on', playing);
    btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    $('#btn-play-ico').textContent = playing ? '⏸' : '▶';
    $('#btn-play-text').textContent = playing ? '멈춤' : '재생';
  }

  function bindVisibility() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (exporting) return;                // 저장은 계속 진행
        if (S.engine.playing) pauseAll();
      } else if (!exporting) {
        draw();
      }
    });
  }

  /* ============================================================
     전체 새로 그리기
     ============================================================ */
  function refreshAll() {
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    renderSongs();
    syncAspectUI();
    syncPhotoUI();
    syncDesignUI();
    syncLyricsUI();
    syncPlayUI();
    $('#sr-total').textContent = S.fmtClock(S.tl.total);
    tickTime(st.time || 0, true);
    $('#sr-hint').hidden = st.tracks.length > 0;
    draw();
  }

  /* ============================================================
     저장 설정 (다음에 또 쓸 때 기억)
     ============================================================ */
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        v: 2,
        aspect: st.aspect,
        fit: st.bg.fit,
        dim: st.bg.dim,
        anim: st.lyrics.anim,
        lead: lyr.lead,
        size: st.lyrics.size,
        lyrY: st.lyrics.y,
        eqY: st.eq.y
      }));
    } catch (e) { /* ignore */ }
  }

  function restorePrefs() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); } catch (e) { /* ignore */ }
    if (!d) return;
    if (ASPECTS[d.aspect]) st.aspect = d.aspect;
    if (d.fit === 'blur' || d.fit === 'cover') st.bg.fit = d.fit;
    if (typeof d.dim === 'number') st.bg.dim = S.clamp(d.dim, 0, 0.8);
    if (d.anim === 'scroll' || d.anim === 'karaoke') st.lyrics.anim = d.anim;
    if ([0, 5, 10, 15].includes(Number(d.lead))) lyr.lead = Number(d.lead);
    if (typeof d.size === 'number') st.lyrics.size = S.clamp(d.size, SIZE_MIN, SIZE_MAX);
    if (typeof d.lyrY === 'number') st.lyrics.y = S.clamp(d.lyrY, 0.25, 0.9);
    if (typeof d.eqY === 'number') st.eq.y = S.clamp(d.eqY, 0.15, 0.85);
  }

  /* ============================================================
     사진(썸네일) 저장
     ============================================================ */
  function bindSave() {
    $('#btn-thumb').addEventListener('click', () => {
      // 📸 사진 버튼 → 썸네일 만들기 (글씨·색·크기를 고르고 PNG로 저장)
      if (S.Thumb) S.Thumb.open();
      else saveThumbnail();
    });
    $('#btn-export').addEventListener('click', exportVideo);
    $('#btn-cancel').addEventListener('click', () => {
      if (!exporting) return;
      exporting.cancelled = true;
      setProg(100, '그만두는 중…');
      if (exporting.mode === 'rec' && exporting.rec) {
        try { exporting.rec.stop(); } catch (e) { /* ignore */ }
      }
    });
  }

  /** 썸네일에 쓸 장면: 첫 가사가 반쯤 채워진 순간 (가사가 없으면 3초 부근) */
  function thumbTime() {
    const tr = st.tracks[0];
    const c = tr && tr.cues && tr.cues.length ? tr.cues[0] : null;
    if (c && c.end > c.start) return (c.start + c.end) / 2;
    return Math.min(3, (S.tl.total || 0) * 0.15);
  }

  function saveThumbnail() {
    if (!st.tracks.length) {
      toast('먼저 「2. 음악」에서 노래를 골라 주세요.', 'err');
      gotoStep(2);
      return;
    }
    try {
      S.Renderer.setFullRes(true);
      S.Renderer.draw(thumbTime());
      S.Renderer.thumbnailBlob((blob) => {
        if (blob) {
          S.download(blob, `플리-사진-${st.aspect.replace(':', 'x')}.png`);
          toast('사진(썸네일)을 저장했어요. 다운로드 폴더를 확인하세요.', 'ok');
        } else {
          toast('사진을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err');
        }
        S.Renderer.setFullRes(false);
        fitStage();
        draw();
      });
    } catch (e) {
      console.error(e);
      S.Renderer.setFullRes(false);
      fitStage();
      draw();
      toast('사진을 만들지 못했어요.', 'err');
    }
  }

  /* ============================================================
     🎬 영상 저장 — WebCodecs + mp4-muxer 고속 저장
     ============================================================ */
  const FPS = 30;

  /* 탭이 가려져도 멈추지 않는 양보(next macrotask) */
  const nextTask = (function () {
    let channel = null;
    const queue = [];
    function ensure() {
      if (channel) return channel;
      channel = new MessageChannel();
      channel.port1.onmessage = () => { const fn = queue.shift(); if (fn) fn(); };
      return channel;
    }
    return function () {
      const ch = ensure();
      return new Promise((resolve) => { queue.push(resolve); ch.port2.postMessage(0); });
    };
  })();

  function hasFastCodecs() {
    try {
      return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
        && typeof AudioData !== 'undefined' && typeof self.Mp4Muxer !== 'undefined';
    } catch (e) { return false; }
  }

  function setProgressUI(on) {
    const bar = $('#sr-actions');
    bar.classList.toggle('is-busy', !!on);
    $('#sr-progbar').hidden = !on;
    if (on) setProg(0, '준비 중…');
  }

  function setProg(pct, note) {
    const p = S.clamp(pct, 0, 100);
    const fill = $('#sr-bar-fill');
    if (fill) fill.style.width = p.toFixed(1) + '%';
    const bar = $('#sr-bar');
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(p)));
    const pctEl = $('#sr-prog-pct');
    if (pctEl) pctEl.textContent = Math.round(p) + '%';
    if (note) {
      const n = $('#sr-prog-note');
      if (n) n.textContent = note;
    }
  }

  async function audioCodecWorks(codec, sampleRate, numberOfChannels, bitrate) {
    if (typeof AudioEncoder === 'undefined') return false;
    const cfg = { codec, sampleRate, numberOfChannels, bitrate };
    try {
      const sup = await AudioEncoder.isConfigSupported(cfg);
      if (!sup || !sup.supported) return false;
    } catch (e) { return false; }
    return new Promise((resolve) => {
      let done = false, enc = null;
      const finish = (ok) => {
        if (done) return;
        done = true;
        try { if (enc && enc.state !== 'closed') enc.close(); } catch (e) { /* ignore */ }
        resolve(ok);
      };
      try {
        enc = new AudioEncoder({ output: () => finish(true), error: () => finish(false) });
        enc.configure(cfg);
        const n = 1024;
        const data = new Float32Array(n * numberOfChannels);
        const ad = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: n, numberOfChannels, timestamp: 0, data });
        enc.encode(ad);
        ad.close();
        enc.flush().then(() => finish(true)).catch(() => finish(false));
        setTimeout(() => finish(false), 2000);
      } catch (e) { finish(false); }
    });
  }

  async function pickAudioCodec(sampleRate, channels) {
    if (await audioCodecWorks('mp4a.40.2', sampleRate, channels, 192000)) {
      return { mux: 'aac', enc: 'mp4a.40.2', bitrate: 192000 };
    }
    if (sampleRate === 48000 && await audioCodecWorks('opus', 48000, channels, 128000)) {
      return { mux: 'opus', enc: 'opus', bitrate: 128000 };
    }
    return null;
  }

  async function pickVideoCodec(W, H, bitrate) {
    const codecs = ['avc1.4d002a', 'avc1.640028', 'avc1.42E01E', 'avc1.42001f', 'avc1.4d0032'];
    for (const codec of codecs) {
      try {
        const sup = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate, framerate: FPS, avc: { format: 'avc' } });
        if (sup && sup.supported) return codec;
      } catch (e) { /* next */ }
    }
    return null;
  }

  /** 곡들을 오프라인으로 섞어 실제 재생과 같은 소리를 만든다 */
  async function renderMixOffline(range) {
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC) throw new Error('OfflineAudioContext 없음');
    const sr = 48000;
    const dur = Math.max(0.1, range.to - range.from);
    const octx = new AC(2, Math.ceil(dur * sr), sr);
    const master = octx.createGain();
    master.gain.value = 1;
    master.connect(octx.destination);

    const tl = S.tl, list = st.tracks, cf = tl.cf || 0;
    list.forEach((tr, i) => {
      if (!tr.buffer) return;
      const ts = tl.starts[i];
      const durTr = tr.duration || tr.buffer.duration;
      const a = Math.max(range.from, ts);
      const b = Math.min(range.to, ts + durTr);
      if (b - a < 0.005) return;
      const src = octx.createBufferSource();
      src.buffer = tr.buffer;
      const g = octx.createGain();
      src.connect(g); g.connect(master);
      const t0 = a - range.from;
      const t1 = b - range.from;
      const ls = a - ts;
      const fi = i > 0 ? cf : 0;
      const fo = i < list.length - 1 ? cf : 0;
      let v = 1;
      if (fi > 0 && ls < fi) v = Math.max(0.0001, ls / fi);
      g.gain.setValueAtTime(v, 0);
      if (fi > 0 && ls < fi) g.gain.linearRampToValueAtTime(1, t0 + (fi - ls));
      if (fo > 0) {
        const fadeStart = ts + durTr - fo;
        if (fadeStart < b) {
          const at = Math.max(t0, fadeStart - range.from);
          g.gain.setValueAtTime(Math.max(0.0001, 1 - (at - (fadeStart - range.from)) / fo), at);
          g.gain.linearRampToValueAtTime(0.0001, t1);
        }
      }
      try { src.start(t0, ls, b - a); } catch (e) { /* ignore */ }
    });

    const rendered = await octx.startRendering();
    const ch0 = rendered.getChannelData(0);
    const ch1 = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : null;
    const mono = new Float32Array(rendered.length);
    for (let i = 0; i < mono.length; i++) mono[i] = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
    return { buffer: rendered, mono, sampleRate: rendered.sampleRate };
  }

  /** 섞은 소리의 스펙트럼을 미리 계산해 막대가 실제 재생처럼 움직이게 */
  function buildSpectrum(mono, sampleRate) {
    const N = 2048, HALF = N / 2, BITS = 11;
    const re = new Float32Array(N), im = new Float32Array(N);
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    const rev = new Uint16Array(N);
    for (let i = 0; i < N; i++) {
      let x = i, r = 0;
      for (let b = 0; b < BITS; b++) { r = (r << 1) | (x & 1); x >>= 1; }
      rev[i] = r;
    }
    const cosT = new Float32Array(HALF), sinT = new Float32Array(HALF);
    for (let k = 0; k < HALF; k++) {
      cosT[k] = Math.cos((-2 * Math.PI * k) / N);
      sinT[k] = Math.sin((-2 * Math.PI * k) / N);
    }
    const freq = new Uint8Array(HALF);
    const wave = new Uint8Array(N);
    const SM = 0.62;
    let last = -1;

    return {
      at(t) {
        if (t === last) return { freq, wave, live: true };
        last = t;
        const start = Math.round(t * sampleRate) - (N >> 1);
        for (let i = 0; i < N; i++) {
          const s = mono[start + i] || 0;
          const j = rev[i];
          re[j] = s * win[i];
          im[j] = 0;
        }
        for (let size = 2; size <= N; size <<= 1) {
          const half = size >> 1, stepv = N / size;
          for (let i = 0; i < N; i += size) {
            for (let j = 0, kk = 0; j < half; j++, kk += stepv) {
              const c = cosT[kk], s = sinT[kk];
              const ar = re[i + j + half], ai = im[i + j + half];
              const tr = c * ar - s * ai, ti = c * ai + s * ar;
              const ur = re[i + j], ui = im[i + j];
              re[i + j] = ur + tr; im[i + j] = ui + ti;
              re[i + j + half] = ur - tr; im[i + j + half] = ui - ti;
            }
          }
        }
        for (let k = 0; k < HALF; k++) {
          const mag = (Math.sqrt(re[k] * re[k] + im[k] * im[k]) * 2) / N;
          const db = 20 * Math.log10(mag + 1e-9);
          let v = ((db + 88) / 76) * 255;
          v = v < 0 ? 0 : v > 255 ? 255 : v;
          freq[k] = k === 0 ? v : freq[k] * SM + v * (1 - SM);
        }
        for (let i = 0; i < N; i++) {
          const s = mono[start + i] || 0;
          const v = Math.round(128 + s * 127);
          wave[i] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
        return { freq, wave, live: true };
      }
    };
  }

  function exportFileName(ext) {
    const first = st.tracks[0];
    const typed = String(st.title.main || '').split('\n').map((s) => s.trim()).find(Boolean);
    const base = typed || (first ? (first.displayTitle || first.title) : '') || '플리';
    const slug = String(base).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    return `플리-${st.aspect.replace(':', 'x')}-${slug}.${ext}`;
  }

  /** 화면을 한 장씩 그려 H.264 + AAC MP4 로 만든다 (재생 대기 없음) */
  async function runFastExport() {
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    const W = A.w, H = A.h;
    const range = { from: 0, to: S.tl.total };
    const duration = Math.max(0.1, range.to - range.from);
    const bitrate = st.aspect === '9:16' ? 9000000 : st.aspect === '1:1' ? 7000000 : 8000000;

    setProg(2, '음악을 담을 준비 중…');
    let mix = null;
    try { mix = await renderMixOffline(range); }
    catch (e) { console.warn('[senior export] offline mix failed', e); mix = null; }
    if (!exporting || exporting.cancelled) return null;

    const needAudio = st.tracks.some((t) => t.buffer);
    let acodec = null;
    if (mix) acodec = await pickAudioCodec(mix.sampleRate, mix.buffer.numberOfChannels);
    if (needAudio && (!mix || !acodec)) return null;

    const codec = await pickVideoCodec(W, H, bitrate);
    if (!codec) return null;
    if (!exporting || exporting.cancelled) return null;

    const muxerOptions = {
      target: new self.Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width: W, height: H },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    };
    if (acodec && mix) {
      muxerOptions.audio = { codec: acodec.mux, sampleRate: mix.sampleRate, numberOfChannels: mix.buffer.numberOfChannels };
    }
    const muxer = new self.Mp4Muxer.Muxer(muxerOptions);

    let encErr = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta); } catch (e) { encErr = encErr || e; } },
      error: (e) => { encErr = e; }
    });
    videoEncoder.configure({ codec, width: W, height: H, bitrate, framerate: FPS, avc: { format: 'avc' } });

    const spec = mix ? buildSpectrum(mix.mono, mix.sampleRate) : null;
    let frameTime = 0;
    S.engine.levelOverride = () => (spec ? spec.at(frameTime) : null);

    S.Renderer.setFullRes(true);
    const cv = S.Renderer.getCanvas();
    const totalFrames = Math.max(1, Math.round(duration * FPS));

    try {
      for (let i = 0; i < totalFrames; i++) {
        if (!exporting || exporting.cancelled || encErr) break;
        let guard = 0;
        while (videoEncoder.encodeQueueSize >= 4 && !exporting.cancelled && !encErr && guard < 4000) {
          await nextTask(); guard++;
        }
        if (!exporting || exporting.cancelled || encErr) break;

        frameTime = i / FPS;
        S.Renderer.draw(range.from + frameTime);
        const frame = new VideoFrame(cv, {
          timestamp: Math.round((i * 1000000) / FPS),
          duration: Math.round(1000000 / FPS)
        });
        try { videoEncoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 }); }
        finally { frame.close(); }

        if (i % 4 === 0 || i === totalFrames - 1) {
          setProg(4 + (i / totalFrames) * 82, `영상 만드는 중 ${i + 1}/${totalFrames}`);
          await nextTask();
        }
      }
      if (!exporting || exporting.cancelled) return null;
      if (encErr) throw encErr;
      await videoEncoder.flush();
    } finally {
      try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch (e) { /* ignore */ }
      S.engine.levelOverride = null;
      S.Renderer.setFullRes(false);
      fitStage();
      draw();
    }

    // ---------- 음악 담기 ----------
    if (acodec && mix) {
      setProg(88, '음악을 담는 중…');
      let aErr = null;
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => { try { muxer.addAudioChunk(chunk, meta); } catch (e) { aErr = aErr || e; } },
        error: (e) => { aErr = e; }
      });
      audioEncoder.configure({
        codec: acodec.enc, sampleRate: mix.sampleRate,
        numberOfChannels: mix.buffer.numberOfChannels, bitrate: acodec.bitrate
      });
      const buf = mix.buffer;
      const numCh = buf.numberOfChannels, rate = buf.sampleRate, total = buf.length;
      const CH = 4096;
      for (let at = 0; at < total; at += CH) {
        if (!exporting || exporting.cancelled || aErr) break;
        const n = Math.min(CH, total - at);
        if (n < 128) break;
        const planar = new Float32Array(n * numCh);
        for (let ch = 0; ch < numCh; ch++) planar.set(buf.getChannelData(ch).subarray(at, at + n), ch * n);
        const ad = new AudioData({
          format: 'f32-planar', sampleRate: rate, numberOfFrames: n,
          numberOfChannels: numCh, timestamp: Math.round((at / rate) * 1000000), data: planar
        });
        try { audioEncoder.encode(ad); } finally { ad.close(); }
        if (at % (CH * 40) === 0) {
          setProg(88 + (at / total) * 10, '음악을 담는 중…');
          await nextTask();
        }
      }
      if (aErr) throw aErr;
      await audioEncoder.flush();
      try { if (audioEncoder.state !== 'closed') audioEncoder.close(); } catch (e) { /* ignore */ }
    }

    if (!exporting || exporting.cancelled) return null;

    setProg(99, '파일을 마무리하는 중…');
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    if (!blob || blob.size < 1024) throw new Error('빈 MP4 파일');
    return blob;
  }

  /* ---------- 예비 저장: 실시간 녹화 (WebCodecs 없는 브라우저) ---------- */
  function pickMime() {
    const list = [
      { mime: 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"', ext: 'mp4' },
      { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
      { mime: 'video/webm;codecs="vp9,opus"', ext: 'webm' },
      { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' }
    ];
    if (typeof MediaRecorder === 'undefined') return null;
    for (const c of list) {
      try { if (MediaRecorder.isTypeSupported(c.mime)) return c; } catch (e) { /* ignore */ }
    }
    return { mime: '', ext: 'webm' };
  }

  function startRecExport() {
    return new Promise(async (resolve) => {
      const chosen = pickMime();
      if (!chosen) { toast('이 브라우저에서는 영상 저장을 할 수 없어요. 크롬을 써 주세요.', 'err'); resolve(null); return; }
      const cv = S.Renderer.getCanvas();
      try { await S.engine.resume(); } catch (e) { /* ignore */ }

      S.Renderer.setFullRes(true);
      S.Renderer.draw(0);
      let canvasStream;
      try { canvasStream = cv.captureStream(30); }
      catch (e) {
        S.Renderer.setFullRes(false); fitStage(); draw();
        toast('화면 녹화를 시작할 수 없어요.', 'err'); resolve(null); return;
      }
      const audioStream = S.engine.getRecordStream();
      const stream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...audioStream.getAudioTracks()
      ]);
      const options = {
        videoBitsPerSecond: st.aspect === '9:16' ? 10000000 : 8000000,
        audioBitsPerSecond: 192000
      };
      if (chosen.mime) options.mimeType = chosen.mime;

      let rec;
      try { rec = new MediaRecorder(stream, options); }
      catch (e) {
        try { rec = new MediaRecorder(stream); }
        catch (e2) {
          stream.getTracks().forEach((t) => t.stop());
          S.Renderer.setFullRes(false); fitStage(); draw();
          toast('녹화를 시작할 수 없어요.', 'err'); resolve(null); return;
        }
      }

      const chunks = [];
      const filename = exportFileName(chosen.ext);
      exporting = { mode: 'rec', rec, stream, chunks, cancelled: false };

      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
        S.engine.pause();
        S.Renderer.setFullRes(false);
        fitStage(); draw(); syncPlayUI();
        const cancelled = !exporting || exporting.cancelled;
        exporting = null;
        stopLoop();
        if (cancelled) { resolve({ cancelled: true }); return; }
        const blob = new Blob(chunks, { type: chosen.mime || 'video/webm' });
        resolve(blob.size > 800 ? { blob, filename } : null);
      };

      st.time = 0;
      S.engine.play(0);
      startLoop();
      const startedAt = performance.now();
      const total = Math.max(0.1, S.tl.total);
      const tick = setInterval(() => {
        const t = Math.min(total, (performance.now() - startedAt) / 1000);
        setProg((t / total) * 99, '영상 녹화하는 중… 이 화면을 닫지 마세요');
        if (t >= total) clearInterval(tick);
      }, 200);
      rec.start(1000);
    });
  }

  /* ---------- 저장 시작 ---------- */
  async function exportVideo() {
    if (exporting) return;
    if (!st.tracks.length) {
      toast('먼저 「2. 음악」에서 노래를 골라 주세요.', 'err');
      gotoStep(2);
      return;
    }
    S.recalc();
    if (S.tl.total < 1) { toast('노래가 너무 짧아요. 다른 노래를 골라 주세요.', 'err'); return; }
    if (S.engine.playing) pauseAll();
    $('#sr-done').hidden = true;

    setProgressUI(true);
    exporting = { mode: 'fast', cancelled: false };

    let out = null;
    let lastErr = null;
    if (hasFastCodecs()) {
      try {
        const blob = await runFastExport();
        if (blob) out = { blob, filename: exportFileName('mp4') };
      } catch (e) {
        console.warn('[senior export] fast path failed → 예비 저장', e);
        lastErr = e;
        out = null;
      }
    }
    if (out && out.blob) { finishExport(out); return; }
    if (exporting && exporting.cancelled) { finishCancel(); return; }
    if (!hasFastCodecs() || lastErr) {
      // 고속 저장을 못 쓰면 실시간 녹화로 저장한다
      toast('이 브라우저는 빠른 저장을 못 써서 녹화로 저장해요.', 'err');
    }
    const rec = await startRecExport();
    if (exporting) exporting = null;
    if (rec && rec.blob) { finishExport(rec); return; }
    if (rec && rec.cancelled) { finishCancel(); return; }
    setProgressUI(false);
    toast('영상을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err');
  }

  function finishExport(out) {
    exporting = null;
    setProgressUI(false);
    S.download(out.blob, out.filename);
    const mb = (out.blob.size / 1048576).toFixed(1);
    $('#sr-done-file').textContent = `${out.filename} (${mb}MB)`;
    $('#sr-done').hidden = false;
    gotoStep(4);
    const panel = $('#sr-panel');
    if (panel) panel.scrollTop = panel.scrollHeight;   // 저장 완료 안내가 보이게
    toast(`영상 저장 완료! (${mb}MB) 다운로드 폴더를 확인하세요.`, 'ok');
  }

  function finishCancel() {
    exporting = null;
    setProgressUI(false);
    setProg(0, '준비 중…');
    toast('저장을 그만두었어요.');
  }

  /* ============================================================
     그 밖
     ============================================================ */
  window.addEventListener('keydown', (e) => {
    const el = e.target;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || el.isContentEditable) return;
    if (e.code === 'Space') { e.preventDefault(); toggleStepPlay(); }
  });
})();
