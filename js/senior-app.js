/* ============================================================
   senior-app.js — 🎵 뮤직공방 (어르신용 쉬운 화면)
   버튼식 화면 전환: 홈(미리보기 + 큰 버튼 4개) ↔ 배경·제목 / 음악 / 가사 / 디자인
   + 👁 미리보기 전용 페이지: 크게보기·시크바·가사 수정·영상 저장
   기존 plstudio 의 render.js · audio.js · lyrics.js 엔진을 그대로 씁니다.
   ============================================================ */
(function () {
  'use strict';
  const S = window.SPS;
  const L = S.Lyrics;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const st = S.state;

  const PREFS_KEY = 'pls.musicroom.prefs.v1';
  const PROMPT_KEY = 'pls.musicroom.prompt.v1';
  const THEME_KEY = 'pls.senior.theme';

  const ASPECTS = {
    '16:9': { w: 1920, h: 1080, name: '가로 169' },
    '1:1': { w: 1080, h: 1080, name: '정사각형 11' },
    '9:16': { w: 1080, h: 1920, name: '세로 916' }
  };

  /* 제목 자리 템플릿 — 영상 높이의 어디에 놓을지 */
  const TPL_Y = { top: 0.17, center: 0.44, bottom: 0.84 };
  const PHOTO_MAX = 24;

  /* 가사 설정: 어느 곡에 어떤 방식으로 넣을지 */
  const lyr = { mode: 'none', targetId: null, text: '', lead: 5, srtName: '', srtCues: [] };

  let rafId = null;
  let exporting = null;
  let playBusy = false;
  let tlSec = -1;
  let pvOpen = false;
  let seekDrag = false;
  let seekResume = false;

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
    bindAspect();
    bindPhoto();
    bindStageGestures();
    bindSongs();
    bindLyrics();
    bindDesign();
    bindTitle();
    bindPlay();
    bindPreview();
    bindHome();
    bindVisibility();
    guardKeyboardOnDrag();

    restorePrefs();
    restorePrompt();
    S.recalc();
    S.Renderer.resize();          // 기억해 둔 화면 비율(9:16 등)로 캔버스도 맞춘다
    refreshAll();
    fitStage();
    draw();

    window.addEventListener('resize', fitActive);
    window.addEventListener('orientationchange', () => setTimeout(fitActive, 250));
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => fitActive());
      ro.observe($('#sr-stage'));
      const pv = $('#pv-stage');
      if (pv) ro.observe(pv);
    }
    window.addEventListener('beforeunload', (e) => {
      if (exporting) { e.preventDefault(); e.returnValue = ''; }
    });

    // 미리보기 주소(#preview)로 들어왔으면 그대로 열어 준다 (자료는 없으니 안내만)
    if (location.hash === '#preview') {
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
    }

    drawWhenFontReady();
  }

  /** 뮤직공방의 기본값 */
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
    st.bg = {
      imageId: null, fit: 'cover', dim: 0.25,
      kenBurns: true, scale: 1, x: 0, y: 0,
      photos: [],            // 여러 장 사진 (4초마다 · 페이드)
      photoDur: 4,
      fadeOn: true,
      fade: 0.7
    };
    st.eq = { style: 'center', color: '#ffffff', opacity: 0.88, y: 0.5, sensitivity: 1 };
    st.lyrics = {
      anim: 'karaoke', koColor: '#ffffff', enColor: '', karaokeColor: '#ffe066',
      karaokeSpeed: 1, font: 'dandi', style: 'shadow', size: 78, y: 0.72,
      strict: true               // 지금 부르는 줄만 (전주·간주에는 가사 숨김)
    };
    st.title = {
      main: '', sub: '', artist: '', nowPlaying: false, credits: [],
      font: 'dandi', size: 100, artistSize: 32, color: '#ffffff',
      pos: 'top', tpl: 'top', posY: TPL_Y.top
    };
    st.time = 0;
  }

  function drawWhenFontReady() {
    if (!document.fonts || !document.fonts.load) return;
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
     화면 전환 — 홈 ↔ 배경·제목 · 음악 · 가사 · 디자인 (버튼식)
     ============================================================ */
  const VIEWS = ['bg', 'music', 'lyrics', 'design'];
  let curView = 'home';

  function bindHome() {
    const open = { bg: '#btn-open-bg', music: '#btn-open-music', lyrics: '#btn-open-lyrics', design: '#btn-open-design' };
    Object.keys(open).forEach((k) => {
      const b = $(open[k]);
      if (b) b.addEventListener('click', () => showView(k));
    });
    VIEWS.forEach((k) => {
      const back = $('#btn-' + k + '-back');
      const ok = $('#btn-' + k + '-ok');
      if (back) back.addEventListener('click', () => showView('home'));
      if (ok) ok.addEventListener('click', () => showView('home'));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || pvOpen || curView === 'home') return;
      if ($('.sr-ai-modal.is-open')) return;
      showView('home');
    });
  }

  function showView(name) {
    curView = name === 'home' ? 'home' : name;
    const home = $('#view-home');
    if (home) home.hidden = name !== 'home';
    VIEWS.forEach((k) => {
      const el = $('#view-' + k);
      if (el) el.hidden = name !== k;
    });
    blurFields();
    if (name === 'home') {
      syncHomeBadges();
      fitStage();
      draw();
      syncSeekBar(st.time || 0);
    } else {
      refreshAll();
      const el = $('#view-' + name);
      const body = el && el.querySelector('.sr-view-body');
      if (body) body.scrollTop = 0;
    }
  }

  /** 홈 큰 버튼 4개의 요약 배지 */
  function syncHomeBadges() {
    const bg = $('#badge-bg');
    if (bg) {
      const n = (st.bg.photos || []).length;
      const hasTitle = !!(st.title.main || '').trim();
      bg.textContent = n
        ? `사진 ${n}장${hasTitle ? ' · 제목' : ''}`
        : (hasTitle ? '사진 없음 · 제목' : '사진 없음');
    }
    const mu = $('#badge-music');
    if (mu) {
      mu.textContent = st.tracks.length
        ? `${st.tracks.length}곡 · ${S.fmtClock(S.tl.total)}`
        : '음악 없음';
    }
    const ly = $('#badge-lyrics');
    if (ly) {
      if (lyr.mode === 'srt' && lyr.srtCues.length) ly.textContent = `SRT ${lyr.srtCues.length}줄`;
      else if (lyr.mode === 'text') ly.textContent = `${L.splitLines(lyr.text).length}줄`;
      else ly.textContent = '가사 없음';
    }
    const dz = $('#badge-design');
    if (dz) {
      const eqName = { center: '중앙 막대', wave: '하단 웨이브', ring: '원형 링', line: '미니멀 라인', off: '이퀄 끔' };
      const anim = st.lyrics.anim === 'scroll' ? '위로 스크롤' : '노래방';
      dz.textContent = `${eqName[st.eq.style] || '중앙 막대'} · ${anim}`;
    }
  }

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
  function pickOne(btn, group) {
    if (!btn) return;
    const box = group || btn.parentElement;
    $$('.is-on', box).forEach((b) => {
      b.classList.remove('is-on');
      b.setAttribute('aria-pressed', 'false');
    });
    btn.classList.add('is-on');
    btn.setAttribute('aria-pressed', 'true');
  }

  /* ============================================================
     화면 크기 / 테마
     ============================================================ */
  function sizeShell(stageSel, shellSel) {
    const stage = $(stageSel);
    const shell = $(shellSel);
    if (!stage || !shell) return 0;
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    // 홈의 미리보기 상자는 영상 비율 그대로 (위아래 검은 여백 없이)
    if (stageSel === '#sr-stage') stage.style.aspectRatio = A.w + ' / ' + A.h;
    const cs = getComputedStyle(stage);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const aw = Math.max(120, stage.clientWidth - padX - 2);
    const ah = Math.max(90, stage.clientHeight - padY - 2);
    const ar = A.w / A.h;
    let w = aw, h = w / ar;
    if (h > ah) { h = ah; w = h * ar; }
    shell.style.width = Math.floor(w) + 'px';
    shell.style.height = Math.floor(h) + 'px';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const need = (Math.floor(w) * dpr) / (S.Renderer.W || 1920);
    S.Renderer.setDisplayScale(Math.min(1, Math.max(0.3, need)));
    return w;
  }

  function fitStage() { sizeShell('#sr-stage', '#sr-shell'); }
  function fitPv() { sizeShell('#pv-stage', '#pv-shell'); }
  function fitActive() { if (pvOpen) fitPv(); else fitStage(); }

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
     화면 비율 (상단)
     ============================================================ */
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
    fitActive();
    draw();
    syncAspectUI();
    savePrefs();
  }

  function syncAspectUI() {
    $$('[data-aspect]').forEach((b) => {
      const on = b.dataset.aspect === st.aspect;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    fitActive();
  }

  /* ============================================================
     1 · 배경 사진 (여러 장 · 4초 · 페이드 · 팬앤줌)
     ============================================================ */
  function bindPhoto() {
    const input = $('#file-photo');
    $('#btn-photo').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.value = '';
      if (files.length) await addPhotos(files);
    });

    $('#btn-fade').addEventListener('click', (e) => {
      st.bg.fadeOn = !st.bg.fadeOn;
      e.currentTarget.classList.toggle('is-on', st.bg.fadeOn);
      e.currentTarget.setAttribute('aria-pressed', st.bg.fadeOn ? 'true' : 'false');
      draw();
      savePrefs();
    });
    $('#btn-ken').addEventListener('click', (e) => {
      st.bg.kenBurns = !st.bg.kenBurns;
      e.currentTarget.classList.toggle('is-on', st.bg.kenBurns);
      e.currentTarget.setAttribute('aria-pressed', st.bg.kenBurns ? 'true' : 'false');
      draw();
      savePrefs();
    });
    $('#btn-bg-fitreset').addEventListener('click', () => resetBgView());

    // 배경 어둡기
    bindSlider('#sr-dim', '#sr-dim-val',
      (v) => { st.bg.dim = S.clamp(v, 0, 0.8); },
      (v) => Math.round(v * 100) + '%');
  }

  async function addPhotos(files) {
    const list = files.filter((f) => /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(f.name || ''));
    if (!list.length) { toast('사진 파일(사진첩)을 골라 주세요.', 'err'); return; }
    const room = PHOTO_MAX - (st.bg.photos || []).length;
    if (room <= 0) { toast(`사진은 ${PHOTO_MAX}장까지 넣을 수 있어요.`, 'err'); return; }
    const use = list.slice(0, room);
    const wasEmpty = !st.bg.photos.length;
    let ok = 0;
    for (const file of use) {
      const rec = await loadImage(file);
      if (!rec) continue;
      S.images.set(rec.id, rec);
      st.bg.photos.push(rec.id);
      ok++;
    }
    if (!ok) { toast('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.', 'err'); return; }
    if (st.bg.photos.length) st.bg.imageId = st.bg.photos[0];
    if (wasEmpty) { st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0; }
    syncPhotoUI();
    draw();
    toast(ok === 1 ? '사진 1장을 넣었어요.' : `사진 ${ok}장을 넣었어요.`, 'ok');
  }

  function loadImage(file) {
    return new Promise((resolve) => {
      let url = null;
      try { url = URL.createObjectURL(file); } catch (e) { resolve(null); return; }
      const im = new Image();
      im.onload = () => {
        resolve({ id: S.uid(), name: file.name || '사진', url, img: im, w: im.naturalWidth, h: im.naturalHeight });
      };
      im.onerror = () => {
        try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
        console.warn('[musicroom] photo failed', file && file.name);
        resolve(null);
      };
      im.src = url;
    });
  }

  function removePhoto(id) {
    const i = st.bg.photos.indexOf(id);
    if (i < 0) return;
    st.bg.photos.splice(i, 1);
    dropImage(id);
    st.bg.imageId = st.bg.photos[0] || null;
    syncPhotoUI();
    draw();
    savePrefs();
  }

  function dropImage(id) {
    const rec = S.images.get(id);
    if (!rec) return;
    S.Renderer.forgetImage(id);
    S.images.delete(id);
    try { URL.revokeObjectURL(rec.url); } catch (e) { /* ignore */ }
    st.tracks.forEach((t) => { if (t.bgImageId === id) t.bgImageId = null; });
  }

  function renderFrames() {
    const wrap = $('#sr-frames');
    if (!wrap) return;
    wrap.innerHTML = '';
    (st.bg.photos || []).forEach((id, i) => {
      const rec = S.images.get(id);
      if (!rec) return;
      const box = document.createElement('div');
      box.className = 'sr-frame';
      box.innerHTML = `<img alt="" src="${rec.url}"><span class="n">${i + 1}</span>` +
        `<button class="x" type="button" aria-label="${i + 1}번 사진 빼기">✕</button>`;
      box.querySelector('.x').addEventListener('click', () => removePhoto(id));
      wrap.appendChild(box);
    });
    // 사진이 있으면 큰 「고르기」 버튼 대신 사진 옆에 작은 ＋ 칸만 (사진만 깔끔하게)
    if (st.bg.photos && st.bg.photos.length) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'sr-frame sr-frame-add';
      add.setAttribute('aria-label', '사진 더 넣기');
      add.innerHTML = '<span>＋</span><small>더 넣기</small>';
      add.addEventListener('click', () => $('#file-photo').click());
      wrap.appendChild(add);
    }
  }

  function syncPhotoUI() {
    const n = (st.bg.photos || []).length;
    renderFrames();
    const pick = $('#btn-photo');
    if (pick) pick.hidden = n > 0;          // 사진이 있으면 사진만 보이게
    const fade = $('#btn-fade');
    if (fade) {
      fade.classList.toggle('is-on', !!st.bg.fadeOn);
      fade.setAttribute('aria-pressed', st.bg.fadeOn ? 'true' : 'false');
    }
    const ken = $('#btn-ken');
    if (ken) {
      ken.classList.toggle('is-on', !!st.bg.kenBurns);
      ken.setAttribute('aria-pressed', st.bg.kenBurns ? 'true' : 'false');
    }
    const dim = $('#sr-dim');
    if (dim) {
      dim.value = String(st.bg.dim);
      const dv = $('#sr-dim-val');
      if (dv) dv.textContent = Math.round(st.bg.dim * 100) + '%';
    }
    syncHomeBadges();
  }

  /* ============================================================
     배경 사진 확대 · 축소 · 위치 (핀치줌 · 끌기 · 휠)
     ============================================================ */
  function hasPhoto() { return !!(st.bg.photos && st.bg.photos.length); }

  function bgScaleRange() { return [0.4, 3]; }

  /** 사진을 밀었을 때 가장자리가 보이지 않는 한도 */
  function bgOffsetBounds() {
    const id = (st.bg.photos && st.bg.photos[0]) || st.bg.imageId;
    const rec = id ? S.images.get(id) : null;
    const W = (S.Renderer && S.Renderer.W) || 1920;
    const H = (S.Renderer && S.Renderer.H) || 1080;
    if (!rec || !rec.img || !rec.img.naturalWidth) return { x: 0.5, y: 0.5 };
    const iw = rec.img.naturalWidth, ih = rec.img.naturalHeight;
    const us = S.clamp(st.bg.scale || 1, 0.4, 3);
    if (us >= 1 && st.bg.fit !== 'blur') {
      const sc = Math.max(W / iw, H / ih) * us;
      return { x: Math.max(0, (iw * sc - W) / 2 / W), y: Math.max(0, (ih * sc - H) / 2 / H) };
    }
    const sc = Math.min(W / iw, H / ih) * us;
    return {
      x: Math.max(0, (W - iw * sc) / 2 / W),
      y: Math.max(0, (H - ih * sc) / 2 / H)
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

  /** 입력칸에 포커스가 남아 있을 때 생기는 키패드를 확실히 내린다 */
  function blurFields() {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.blur) a.blur();
  }

  /** 미리보기를 두 손가락으로 벌리면 커지고, 끌면 옮겨진다 (줄이기도 된다) */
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
      blurFields();                       // 드래그 뒤에 키패드가 올라오지 않게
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
        });
      } else if (mode === 'pinch' && pts.size >= 2) {
        const s = stats();
        const want = S.clamp(base.scale * (s.dist / Math.max(1, base.dist)), bgScaleRange()[0], bgScaleRange()[1]);
        const k = want / Math.max(0.0001, base.scale);
        setBgView({
          scale: want,
          x: k * base.x + (1 - k) * (base.cx - 0.5) + (s.cx - base.cx),
          y: k * base.y + (1 - k) * (base.cy - 0.5) + (s.cy - base.cy)
        });
      }
    });

    const release = (ev) => {
      if (!pts.has(ev.pointerId)) return;
      pts.delete(ev.pointerId);
      try { stage.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      if (!pts.size) { end(); blurFields(); return; }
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
      });
    }, { passive: false });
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
    const copy = $('#btn-ts-copy');
    if (copy) {
      copy.addEventListener('click', async () => {
        const text = timeStampText();
        if (!text) { toast('먼저 노래를 골라 주세요.', 'err'); return; }
        const ok = await S.copyText(text);
        toast(ok ? '타임스탬프를 복사했어요. 유튜브 설명란에 붙여넣으세요.' : '복사가 막혔어요. 목록을 길게 눌러 직접 복사해 주세요.', ok ? 'ok' : 'err');
      });
    }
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
        console.error('[musicroom] decode failed', f && f.name, e);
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
        `<button class="del" type="button" aria-label="${i + 1}번 노래 지우기">✕</button>`;
      li.querySelector('.del').addEventListener('click', () => removeSong(tr.id));
      wrap.appendChild(li);
    });
    const emptySong = $('#sr-songs-empty');
    if (emptySong) emptySong.hidden = st.tracks.length > 0;
    const sum = $('#sr-songsum');
    if (st.tracks.length) {
      sum.hidden = false;
      sum.textContent = `${st.tracks.length}곡 · 모두 ${S.fmtClock(S.tl.total)}`;
    } else {
      sum.hidden = true;
    }
    renderTimeStamps();
  }

  /** 곡별 시작 시간 — 유튜브 설명란에 그대로 붙일 수 있게 */
  function timeStampText() {
    if (!st.tracks.length) return '';
    return st.tracks.map((tr, i) => {
      const s = Math.max(0, Math.round(S.tl.starts[i] || 0));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
      const p = (n) => String(n).padStart(2, '0');
      const clock = h > 0 ? `${h}:${p(m)}:${p(ss)}` : `${m}:${p(ss)}`;
      return `${clock} ${tr.displayTitle || tr.title}`;
    }).join('\n');
  }

  function renderTimeStamps() {
    const box = $('#sr-ts');
    const pre = $('#sr-ts-list');
    if (!box || !pre) return;
    const text = timeStampText();
    box.hidden = !text;
    pre.textContent = text;
  }

  /* ============================================================
     3 · 가사 (프롬프트 · SRT · 직접 쓰기)
     ============================================================ */
  function bindLyrics() {
    restorePrompt();
    bindPrompt();
    bindSrtFile();
    bindLyricCheck();

    $$('[data-lmode]').forEach((b) => {
      b.addEventListener('click', () => {
        const want = b.dataset.lmode;
        if (want === 'srt' && !lyr.srtCues.length) {
          toast('먼저 「📂 SRT 파일」로 자막 파일을 골라 주세요.', 'err');
          return;
        }
        if (want !== 'none' && !st.tracks.length) {
          toast('먼저 「🎵 음악」에서 노래를 골라 주세요.', 'err');
          return;
        }
        lyr.mode = want;
        syncLyricsUI();
        applyLyrics();
        savePrefs();
      });
    });

    const ta = $('#ta-lyrics');
    if (ta) {
      ta.addEventListener('input', () => {
        lyr.text = ta.value;
        applyLyrics();
      });
    }

    $$('[data-lead]').forEach((b) => {
      b.addEventListener('click', () => {
        pickOne(b);
        lyr.lead = Number(b.dataset.lead) || 0;
        applyLyrics();
        savePrefs();
      });
    });
  }

  function restorePrompt() {
    const ta = $('#ta-ai-prompt');
    if (!ta) return;
    let saved = '';
    try { saved = localStorage.getItem(PROMPT_KEY) || ''; } catch (e) { /* ignore */ }
    ta.value = saved || (S.AISrt && S.AISrt.PROMPT_SENIOR) || '';
  }

  function bindPrompt() {
    const ta = $('#ta-ai-prompt');
    if (!ta) return;
    ta.addEventListener('input', () => {
      try { localStorage.setItem(PROMPT_KEY, ta.value); } catch (e) { /* ignore */ }
    });
    const copy = $('#btn-ai-copy');
    if (copy) {
      copy.addEventListener('click', async () => {
        const text = ta.value.trim();
        if (!text) { toast('프롬프트가 비어 있어요.', 'err'); return; }
        const ok = await S.copyText(text);
        toast(ok ? '프롬프트를 복사했어요. AI 스튜디오에 붙여넣으세요.' : '복사가 막혔어요. 프롬프트를 길게 눌러 직접 복사해 주세요.', ok ? 'ok' : 'err');
      });
    }
  }

  /** 📂 SRT 파일 올리기 */
  function bindSrtFile() {
    const btn = $('#btn-srt-file');
    const input = $('#file-srt');
    if (!btn || !input) return;

    btn.addEventListener('click', () => input.click());

    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      try {
        const text = await f.text();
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
        syncLyricsUI();
        savePrefs();
        toast(`${cues.length}줄 자막을 넣었어요. ✔ 확인을 눌러 보세요.`, 'ok');
      } catch (e) {
        console.error('[musicroom] srt file', e);
        toast('파일을 읽지 못했어요. .srt 파일인지 확인해 주세요.', 'err');
      }
    });
  }

  /** ✔ 확인 — 올린 자막이 몇 줄인지, 어디서 시작해 어디서 끝나는지 보여 준다 */
  function bindLyricCheck() {
    const btn = $('#btn-srt-check');
    const modal = $('#lyr-help-modal');
    if (!btn || !modal) return;
    const textEl = $('#lh-text');
    const close = () => {
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('ai-modal-open');
    };
    btn.addEventListener('click', () => {
      if (!lyr.srtCues.length) {
        if (textEl) textEl.textContent = '아직 올린 자막이 없어요.';
      } else {
        const first = lyr.srtCues[0];
        const last = lyr.srtCues[lyr.srtCues.length - 1];
        const t = targetTrack();
        const name = t ? t.displayTitle || t.title : '노래';
        if (textEl) {
          textEl.textContent =
            `「${name}」에 자막 ${lyr.srtCues.length}줄이 있어요.\n` +
            `${S.fmtClock(first.start)}부터 ${S.fmtClock(last.end)}까지 나와요.`;
        }
      }
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      document.body.classList.add('ai-modal-open');
    });
    $('#lh-close').addEventListener('click', close);
    $('#lh-ok').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) close();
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
    if (srtBtn) srtBtn.hidden = !lyr.srtCues.length;
    $$('[data-lmode]').forEach((b) => b.classList.toggle('is-on', b.dataset.lmode === lyr.mode));
    $$('[data-lead]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.lead) === lyr.lead));
    $$('[data-lstyle]').forEach((b) => {
      const want = b.dataset.lstyle === 'scroll' ? 'scroll' : 'karaoke';
      b.classList.toggle('is-on', st.lyrics.anim === want);
    });
    const textBox = $('#sr-lyr-text');
    if (textBox) textBox.hidden = lyr.mode !== 'text';
    const srtNote = $('#sr-lyr-srt');
    if (srtNote) srtNote.hidden = lyr.mode !== 'srt';
    const songBox = $('#sr-lyr-song');
    if (songBox) songBox.hidden = !(st.tracks.length > 1 && lyr.mode !== 'none');

    const ta = $('#ta-lyrics');
    if (ta && ta.value !== lyr.text) ta.value = lyr.text;

    // 어느 노래 가사인지 고르는 칩 (2곡 이상일 때만)
    const chips = $('#sr-songpick');
    if (chips) {
      chips.innerHTML = '';
      if (st.tracks.length > 1) {
        const target = targetTrack();
        st.tracks.forEach((tr, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'sr-pill' + (target && target.id === tr.id ? ' is-on' : '');
          b.textContent = `${i + 1}. ${tr.displayTitle || tr.title}`;
          b.addEventListener('click', () => {
            lyr.targetId = tr.id;
            applyLyrics();
          });
          chips.appendChild(b);
        });
      }
    }

    // 줄 수 · 안내
    const lines = L.splitLines(lyr.text);
    const info = $('#sr-lyr-count');
    const target = targetTrack();
    if (info) {
      if (lyr.mode === 'text') {
        if (!lines.length) {
          info.textContent = '0줄';
        } else if (!target) {
          info.textContent = `${lines.length}줄`;
        } else {
          const start0 = Math.min(lyr.lead, Math.max(0, target.duration - 2));
          const per = Math.max(0, (target.duration - start0 - Math.min(2, target.duration * 0.04)) / lines.length);
          info.textContent = per > 0
            ? `${lines.length}줄 · ${S.fmtClock(start0)}부터 ${per.toFixed(1)}초마다`
            : `${lines.length}줄`;
        }
      } else if (lyr.mode === 'srt') {
        info.textContent = '';
      } else {
        info.textContent = '';
      }
    }
    if (srtNote) {
      srtNote.textContent = lyr.srtCues.length
        ? `${lyr.srtName} · ${lyr.srtCues.length}줄`
        : '';
    }

    const aiStat = $('#sr-ai-status');
    if (aiStat) {
      if (lyr.srtCues.length) {
        const first = lyr.srtCues[0], last = lyr.srtCues[lyr.srtCues.length - 1];
        aiStat.hidden = false;
        aiStat.textContent = `✅ ${lyr.srtName} · ${lyr.srtCues.length}줄 (${S.fmtClock(first.start)} ~ ${S.fmtClock(last.end)})`;
      } else {
        aiStat.hidden = true;
        aiStat.textContent = '';
      }
    }
    syncHomeBadges();
  }

  /* ============================================================
     4 · 제목 · 가수 (템플릿 · 크기)
     ============================================================ */
  function bindTitle() {
    const ti = $('#inp-title');
    if (ti) {
      ti.addEventListener('input', () => {
        st.title.main = ti.value;
        syncHomeBadges();
        draw();
      });
      ti.addEventListener('change', savePrefs);
    }
    const ar = $('#inp-artist');
    if (ar) {
      ar.addEventListener('input', () => {
        st.title.artist = ar.value;
        draw();
      });
      ar.addEventListener('change', savePrefs);
    }

    $$('[data-tpl]').forEach((b) => {
      b.addEventListener('click', () => setTemplate(b.dataset.tpl));
    });

    bindSlider('#sr-tsize', '#sr-tsize-val',
      (v) => { st.title.size = S.clamp(v, 60, 200); },
      (v) => String(Math.round(v)));
    bindSlider('#sr-asize', '#sr-asize-val',
      (v) => { st.title.artistSize = S.clamp(v, 12, 100); },
      (v) => String(Math.round(v)));
  }

  function setTemplate(tpl) {
    if (!TPL_Y[tpl]) return;
    st.title.tpl = tpl;
    st.title.pos = tpl;
    st.title.posY = TPL_Y[tpl];
    $$('[data-tpl]').forEach((b) => b.classList.toggle('is-on', b.dataset.tpl === tpl));
    draw();
    savePrefs();
  }

  function syncTitleUI() {
    const ti = $('#inp-title');
    if (ti && ti.value !== (st.title.main || '')) ti.value = st.title.main || '';
    const ar = $('#inp-artist');
    if (ar && ar.value !== (st.title.artist || '')) ar.value = st.title.artist || '';
    $$('[data-tpl]').forEach((b) => b.classList.toggle('is-on', b.dataset.tpl === (st.title.tpl || 'top')));
    syncSlider('#sr-tsize', '#sr-tsize-val', st.title.size, (v) => String(Math.round(v)));
    syncSlider('#sr-asize', '#sr-asize-val', st.title.artistSize, (v) => String(Math.round(v)));
    syncHomeBadges();
  }

  /* ============================================================
     5 · 디자인 (이퀄라이저 · 가사 모양 · 크기 · 위치)
     ============================================================ */
  function bindDesign() {
    $$('[data-eq]').forEach((b) => {
      b.addEventListener('click', () => {
        st.eq.style = b.dataset.eq;
        $$('[data-eq]').forEach((x) => x.classList.toggle('is-on', x === b));
        syncHomeBadges();
        draw();
        savePrefs();
      });
    });

    $$('[data-lstyle]').forEach((b) => {
      b.addEventListener('click', () => {
        pickOne(b);
        st.lyrics.anim = b.dataset.lstyle === 'scroll' ? 'scroll' : 'karaoke';
        syncHomeBadges();
        draw();
        savePrefs();
      });
    });

    bindSlider('#sr-eqpos', '#sr-eqpos-val',
      (v) => { st.eq.y = S.clamp(v / 100, 0.15, 0.85); },
      (v) => `${Math.round(v)}%`);
    bindSlider('#sr-size', '#sr-size-val',
      (v) => { st.lyrics.size = S.clamp(v, 50, 130); },
      (v) => `${Math.round(v / SIZE_BASE * 100)}%`);
    bindSlider('#sr-lyrpos', '#sr-lyrpos-val',
      (v) => { st.lyrics.y = S.clamp(v / 100, 0.2, 0.95); },
      (v) => `${Math.round(v)}%`);
  }

  /* 미세 조정 슬라이더 — 값 반영 + 숫자 표시 + 다시 그리기 (손을 떼면 기억) */
  const SIZE_MIN = 54, SIZE_MAX = 112, SIZE_BASE = 78;   // 78 = 100%

  function bindSlider(inputSel, outSel, apply, fmt) {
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

  function syncSlider(inputSel, outSel, value, fmt) {
    const input = $(inputSel);
    if (!input || typeof value !== 'number') return;
    const min = Number(input.min), max = Number(input.max);
    const step = Number(input.step) || 1;            // 0.05 단위 슬라이더(어둡기)도 그대로 맞춘다
    let v = step < 1 ? Math.round(value / step) * step : Math.round(value);
    v = S.clamp(v, min, max);
    if (step < 1) v = Math.round(v * 1000) / 1000;
    if (String(v) !== input.value) input.value = String(v);
    const out = $(outSel);
    if (out) out.textContent = fmt(v);
  }

  function syncDesignUI() {
    $$('[data-eq]').forEach((b) => b.classList.toggle('is-on', b.dataset.eq === (st.eq.style || 'center')));
    $$('[data-lstyle]').forEach((b) => {
      const want = b.dataset.lstyle === 'scroll' ? 'scroll' : 'karaoke';
      b.classList.toggle('is-on', st.lyrics.anim === want);
    });
    syncSlider('#sr-eqpos', '#sr-eqpos-val', st.eq.y * 100, (v) => `${Math.round(v)}%`);
    syncSlider('#sr-size', '#sr-size-val', st.lyrics.size, (v) => `${Math.round(v / SIZE_BASE * 100)}%`);
    syncSlider('#sr-lyrpos', '#sr-lyrpos-val', st.lyrics.y * 100, (v) => `${Math.round(v)}%`);
    // 배경 어둡기는 0~0.75 값을 쓰므로 syncPhotoUI 에서 맞춘다
    syncHomeBadges();
  }

  /* ============================================================
     재생
     ============================================================ */
  function bindPlay() {
    $('#btn-play').addEventListener('click', togglePlay);
    const pvPlay = $('#pv-play');
    if (pvPlay) pvPlay.addEventListener('click', togglePlay);
    const tap = $('#pv-tap');
    if (tap) tap.addEventListener('click', togglePlay);
  }

  async function togglePlay() {
    if (exporting) return;                 // 저장하는 동안에는 재생을 건드리지 않는다
    if (!st.tracks.length) {
      toast('먼저 「🎵 음악」에서 노래를 골라 주세요.', 'err');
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
    draw();
    syncPlayUI();
    tickTime(0, true);
  }

  function tickTime(t, force) {
    const q = Math.floor(t * 4);          // 0.25초마다 시크바를 움직인다
    if (!force && q === tlSec) return;
    tlSec = q;
    const cur = $('#sr-cur');
    if (cur) cur.textContent = S.fmtClock(t);
    syncSeekBar(t);
  }

  function syncPlayUI() {
    const playing = !!(S.engine && S.engine.playing);
    const btn = $('#btn-play');
    if (btn) {
      btn.classList.toggle('is-on', playing);
      btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    }
    const ico = $('#btn-play-ico');
    if (ico) ico.textContent = playing ? '⏸' : '▶';
    const txt = $('#btn-play-text');
    if (txt) txt.textContent = playing ? '멈춤' : '재생';

    const pvPlay = $('#pv-play');
    if (pvPlay) {
      pvPlay.classList.toggle('is-on', playing);
      pvPlay.setAttribute('aria-pressed', playing ? 'true' : 'false');
    }
    const pvIco = $('#pv-play-ico');
    if (pvIco) pvIco.textContent = playing ? '⏸' : '▶';
    const tap = $('#pv-tap');
    if (tap) tap.classList.toggle('is-playing', playing);
    const tapIco = $('#pv-tap-ico');
    if (tapIco) tapIco.textContent = playing ? '⏸' : '▶';
  }

  function syncSeekBar(t) {
    const range = $('#pv-seek');
    if (range && !seekDrag) {
      const total = Math.max(0.01, S.tl.total || 0);
      range.value = String(Math.round(S.clamp((t || 0) / total, 0, 1) * 1000));
    }
    const label = $('#pv-time');
    if (label) label.textContent = `${S.fmtClock(t || 0)} / ${S.fmtClock(S.tl.total || 0)}`;
  }

  function seekTo(t, keepPlaying) {
    const total = S.tl.total || 0;
    t = S.clamp(t, 0, Math.max(0, total - 0.02));
    st.time = t;
    if (S.engine.playing) {
      if (keepPlaying) { S.engine.play(t); startLoop(); }
      else { S.engine.pause(); S.engine.seek(t); stopLoop(); }
    } else if (keepPlaying) {
      S.engine.resume().then(() => { S.engine.play(t); startLoop(); syncPlayUI(); }).catch(() => {});
    } else {
      S.engine.seek(t);
    }
    draw();
    syncPlayUI();
    tickTime(t, true);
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
     👁 미리보기 전용 페이지
     ============================================================ */
  function bindPreview() {
    $('#btn-preview').addEventListener('click', openPreview);
    $('#pv-back').addEventListener('click', () => closePreview(false));
    $('#pv-max').addEventListener('click', () => setMax(true));
    $('#pv-unmax').addEventListener('click', () => setMax(false));
    $('#pv-save').addEventListener('click', exportVideo);
    $('#pv-cancel').addEventListener('click', () => {
      if (!exporting) return;
      exporting.cancelled = true;
      setProg(100, '그만두는 중…');
      if (exporting.mode === 'rec' && exporting.rec) {
        try { exporting.rec.stop(); } catch (e) { /* ignore */ }
      }
    });

    // 시크바 — 끌어서 원하는 곳부터 듣기
    const range = $('#pv-seek');
    if (range) {
      const tFromRange = () => (Number(range.value) / 1000) * (S.tl.total || 0);
      range.addEventListener('pointerdown', () => {
        seekDrag = true;
        seekResume = !!(S.engine && S.engine.playing);
        if (seekResume) { S.engine.pause(); stopLoop(); }
        blurFields();
      });
      range.addEventListener('input', () => {
        st.time = S.clamp(tFromRange(), 0, S.tl.total || 0);
        draw();
        const label = $('#pv-time');
        if (label) label.textContent = `${S.fmtClock(st.time)} / ${S.fmtClock(S.tl.total || 0)}`;
      });
      const done = () => {
        if (!seekDrag) return;
        seekDrag = false;
        seekTo(tFromRange(), seekResume);
        seekResume = false;
        blurFields();
      };
      range.addEventListener('change', done);
      range.addEventListener('pointerup', done);
      range.addEventListener('touchend', done);
    }

    // 가사 수정 (미리보기 안에서)
    $('#pv-edit-toggle').addEventListener('click', () => {
      const list = $('#pv-cue-list');
      const save = $('#pv-edit-save');
      const open = list.hidden;
      if (open) {
        const t = targetTrack();
        const cues = (t && t.cues) || [];
        if (!cues.length) {
          toast('먼저 가사를 넣어 주세요. (SRT 또는 직접 쓰기)', 'err');
          return;
        }
        buildCueRows(cues);
        list.hidden = false;
        save.hidden = false;
        $('#pv-edit-toggle').textContent = '닫기';
        $('#pv-edit-toggle').setAttribute('aria-expanded', 'true');
        list.scrollTop = 0;
      } else {
        list.hidden = true;
        save.hidden = true;
        $('#pv-edit-toggle').textContent = '열기';
        $('#pv-edit-toggle').setAttribute('aria-expanded', 'false');
      }
    });
    $('#pv-edit-save').addEventListener('click', saveCueRows);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && pvOpen) {
        if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
        setMax(false);
      }
    });
    window.addEventListener('popstate', () => { if (pvOpen) closePreview(true); });
    // 화면 채우기(크게 보기)를 켜고 끌 때도 화면 크기에 맞춰 다시 그린다
    document.addEventListener('fullscreenchange', () => {
      setTimeout(() => { fitActive(); draw(); syncSeekBar(st.time || 0); }, 90);
    });
    window.addEventListener('orientationchange', () => setTimeout(() => { fitActive(); draw(); }, 300));
  }

  function openPreview() {
    if (!st.tracks.length) {
      toast('먼저 「🎵 음악」에서 노래를 골라 주세요.', 'err');
      return;
    }
    if (pvOpen) return;
    pvOpen = true;
    const el = $('#sr-pv');
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sr-pv-open');
    S.Renderer.init($('#pv-canvas'));
    fitPv();
    draw();
    syncSeekBar(st.time || 0);
    syncPlayUI();
    if (location.hash !== '#preview') {
      try { history.pushState({ pv: 1 }, '', '#preview'); } catch (e) { /* ignore */ }
    }
  }

  function closePreview(fromPop) {
    if (!pvOpen) return;
    pvOpen = false;
    setMax(false);
    const el = $('#sr-pv');
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('sr-pv-open');
    S.Renderer.init($('#sr-canvas'));
    fitStage();
    draw();
    if (!fromPop && location.hash === '#preview') {
      try { history.back(); } catch (e) { /* ignore */ }
    }
  }

  /** ⛶ 크게 보기 */
  function setMax(on) {
    const el = $('#sr-pv');
    if (!el) return;
    const want = !!on;
    if (!want) {
      el.classList.remove('is-max');
      $('#pv-max').setAttribute('aria-pressed', 'false');
      if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); }
      setTimeout(fitActive, 60);
      return;
    }
    el.classList.add('is-max');
    $('#pv-max').setAttribute('aria-pressed', 'true');
    const stage = $('#pv-stage');
    try {
      const p = stage.requestFullscreen && stage.requestFullscreen();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* 화면 채우기만 쓴다 */ }
    setTimeout(fitActive, 120);
  }

  /* ---------- 가사 줄 편집 ---------- */
  const pad2 = (n) => String(n).padStart(2, '0');

  /** 5.3초 → '0:05.3' */
  function fmtCueTime(sec) {
    const tot = Math.round((Number(sec) || 0) * 10);
    const m = Math.floor(tot / 600);
    const rem = tot - m * 600;
    return `${m}:${pad2(Math.floor(rem / 10))}.${rem % 10}`;
  }

  /** '0:05.3' · '0:05' · '5.3' · '00:00:05,300' → 초 */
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

  function buildCueRows(cues) {
    const list = $('#pv-cue-list');
    if (!list) return;
    list.innerHTML = '';
    const autoGrow = (el) => {
      el.style.height = 'auto';
      el.style.height = `${Math.max(44, el.scrollHeight)}px`;
    };
    const timeInput = (sec, k, aria) => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'sr-cue-t';
      inp.value = fmtCueTime(sec);
      inp.setAttribute('aria-label', aria);
      inp.setAttribute('inputmode', 'decimal');
      inp.dataset.k = k;
      return inp;
    };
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
      times.appendChild(timeInput(c.start, 'start', `${i + 1}번 줄 시작 시간`));
      const tilde = document.createElement('span');
      tilde.textContent = '~';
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
  }

  function saveCueRows() {
    const list = $('#pv-cue-list');
    const t = targetTrack();
    if (!list || !t) return;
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
    blurFields();
    if (bad) toast('시간을 못 읽은 줄은 원래대로 뒀어요. 0:05.0 처럼 적어 주세요.', 'err');
    else toast(`${out.length}줄 가사를 고쳤어요 ✏️`, 'ok');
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
    syncTitleUI();
    syncDesignUI();
    syncLyricsUI();
    syncPlayUI();
    const total = $('#sr-total');
    if (total) total.textContent = S.fmtClock(S.tl.total);
    tickTime(st.time || 0, true);
    draw();
  }

  /* ============================================================
     설정 기억 (다음에 또 쓸 때)
     ============================================================ */
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        v: 3,
        aspect: st.aspect,
        dim: st.bg.dim,
        fadeOn: st.bg.fadeOn,
        kenBurns: st.bg.kenBurns,
        anim: st.lyrics.anim,
        lead: lyr.lead,
        size: st.lyrics.size,
        lyrY: st.lyrics.y,
        eqY: st.eq.y,
        eqStyle: st.eq.style,
        tsize: st.title.size,
        asize: st.title.artistSize,
        tpl: st.title.tpl
      }));
    } catch (e) { /* ignore */ }
  }

  function restorePrefs() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); } catch (e) { /* ignore */ }
    if (!d) return;
    if (ASPECTS[d.aspect]) st.aspect = d.aspect;
    if (typeof d.dim === 'number') st.bg.dim = S.clamp(d.dim, 0, 0.8);
    if (typeof d.fadeOn === 'boolean') st.bg.fadeOn = d.fadeOn;
    if (typeof d.kenBurns === 'boolean') st.bg.kenBurns = d.kenBurns;
    if (d.anim === 'scroll' || d.anim === 'karaoke') st.lyrics.anim = d.anim;
    if ([0, 5, 10, 15].includes(Number(d.lead))) lyr.lead = Number(d.lead);
    if (typeof d.size === 'number') st.lyrics.size = S.clamp(d.size, 50, 130);
    if (typeof d.lyrY === 'number') st.lyrics.y = S.clamp(d.lyrY, 0.2, 0.95);
    if (typeof d.eqY === 'number') st.eq.y = S.clamp(d.eqY, 0.15, 0.85);
    if (['center', 'wave', 'ring', 'line', 'off'].includes(d.eqStyle)) st.eq.style = d.eqStyle;
    if (typeof d.tsize === 'number') st.title.size = S.clamp(d.tsize, 60, 200);
    if (typeof d.asize === 'number') st.title.artistSize = S.clamp(d.asize, 12, 100);
    if (TPL_Y[d.tpl]) {
      st.title.tpl = d.tpl;
      st.title.pos = d.tpl;
      st.title.posY = TPL_Y[d.tpl];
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
    const bar = $('#pv-prog');
    if (bar) bar.hidden = !on;
    const save = $('#pv-save');
    if (save) save.hidden = !!on;
    const pv = $('#sr-pv');
    if (pv) pv.classList.toggle('is-exporting', !!on);
    if (on) {
      const done = $('#pv-done');
      if (done) done.hidden = true;
      setProg(0, '준비 중…');
    }
  }

  function setProg(pct, note) {
    const p = S.clamp(pct, 0, 100);
    const fill = $('#pv-bar-fill');
    if (fill) fill.style.width = p.toFixed(1) + '%';
    const bar = $('#pv-bar');
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(p)));
    const pctEl = $('#pv-prog-pct');
    if (pctEl) pctEl.textContent = Math.round(p) + '%';
    if (note) {
      const n = $('#pv-prog-note');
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
    catch (e) { console.warn('[musicroom export] offline mix failed', e); mix = null; }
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
      fitActive();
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
        S.Renderer.setFullRes(false); fitActive(); draw();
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
          S.Renderer.setFullRes(false); fitActive(); draw();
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
        fitActive(); draw(); syncPlayUI();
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
      toast('먼저 「🎵 음악」에서 노래를 골라 주세요.', 'err');
      return;
    }
    S.recalc();
    if (S.tl.total < 1) { toast('노래가 너무 짧아요. 다른 노래를 골라 주세요.', 'err'); return; }
    if (S.engine.playing) pauseAll();

    setProgressUI(true);
    exporting = { mode: 'fast', cancelled: false };

    let out = null;
    let lastErr = null;
    if (hasFastCodecs()) {
      try {
        const blob = await runFastExport();
        if (blob) out = { blob, filename: exportFileName('mp4') };
      } catch (e) {
        console.warn('[musicroom export] fast path failed → 예비 저장', e);
        lastErr = e;
        out = null;
      }
    }
    if (out && out.blob) { finishExport(out); return; }
    if (exporting && exporting.cancelled) { finishCancel(); return; }
    if (!hasFastCodecs() || lastErr) {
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
    const file = $('#pv-done-file');
    if (file) file.textContent = `${out.filename} (${mb}MB)`;
    const done = $('#pv-done');
    if (done) {
      done.hidden = false;
      try { done.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
    }
    toast(`영상 저장 완료! (${mb}MB) 다운로드 폴더를 확인하세요.`, 'ok');
  }

  function finishCancel() {
    exporting = null;
    setProgressUI(false);
    setProg(0, '준비 중…');
    toast('저장을 그만두었어요.');
  }

  /* ============================================================
     그 밖 — 드래그 뒤 키패드가 올라오지 않게 막는 장치
     ============================================================ */
  function guardKeyboardOnDrag() {
    let downWasField = false;
    document.addEventListener('pointerdown', (e) => {
      const t = e.target;
      downWasField = !!(t && t.closest && t.closest('input,textarea,select'));
    }, true);
    const release = () => {
      if (downWasField) return;           // 입력칸을 눌러 쓸 때는 그대로 둔다
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.blur) a.blur();
    };
    document.addEventListener('pointerup', release, true);
    document.addEventListener('touchend', release, true);
    document.addEventListener('pointercancel', release, true);
  }

  /* 스페이스 = 재생/멈춤 (입력칸에서는 그대로) */
  window.addEventListener('keydown', (e) => {
    const el = e.target;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || el.isContentEditable) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  });
})();
