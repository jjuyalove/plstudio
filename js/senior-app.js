/* ============================================================
   senior-app.js — 🎵 뮤직공방 (빈티지 블루 · 5단계)
   1. 사진선택 · 2. 템플릿 · 3. 음악 · 4. 디자인 · 5. 저장
   위 미리보기 + 아래 단계 메뉴. 저장은 프레임공방과 같은
   WebCodecs + mp4-muxer 고속 렌더링(음악 전체 길이).
   기존 plstudio 의 core·audio·lyrics·render 엔진을 그대로 씁니다.
   ============================================================ */
(function () {
  'use strict';

  const S = window.SPS;
  const L = S.Lyrics;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const st = S.state;

  const PROMPT_KEY = 'pls.musicroom.prompt.v2';
  const PREFS_KEY = 'pls.musicroom.prefs.v3';
  const ASPECT_KEY = 'pls.musicroom.aspect.v1';
  const THEME_KEY = 'pls.musicroom.theme.v2';

  const FPS = 30;
  const PHOTO_MAX = 24;

  const ASPECTS = {
    '16:9': { w: 1920, h: 1080 },
    '9:16': { w: 1080, h: 1920 },
    '1:1': { w: 1080, h: 1080 }
  };

  /* 글자 템플릿 3종 — 자리와 이퀄 기본 배치 */
  const TPL = {
    serif: { name: '감성 세리프', posY: 0.46, eqY: 0.70, eqX: 0.5, eqSize: 1 },
    credits: { name: '플리 크레딧', posY: 0.10, eqY: 0.87, eqX: 0.74, eqSize: 0.62 },
    pop: { name: '투톤 팝', posY: 0.42, eqY: 0.66, eqX: 0.5, eqSize: 1 }
  };

  const STEP_NAMES = {
    1: '1. 사진선택', 2: '2. 템플릿', 3: '3. 음악', 4: '4. 디자인', 5: '5. 저장'
  };

  /* 가사(SRT) 상태 */
  const lyr = { cues: [], name: '', targetId: null };

  let playing = false;
  let rafId = 0;
  let idleFrom = 0;
  let idleStart = 0;
  let curStep = 0;
  let exporting = null;
  let savedOnce = false;
  let lastOut = null;
  let isMax = false;
  let lastCueShown = -1;

  /* 지금 손으로 만지는 사진 (1. 사진선택 단계) */
  let selPhotoId = null;

  /* 뒤로가기 (패널/모달 닫기) */
  let panelOpen = false;
  let modalOpen = false;
  let uiPushed = 0;
  let suppressPop = 0;

  /* ============================================================
     boot
     ============================================================ */
  document.addEventListener('DOMContentLoaded', init);

  function init() {
    try {
    applyDefaults();
    applyTheme(readTheme());
    S.engine = new S.AudioEngine();
    S.Renderer.init($('#sr-canvas'));

    bindTheme();
    bindSteps();
    bindPanel();
    bindAspect();
    bindPhoto();
    bindPhotoWindow();
    bindTemplate();
    bindStageGestures();
    bindMusic();
    bindLyricsDesign();
    bindAiModal();
    bindCueEditor();
    bindDesign();
    bindSave();
    bindPlay();
    bindExpand();
    bindHistory();
    bindVisibility();
    guardKeyboardOnDrag();

    restorePrefs();
    restorePrompt();
    syncWideUI();
    S.recalc();
    S.Renderer.resize();
    refreshAll();
    openStep(1);
    fitStage();
    draw();
    } catch (e) {
      console.error('[musicroom] init', e);
      try { openStep(1); fitStage(); draw(); } catch (e2) { console.error('[musicroom] init2', e2); }
    }

    window.addEventListener('resize', () => {
      if (panelOpen) setPanelHeight(panelUserH || defaultPanelH());
      else fitStage();
    });
    window.addEventListener('orientationchange', () => setTimeout(fitStage, 260));
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => fitStage());
      ro.observe($('#sr-preview') || $('#sr-stage'));
    }
    window.addEventListener('beforeunload', (e) => {
      if (exporting) { e.preventDefault(); e.returnValue = ''; }
    });

    drawWhenFontReady();
  }

  /** 뮤직공방 기본값 */
  function applyDefaults() {
    S.FONTS.seniorTitle = {
      label: '단디체', stack: S.FONTS.dandi.stack, weight: 700
    };
    st.aspect = '9:16';
    st.tracks = [];
    st.activeId = null;
    st.crossfade = 0;
    st.bg = {
      imageId: null, fit: 'cover', dim: 0.22,
      kenBurns: true, scale: 1, x: 0, y: 0,
      photos: [], photoDur: 4, fadeOn: true, fade: 0.7, transition: 'fade',
      photoView: {}
    };
    st.eq = { style: 'center', color: '#ffffff', opacity: 0.9, y: 0.70, x: 0.5, size: 1, sensitivity: 1, touched: { x: false, y: false, size: false, style: false } };
    st.fx = { snow: false, sparkle: false, snowAmount: 1, sparkleAmount: 1 };
    st.lyrics = {
      anim: 'karaoke', koColor: '#ffffff', enColor: '', karaokeColor: '#ffe066',
      karaokeSpeed: 1, font: 'dandi', style: 'shadow', size: 70, y: 0.75, strict: true
    };
    st.title = {
      main: '', sub: '', artist: '', nowPlaying: false, credits: [],
      font: 'dandi', size: 100, artistSize: 0, color: '#ffffff', creditsScale: 1.3,
      pos: 'center', tpl: 'serif', posY: 0.46, tplPos: {}, showCredits: false
    };
    st.time = 0;
  }

  function drawWhenFontReady() {
    if (!document.fonts || !document.fonts.load) return;
    Promise.all([
      document.fonts.load('700 48px "Dandi"').catch(() => {}),
      document.fonts.load('700 48px "Pretendard Variable"').catch(() => {}),
      document.fonts.load('300 48px "Noto Serif KR"').catch(() => {}),
      document.fonts.ready
    ]).then(() => draw()).catch(() => {});
    if (document.fonts.addEventListener) {
      document.fonts.addEventListener('loadingdone', () => draw());
    }
  }

  function draw() { S.Renderer.draw(st.time || 0); }


  function toast(msg, kind) { S.toast(msg, kind); }

  function blurFields() {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.blur) a.blur();
  }

  /* ============================================================
     화면 크기 · 테마
     ============================================================ */
  /* 영상 밖 좌·우 버튼이 들어갈 자리 (CSS .sr-rail-l 58 + .sr-rail-r 48 + 간격 6+6) */
  const SIDE_RAIL_W = 118;
  /* 16:9일 때는 영상 아래 버튼 한 줄이 차지하는 높이 */
  const WIDE_RAIL_H = 46;

  function isWideAspect() { return st.aspect === '16:9'; }

  function sizeShell() {
    const preview = $('#sr-preview');
    const shell = $('#sr-shell');
    if (!preview || !shell) return;
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    const cs = getComputedStyle(preview);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    /* 16:9: 좌우 여백 없이 가로를 꽉 채우고 버튼은 영상 아래 한 줄 */
    const wide = !isMax && isWideAspect();
    const rail = isMax ? 0 : (wide ? 0 : SIDE_RAIL_W);
    const railH = wide ? WIDE_RAIL_H : 0;
    const aw = Math.max(120, preview.clientWidth - padX - rail - 4);
    const ah = Math.max(90, preview.clientHeight - padY - railH - 4);
    const ar = A.w / A.h;
    let w = aw, h = w / ar;
    if (h > ah) { h = ah; w = h * ar; }
    shell.style.width = Math.floor(w) + 'px';
    shell.style.height = Math.floor(h) + 'px';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const need = (Math.floor(w) * dpr) / (S.Renderer.W || 1920);
    S.Renderer.setDisplayScale(Math.min(1, Math.max(0.3, need)));
  }

  function fitStage() { sizeShell(); }

  function readTheme() {
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === 'light' || t === 'dark') return t;
    } catch (e) { /* ignore */ }
    return 'light';
  }

  function applyTheme(t) {
    const v = t === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', v);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', v === 'dark' ? '#121A24' : '#EEF3F8');
    const ico = $('#btn-theme-ico');
    if (ico) ico.textContent = v === 'dark' ? '☀️' : '🌙';
    const btn = $('#btn-theme');
    if (btn) btn.setAttribute('aria-pressed', v === 'dark' ? 'true' : 'false');
  }

  function bindTheme() {
    const btn = $('#btn-theme');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
    });
  }

  /* ============================================================
     5단계 메뉴 · 패널
     ============================================================ */
  function bindSteps() {
    $$('[data-step]').forEach((b) => {
      b.addEventListener('click', () => {
        const n = Number(b.dataset.step);
        if (exporting) { toast('저장하는 중이에요. 끝나면 눌러 주세요.', 'err'); return; }
        if (panelOpen && curStep === n) { closePanel(); return; }
        openStep(n);
      });
    });
  }

  function bindPanel() {
    const panel = $('#sr-panel');
    const bar = $('.sr-panel-bar');
    if (!panel || !bar) return;
    let startY = 0;
    let lastY = 0;
    let startH = 0;
    let tracking = false;
    let dragging = false;
    let raf = 0;
    let pendingH = 0;

    const reset = () => {
      tracking = false;
      dragging = false;
      panel.classList.remove('is-dragging');
      bar.classList.remove('is-grabbing');
    };

    const applyH = () => {
      setPanelHeight(pendingH, true);
    };

    bar.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest('button, a, input, textarea, select')) return;
      if (e.pointerType === 'mouse' && e.button > 0) return;
      startY = lastY = e.clientY;
      startH = panel.getBoundingClientRect().height;
      tracking = true;
      dragging = false;
      try { bar.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      bar.classList.add('is-grabbing');
    });

    bar.addEventListener('pointermove', (e) => {
      if (!tracking) return;
      lastY = e.clientY;
      const dy = e.clientY - startY;
      if (!dragging && Math.abs(dy) > 4) {
        dragging = true;
        panel.classList.add('is-dragging');
      }
      if (!dragging) return;
      /* 손가락을 따라 1:1로 줄고 늘어난다 */
      pendingH = S.clamp(startH - dy, PANEL_MIN_H, panelMaxH());
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; applyH(); });
    });

    const endDrag = (e) => {
      if (!tracking) return;
      const y = (e && typeof e.clientY === 'number') ? e.clientY : lastY;
      const dy = y - startY;
      const wasDrag = dragging;
      const raw = startH - dy;
      const h = S.clamp(raw, PANEL_MIN_H, panelMaxH());
      reset();
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (!wasDrag) {
        /* 손잡이를 톡 누르면 적정 높이로 올라온다 */
        panelUserH = 0;
        setPanelHeight(defaultPanelH());
        return;
      }
      /* 끝까지(최소 높이보다 더) 내리면 접힌다 */
      if (raw <= PANEL_MIN_H - 24) {
        panelUserH = 0;
        panel.style.height = '';
        closePanel();
        return;
      }
      /* 놓은 자리에 그대로 머문다 */
      panelUserH = h;
      setPanelHeight(h);
    };

    bar.addEventListener('pointerup', endDrag);
    bar.addEventListener('pointercancel', () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      reset();
      setPanelHeight(panelUserH || defaultPanelH());
    });
  }

  /* ---------- 패널 높이 (손잡이를 당겨 놓은 자리에 머물기) ---------- */
  const PANEL_MIN_H = 116;   /* 손잡이 막대만 겨우 남는 높이 */
  const PREVIEW_MIN_H = 96;  /* 미리보기가 완전히 가려지지 않게 남기는 높이 */
  let panelUserH = 0;        /* 직접 당겨 놓은 높이(px) — 0이면 자동 */

  function panelMaxH() {
    const app = $('#sr-app');
    const head = $('.sr-head');
    const steps = $('#sr-steps');
    const appH = app ? app.clientHeight : (window.innerHeight || 640);
    const used = (head ? head.offsetHeight : 0) + (steps ? steps.offsetHeight : 0);
    return Math.max(PANEL_MIN_H + 40, appH - used - PREVIEW_MIN_H);
  }

  function naturalPanelH() {
    const panel = $('#sr-panel');
    const body = $('#sr-panel-body');
    if (!panel || !body) return 320;
    /* 잠시 높이를 풀어 내용이 실제로 차지하는 높이를 잰다 (그리는 사이에 바로 되돌림) */
    const h0 = panel.style.height;
    const m0 = panel.style.maxHeight;
    panel.style.height = 'auto';
    panel.style.maxHeight = 'none';
    const h = panel.offsetHeight;
    panel.style.height = h0;
    panel.style.maxHeight = m0;
    return h;
  }

  function defaultPanelH() {
    const appH = ($('#sr-app') || {}).clientHeight || window.innerHeight || 640;
    const cap = Math.min(panelMaxH(), Math.round(appH * 0.62));
    return Math.max(PANEL_MIN_H, Math.min(naturalPanelH(), cap));
  }

  function setPanelHeight(h, live) {
    const panel = $('#sr-panel');
    if (!panel) return;
    const v = Math.round(S.clamp(h, PANEL_MIN_H, panelMaxH()));
    panel.style.maxHeight = v + 'px';
    panel.style.height = v + 'px';
    if (!live) {
      fitStage();
      draw();
    } else {
      fitStage();
    }
  }

  /* 내용이 늘어난 만큼 패널 높이를 다시 맞춘다 (직접 당겨 놓은 높이는 그대로) */
  function schedulePanelFit() {
    if (!panelOpen || panelUserH) return;
    requestAnimationFrame(() => {
      if (panelOpen && !panelUserH) setPanelHeight(defaultPanelH());
    });
  }

  function openStep(n, noPush) {
    if (!STEP_NAMES[n]) return;
    if (n === 5) {
      if (!st.tracks.length) {
        toast('먼저 3. 음악에서 노래를 골라 주세요.', 'err');
        n = 3;
      }
    }
    curStep = n;
    if (!panelOpen) {
      panelOpen = true;
      $('#sr-panel').hidden = false;
      $('#sr-app').classList.remove('is-panel-closed');
      if (!noPush) pushUi();
    }
    $('#sr-panel-title').textContent = STEP_NAMES[n];
    $$('.sr-step').forEach((el) => { el.hidden = el.id !== ('step-' + n); });
    $$('[data-step]').forEach((b) => {
      const on = Number(b.dataset.step) === n;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const body = $('#sr-panel-body');
    if (body) body.scrollTop = 0;
    blurFields();
    if (!panelUserH) setPanelHeight(defaultPanelH());
    else setPanelHeight(panelUserH);
    requestAnimationFrame(() => { fitStage(); draw(); });
    setTimeout(() => { fitStage(); draw(); }, 60);
    refreshAll();

    if (n === 5) prepareSave();
    if (n === 1 && !playing) {
      const id = selectedPhotoId();
      if (id) { st.time = photoJumpTime(id); updateTime(); draw(); }
    }
  }

  function closePanel(fromPop) {
    if (!panelOpen) return;
    panelOpen = false;
    curStep = 0;
    const panel = $('#sr-panel');
    panel.hidden = true;
    panel.style.height = '';
    panel.style.maxHeight = '';
    $('#sr-app').classList.add('is-panel-closed');
    $$('[data-step]').forEach((b) => b.classList.remove('is-on'));
    if (!fromPop) popUi();
    requestAnimationFrame(() => { fitStage(); draw(); });
    setTimeout(() => { fitStage(); draw(); }, 60);
  }

  /* ============================================================
     뒤로가기 — 폰 뒤로 버튼이 앱을 나가지 않게
     ============================================================ */
  function pushUi() {
    try { history.pushState({ sr: 1 }, ''); uiPushed++; } catch (e) { /* ignore */ }
  }

  function popUi() {
    if (uiPushed <= 0) return;
    uiPushed--;
    suppressPop++;
    try { history.back(); } catch (e) { suppressPop = Math.max(0, suppressPop - 1); }
  }

  function bindHistory() {
    window.addEventListener('popstate', () => {
      if (suppressPop > 0) { suppressPop--; return; }
      if (uiPushed > 0) uiPushed--;
      if (isMax) { setMax(false, true); return; }
      if (photoOpen) { closePhotoWindow(true); return; }
      if (modalOpen) { closeAi(true); return; }
      if (panelOpen) { closePanel(true); }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (photoOpen) closePhotoWindow();
      else if (modalOpen) closeAi();
      else if (isMax) setMax(false);
      else if (panelOpen) closePanel();
    });
  }

  /* ============================================================
     화면 비율
     ============================================================ */
  function bindAspect() {
    $$('[data-aspect]').forEach((b) => {
      b.addEventListener('click', () => setAspect(b.dataset.aspect));
    });
  }

  function syncWideUI() {
    const app = $('#sr-app');
    if (app) app.classList.toggle('is-wide', isWideAspect());
  }

  function setAspect(a) {
    if (!ASPECTS[a] || st.aspect === a) return;
    st.aspect = a;
    S.Renderer.resize();
    st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0;
    Object.keys(st.bg.photoView || {}).forEach((k) => {
      const v = st.bg.photoView[k];
      if (v) { v.scale = 1; v.x = 0; v.y = 0; }
    });
    syncWideUI();
    fitStage();
    draw();
    syncAspectUI();
    syncPhotoViewUI();
    savePrefs();
    try { localStorage.setItem(ASPECT_KEY, a); } catch (e) { /* ignore */ }
  }

  function syncAspectUI() {
    $$('[data-aspect]').forEach((b) => {
      const on = b.dataset.aspect === st.aspect;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* ============================================================
     1 · 사진선택
     ============================================================ */
  function bindPhoto() {
    const input = $('#file-photo');
    $('#btn-photo').addEventListener('click', () => {
      /* 사진이 있으면 큰 새창(순서 바꾸기), 없으면 바로 사진 고르기 */
      if ((st.bg.photos || []).length) openPhotoWindow();
      else input.click();
    });
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.value = '';
      if (!files.length) return;
      const ok = await addPhotos(files);
      /* 넣은 사진을 크게 보며 순서를 잡을 수 있게 새창으로 */
      if (!ok) return;
      if (photoOpen) renderPhotoGrid();
      else openPhotoWindow();
    });
    $$('[data-dur]').forEach((b) => {
      b.addEventListener('click', () => {
        st.bg.photoDur = Number(b.dataset.dur) || 4;
        $$('[data-dur]').forEach((x) => x.classList.toggle('is-on', x === b));
        if (!playing) {
          const id = selectedPhotoId();
          if (id) st.time = photoJumpTime(id);
          updateTime();
        }
        draw();
        savePrefs();
      });
    });

    /* 채움 / 끼움 (VLLO 처럼 영상 왼쪽 버튼) */
    const fitBtn = $('#btn-fit');
    if (fitBtn) fitBtn.addEventListener('click', () => {
      const v = selectedView();
      if (!v) { toast('먼저 사진을 넣어 주세요.', 'err'); return; }
      v.fit = v.fit === 'contain' ? 'cover' : 'contain';
      syncPhotoViewUI();
      draw();
    });

    const next = $('#btn-step1-next');
    if (next) next.addEventListener('click', () => openStep(2));
  }

  /* ---------- 사진마다 저장되는 보기 설정 ---------- */
  function photoJumpTime(id) {
    const i = (st.bg.photos || []).indexOf(id);
    if (i < 0) return st.time || 0;
    const dur = Math.max(1.5, Number(st.bg.photoDur) || 4);
    return i * dur + 0.001;
  }

  function viewOf(id) {
    const pv = st.bg.photoView || (st.bg.photoView = {});
    let v = pv[id];
    if (!v || typeof v !== 'object') { v = { fit: 'cover', scale: 1, x: 0, y: 0 }; pv[id] = v; }
    if (v.fit !== 'contain') v.fit = 'cover';
    if (!(v.scale > 0)) v.scale = 1;
    if (typeof v.x !== 'number') v.x = 0;
    if (typeof v.y !== 'number') v.y = 0;
    return v;
  }

  function selectedPhotoId() {
    const ph = st.bg.photos || [];
    if (!ph.length) { selPhotoId = null; return null; }
    if (!selPhotoId || ph.indexOf(selPhotoId) < 0) selPhotoId = ph[0];
    return selPhotoId;
  }

  function selectedView() {
    const id = selectedPhotoId();
    return id ? viewOf(id) : null;
  }

  function selectPhoto(id, jump) {
    if (!id) return;
    selPhotoId = id;
    if (jump && !playing) {
      st.time = photoJumpTime(id);
      updateTime();
    }
    syncPhotoUI();
    draw();
  }

  /** 채움/끼움에서 사진이 틀을 벗어나지 않는 최대 이동값(화면 비율) */
  function panLimit(v) {
    const rec = S.images.get(selectedPhotoId());
    const A = ASPECTS[st.aspect] || ASPECTS['9:16'];
    if (!rec || !rec.w || !rec.h || !v) return { x: 1, y: 1 };
    const base = v.fit === 'contain'
      ? Math.min(A.w / rec.w, A.h / rec.h)
      : Math.max(A.w / rec.w, A.h / rec.h);
    const s = base * (v.fit === 'contain' ? v.scale : Math.max(1, v.scale));
    const iw = rec.w * s, ih = rec.h * s;
    return {
      x: Math.min(1, Math.abs(A.w - iw) / 2 / A.w),
      y: Math.min(1, Math.abs(A.h - ih) / 2 / A.h)
    };
  }

  async function addPhotos(files) {
    const list = files.filter((f) => /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(f.name || ''));
    if (!list.length) { toast('사진 파일을 골라 주세요.', 'err'); return 0; }
    const room = PHOTO_MAX - (st.bg.photos || []).length;
    if (room <= 0) { toast(`사진은 ${PHOTO_MAX}장까지 넣을 수 있어요.`, 'err'); return 0; }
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
    if (!ok) { toast('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.', 'err'); return 0; }
    if (st.bg.photos.length) st.bg.imageId = st.bg.photos[0];
    if (wasEmpty) { st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0; }
    /* 방금 넣은 첫 사진부터 만질 수 있게 */
    const added = st.bg.photos.slice(st.bg.photos.length - ok);
    if (added.length) selPhotoId = added[0];
    syncPhotoUI();
    if (added.length && !playing) { st.time = photoJumpTime(added[0]); updateTime(); draw(); }
    draw();
    toast(ok === 1 ? '사진 1장을 넣었어요.' : `사진 ${ok}장을 넣었어요.`, 'ok');
    return ok;
  }

  function loadImage(file) {
    return new Promise((resolve) => {
      let url = null;
      try { url = URL.createObjectURL(file); } catch (e) { resolve(null); return; }
      const im = new Image();
      im.onload = () => {
        resolve({ id: S.uid(), name: file.name || '사진', file, url, img: im, w: im.naturalWidth, h: im.naturalHeight });
      };
      im.onerror = () => {
        try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
        resolve(null);
      };
      im.src = url;
    });
  }

  function removePhoto(id) {
    const i = st.bg.photos.indexOf(id);
    if (i < 0) return;
    st.bg.photos.splice(i, 1);
    const rec = S.images.get(id);
    if (rec) {
      S.Renderer.forgetImage(id);
      S.images.delete(id);
      try { URL.revokeObjectURL(rec.url); } catch (e) { /* ignore */ }
    }
    if (st.bg.photoView) delete st.bg.photoView[id];
    if (selPhotoId === id) selPhotoId = st.bg.photos[0] || null;
    st.bg.imageId = st.bg.photos[0] || null;
    if (!playing) st.time = selPhotoId ? photoJumpTime(selPhotoId) : 0;
    syncPhotoUI();
    updateTime();
    draw();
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
      box.classList.toggle('is-on', id === selectedPhotoId());
      box.innerHTML = `<img alt="" src="${rec.url}"><span class="n">${i + 1}</span>` +
        `<button class="x" type="button" aria-label="${i + 1}번 사진 빼기">✕</button>`;
      box.querySelector('.x').addEventListener('click', () => removePhoto(id));
      box.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        selectPhoto(id, true);
      });
      wrap.appendChild(box);
    });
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

  /* ============================================================
     사진 새창 — 크게 보기 · 꾹 눌러 순서 바꾸기 (프레임공방 방식)
     ============================================================ */
  const pdrag = {
    pending: false, active: false, idx: -1, moved: false,
    startX: 0, startY: 0, lastX: 0, lastY: 0, offX: 0, offY: 0,
    timer: 0, ghost: null, raf: 0
  };
  let photoOpen = false;
  let photoClickBlock = 0;

  function openPhotoWindow() {
    if (photoOpen) return;
    photoOpen = true;
    renderPhotoGrid();
    const m = $('#photo-modal');
    if (!m) return;
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sr-lock');
    pushUi();
    const sc = $('#photo-scroll');
    if (sc) sc.scrollTop = 0;
  }

  function closePhotoWindow(fromPop) {
    if (!photoOpen) return;
    cancelPhotoDrag();
    photoOpen = false;
    const m = $('#photo-modal');
    if (m) {
      m.classList.remove('is-open');
      m.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('sr-lock');
    syncPhotoUI();
    updateTime();
    requestAnimationFrame(() => { fitStage(); draw(); });
    if (!fromPop) popUi();
  }

  function renderPhotoGrid() {
    const grid = $('#photo-grid');
    if (!grid) return;
    const list = st.bg.photos || [];
    grid.innerHTML = '';
    list.forEach((id, i) => {
      const rec = S.images.get(id);
      if (!rec) return;
      const card = document.createElement('div');
      card.className = 'sr-pcard';
      card.dataset.index = String(i);
      if (id === selectedPhotoId()) card.classList.add('is-on');
      if (pdrag.active && pdrag.idx === i) card.classList.add('is-dragging-slot');
      card.innerHTML = `<img alt="" src="${rec.url}" draggable="false">` +
        `<span class="pn">${i + 1}</span>` +
        `<button class="px" type="button" aria-label="${i + 1}번 사진 빼기">✕</button>`;
      const x = card.querySelector('.px');
      x.addEventListener('pointerdown', (e) => e.stopPropagation());
      x.addEventListener('click', (e) => {
        e.stopPropagation();
        removePhoto(id);
        renderPhotoGrid();
      });
      card.addEventListener('pointerdown', (e) => startPhotoPress(card, i, e));
      card.addEventListener('click', () => {
        if (Date.now() < photoClickBlock) return;
        selectPhoto(id, true);
        renderPhotoGrid();
      });
      card.addEventListener('contextmenu', (e) => e.preventDefault());
      grid.appendChild(card);
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'sr-pcard sr-pcard-add';
    add.setAttribute('aria-label', '사진 더 넣기');
    add.innerHTML = '<span>＋</span><small>사진 더 넣기</small>';
    add.addEventListener('click', () => $('#file-photo').click());
    grid.appendChild(add);

    const count = $('#photo-count');
    if (count) count.textContent = list.length + '장';
    const hint = $('#photo-hint');
    if (hint) hint.hidden = list.length < 2;
  }

  /* ---------- 꾹 눌러 드래그 (0.25초) ---------- */
  function startPhotoPress(card, idx, e) {
    if (e.pointerType === 'mouse' && e.button > 0) return;
    cancelPhotoDrag();
    pdrag.pending = true;
    pdrag.startX = pdrag.lastX = e.clientX;
    pdrag.startY = pdrag.lastY = e.clientY;
    const delay = e.pointerType === 'mouse' ? 150 : 260;
    pdrag.timer = setTimeout(() => activatePhotoDrag(card, idx), delay);
  }

  function activatePhotoDrag(card, idx) {
    if (!pdrag.pending) return;
    pdrag.pending = false;
    pdrag.active = true;
    pdrag.idx = idx;
    pdrag.moved = false;
    if (navigator.vibrate) { try { navigator.vibrate(20); } catch (e) { /* ignore */ } }
    const r = card.getBoundingClientRect();
    pdrag.offX = pdrag.lastX - r.left;
    pdrag.offY = pdrag.lastY - r.top;
    const rec = S.images.get((st.bg.photos || [])[idx]);
    const ghost = document.createElement('div');
    ghost.className = 'sr-drag-ghost';
    ghost.style.width = Math.round(r.width) + 'px';
    ghost.style.height = Math.round(r.height) + 'px';
    if (rec) ghost.innerHTML = `<img alt="" src="${rec.url}">`;
    document.body.appendChild(ghost);
    pdrag.ghost = ghost;
    positionPhotoGhost(pdrag.lastX, pdrag.lastY);
    renderPhotoGrid();
    pdrag.raf = requestAnimationFrame(autoScrollPhoto);
  }

  function positionPhotoGhost(x, y) {
    if (!pdrag.ghost) return;
    pdrag.ghost.style.left = (x - pdrag.offX) + 'px';
    pdrag.ghost.style.top = (y - pdrag.offY) + 'px';
  }

  function autoScrollPhoto() {
    if (!pdrag.active) { pdrag.raf = 0; return; }
    const area = $('#photo-scroll');
    if (area) {
      const rect = area.getBoundingClientRect();
      const edge = 60;
      let delta = 0;
      if (pdrag.lastY < rect.top + edge) delta = -10;
      else if (pdrag.lastY > rect.bottom - edge) delta = 10;
      if (delta) {
        area.scrollTop += delta;
        checkPhotoSwap(pdrag.lastX, pdrag.lastY);
      }
    }
    pdrag.raf = requestAnimationFrame(autoScrollPhoto);
  }

  function checkPhotoSwap(x, y) {
    if (!pdrag.active || pdrag.idx < 0) return;
    const el = document.elementFromPoint(x, y);
    const card = el ? el.closest('.sr-pcard') : null;
    if (!card || card.classList.contains('sr-pcard-add')) return;
    const to = Number(card.dataset.index);
    if (!isFinite(to) || to === pdrag.idx) return;
    const arr = st.bg.photos;
    if (!arr || to < 0 || to >= arr.length || pdrag.idx >= arr.length) return;
    const [item] = arr.splice(pdrag.idx, 1);
    arr.splice(to, 0, item);
    pdrag.idx = to;
    pdrag.moved = true;
    st.bg.imageId = arr[0] || null;
    renderPhotoGrid();
    renderFrames();
  }

  function cancelPhotoDrag() {
    if (pdrag.timer) { clearTimeout(pdrag.timer); pdrag.timer = 0; }
    if (pdrag.raf) { cancelAnimationFrame(pdrag.raf); pdrag.raf = 0; }
    if (pdrag.ghost) { pdrag.ghost.remove(); pdrag.ghost = null; }
    const wasActive = pdrag.active;
    const moved = pdrag.moved;
    pdrag.pending = false;
    pdrag.active = false;
    pdrag.idx = -1;
    pdrag.moved = false;
    if (wasActive) {
      photoClickBlock = Date.now() + 400;
      renderPhotoGrid();
      if (moved) {
        if (!playing) { const id = selectedPhotoId(); if (id) st.time = photoJumpTime(id); }
        updateTime();
        draw();
        savePrefs();
        toast('사진 순서를 바꿨어요.', 'ok');
      }
    }
  }

  function bindPhotoWindow() {
    const ok = $('#photo-ok');
    if (ok) ok.addEventListener('click', () => closePhotoWindow());
    const add = $('#photo-add');
    if (add) add.addEventListener('click', () => $('#file-photo').click());
    const modal = $('#photo-modal');
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closePhotoWindow(); });

    window.addEventListener('pointermove', (e) => {
      if (pdrag.pending) {
        pdrag.lastX = e.clientX;
        pdrag.lastY = e.clientY;
        if (Math.abs(e.clientX - pdrag.startX) > 10 || Math.abs(e.clientY - pdrag.startY) > 10) {
          clearTimeout(pdrag.timer);
          pdrag.timer = 0;
          pdrag.pending = false;
        }
      } else if (pdrag.active) {
        pdrag.lastX = e.clientX;
        pdrag.lastY = e.clientY;
        positionPhotoGhost(e.clientX, e.clientY);
        checkPhotoSwap(e.clientX, e.clientY);
      }
    });
    window.addEventListener('pointerup', () => {
      if (pdrag.pending || pdrag.active) cancelPhotoDrag();
    });
    window.addEventListener('pointercancel', () => {
      if (pdrag.pending || pdrag.active) cancelPhotoDrag();
    });
    /* 드래그 중에는 화면이 같이 스크롤되지 않게 */
    window.addEventListener('touchmove', (e) => {
      if (pdrag.active && e.cancelable) e.preventDefault();
    }, { passive: false });
  }

  function syncPhotoUI() {
    const n = (st.bg.photos || []).length;
    renderFrames();
    const pick = $('#btn-photo');
    if (pick) {
      /* 사진이 있으면 누를 때 큰 새창(순서 바꾸기)이 열린다 */
      pick.hidden = false;
      const label = n ? '📷 사진 크게 보기 · 순서 바꾸기' : '＋ 사진 고르기';
      if (pick.dataset.label !== label) {
        pick.dataset.label = label;
        const ic = label.slice(0, 2);
        pick.innerHTML = `<span class="sr-big-ic">${ic}</span> ${label.slice(2).trim()}`;
        pick.setAttribute('aria-label', n ? '사진 새창 열기' : '사진 고르기');
      }
    }
    $$('[data-dur]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.dur) === st.bg.photoDur));
    syncAspectUI();
    syncPhotoViewUI();
    schedulePanelFit();
  }

  /* ---------- 사진 전환효과 — 기본 '페이드' 고정 ---------- */
  function forceFade() {
    st.bg.transition = 'fade';
    st.bg.fadeOn = true;
    st.bg.fade = 0.7;
  }

  /** 채움/끼움 버튼을 지금 만지는 사진 값으로 */
  function syncPhotoViewUI() {
    const v = selectedView();
    const contain = !!(v && v.fit === 'contain');
    const fitBtn = $('#btn-fit');
    if (fitBtn) {
      /* 채움/끼움은 사진 단계에서만 — 다른 단계에서는 글자를 가리지 않게 숨긴다 */
      fitBtn.hidden = !v || (curStep !== 1 && curStep !== 0);
      fitBtn.classList.toggle('is-contain', contain);
      const ico = $('#btn-fit-ico');
      if (ico) ico.textContent = contain ? '▢' : '▣';
      const txt = $('#btn-fit-txt');
      if (txt) txt.textContent = contain ? '끼움' : '채움';
      fitBtn.setAttribute('aria-label', contain ? '사진 끼움 · 눌러서 채움' : '사진 채움 · 눌러서 끼움');
    }
  }

  /* ============================================================
     2 · 템플릿 (글자 3종 · 글꼴 3종 · 크기 · 자리)
     ============================================================ */
  function bindTemplate() {
    $$('[data-tpl]').forEach((b) => {
      b.addEventListener('click', () => setTemplate(b.dataset.tpl));
    });
    $$('[data-font]').forEach((b) => {
      b.addEventListener('click', () => {
        st.title.font = b.dataset.font;
        syncTemplateUI();
        draw();
        savePrefs();
      });
    });
    const size = $('#sr-tsize');
    if (size) {
      size.addEventListener('input', () => {
        st.title.size = S.clamp(Number(size.value) || 100, 56, 180);
        $('#sr-tsize-val').textContent = String(Math.round(st.title.size));
        draw();
      });
      size.addEventListener('change', savePrefs);
    }
    const up = $('#btn-up');
    const down = $('#btn-down');
    if (up) up.addEventListener('click', () => nudgeTitle(-0.02));
    if (down) down.addEventListener('click', () => nudgeTitle(0.02));

    const ti = $('#inp-title');
    if (ti) {
      ti.addEventListener('input', () => { st.title.main = ti.value; draw(); });
      ti.addEventListener('change', savePrefs);
    }
    const sb = $('#inp-sub');
    if (sb) {
      sb.addEventListener('input', () => { st.title.sub = sb.value; draw(); });
      sb.addEventListener('change', savePrefs);
    }
    const ar = $('#inp-artist');
    if (ar) {
      ar.addEventListener('input', () => {
        st.title.artist = ar.value;
        syncCredits();
        draw();
      });
      ar.addEventListener('change', savePrefs);
    }
    const ly = $('#inp-lyrics');
    const mu = $('#inp-music');
    [ly, mu].forEach((el) => {
      if (!el) return;
      el.addEventListener('input', () => { syncCredits(); draw(); });
      el.addEventListener('change', savePrefs);
    });
    const next = $('#btn-step2-next');
    if (next) next.addEventListener('click', () => openStep(3));
  }

  /* 템플릿마다 고칠 수 있는 칸이 다르다 */
  const TPL_FIELDS = {
    serif: { sub: true, credits: false },
    credits: { sub: false, credits: true },
    pop: { sub: false, credits: false }
  };

  function syncTemplateFields() {
    const f = TPL_FIELDS[st.title.tpl] || {};
    const sub = $('#inp-sub');
    if (sub) sub.hidden = !f.sub;
    const row = $('#row-credits');
    if (row) row.hidden = !f.credits;
  }

  function setTemplate(id) {
    const t = TPL[id];
    if (!t) return;
    st.title.tpl = id;
    /* 템플릿마다 마지막으로 맞춰 둔 자리를 기억한다 */
    const saved = st.title.tplPos ? st.title.tplPos[id] : null;
    st.title.posY = typeof saved === 'number' ? S.clamp(saved, 0.05, 0.95) : t.posY;
    /* 사용자가 직접 만진 값은 템플릿이 덮어쓰지 않는다 */
    const tc = st.eq.touched || (st.eq.touched = { x: false, y: false, size: false, style: false });
    if (!tc.x) st.eq.x = t.eqX;
    if (!tc.y) st.eq.y = t.eqY;
    if (!tc.size) st.eq.size = t.eqSize;
    syncTemplateUI();
    syncEqUI();
    draw();
    savePrefs();
  }

  function nudgeTitle(dy) {
    st.title.posY = S.clamp((st.title.posY == null ? 0.46 : st.title.posY) + dy, 0.05, 0.95);
    rememberTplPos();
    draw();
    savePrefs();
  }

  function rememberTplPos() {
    if (!st.title.tplPos) st.title.tplPos = {};
    if (st.title.tpl) st.title.tplPos[st.title.tpl] = st.title.posY;
  }

  function syncCredits() {
    const w = String($('#inp-lyrics') ? $('#inp-lyrics').value : '').trim();
    const m = String($('#inp-music') ? $('#inp-music').value : '').trim();
    const lines = [];
    if (w) lines.push('작사 | ' + w);
    if (m) lines.push('작곡 | ' + m);
    st.title.credits = lines;
  }

  function syncTemplateUI() {
    $$('[data-tpl]').forEach((b) => b.classList.toggle('is-on', b.dataset.tpl === st.title.tpl));
    $$('[data-font]').forEach((b) => b.classList.toggle('is-on', b.dataset.font === st.title.font));
    const size = $('#sr-tsize');
    if (size) size.value = String(Math.round(st.title.size));
    const out = $('#sr-tsize-val');
    if (out) out.textContent = String(Math.round(st.title.size));
    const ti = $('#inp-title');
    if (ti && ti.value !== (st.title.main || '')) ti.value = st.title.main || '';
    const sb = $('#inp-sub');
    if (sb && sb.value !== (st.title.sub || '')) sb.value = st.title.sub || '';
    const ar = $('#inp-artist');
    if (ar && ar.value !== (st.title.artist || '')) ar.value = st.title.artist || '';
    syncTemplateFields();
  }

  /* ---------- 미리보기 손짓 ----------
     1. 사진선택 단계: 사진 위치 이동 · 두 손가락 확대/축소
     2. 템플릿 단계(그 밖): 글자 위치 옮기기 (지금까지와 같음) ---------- */
  function bindStageGestures() {
    const stage = $('#sr-stage');
    if (!stage) return;
    const pts = new Map();
    let drag = null;

    function photoEditOn() {
      return curStep === 1 && (st.bg.photos || []).length > 0 && !!selectedPhotoId();
    }

    /* 단계마다 미리보기에서 손으로 옮기는 것이 다르다 */
    function editMode() {
      if (photoEditOn()) return 'photo';
      if (curStep === 3) return 'lyrics';
      if (curStep === 4) return 'eq';
      return 'title';
    }

    function frameSize() {
      const shell = $('#sr-shell');
      const r = (shell || stage).getBoundingClientRect();
      return { w: Math.max(40, r.width), h: Math.max(40, r.height) };
    }

    stage.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('button, a, input, textarea, select')) return;
      if (ev.pointerType === 'mouse' && ev.button > 0) return;
      blurFields();
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      try { stage.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      if (pts.size === 1) {
        const mode = editMode();
        if (mode === 'photo') {
          const v = selectedView();
          drag = {
            mode: 'photo', x0: ev.clientX, y0: ev.clientY,
            vx: v ? v.x : 0, vy: v ? v.y : 0, moved: false
          };
        } else if (mode === 'lyrics') {
          drag = {
            mode: 'lyrics', y0: ev.clientY,
            ly: st.lyrics.y == null ? 0.75 : st.lyrics.y,
            moved: false
          };
        } else if (mode === 'eq') {
          drag = {
            mode: 'eq', x0: ev.clientX, y0: ev.clientY,
            ex: st.eq.x == null ? 0.5 : st.eq.x,
            ey: st.eq.y == null ? 0.7 : st.eq.y,
            moved: false
          };
        } else {
          drag = {
            mode: 'title', y0: ev.clientY,
            posY: st.title.posY == null ? 0.46 : st.title.posY,
            moved: false
          };
        }
      } else if (pts.size === 2 && photoEditOn()) {
        const [a, b] = Array.from(pts.values());
        const v = selectedView();
        drag = {
          mode: 'pinch', dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
          scale: v ? v.scale : 1, moved: true
        };
      }
      ev.preventDefault();
    }, { passive: false });

    stage.addEventListener('pointermove', (ev) => {
      if (!pts.has(ev.pointerId) || !drag) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const r = stage.getBoundingClientRect();
      if (drag.mode === 'title' && pts.size === 1) {
        const dy = ev.clientY - drag.y0;
        if (Math.abs(dy) > 2) drag.moved = true;
        st.title.posY = S.clamp(drag.posY + dy / Math.max(60, r.height), 0.05, 0.95);
        rememberTplPos();
        draw();
      } else if (drag.mode === 'lyrics' && pts.size === 1) {
        const dy = ev.clientY - drag.y0;
        if (Math.abs(dy) > 2) drag.moved = true;
        st.lyrics.y = S.clamp(drag.ly + dy / Math.max(60, r.height), 0.45, 0.93);
        syncLyricsUI();
        draw();
      } else if (drag.mode === 'eq' && pts.size === 1) {
        const dx = ev.clientX - drag.x0, dy = ev.clientY - drag.y0;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
        st.eq.x = S.clamp(drag.ex + dx / Math.max(60, r.width), 0, 1);
        st.eq.y = S.clamp(drag.ey + dy / Math.max(60, r.height), 0.05, 0.95);
        touchEq('x');
        touchEq('y');
        syncEqUI();
        draw();
      } else if (drag.mode === 'photo' && pts.size === 1) {
        const v = selectedView();
        if (!v) return;
        const fr = frameSize();
        const dx = ev.clientX - drag.x0, dy = ev.clientY - drag.y0;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
        const lim = panLimit(v);
        v.x = S.clamp(drag.vx + dx / fr.w, -lim.x, lim.x);
        v.y = S.clamp(drag.vy + dy / fr.h, -lim.y, lim.y);
        draw();
      } else if (drag.mode === 'pinch' && pts.size >= 2) {
        const [a, b] = Array.from(pts.values());
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const v = selectedView();
        if (!v) return;
        v.scale = S.clamp(drag.scale * (d / drag.dist), 0.5, 3);
        syncPhotoViewUI();
        draw();
      }
      ev.preventDefault();
    }, { passive: false });

    const release = (ev) => {
      if (!pts.has(ev.pointerId)) return;
      pts.delete(ev.pointerId);
      try { stage.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      if (!pts.size) {
        if (drag && drag.moved) savePrefs();
        if (drag && drag.moved === false && ev.type === 'pointerup') togglePlay();
        drag = null;
      }
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('lostpointercapture', release);

    stage.addEventListener('wheel', (ev) => {
      if (!(st.bg.photos || []).length) return;
      if (curStep && curStep !== 1) return;
      ev.preventDefault();
      const v = selectedView();
      if (!v) return;
      const step = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.045 : 0.0017));
      v.scale = S.clamp(v.scale * step, 0.5, 3);
      syncPhotoViewUI();
      draw();
    }, { passive: false });
  }

  /* ============================================================
     3 · 음악 (파일 · SRT · AI 스튜디오)
     ============================================================ */
  function bindMusic() {
    const input = $('#file-audio');
    $('#btn-audio').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.value = '';
      if (files.length) await addSongs(files);
    });
    const next = $('#btn-step3-next');
    if (next) next.addEventListener('click', () => openStep(4));

    const srt = $('#file-srt');
    $('#btn-srt').addEventListener('click', () => srt.click());
    $('#btn-srt2').addEventListener('click', () => srt.click());
    srt.addEventListener('change', loadSrtFile);

    const edit = $('#btn-lyr-edit');
    if (edit) edit.addEventListener('click', toggleCues);
  }

  async function addSongs(files) {
    const list = files.filter((f) => /^audio\//.test(f.type || '') || /\.(mp3|wav|m4a|ogg|flac|aac|aiff?)$/i.test(f.name || ''));
    if (!list.length) { toast('노래 파일(MP3·WAV)을 골라 주세요.', 'err'); return; }
    if (list.length === 1) toast('노래를 준비하는 중…');
    else toast(`${list.length}곡을 준비하는 중…`);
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
        console.warn('[musicroom] decode failed', f && f.name, e);
        fail++;
      }
    }
    if (ok && !st.activeId) st.activeId = st.tracks[0].id;
    if (S.engine.playing) { S.engine.stop(); stopPlay(); }
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    if (lyr.cues.length) applyCues();
    refreshAll();
    if (ok) toast(`${ok}곡을 넣었어요${fail ? ` (${fail}곡은 열지 못했어요)` : ''}`, 'ok');
    else toast('노래를 열지 못했어요. MP3·WAV 파일인지 확인해 주세요.', 'err');
  }

  function removeSong(id) {
    const i = st.tracks.findIndex((t) => t.id === id);
    if (i < 0) return;
    if (S.engine.playing) { S.engine.stop(); stopPlay(); }
    st.tracks.splice(i, 1);
    if (st.activeId === id) st.activeId = st.tracks[0] ? st.tracks[0].id : null;
    if (lyr.targetId === id) lyr.targetId = st.tracks[0] ? st.tracks[0].id : null;
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    applyCues();
    refreshAll();
  }

  function renderSongs() {
    const wrap = $('#sr-songs');
    if (!wrap) return;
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
  }

  async function loadSrtFile() {
    const input = $('#file-srt');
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
      lyr.cues = cues;
      lyr.name = f.name;
      lyr.targetId = st.activeId || (st.tracks[0] ? st.tracks[0].id : null);
      applyCues();
      syncSrtUI();
      savePrefs();
      toast(`${cues.length}줄 자막을 넣었어요.`, 'ok');
    } catch (e) {
      console.error('[musicroom] srt file', e);
      toast('파일을 읽지 못했어요. .srt 파일인지 확인해 주세요.', 'err');
    }
  }

  function targetTrack() {
    if (!st.tracks.length) return null;
    if (lyr.targetId) {
      const t = st.tracks.find((x) => x.id === lyr.targetId);
      if (t) return t;
    }
    lyr.targetId = st.activeId || st.tracks[0].id;
    return st.tracks.find((x) => x.id === lyr.targetId) || st.tracks[0];
  }

  function applyCues() {
    const t = targetTrack();
    st.tracks.forEach((tr) => { if (!t || tr.id !== t.id) tr.cues = []; });
    if (t) {
      t.cues = lyr.cues.map((c) => ({ start: c.start, end: c.end, ko: c.ko, en: c.en || '' }));
      t.srtName = lyr.name;
    }
    draw();
  }

  function syncSrtUI() {
    const status = $('#sr-srt-status');
    if (status) {
      if (lyr.cues.length) {
        const first = lyr.cues[0], last = lyr.cues[lyr.cues.length - 1];
        status.hidden = false;
        status.textContent = `${lyr.name} · ${lyr.cues.length}줄 (${S.fmtClock(first.start)} ~ ${S.fmtClock(last.end)})`;
      } else {
        status.hidden = true;
        status.textContent = '';
      }
    }
    const edit = $('#btn-lyr-edit');
    if (edit) edit.hidden = !lyr.cues.length;
    if (!lyr.cues.length) {
      const box = $('#sr-cues');
      if (box) box.hidden = true;
    }
  }

  /* ---------- AI 스튜디오 ---------- */
  function restorePrompt() {
    const ta = $('#ta-ai-prompt');
    if (!ta) return;
    let saved = '';
    try { saved = localStorage.getItem(PROMPT_KEY) || ''; } catch (e) { /* ignore */ }
    const base = S.AISrt && S.AISrt.PROMPT_SENIOR;
    ta.value = saved || (Array.isArray(base) ? base.join('\n') : (base || ''));
  }

  function bindAiModal() {
    const open = $('#btn-ai');
    if (open) open.addEventListener('click', openAi);
    $('#ai-back').addEventListener('click', () => closeAi());
    $('#ai-modal').addEventListener('click', (e) => { if (e.target === $('#ai-modal')) closeAi(); });
    const ta = $('#ta-ai-prompt');
    if (ta) ta.addEventListener('input', () => {
      try { localStorage.setItem(PROMPT_KEY, ta.value); } catch (e) { /* ignore */ }
    });
    const copy = $('#btn-ai-copy');
    if (copy) copy.addEventListener('click', async () => {
      const text = ta.value.trim();
      if (!text) { toast('프롬프트가 비어 있어요.', 'err'); return; }
      const ok = await S.copyText(text);
      toast(ok ? '프롬프트를 복사했어요. AI 스튜디오에 붙여넣으세요.' : '복사가 막혔어요. 길게 눌러 직접 복사해 주세요.', ok ? 'ok' : 'err');
    });
  }

  function openAi() {
    $('#ai-modal').classList.add('is-open');
    $('#ai-modal').setAttribute('aria-hidden', 'false');
    document.body.classList.add('sr-lock');
    modalOpen = true;
    pushUi();
  }

  function closeAi(fromPop) {
    if (!modalOpen) return;
    modalOpen = false;
    $('#ai-modal').classList.remove('is-open');
    $('#ai-modal').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('sr-lock');
    if (!fromPop) popUi();
  }

  /* ---------- 가사 수정 (노래 들으면서 줄마다) ---------- */
  function bindCueEditor() {
    const play = $('#btn-cue-play');
    if (play) play.addEventListener('click', () => togglePlay());
  }

  function toggleCues() {
    const box = $('#sr-cues');
    if (!box) return;
    const show = box.hidden;
    box.hidden = !show;
    if (show) {
      buildCueRows();
      setTimeout(() => { try { box.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } }, 30);
    }
  }

  function buildCueRows() {
    const list = $('#cue-list');
    if (!list) return;
    list.innerHTML = '';
    lastCueShown = -1;
    lyr.cues.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'cue-row';
      row.dataset.i = String(i);
      row.innerHTML = `<input class="cue-t" type="text" value="${fmtCue(c.start)}" aria-label="${i + 1}번 시작 시간">` +
        `<input class="cue-x" type="text" value="${escapeHtml(c.ko || '')}" aria-label="${i + 1}번 가사">`;
      const t = row.querySelector('.cue-t');
      const x = row.querySelector('.cue-x');
      t.addEventListener('change', () => {
        let v = parseCue(t.value);
        v = S.clamp(v, 0, 36000);
        c.start = v;
        if (c.end <= v) c.end = Math.min(36000, v + 3);
        t.value = fmtCue(c.start);
        applyCues();
      });
      x.addEventListener('input', () => { c.ko = x.value; applyCues(); });
      list.appendChild(row);
    });
  }

  function fmtCue(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }

  function parseCue(str) {
    const t = String(str || '').trim();
    const m = t.match(/^(\d+):(\d+(?:\.\d+)?)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    const n = parseFloat(t.replace(',', '.'));
    return isFinite(n) ? n : 0;
  }

  function highlightCue(t) {
    const list = $('#cue-list');
    if (!list || $('#sr-cues').hidden) return;
    let k = -1;
    for (let i = 0; i < lyr.cues.length; i++) {
      if (t >= lyr.cues[i].start && t < lyr.cues[i].end) { k = i; break; }
    }
    if (k === lastCueShown) return;
    lastCueShown = k;
    $$('.cue-row', list).forEach((row) => row.classList.toggle('is-now', Number(row.dataset.i) === k));
    if (k >= 0) {
      const row = list.querySelector(`.cue-row[data-i="${k}"]`);
      if (row && row.scrollIntoView) {
        try { row.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
      }
    }
  }

  /* ============================================================
     4 · 디자인 (이퀄 · 효과)
     ============================================================ */
  function bindDesign() {
    $$('[data-eq]').forEach((b) => {
      b.addEventListener('click', () => {
        st.eq.style = b.dataset.eq;
        touchEq('style');
        syncEqUI();
        draw();
        savePrefs();
      });
    });
    const size = $('#sr-eqsize');
    if (size) {
      size.addEventListener('input', () => {
        st.eq.size = S.clamp((Number(size.value) || 100) / 100, 0.5, 1.8);
        touchEq('size');
        $('#sr-eqsize-val').textContent = String(Math.round(st.eq.size * 100));
        draw();
      });
      size.addEventListener('change', savePrefs);
    }
    const ex = $('#sr-eqx');
    if (ex) {
      ex.addEventListener('input', () => {
        st.eq.x = S.clamp((Number(ex.value) || 0) / 100, 0, 1);
        touchEq('x');
        $('#sr-eqx-val').textContent = String(Math.round(st.eq.x * 100));
        draw();
      });
      ex.addEventListener('change', savePrefs);
    }
    const ey = $('#sr-eqy');
    if (ey) {
      ey.addEventListener('input', () => {
        st.eq.y = S.clamp((Number(ey.value) || 0) / 100, 0.05, 0.95);
        touchEq('y');
        $('#sr-eqy-val').textContent = String(Math.round(st.eq.y * 100));
        draw();
      });
      ey.addEventListener('change', savePrefs);
    }
    $$('[data-fx]').forEach((b) => {
      b.addEventListener('click', () => {
        const k = b.dataset.fx;
        if (k === 'none') { st.fx.snow = false; st.fx.sparkle = false; }
        else if (k === 'snow') st.fx.snow = !st.fx.snow;
        else if (k === 'sparkle') st.fx.sparkle = !st.fx.sparkle;
        syncFxUI();
        draw();
        savePrefs();
      });
    });
    const next = $('#btn-step4-next');
    if (next) next.addEventListener('click', () => openStep(5));
  }

  function touchEq(k) {
    if (!st.eq.touched) st.eq.touched = { x: false, y: false, size: false, style: false };
    if (k) st.eq.touched[k] = true;
  }

  function syncEqUI() {
    $$('[data-eq]').forEach((b) => b.classList.toggle('is-on', b.dataset.eq === st.eq.style));
    const size = $('#sr-eqsize');
    if (size) size.value = String(Math.round((st.eq.size == null ? 1 : st.eq.size) * 100));
    const out = $('#sr-eqsize-val');
    if (out) out.textContent = String(Math.round((st.eq.size == null ? 1 : st.eq.size) * 100));
    const ex = $('#sr-eqx');
    const exv = Math.round((st.eq.x == null ? 0.5 : st.eq.x) * 100);
    if (ex) ex.value = String(exv);
    const exo = $('#sr-eqx-val');
    if (exo) exo.textContent = String(exv);
    const ey = $('#sr-eqy');
    const eyv = Math.round((st.eq.y == null ? 0.7 : st.eq.y) * 100);
    if (ey) ey.value = String(eyv);
    const eyo = $('#sr-eqy-val');
    if (eyo) eyo.textContent = String(eyv);
  }

  /* ============================================================
     3 · 가사 글자 (색 · 크기 · 위치)
     ============================================================ */
  function bindLyricsDesign() {
    $$('[data-lyrcolor]').forEach((b) => {
      b.addEventListener('click', () => setLyricColor(b.dataset.lyrcolor));
    });
    const size = $('#sr-lysize');
    if (size) {
      size.addEventListener('input', () => {
        st.lyrics.size = S.clamp(Number(size.value) || 70, 40, 160);
        $('#sr-lysize-val').textContent = String(Math.round(st.lyrics.size));
        draw();
      });
      size.addEventListener('change', savePrefs);
    }
    const up = $('#btn-lyr-up');
    const down = $('#btn-lyr-down');
    if (up) up.addEventListener('click', () => nudgeLyrics(-0.03));
    if (down) down.addEventListener('click', () => nudgeLyrics(0.03));
  }

  function setLyricColor(c) {
    const col = /^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : '#ffffff';
    st.lyrics.koColor = col;
    st.lyrics.enColor = '';
    /* 흰 가사는 부르는 부분이 노랑으로 차오르게, 다른 색은 그 색 그대로 */
    st.lyrics.karaokeColor = col.toLowerCase() === '#ffffff' ? '#ffe066' : col;
    syncLyricsUI();
    draw();
    savePrefs();
  }

  function nudgeLyrics(d) {
    st.lyrics.y = S.clamp((st.lyrics.y == null ? 0.75 : st.lyrics.y) + d, 0.45, 0.93);
    syncLyricsUI();
    draw();
    savePrefs();
  }

  function syncLyricsUI() {
    const col = String(st.lyrics.koColor || '#ffffff').toLowerCase();
    $$('[data-lyrcolor]').forEach((b) => {
      b.classList.toggle('is-on', String(b.dataset.lyrcolor).toLowerCase() === col);
    });
    const size = $('#sr-lysize');
    const v = Math.round(st.lyrics.size || 70);
    if (size) size.value = String(v);
    const out = $('#sr-lysize-val');
    if (out) out.textContent = String(v);
  }

  function syncFxUI() {
    const on = { snow: !!st.fx.snow, sparkle: !!st.fx.sparkle, none: !st.fx.snow && !st.fx.sparkle };
    $$('[data-fx]').forEach((b) => b.classList.toggle('is-on', !!on[b.dataset.fx]));
  }

  /* ============================================================
     재생 · 시간
     ============================================================ */
  function bindPlay() {
    const b = $('#btn-play');
    if (b) b.addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); });
    window.addEventListener('keydown', (e) => {
      const el = e.target;
      const tag = (el.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || el.isContentEditable) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    });
  }

  function togglePlay() {
    if (playing) stopPlay();
    else startPlay();
  }

  function startPlay() {
    if (st.tracks.length) {
      if (!S.tl.total) return;
      /* 폰에서 오디오가 잠들어 있으면 깨우고 재생 (제스처 안에서 호출됨) */
      if (S.engine.resumeIfNeeded) S.engine.resumeIfNeeded();
      const from = st.time >= S.tl.total - 0.08 ? 0 : st.time;
      S.engine.play(from);
      if (!S.engine.isPlaying()) {
        toast('미리보기를 재생하지 못했어요. 다시 한 번 눌러 주세요.', 'err');
        return;
      }
      playing = 'audio';
    } else {
      playing = 'idle';
      idleFrom = st.time || 0;
      idleStart = performance.now();
    }
    if (!rafId) rafId = requestAnimationFrame(tick);
    syncPlayUI();
  }

  /* 노래가 없을 때(사진만) 미리보기 길이 — 사진 한 장씩 다 돌면 다시 처음으로 */
  function idleTotal() {
    const n = (st.bg.photos || []).length;
    if (!n) return 6;
    const dur = Math.max(1.5, Number(st.bg.photoDur) || 4);
    return Math.max(2, n * dur);
  }

  function stopPlay() {
    if (playing === 'audio') S.engine.pause();
    playing = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    syncPlayUI();
    draw();
    updateTime();
  }

  function tick() {
    rafId = 0;
    if (!playing) return;
    if (playing === 'audio') {
      st.time = S.engine.currentTime();
    } else {
      st.time = idleFrom + (performance.now() - idleStart) / 1000;
    }
    const total = st.tracks.length ? S.tl.total : idleTotal();
    if (st.time >= total) {
      if (!st.tracks.length) {
        st.time = 0; idleFrom = 0; idleStart = performance.now();
      } else {
        st.time = S.tl.total;
        draw(); updateTime(); highlightCue(st.time);
        stopPlay();
        return;
      }
    }
    draw();
    updateTime();
    highlightCue(st.time);
    rafId = requestAnimationFrame(tick);
  }

  function updateTime() {
    const cur = $('#sr-cur');
    const tot = $('#sr-total');
    if (cur) cur.textContent = S.fmtClock(Math.max(0, st.time || 0));
    if (tot) tot.textContent = S.fmtClock(st.tracks.length ? S.tl.total : 0);
    const now = $('#cue-now');
    if (now) now.textContent = S.fmtClock(Math.max(0, st.time || 0));
  }

  function syncPlayUI() {
    const ico = $('#btn-play-ico');
    const btn = $('#btn-play');
    if (ico) ico.textContent = playing ? '❚❚' : '▶';
    if (btn) {
      btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
      btn.setAttribute('aria-label', playing ? '일시정지' : '재생');
    }
    const cp = $('#btn-cue-play');
    if (cp) cp.textContent = playing ? '❚❚ 멈춤' : '▶ 재생';
  }

  function bindVisibility() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && playing) stopPlay();
    });
  }

  /* 크게 보기 */
  function bindExpand() {
    const b = $('#btn-expand');
    if (!b) return;
    b.addEventListener('click', () => setMax(!isMax));
  }

  function setMax(on, fromPop) {
    const want = !!on;
    if (want === isMax) return;
    isMax = want;
    $('#sr-app').classList.toggle('is-max', isMax);
    if (isMax) pushUi();
    else if (!fromPop) popUi();
    const b = $('#btn-expand');
    if (b) {
      b.textContent = isMax ? '✕' : '⛶';
      b.setAttribute('aria-pressed', isMax ? 'true' : 'false');
      b.setAttribute('aria-label', isMax ? '크게 보기 닫기' : '크게 보기');
    }
    if (isMax && !panelOpen) { /* nothing */ }
    requestAnimationFrame(() => { fitStage(); draw(); });
  }

  /* ============================================================
     전체 새로 고침
     ============================================================ */
  function refreshAll() {
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    syncAspectUI();
    syncPhotoUI();
    syncTemplateUI();
    renderSongs();
    syncSrtUI();
    syncEqUI();
    syncLyricsUI();
    syncFxUI();
    updateTime();
    syncPlayUI();
    draw();
    schedulePanelFit();
  }

  /* ============================================================
     설정 기억
     ============================================================ */
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        v: 4,
        aspect: st.aspect,
        photoDur: st.bg.photoDur,
        trans: 'fade',
        tpl: st.title.tpl,
        tplPos: st.title.tplPos,
        font: st.title.font,
        tsize: st.title.size,
        posY: st.title.posY,
        eqStyle: st.eq.style,
        eqSize: st.eq.size,
        eqX: st.eq.x,
        eqY: st.eq.y,
        eqTouched: st.eq.touched,
        lyrColor: st.lyrics.koColor,
        lyrSize: st.lyrics.size,
        lyrY: st.lyrics.y,
        snow: !!st.fx.snow,
        sparkle: !!st.fx.sparkle,
        title: st.title.main,
        sub: st.title.sub,
        artist: st.title.artist,
        lyrics: $('#inp-lyrics') ? $('#inp-lyrics').value : '',
        music: $('#inp-music') ? $('#inp-music').value : ''
      }));
    } catch (e) { /* ignore */ }
  }

  function restorePrefs() {
    /* 비율은 기본 9:16 — 직접 고른 비율이 있을 때만 그것으로 시작 */
    try {
      const a = localStorage.getItem(ASPECT_KEY);
      if (ASPECTS[a]) st.aspect = a;
    } catch (e) { /* ignore */ }
    let d = null;
    try { d = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); } catch (e) { /* ignore */ }
    if (!d) return;
    if ([4, 8, 10].includes(Number(d.photoDur))) st.bg.photoDur = Number(d.photoDur);
    forceFade();
    if (TPL[d.tpl]) st.title.tpl = d.tpl;
    if (d.tplPos && typeof d.tplPos === 'object') {
      const map = {};
      Object.keys(d.tplPos).forEach((k) => {
        if (TPL[k] && typeof d.tplPos[k] === 'number') map[k] = S.clamp(d.tplPos[k], 0.05, 0.95);
      });
      st.title.tplPos = map;
    }
    if (['dandi', 'notoSerif', 'pretendard'].includes(d.font)) st.title.font = d.font;
    if (typeof d.tsize === 'number') st.title.size = S.clamp(d.tsize, 56, 180);
    if (typeof d.posY === 'number') st.title.posY = S.clamp(d.posY, 0.05, 0.95);
    if (['center', 'wave', 'ring', 'line', 'off'].includes(d.eqStyle)) st.eq.style = d.eqStyle;
    if (typeof d.eqSize === 'number') st.eq.size = S.clamp(d.eqSize, 0.5, 1.8);
    if (typeof d.eqX === 'number') st.eq.x = S.clamp(d.eqX, 0, 1);
    if (typeof d.eqY === 'number') st.eq.y = S.clamp(d.eqY, 0.05, 0.95);
    if (d.eqTouched && typeof d.eqTouched === 'object') {
      st.eq.touched = {
        x: !!d.eqTouched.x, y: !!d.eqTouched.y,
        size: !!d.eqTouched.size, style: !!d.eqTouched.style
      };
    }
    if (typeof d.lyrColor === 'string' && /^#[0-9a-f]{6}$/i.test(d.lyrColor)) {
      st.lyrics.koColor = d.lyrColor;
      st.lyrics.enColor = '';
      st.lyrics.karaokeColor = d.lyrColor.toLowerCase() === '#ffffff' ? '#ffe066' : d.lyrColor;
    }
    if (typeof d.lyrSize === 'number') st.lyrics.size = S.clamp(d.lyrSize, 40, 160);
    if (typeof d.lyrY === 'number') st.lyrics.y = S.clamp(d.lyrY, 0.45, 0.93);
    st.fx.snow = !!d.snow;
    st.fx.sparkle = !!d.sparkle;
    if (typeof d.title === 'string') st.title.main = d.title;
    if (typeof d.sub === 'string') st.title.sub = d.sub;
    if (typeof d.artist === 'string') st.title.artist = d.artist;
    const ly = $('#inp-lyrics');
    if (ly && typeof d.lyrics === 'string') ly.value = d.lyrics;
    const mu = $('#inp-music');
    if (mu && typeof d.music === 'string') mu.value = d.music;
    syncCredits();
  }

  /* ============================================================
     5 · 저장 — WebCodecs + mp4-muxer 고속 렌더링
     ============================================================ */
  function bindSave() {
    const save = $('#sv-save');
    if (save) save.addEventListener('click', () => startSave());
    const again = $('#sv-again');
    if (again) again.addEventListener('click', () => startSave());
    const cancel = $('#sv-cancel');
    if (cancel) cancel.addEventListener('click', () => {
      if (exporting) exporting.cancelled = true;
    });
    const share = $('#sv-share');
    if (share) share.addEventListener('click', shareVideo);
    const home = $('#sv-home');
    if (home) home.addEventListener('click', startOver);
  }

  /* 5단계에 들어오면 파일 이름만 보여 주고 — 저장은 사용자가 누를 때만 시작 */
  function prepareSave() {
    const name = $('#sv-filename');
    if (name) name.textContent = exportFileName('mp4');
    if (exporting) return;
    if (savedOnce && lastOut) { showDone(lastOut); return; }
    const done = $('#sv-done');
    if (done) done.hidden = true;
    const prog = $('#sv-prog');
    if (prog) prog.hidden = true;
    const save = $('#sv-save');
    if (save) save.hidden = !st.tracks.length;
  }

  function showDone(out) {
    const done = $('#sv-done');
    if (done) done.hidden = false;
    const prog = $('#sv-prog');
    if (prog) prog.hidden = true;
    const save = $('#sv-save');
    if (save) save.hidden = true;
    const file = $('#sv-done-file');
    if (file) {
      const name = (out && out.filename) || exportFileName('mp4');
      const mb = out && out.blob ? (out.blob.size / 1048576).toFixed(1) : '0';
      file.textContent = `${name} (${mb}MB)`;
    }
  }

  function startSave() {
    if (exporting) return;
    if (!st.tracks.length) {
      toast('먼저 3. 음악에서 노래를 골라 주세요.', 'err');
      openStep(3);
      return;
    }
    S.recalc();
    if (S.tl.total < 1) { toast('노래가 너무 짧아요.', 'err'); return; }
    if (playing) stopPlay();
    savedOnce = false;
    $('#sv-done').hidden = true;
    $('#sv-save').hidden = true;
    $('#sv-prog').hidden = false;
    setProg(1, '시작하는 중…');
    exporting = { mode: 'fast', cancelled: false };
    exportVideo().catch((e) => {
      console.error('[musicroom] export', e);
      exporting = null;
      showProgress(false);
      toast('영상을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err');
    });
  }

  function showProgress(on) {
    const p = $('#sv-prog');
    if (p) p.hidden = !on;
    const s = $('#sv-save');
    if (s) s.hidden = on;
    if (on) {
      const d = $('#sv-done');
      if (d) d.hidden = true;
      setProg(0, '준비 중…');
    }
  }

  function setProg(pct, note) {
    const p = S.clamp(pct, 0, 100);
    const fill = $('#sv-bar-fill');
    if (fill) fill.style.width = p.toFixed(1) + '%';
    const bar = $('#sv-bar');
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(p)));
    const pc = $('#sv-pct');
    if (pc) pc.textContent = Math.round(p) + '%';
    if (note) {
      const n = $('#sv-note');
      if (n) n.textContent = note;
    }
  }

  /* 탭이 가려져도 멈추지 않는 양보 */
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
    return { buffer: rendered, sampleRate: rendered.sampleRate };
  }

  /** 섞은 소리의 스펙트럼을 미리 계산해 막대가 실제 재생처럼 움직이게.
      긴 노래에서 메모리를 아끼려고 모노 복사본을 만들지 않고 원본에서 바로 읽는다. */
  function buildSpectrum(buffer, sampleRate) {
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
    const len = buffer.length;
    const at = (i) => {
      if (i < 0 || i >= len) return 0;
      const v = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
      return v || 0;
    };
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
          const s = at(start + i);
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
          const s = at(start + i);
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

  /* 저장처럼 무거운 작업 뒤 캔버스가 컨텍스트를 잃으면 미리보기가 하얗게 남는다.
     캔버스를 새로 만들어 다시 붙이고 한 장 그린다. */
  function rebuildCanvas() {
    const old = document.getElementById('sr-canvas');
    if (!old) return;
    const nc = document.createElement('canvas');
    nc.id = 'sr-canvas';
    nc.width = Math.max(2, old.width);
    nc.height = Math.max(2, old.height);
    nc.setAttribute('aria-hidden', 'true');
    old.replaceWith(nc);
    attachContextGuard(nc);
    try { S.Renderer.init(nc); } catch (e) { console.error('[musicroom] canvas reset', e); }
    fitStage();
    draw();
  }

  function attachContextGuard(cv) {
    if (!cv) return;
    cv.addEventListener('contextlost', (e) => {
      e.preventDefault();
      console.warn('[musicroom] canvas context lost');
      setTimeout(() => { try { rebuildCanvas(); } catch (err) { /* ignore */ } }, 150);
    }, false);
    cv.addEventListener('contextrestored', () => {
      try { S.Renderer.init(cv); fitStage(); draw(); } catch (e) { console.error(e); }
    }, false);
  }

  /** 화면을 한 장씩 그려 H.264 + AAC MP4 로 만든다 */
  async function runFastExport() {
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    const W = A.w, H = A.h;
    /* 인코더에 넣는 해상도 — 긴 변 1280px (16:9 1280×720 · 9:16 720×1280 · 1:1 1080×1080).
       화면은 원래 크기로 그린 뒤 한 장씩 줄여 넣어, 휴대폰에서도 메모리가 버틴다. */
    const outScale = Math.min(1, 1280 / Math.max(W, H));
    const OW = Math.max(2, Math.round(W * outScale / 2) * 2);
    const OH = Math.max(2, Math.round(H * outScale / 2) * 2);
    const range = { from: 0, to: S.tl.total };
    const duration = Math.max(0.1, range.to - range.from);
    const bitrate = Math.min(4000000, Math.max(2200000, Math.round(OW * OH * 3.2)));

    setProg(2, '음악을 담을 준비 중…');
    let mix = null;
    try { mix = await renderMixOffline(range); }
    catch (e) { console.warn('[musicroom export] offline mix failed', e); mix = null; }
    if (!exporting || exporting.cancelled) return null;

    const needAudio = st.tracks.some((t) => t.buffer);
    let acodec = null;
    if (mix) acodec = await pickAudioCodec(mix.sampleRate, mix.buffer.numberOfChannels);
    if (needAudio && (!mix || !acodec)) throw new Error('오디오 인코더를 쓸 수 없어요');

    const codec = await pickVideoCodec(OW, OH, bitrate);
    if (!codec) throw new Error('영상 인코더를 쓸 수 없어요');
    if (!exporting || exporting.cancelled) return null;

    const muxerOptions = {
      target: new self.Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width: OW, height: OH },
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
    videoEncoder.configure({ codec, width: OW, height: OH, bitrate, framerate: FPS, avc: { format: 'avc' } });

    /* 큰 화면(1920 등)을 그대로 인코더에 넣지 않고, 한 장씩 1280px 로 줄여 넣는다 */
    let fit = null;
    if (OW !== W || OH !== H) {
      fit = document.createElement('canvas');
      fit.width = OW; fit.height = OH;
    }
    const fitCtx = fit ? fit.getContext('2d', { alpha: false }) : null;

    const spec = mix ? buildSpectrum(mix.buffer, mix.sampleRate) : null;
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
        let src = cv;
        if (fitCtx) {
          fitCtx.drawImage(cv, 0, 0, OW, OH);
          src = fit;
        }
        const frame = new VideoFrame(src, {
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
      rebuildCanvas();
    }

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
      if (!chosen) { toast('이 브라우저에서는 영상 저장을 할 수 없어요.', 'err'); resolve(null); return; }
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
        rebuildCanvas(); syncPlayUI();
        const cancelled = !exporting || exporting.cancelled;
        exporting = null;
        if (cancelled) { resolve({ cancelled: true }); return; }
        const blob = new Blob(chunks, { type: chosen.mime || 'video/webm' });
        resolve(blob.size > 800 ? { blob, filename } : null);
      };

      st.time = 0;
      S.engine.play(0);
      playing = 'audio';
      if (!rafId) rafId = requestAnimationFrame(tick);
      const startedAt = performance.now();
      const total = Math.max(0.1, S.tl.total);
      const timer = setInterval(() => {
        const t = Math.min(total, (performance.now() - startedAt) / 1000);
        setProg((t / total) * 99, '영상 녹화하는 중… 이 화면을 닫지 마세요');
        if (t >= total) clearInterval(timer);
      }, 200);
      rec.start(1000);
    });
  }

  async function exportVideo() {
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
    showProgress(false);
    toast('영상을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err');
  }

  function finishExport(out) {
    exporting = null;
    savedOnce = true;
    lastOut = out;
    setProg(100, '완료');
    showDone(out);
    const mb = (out.blob.size / 1048576).toFixed(1);
    S.download(out.blob, out.filename);
    try { draw(); } catch (e) { /* ignore */ }
    toast(`영상 저장 완료! (${mb}MB)`, 'ok');
  }

  /* 공유하기 — 프레임공방과 같은 방식(파일 공유), 안 되면 안내 */
  async function shareVideo() {
    if (!lastOut || !lastOut.blob) {
      toast('먼저 영상을 저장해 주세요.', 'err');
      return;
    }
    const filename = lastOut.filename || exportFileName('mp4');
    const file = new File([lastOut.blob], filename, { type: lastOut.blob.type || 'video/mp4' });
    if (navigator.share) {
      try {
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: '뮤직공방' });
          return;
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    toast('공유가 안 열려요. 저장된 영상을 카톡에서 골라 보내 주세요.', 'err');
  }

  /* 처음으로 — 사진·음악·글자를 모두 지우고 첫 화면으로 */
  function startOver() {
    if (exporting) { toast('저장하는 중이에요. 끝나면 눌러 주세요.', 'err'); return; }
    if (playing) stopPlay();
    (st.bg.photos || []).forEach((id) => {
      const rec = S.images.get(id);
      if (rec) {
        try { URL.revokeObjectURL(rec.url); } catch (e) { /* ignore */ }
        try { S.Renderer.forgetImage(id); } catch (e) { /* ignore */ }
        S.images.delete(id);
      }
    });
    selPhotoId = null;
    lyr.cues = [];
    lyr.name = '';
    lyr.targetId = null;
    lastOut = null;
    savedOnce = false;
    applyDefaults();
    S.recalc();
    st.time = 0;
    ['#inp-title', '#inp-sub', '#inp-artist', '#inp-lyrics', '#inp-music'].forEach((sel) => {
      const el = $(sel);
      if (el) el.value = '';
    });
    const box = $('#sr-cues');
    if (box) box.hidden = true;
    const list = $('#cue-list');
    if (list) list.innerHTML = '';
    try {
      localStorage.removeItem(PREFS_KEY);
      localStorage.removeItem(ASPECT_KEY);
    } catch (e) { /* ignore */ }
    S.Renderer.resize();
    refreshAll();
    openStep(1);
    fitStage();
    draw();
    toast('처음으로 돌아왔어요.', 'ok');
  }

  function finishCancel() {
    exporting = null;
    showProgress(false);
    setProg(0, '준비 중…');
    const s = $('#sv-save');
    if (s) s.hidden = false;
    toast('저장을 그만두었어요.');
  }

  /* ============================================================
     그 밖 — 드래그 뒤 키패드가 올라오지 않게
     ============================================================ */
  function guardKeyboardOnDrag() {
    let downWasField = false;
    document.addEventListener('pointerdown', (e) => {
      const t = e.target;
      downWasField = !!(t && t.closest && t.closest('input,textarea,select'));
    }, true);
    const release = () => {
      if (downWasField) return;
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.blur) a.blur();
    };
    document.addEventListener('pointerup', release, true);
    document.addEventListener('touchend', release, true);
    document.addEventListener('pointercancel', release, true);
  }

  /* 처음 캔버스에도 복구 장치를 붙인다 */
  attachContextGuard(document.getElementById('sr-canvas'));

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
})();
