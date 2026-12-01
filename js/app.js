/* ============================================================
   app.js — UI wiring, files, playback, tap-sync, export
   ============================================================ */
(function () {
  'use strict';
  const S = window.SPS;
  const L = S.Lyrics;
  const $ = S.$, $$ = S.$$;
  const st = S.state;

  let rafId = null;
  let exporting = null;
  let dragDepth = 0;

  const sync = { active: false, ko: [], en: [], taps: [], idx: 0, only: null };

  /* ============================================================
     boot
     ============================================================ */
  document.addEventListener('DOMContentLoaded', init);

  function init() {
    S.engine = new S.AudioEngine();
    S.applyTheme(S.getTheme());
    S.loadLook();

    const canvas = document.getElementById('preview');
    S.Renderer.init(canvas);

    buildFontSelects();
    bindAspect();
    bindTabs();
    bindHeader();
    bindTheme();
    bindTransport();
    bindTracks();
    bindBackground();
    bindCanvasGestures();
    bindStageExpand();
    bindEq();
    bindLyrics();
    bindAiSrt();
    bindTitle();
    bindTitleEditor();
    bindExport();
    bindKeyboard();
    bindDragDrop();

    S.Timeline.init();
    S.Timeline.onSeek = (t) => commitSeek(t);
    S.Timeline.onScrub = (t) => scrub(t);
    S.Timeline.onSelect = (id) => selectTrack(id, true);

    fitStage();
    window.addEventListener('resize', fitStage);
    window.addEventListener('resize', () => updateTitleStyleUI());   // 제목 미리보기 폭 다시 맞추기
    window.addEventListener('orientationchange', () => setTimeout(fitStage, 240));
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => fitStage());
      ro.observe(document.getElementById('stage'));
      ro.observe(document.querySelector('.topbar'));
    }
    bindVisibility();

    syncControls();
    applyAspectUI();
    refreshAll();
    S.Renderer.draw(0);
    updateTransport();

    // canvas needs the webfonts actually loaded
    if (document.fonts && document.fonts.load) {
      Promise.all([
        document.fonts.load('300 48px "Noto Serif KR"'),
        document.fonts.load('400 48px "Gowun Batang"'),
        document.fonts.load('700 48px "Dandi"').catch(() => {}),
        document.fonts.load('300 48px "Montserrat"'),
        document.fonts.load('400 48px "Playfair Display"'),
        document.fonts.load('400 48px "Jua"').catch(() => {}),
        document.fonts.load('400 48px "Pretendard Variable"').catch(() => {})
      ]).then(() => { draw(); updateTitleStyleUI(); }).catch(() => {});
      // 어떤 글꼴이든 늦게 도착하면 한 번 다시 그린다 — 제목 글꼴이
      // 내려받기 전에 그려져 다른 글꼴로 굳는 일을 막는다
      if (document.fonts.ready) {
        document.fonts.ready.then(() => { draw(); updateTitleStyleUI(); }).catch(() => {});
      }
      if (document.fonts.addEventListener) {
        document.fonts.addEventListener('loadingdone', () => {
          if (exporting) return;
          draw();
          updateTitleStyleUI();   // 늦게 도착한 글꼴로 미리보기 폭 다시 맞추기
        });
      }
    }

    // keep placeholder stage in sync with tracks
    updateEmptyState();
  }

  /* ============================================================
     helpers
     ============================================================ */
  function draw() {
    S.Renderer.draw(st.time || 0);
  }

  function refreshAll() {
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    renderTrackList();
    renderTimestamp();
    renderBgGrid();
    renderLyricSelect();
    renderCues();
    renderSyncUI();
    S.Timeline.render();
    updateTransport();
    updateEmptyState();
    syncControls();
    draw();
    S.saveLookSoon();
  }

  function updateEmptyState() {
    const empty = document.getElementById('stage-empty');
    if (!empty) return;
    empty.classList.toggle('hide', st.tracks.length > 0);
    // a preview that just got its first song may now be worth turning
    if (fsMode && !fsRotManual) syncFsRotate();
  }

  function updateTransport() {
    const total = S.tl.total || 0;
    tlSec = Math.floor(st.time || 0);
    document.getElementById('time-cur').textContent = S.fmtClock(st.time || 0);
    document.getElementById('time-total').textContent = S.fmtClock(total);
    const playing = S.engine && S.engine.playing;
    const btn = document.getElementById('btn-play');
    btn.classList.toggle('is-playing', !!playing);
    document.getElementById('now-playing').classList.toggle('is-playing', !!playing);
    const act = S.trackAt(st.time || 0);
    const np = document.getElementById('np-title');
    if (act && act.track) {
      np.textContent = `${act.track.displayTitle || act.track.title}${st.tracks.length > 1 ? `  ·  ${act.index + 1}/${st.tracks.length}` : ''}`;
    } else {
      np.textContent = st.tracks.length ? '재생 준비됨' : '재생할 곡을 추가하세요';
    }
    const trackCount = document.getElementById('track-count');
    if (trackCount) trackCount.textContent = `${st.tracks.length}곡 · ${S.fmtClock(total)}`;
    syncPlayLabel();
    syncFsBar();
  }

  function applyAspectUI() {
    const stage = document.getElementById('stage');
    stage.classList.toggle('is-vertical', st.aspect === '9:16');
    stage.style.setProperty('--ar', st.aspect === '9:16' ? '9 / 16' : '16 / 9');
    document.getElementById('stage-badge').textContent = st.aspect === '9:16' ? '9:16 · 1080×1920' : '16:9 · 1920×1080';
    S.$$('.aspect-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.aspect === st.aspect));
    fitStage();
  }

  /** size the preview shell so it always fits the stage box (no layout feedback) */
  function fitStage() {
    const stage = document.getElementById('stage');
    const shell = document.getElementById('canvas-shell');
    if (!stage || !shell) return;
    const tb = document.querySelector('.topbar');
    if (tb) document.documentElement.style.setProperty('--topbar-h', tb.offsetHeight + 'px');
    const cs = getComputedStyle(stage);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const aw = Math.max(100, stage.clientWidth - padX - 4);
    const ah = Math.max(70, stage.clientHeight - padY - 4);
    const ar = st.aspect === '9:16' ? 9 / 16 : 16 / 9;
    let w = aw, h = w / ar;
    if (h > ah) { h = ah; w = h * ar; }
    shell.style.width = Math.floor(w) + 'px';
    shell.style.height = Math.floor(h) + 'px';
    // back the canvas with only the pixels actually on screen (huge GPU/heat saver)
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const need = (Math.floor(w) * dpr) / (S.Renderer.W || 1920);
    S.Renderer.setDisplayScale(Math.min(1, Math.max(0.34, need)));
  }

  function setAspect(a) {
    if (st.aspect === a) return;
    st.aspect = a;
    S.Renderer.resize();
    // the pan/zoom limits depend on the frame's shape — pull a leftover offset
    // back inside the new frame instead of drawing the photo past its edge
    setBgView({ scale: st.bg.scale || 1, x: st.bg.x || 0, y: st.bg.y || 0 }, { draw: false });
    applyAspectUI();
    refreshAll();
    // in ⛶ 크게보기, 16:9 on a portrait phone turns itself; 9:16 stays upright
    if (fsMode) { fsRotManual = false; syncFsRotate(); }
    S.toast(a === '9:16' ? '쇼츠 세로 (1080×1920)' : '유튜브 가로 (1920×1080)');
  }

  function selectTrack(id, fromTimeline) {
    if (!st.tracks.some((t) => t.id === id)) return;
    st.activeId = id;
    renderTrackList();
    renderLyricSelect();
    renderCues();
    S.Timeline.render();
    updateTransport();
    if (fromTimeline) { /* seek handled by timeline */ }
  }

  function applyTitlesFromState() { /* no-op hook for clarity */ }

  /* ============================================================
     fonts
     ============================================================ */
  function buildFontSelects() {
    // 각 항목을 그 글꼴로 보여 준다(크롬·엣지 PC 드롭다운) — 어떤 글꼴인지 눈으로 고르기 쉽게
    const opts = Object.keys(S.FONTS).map((k) => {
      const stack = String(S.FONTS[k].stack || '').replace(/"/g, '&quot;');
      return `<option value="${k}" style="font-family:${stack}">${S.FONTS[k].label}</option>`;
    }).join('');
    document.getElementById('lyr-font').innerHTML = opts;
    document.getElementById('title-font').innerHTML = opts;

    // 빠른 제목 스타일 칩
    const chips = document.getElementById('title-style-chips');
    if (chips) {
      chips.innerHTML = '';
      S.TITLE_STYLES.forEach((p) => {
        const b = S.el('button', null, escapeHtml(p.name));
        b.type = 'button';
        b.dataset.style = p.key;
        b.title = `${(S.FONTS[p.font] || {}).label || p.font} · ${p.size}`;
        b.addEventListener('click', () => applyTitleStyle(p.font, p.size, p.name));
        chips.appendChild(b);
      });
    }
  }

  /* ---------- 제목 전용 글꼴·크기 ---------- */
  /** S.FONTS 키 -> 첫 번째 글꼴 이름 ("'Dandi',..." -> Dandi) */
  function firstFamily(stack) {
    return String(stack || '').split(',')[0].replace(/["']/g, '').trim();
  }

  /** 제목 글꼴을 캔버스에 쓰기 전에 실제로 불러오고, 다 불러오면 다시 그린다.
      (안 불러 온 채로 그리면 다른 글꼴로 보이고 그대로 굳어 버린다) */
  function ensureTitleFont(key) {
    const f = S.FONTS[key];
    if (!f || !document.fonts || !document.fonts.load) return Promise.resolve();
    const fam = firstFamily(f.stack);
    if (!fam) return Promise.resolve();
    return document.fonts.load(`${f.weight || 400} 100px "${fam}"`, '가나다 ABC 123')
      .then(() => { draw(); updateTitleStyleUI(); })
      .catch(() => {});
  }

  function titleSampleText() {
    const first = String(st.title.main || '').split('\n').map((s) => s.trim()).find(Boolean);
    if (first) return first;
    const tr = S.activeTrack ? S.activeTrack() : null;
    const name = tr ? String(tr.displayTitle || tr.title || '').trim() : '';
    return name || '가을 저녁 플레이리스트';
  }

  /** 제목 미리보기 줄을 상자 폭에 맞춰 줄인다 (글꼴이 늦게 도착해도 다시 맞춤) */
  function fitTitleSample(sample, baseFs, track) {
    const apply = (fs) => {
      sample.style.fontSize = `${fs}px`;
      sample.style.letterSpacing = `${(fs * track).toFixed(2)}px`;
    };
    let fs = baseFs;
    apply(fs);
    if (!sample.clientWidth) return;   // 숨은 패널 — 탭을 열 때 다시 맞춘다
    const cs = getComputedStyle(sample);
    const avail = sample.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const rng = document.createRange();
    rng.selectNodeContents(sample);
    let guard = 0;
    while (rng.getBoundingClientRect().width > avail && fs > 11 && guard++ < 40) {
      fs -= 1;
      apply(fs);
    }
  }

  /** 제목 카드의 미리보기 줄 + 현재 값 표시 + 칩 선택 상태를 state에 맞춘다 */
  function updateTitleStyleUI() {
    const sel = document.getElementById('title-font');
    const f = S.FONTS[st.title.font] || S.FONTS.montserrat;
    if (sel && sel.value !== st.title.font) sel.value = st.title.font;
    const nameOut = document.getElementById('title-font-name');
    if (nameOut) nameOut.textContent = firstFamily(f.stack) || 'Montserrat';

    const sizeOut = document.getElementById('title-size-val');
    if (sizeOut) sizeOut.textContent = String(Math.round(st.title.size));
    const range = document.getElementById('title-size');
    if (range && +range.value !== Math.round(st.title.size)) range.value = Math.round(st.title.size);

    const sample = document.getElementById('title-font-sample');
    if (sample) {
      sample.textContent = titleSampleText();
      sample.style.fontFamily = f.stack;
      sample.style.fontWeight = String(f.weight || 400);
      sample.style.color = st.title.color || '#ffffff';
      // 영상(1920 기준)보다 작은 상자라 비율로 줄이고, 넘치면 들어갈 때까지 더 줄인다
      const tr = (f.track == null ? 0.17 : f.track);
      const base = S.clamp(Math.round(st.title.size * 0.30), 13, 34);
      fitTitleSample(sample, base, tr);
    }

    const chips = document.getElementById('title-style-chips');
    if (chips) {
      S.$$('button', chips).forEach((b) => {
        const p = S.TITLE_STYLES.find((x) => x.key === b.dataset.style);
        const on = !!p && p.font === st.title.font && Math.abs(p.size - st.title.size) < 0.5;
        b.classList.toggle('is-on', on);
      });
    }

    const reset = document.getElementById('title-style-reset');
    if (reset) {
      const d = S.TITLE_DEFAULT;
      reset.textContent = `↺ 기본값으로 (${firstFamily((S.FONTS[d.font] || {}).stack) || 'Montserrat'} · ${d.size})`;
      reset.disabled = st.title.font === d.font && Math.abs(st.title.size - d.size) < 0.5;
    }
  }

  /** 제목 글꼴·크기를 한 번에 바꾼다(색·위치·크레딧은 그대로) */
  function applyTitleStyle(font, size, label) {
    if (S.FONTS[font]) st.title.font = font;
    if (typeof size === 'number') st.title.size = S.clamp(size, S.TITLE_SIZE.min, S.TITLE_SIZE.max);
    ensureTitleFont(st.title.font);
    updateTitleStyleUI();
    draw();
    S.saveLookSoon();
    if (label) S.toast(`제목 스타일을 "${label}"(으)로 바꿨어요`, 'ok');
  }

  function resetTitleStyle() {
    applyTitleStyle(S.TITLE_DEFAULT.font, S.TITLE_DEFAULT.size);
    S.toast('제목 글꼴·크기를 처음 값으로 되돌렸어요', 'ok');
  }

  /* ============================================================
     tabs / aspect / header
     ============================================================ */
  function bindAspect() {
    S.$$('.aspect-btn').forEach((btn) => {
      btn.addEventListener('click', () => setAspect(btn.dataset.aspect));
    });
  }

  function bindTabs() {
    S.$$('.tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        S.$$('.tab').forEach((t) => t.classList.toggle('is-active', t === tab));
        S.$$('.panel').forEach((p) => p.classList.toggle('is-active', p.dataset.panel === tab.dataset.tab));
        document.querySelector('.panels').scrollTop = 0;
        // 숨은 판넬은 폭을 잴 수 없어서, 제목 탭을 열 때 글꼴 미리보기를 다시 맞춘다
        if (tab.dataset.tab === 'title') updateTitleStyleUI();
      });
    });
  }

  function bindHeader() {
    document.getElementById('btn-copy-ts').addEventListener('click', copyTimestamps);
    document.getElementById('btn-copy-ts2').addEventListener('click', copyTimestamps);
    document.getElementById('btn-thumb').addEventListener('click', () => {
      // 📸 썸네일 만들기 모달 (없으면 예전처럼 바로 저장)
      if (S.Thumb) S.Thumb.open();
      else saveThumbnail();
    });
    document.getElementById('btn-export').addEventListener('click', openExportModal);
  }

  /* ---------------- ⛶ preview expand ---------------- */
  let fsMode = false;
  let fsRot = false;          // stage currently turned 90° (16:9 on a portrait phone)
  let fsRotManual = false;    // the user flipped 🔄 themselves — stop auto-deciding

  /** a 16:9 preview only needs turning when the screen itself is portrait and there's
      something playing — an empty stage keeps its 「음악 추가」 card upright */
  function autoRotate() {
    return st.aspect === '16:9' && window.innerHeight > window.innerWidth && st.tracks.length > 0;
  }

  function applyRotate(on) {
    const stage = document.getElementById('stage');
    fsRot = !!on;
    if (stage) stage.classList.toggle('landscape-rotated', fsRot);
    const btn = document.getElementById('fs-rotate');
    if (btn) {
      // 9:16 is already a portrait frame — turning it sideways would only crop it
      btn.hidden = st.aspect !== '16:9';
      btn.classList.toggle('is-on', fsRot);
      btn.setAttribute('aria-pressed', fsRot ? 'true' : 'false');
      btn.title = fsRot ? '세로로 보기 (원래 방향)' : '가로로 크게 보기 (화면 돌리기)';
    }
    requestAnimationFrame(() => { fitStage(); draw(); });
  }

  function syncFsRotate() {
    applyRotate(!fsRotManual && autoRotate());
  }

  function setFsMode(on) {
    if (on === fsMode) return;
    fsMode = on;
    document.body.classList.toggle('fs-preview', on);
    document.documentElement.classList.toggle('fs-lock', on);
    const bar = document.getElementById('stage-fs-bar');
    if (bar) bar.hidden = !on;
    const btn = document.getElementById('stage-expand');
    if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) {
      syncFsRotate();
    } else {
      fsRotManual = false;
      applyRotate(false);
    }
    requestAnimationFrame(() => {
      fitStage();
      draw();
      syncFsBar();
    });
  }

  function bindStageExpand() {
    const btn = document.getElementById('stage-expand');
    if (btn) btn.addEventListener('click', (e) => { e.stopPropagation(); setFsMode(!fsMode); });
    const close = document.getElementById('fs-close');
    if (close) close.addEventListener('click', (e) => { e.stopPropagation(); setFsMode(false); });
    const play = document.getElementById('fs-play');
    if (play) play.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); togglePlay(); });
    const rot = document.getElementById('fs-rotate');
    if (rot) rot.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (st.aspect !== '16:9') return;
      fsRotManual = true;
      applyRotate(!fsRot);
    });
    // rotating the phone while expanded should land on the best fit again
    const reflow = () => {
      if (!fsMode) return;
      const want = !fsRotManual && autoRotate();
      if (want !== fsRot) applyRotate(want);
    };
    window.addEventListener('orientationchange', () => setTimeout(reflow, 260));
    window.addEventListener('resize', reflow);
  }

  function syncFsBar() {
    const cur = document.getElementById('fs-cur');
    if (!cur) return;
    cur.textContent = S.fmtClock(st.time || 0);
    const totalEl = document.getElementById('fs-total');
    if (totalEl) totalEl.textContent = '/ ' + S.fmtClock(S.tl.total || 0);
    const p = document.getElementById('fs-play');
    if (p) p.classList.toggle('is-playing', !!(S.engine && S.engine.playing));
  }

  /* ---------------- light / dark theme ---------------- */
  function syncThemeButton() {
    const light = document.documentElement.getAttribute('data-theme') === 'light';
    const btn = document.getElementById('btn-theme');
    if (!btn) return;
    const ico = btn.querySelector('.ico'), em = btn.querySelector('em');
    if (ico) ico.textContent = light ? '🌙' : '☀️';
    if (em) em.textContent = light ? '다크' : '라이트';
    btn.setAttribute('aria-label', light ? '다크 테마로 바꾸기' : '라이트 테마로 바꾸기');
    btn.setAttribute('aria-pressed', light ? 'true' : 'false');
  }

  function bindTheme() {
    syncThemeButton();
    const btn = document.getElementById('btn-theme');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      S.setTheme(next);
      syncThemeButton();
      draw();
      S.toast(next === 'light' ? '☀️ 라이트 테마로 바꿨어요' : '🌙 다크 테마로 바꿨어요');
    });
  }

  async function copyTimestamps() {
    if (!st.tracks.length) return S.toast('음악을 먼저 추가해 주세요', 'err');
    const text = timestampText();
    const ok = await S.copyText(text);
    S.toast(ok ? '타임스탬프를 복사했어요. 유튜브 설명란에 붙여넣으세요!' : '복사에 실패했어요. 아래 미리보기에서 직접 긁어 주세요.', ok ? 'ok' : 'err');
  }

  function timestampText() {
    return st.tracks.map((tr, i) => `${S.fmtClock(S.tl.starts[i])} ${tr.displayTitle || tr.title}`).join('\n');
  }

  function renderTimestamp() {
    const pre = document.getElementById('ts-preview');
    if (!st.tracks.length) {
      pre.textContent = '음악을 추가하면 자동으로 만들어집니다.';
      return;
    }
    pre.textContent = timestampText();
  }

  function saveThumbnail() {
    // render one frame at full 1920×1080 so the PNG is not upscaled from the preview
    S.Renderer.setFullRes(true);
    draw();
    S.Renderer.thumbnailBlob((blob) => {
      S.Renderer.setFullRes(false);
      fitStage();
      draw();
      if (!blob) return S.toast('썸네일을 만들지 못했어요', 'err');
      const name = `suno-thumbnail-${st.aspect === '9:16' ? '9x16' : '16x9'}.png`;
      S.download(blob, name);
      S.toast('썸네일 PNG를 저장했어요', 'ok');
    });
  }

  /* ============================================================
     transport
     ============================================================ */
  function bindTransport() {
    document.getElementById('btn-play').addEventListener('click', togglePlay);
    document.getElementById('btn-stop').addEventListener('click', stopAll);
    const vol = document.getElementById('volume');
    vol.value = st.volume == null ? 0.9 : st.volume;
    vol.addEventListener('input', () => {
      const v = +vol.value;
      S.engine.setVolume(v);
      document.getElementById('vol-ico').textContent = v === 0 ? '🔇' : v < 0.45 ? '🔉' : '🔊';
    });
  }

  async function togglePlay() {
    if (!st.tracks.length) { S.toast('음악을 먼저 추가해 주세요', 'err'); return; }
    if (S.engine.playing) { pauseAll(); return; }
    if (playBusy) return;
    playBusy = true;
    try { await playFrom(st.time || 0); } finally { playBusy = false; }
  }

  let playBusy = false;

  async function playFrom(t) {
    try {
      await S.engine.resume();
      if (t >= S.tl.total - 0.2) t = 0;
      st.time = t;
      S.engine.play(t);
      startLoop();
      updateTransport();
    } catch (e) {
      console.error(e);
      S.toast('재생을 시작하지 못했어요: ' + (e.message || e), 'err');
    }
  }

  function pauseAll() {
    st.time = S.engine.pause();
    stopLoop();
    draw();
    updateTransport();
    S.Timeline.tick(st.time);
  }

  function stopAll() {
    S.engine.stop();
    st.time = 0;
    stopLoop();
    draw();
    updateTransport();
    S.Timeline.tick(0);
  }

  function seek(t) {
    const wasPlaying = S.engine.playing;
    st.time = S.engine.seek(t);
    if (wasPlaying) startLoop();
    draw();
    updateTransport();
    S.Timeline.tick(st.time);
  }

  /* ---- timeline scrubbing --------------------------------------------
     While a finger/mouse drags the timeline we only redraw the preview.
     Restarting every audio source on each pointermove (the old behaviour)
     was the app's worst CPU/audio glitch during a seek.                    */
  let scrubWasPlaying = false;

  function scrub(t) {
    if (!Number.isFinite(t)) return;
    if (S.engine.playing) {
      scrubWasPlaying = true;
      st.time = S.engine.pause();
      stopLoop();
    }
    st.time = S.clamp(t, 0, S.tl.total || 0);
    S.engine.idle(st.time);
    S.Renderer.draw(st.time);
    S.Timeline.tick(st.time);
    document.getElementById('time-cur').textContent = S.fmtClock(st.time);
    document.getElementById('btn-play').classList.toggle('is-playing', false);
    document.getElementById('now-playing').classList.toggle('is-playing', false);
  }

  function commitSeek(t) {
    const resume = scrubWasPlaying;
    scrubWasPlaying = false;
    seek(t);
    if (resume) playFrom(st.time);
  }

  function startLoop() {
    if (rafId) return;
    const step = () => {
      rafId = null;
      if (document.hidden && !exporting) return;      // resumed on visibilitychange
      if (!S.engine.playing && !exporting) return;
      rafId = requestAnimationFrame(step);
      const t = S.engine.currentTime();
      S.Renderer.draw(t);
      st.time = t;
      tickTransport(t);
      S.Timeline.tick(t);
      if (exporting) {
        updateProgress(t);
        if (t >= exporting.range.to - 0.03) finishExport(false);
      } else if (t >= S.tl.total - 0.04) {
        onPlaybackEnd();
      }
    };
    rafId = requestAnimationFrame(step);
  }

  let tlSec = -1;
  /** per-frame DOM work kept to the minimum: text once a second, playhead every frame */
  function tickTransport(t) {
    const s = Math.floor(t);
    if (s === tlSec) return;
    tlSec = s;
    document.getElementById('time-cur').textContent = S.fmtClock(t);
    syncFsBar();
    const act = S.trackAt(t);
    document.getElementById('np-title').textContent = act && act.track
      ? `${act.track.displayTitle || act.track.title}${st.tracks.length > 1 ? `  ·  ${act.index + 1}/${st.tracks.length}` : ''}`
      : (st.tracks.length ? '재생 준비됨' : '재생할 곡을 추가하세요');
  }

  /* page hidden → stop drawing/audio so a background tab does not burn battery.
     An export keeps running (the recorder needs the clock) with a watchdog. */
  function bindVisibility() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (exporting) {
          document.getElementById('prog-note').textContent = '탭이 가려져 있어요. 돌아오면 마저 이어집니다. 화면을 끄지 마세요.';
          return;
        }
        if (S.engine.playing) pauseAll();
        stopLoop();
      } else {
        if (exporting || S.engine.playing) startLoop();
        else draw();
      }
    });
  }

  function stopLoop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function onPlaybackEnd() {
    st.time = S.tl.total;
    S.engine.pause();
    st.time = S.tl.total;
    stopLoop();
    draw();
    updateTransport();
    S.Timeline.tick(st.time);
    if (sync.active) {
      sync.active = false;
      S.toast('곡이 끝났어요. "이 곡 자막으로 적용"을 눌러 주세요');
      renderSyncUI();
    }
  }

  function bindKeyboard() {
    document.addEventListener('keydown', (e) => {
      const el = e.target;
      const tag = (el.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (sync.active && S.engine.playing) tapSync();
        else togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault(); seek((st.time || 0) - 5);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault(); seek((st.time || 0) + 5);
      } else if (e.code === 'Home') {
        e.preventDefault(); seek(0);
      } else if (e.code === 'Escape' && fsMode) {
        e.preventDefault(); setFsMode(false);
      }
    });
  }

  /* ============================================================
     tracks
     ============================================================ */
  function bindTracks() {
    const input = document.getElementById('audio-input');
    const drop = document.getElementById('audio-drop');
    drop.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      await addAudioFiles(input.files);
      input.value = '';
    });
    document.getElementById('empty-add').addEventListener('click', () => input.click());
    document.getElementById('empty-demo').addEventListener('click', loadDemo);
    document.getElementById('crossfade').addEventListener('input', (e) => {
      st.crossfade = +e.target.value;
      document.getElementById('cf-val').textContent = st.crossfade.toFixed(1) + '초';
      refreshTiming();
      S.saveLookSoon();
    });
  }

  /** recalc track offsets + repaint timeline only (no full DOM rebuild) */
  function refreshTiming() {
    S.recalc();
    st.time = S.clamp(st.time || 0, 0, S.tl.total);
    renderTimestamp();
    S.Timeline.render();
    updateTransport();
    const cf = document.getElementById('crossfade');
    const note = cf.closest('.field').querySelector('.field-note');
    if (note) {
      note.textContent = (st.crossfade > 0 && S.tl.cf < st.crossfade - 0.01)
        ? `짧은 곡이 있어 실제로는 ${S.tl.cf.toFixed(1)}초까지만 겹칩니다.`
        : '0초면 곡이 딱 끊겨 넘어가고, 3초면 부드럽게 겹쳐 넘어가요.';
    }
    draw();
  }

  async function addAudioFiles(files) {
    const list = Array.from(files || []).filter((f) => /^audio\//.test(f.type) || /\.(mp3|wav|m4a|ogg|flac|aac|aiff?)$/i.test(f.name));
    if (!list.length) { S.toast('오디오 파일(MP3·WAV·M4A)을 골라 주세요', 'err'); return; }
    S.toast(list.length > 1 ? `${list.length}곡을 불러오는 중…` : '곡을 불러오는 중…');
    let ok = 0, fail = 0, newId = null;
    for (const f of list) {
      try {
        const buffer = await S.engine.decode(f);
        if (!buffer || !(buffer.duration > 0.05)) throw new Error('empty');
        const title = S.prettyName(f.name);
        const tr = {
          id: S.uid(),
          name: f.name,
          title,
          displayTitle: title,
          file: f,
          url: null,                     // no blob URL kept: the File itself is enough
          buffer,
          duration: buffer.duration,
          cues: [],
          bgImageId: null,
          srtName: ''
        };
        st.tracks.push(tr);
        if (!newId) newId = tr.id;
        ok++;
      } catch (e) {
        console.error('decode failed', f.name, e);
        fail++;
      }
    }
    if (newId) st.activeId = newId;
    else if (!st.activeId && st.tracks.length) st.activeId = st.tracks[0].id;
    if (S.engine.playing) { S.engine.stop(); stopLoop(); st.time = 0; }
    refreshAll();
    draw();
    if (ok) S.toast(`${ok}곡을 추가했어요${fail ? ` (${fail}곡 실패)` : ''}`, 'ok');
    else S.toast('곡을 읽지 못했어요. MP3/WAV 파일인지 확인해 주세요.', 'err');
  }
  function renderTrackList() {
    const wrap = document.getElementById('track-list');
    wrap.innerHTML = '';
    if (!st.tracks.length) {
      wrap.innerHTML = '<div class="cue-empty">아직 곡이 없어요. 위에서 음악을 추가하세요.</div>';
      return;
    }
    st.tracks.forEach((tr, i) => {
      const row = S.el('div', 'track-row' + (tr.id === st.activeId ? ' is-active' : ''));
      row.dataset.id = tr.id;
      row.innerHTML = `
        <div class="tr-index">${i + 1}</div>
        <div class="tr-main">
          <input class="tr-title" value="${escapeAttr(tr.displayTitle || tr.title)}" spellcheck="false" title="곡 제목 — 타임스탬프·지금 재생 표시에 쓰여요. 비우면 파일 이름" aria-label="${escapeAttr((i + 1) + '번 곡 제목')}">
          <div class="tr-meta">
            <span>${S.fmtClock(tr.duration)}</span>
            <span class="dot"></span>
            <span class="badge">${tr.cues && tr.cues.length ? '가사 ' + tr.cues.length + '줄' : '가사 없음'}</span>
          </div>
        </div>
        <div class="tr-actions">
          <button data-act="up" title="위로">▲</button>
          <button data-act="down" title="아래로">▼</button>
          <button data-act="del" class="del" title="삭제">✕</button>
        </div>`;
      row.addEventListener('click', (e) => {
        if (e.target.closest('input,button')) return;
        selectTrack(tr.id);
      });
      row.querySelector('.tr-title').addEventListener('change', (e) => {
        tr.displayTitle = e.target.value.trim() || tr.title;
        S.Timeline.render();
        renderTimestamp();
        updateTransport();
        draw();
        S.saveLookSoon();
      });
      row.querySelectorAll('.tr-actions button').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = b.dataset.act;
          const idx = S.trackIndex(tr.id);
          if (act === 'up' && idx > 0) {
            st.tracks.splice(idx - 1, 0, st.tracks.splice(idx, 1)[0]);
            refreshAll();
          } else if (act === 'down' && idx < st.tracks.length - 1) {
            st.tracks.splice(idx + 1, 0, st.tracks.splice(idx, 1)[0]);
            refreshAll();
          } else if (act === 'del') {
            removeTrack(tr.id);
          }
        });
      });
      wrap.appendChild(row);
    });
  }

  function removeTrack(id) {
    const idx = S.trackIndex(id);
    if (idx < 0) return;
    const tr = st.tracks[idx];
    st.tracks.splice(idx, 1);
    if (tr.url) URL.revokeObjectURL(tr.url);
    tr.buffer = null;               // let the decoded audio go
    tr.file = null;
    if (st.activeId === id) st.activeId = st.tracks[0] ? st.tracks[0].id : null;
    if (S.engine.playing) { S.engine.stop(); stopLoop(); st.time = 0; }
    refreshAll();
    draw();
  }

  /* ============================================================
     background
     ============================================================ */
  function bindBackground() {
    const input = document.getElementById('bg-input');
    const drop = document.getElementById('bg-drop');
    drop.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      await addBgFiles(input.files);
      input.value = '';
    });

    document.getElementById('bg-target').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn'); if (!b) return;
      st.bg.target = b.dataset.target;
      S.$$('#bg-target .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      renderBgGrid();
    });
    document.getElementById('bg-fit').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn'); if (!b) return;
      st.bg.fit = b.dataset.fit;
      S.$$('#bg-fit .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      const [lo] = bgScaleRange();
      if ((st.bg.scale || 1) < lo) st.bg.scale = lo;
      setBgView({ scale: st.bg.scale || 1, x: st.bg.x || 0, y: st.bg.y || 0 });
      S.Timeline.render();
    });
    document.getElementById('bg-dim').addEventListener('input', (e) => {
      st.bg.dim = +e.target.value;
      document.getElementById('dim-val').textContent = Math.round(st.bg.dim * 100) + '%';
      draw(); S.saveLookSoon();
    });
    document.getElementById('ken-burns').addEventListener('change', (e) => {
      st.bg.kenBurns = e.target.checked;
      draw(); S.saveLookSoon();
    });

    // photo size / position (sliders + pinch/drag share the same state)
    const bindBgRange = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => { setBgView({ [key]: +el.value }); });
    };
    bindBgRange('bg-scale', 'scale');
    bindBgRange('bg-x', 'x');
    bindBgRange('bg-y', 'y');
    const resetBtn = document.getElementById('bg-reset');
    if (resetBtn) resetBtn.addEventListener('click', () => resetBgView(false));
    const stageReset = document.getElementById('stage-bg-reset');
    if (stageReset) stageReset.addEventListener('click', (e) => { e.stopPropagation(); resetBgView(false); });
  }

  /* ============================================================
     background photo: zoom / pan (pinch, drag, wheel, sliders)
     ============================================================ */
  const BG_MIN = 0.4, BG_MAX = 4;

  function effBgId() {
    const tr = S.activeTrack();
    return (st.bg.target === 'track' && tr) ? (tr.bgImageId || null) : st.bg.imageId;
  }

  function hasBgImage() {
    const id = effBgId();
    if (!id) return false;
    const rec = S.images.get(id);
    return !!(rec && rec.img);
  }

  function bgScaleRange() {
    return st.bg.fit === 'cover' ? [1, BG_MAX] : [BG_MIN, BG_MAX];
  }

  /** how far the photo may be pushed before its edges show inside the frame */
  function bgOffsetBounds() {
    const rec = S.images.get(effBgId());
    const W = (S.Renderer && S.Renderer.W) || 1920;
    const H = (S.Renderer && S.Renderer.H) || 1080;
    if (!rec || !rec.img || !rec.img.naturalWidth) return { x: 0.5, y: 0.5 };
    const iw = rec.img.naturalWidth, ih = rec.img.naturalHeight;
    const us = Math.max(0.4, st.bg.scale || 1);
    if (st.bg.fit === 'cover') {
      const s = Math.max(W / iw, H / ih) * Math.max(1, us);
      return {
        x: Math.max(0, (iw * s - W) / 2 / W),
        y: Math.max(0, (ih * s - H) / 2 / H)
      };
    }
    const fit = Math.min((W * 0.94) / iw, (H * 0.94) / ih) * us;
    return {
      x: Math.max(0.04, (W - iw * fit) / 2 / W + 0.06),
      y: Math.max(0.04, (H - ih * fit) / 2 / H + 0.06)
    };
  }

  let bgDrawPending = 0;
  function drawSoon() {
    if (bgDrawPending) return;
    bgDrawPending = requestAnimationFrame(() => { bgDrawPending = 0; draw(); });
  }

  /** single place that clamps + applies a background view change */
  function setBgView(patch, opts) {
    const bg = st.bg;
    const [lo, hi] = bgScaleRange();
    if (patch.scale != null) bg.scale = S.clamp(patch.scale, lo, hi);
    const b = bgOffsetBounds();
    if (patch.x != null) bg.x = S.clamp(patch.x, -b.x, b.x);
    if (patch.y != null) bg.y = S.clamp(patch.y, -b.y, b.y);
    syncBgView();
    if (!opts || opts.draw !== false) drawSoon();
    S.saveLookSoon();
  }

  function resetBgView(quiet) {
    st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0;
    syncBgView();
    draw();
    S.saveLookSoon();
    if (!quiet) S.toast('배경을 처음 크기·위치로 돌렸어요');
  }

  function syncBgView() {
    const bg = st.bg;
    const sc = typeof bg.scale === 'number' ? bg.scale : 1;
    const x = typeof bg.x === 'number' ? bg.x : 0;
    const y = typeof bg.y === 'number' ? bg.y : 0;
    const sEl = document.getElementById('bg-scale');
    if (sEl) {
      sEl.value = sc;
      const out = document.getElementById('bg-scale-val');
      if (out) out.textContent = Math.round(sc * 100) + '%';
    }
    const xEl = document.getElementById('bg-x');
    if (xEl) {
      xEl.value = x;
      const out = document.getElementById('bg-x-val');
      if (out) out.textContent = Math.abs(x) < 0.02 ? '가운데' : `${Math.round(Math.abs(x) * 100)}% ${x > 0 ? '오른쪽' : '왼쪽'}`;
    }
    const yEl = document.getElementById('bg-y');
    if (yEl) {
      yEl.value = y;
      const out = document.getElementById('bg-y-val');
      if (out) out.textContent = Math.abs(y) < 0.02 ? '가운데' : `${Math.round(Math.abs(y) * 100)}% ${y > 0 ? '아래' : '위'}`;
    }
    const stage = document.getElementById('stage');
    const has = hasBgImage();
    if (stage) stage.classList.toggle('has-bg', has);
    const moved = has && (Math.abs(sc - 1) > 0.005 || Math.abs(x) > 0.004 || Math.abs(y) > 0.004);
    const chip = document.getElementById('stage-bg-reset');
    if (chip) chip.hidden = !moved;
  }

  /** two-finger pinch + drag pan (+ mouse wheel / drag) on the preview */
  function bindCanvasGestures() {
    const stage = document.getElementById('stage');
    if (!stage) return;
    const pts = new Map();
    let mode = null;
    let base = null;

    /* When ⛶ 크게보기 turns the stage 90° on a portrait phone, screen axes and
       stage axes are swapped. Everything below works in the stage's own (un-rotated)
       frame, so pan / pinch / wheel stay true to the finger and to the photo. */
    const isRotated = () => stage.classList.contains('landscape-rotated');

    /** client (px) → stage-local px, origin at the stage's top-left */
    const toLocal = (sx, sy) => {
      const r = stage.getBoundingClientRect();
      const w = stage.clientWidth || 1;
      const h = stage.clientHeight || 1;
      let dx = sx - (r.left + r.width / 2);
      let dy = sy - (r.top + r.height / 2);
      if (isRotated()) {
        // rotate(90deg): screen = (-localY, localX) → local = (screenY, -screenX)
        const t = dx;
        dx = dy;
        dy = -t;
      }
      return { x: dx + w / 2, y: dy + h / 2 };
    };

    /** the stage box in its own frame (no transforms, no rotation) */
    const rectOf = () => ({ left: 0, top: 0, width: stage.clientWidth || 1, height: stage.clientHeight || 1 });
    const stats = () => {
      const r = rectOf();
      const list = Array.from(pts.values());
      if (list.length < 2) return null;
      const [a, b] = list;
      const dx = b.x - a.x, dy = b.y - a.y;
      return {
        dist: Math.hypot(dx, dy) || 1,
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        r
      };
    };
    const snap = () => ({ scale: st.bg.scale || 1, x: st.bg.x || 0, y: st.bg.y || 0 });

    const endGesture = () => {
      mode = null;
      base = null;
      pts.clear();
      stage.classList.remove('touching', 'grabbing');
      syncBgView();
      S.saveLookSoon();
    };

    stage.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button > 0) return;
      if (!hasBgImage()) return;
      if (ev.target.closest('button, a, input, textarea, select, .stage-empty')) return;
      const p0 = toLocal(ev.clientX, ev.clientY);
      pts.set(ev.pointerId, p0);
      try { stage.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      stage.classList.add('touching');
      ev.preventDefault();
      if (pts.size === 1) {
        const r = rectOf();
        mode = 'pan';
        base = Object.assign({ px: p0.x, py: p0.y, w: r.width, h: r.height }, snap());
      } else {
        const s = stats();
        mode = 'pinch';
        base = Object.assign({ dist: s.dist, cx: s.cx, cy: s.cy, r: s.r, w: s.r.width, h: s.r.height }, snap());
      }
    });

    stage.addEventListener('pointermove', (ev) => {
      if (!pts.has(ev.pointerId)) return;
      const p = toLocal(ev.clientX, ev.clientY);
      pts.set(ev.pointerId, p);
      ev.preventDefault();

      if (mode === 'pan' && pts.size === 1 && base) {
        const dx = (p.x - base.px) / Math.max(1, base.w);
        const dy = (p.y - base.py) / Math.max(1, base.h);
        if (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002) stage.classList.add('grabbing');
        setBgView({ x: base.x + dx, y: base.y + dy });
      } else if (mode === 'pinch' && pts.size >= 2 && base) {
        const s = stats();
        const k = s.dist / Math.max(1, base.dist);
        const [lo, hi] = bgScaleRange();
        const wanted = S.clamp(base.scale * k, lo, hi);
        const kk = wanted / Math.max(0.0001, base.scale);
        // keep the point under the fingers still (zoom around the pinch centre)
        const fx = (base.cx - base.r.left) / Math.max(1, base.w) - 0.5;
        const fy = (base.cy - base.r.top) / Math.max(1, base.h) - 0.5;
        const mvx = (s.cx - base.cx) / Math.max(1, base.w);
        const mvy = (s.cy - base.cy) / Math.max(1, base.h);
        setBgView({
          scale: wanted,
          x: kk * base.x + (1 - kk) * fx + mvx,
          y: kk * base.y + (1 - kk) * fy + mvy
        });
      }
    });

    const release = (ev) => {
      if (!pts.has(ev.pointerId)) return;
      pts.delete(ev.pointerId);
      try { stage.releasePointerCapture(ev.pointerId); } catch (e) { /* already released */ }
      if (pts.size === 0) {
        endGesture();
      } else if (pts.size === 1) {
        const [only] = Array.from(pts.values());
        const r = rectOf();
        mode = 'pan';
        base = Object.assign({ px: only.x, py: only.y, w: r.width, h: r.height }, snap());
      }
    };
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('lostpointercapture', release);

    // mouse wheel / trackpad pinch (ctrl+wheel) zoom around the cursor
    stage.addEventListener('wheel', (ev) => {
      if (!hasBgImage()) return;
      if (ev.target.closest('.stage-empty')) return;
      ev.preventDefault();
      const r = rectOf();
      const pt = toLocal(ev.clientX, ev.clientY);
      const unit = ev.deltaMode === 1 ? 0.045 : ev.deltaMode === 2 ? 0.5 : 0.0017;
      const step = Math.exp(-ev.deltaY * unit * (ev.ctrlKey ? 2.4 : 1));
      const cur = st.bg.scale || 1;
      const [lo, hi] = bgScaleRange();
      const wanted = S.clamp(cur * step, lo, hi);
      const kk = wanted / Math.max(0.0001, cur);
      const fx = (pt.x - r.left) / Math.max(1, r.width) - 0.5;
      const fy = (pt.y - r.top) / Math.max(1, r.height) - 0.5;
      setBgView({
        scale: wanted,
        x: kk * (st.bg.x || 0) + (1 - kk) * fx,
        y: kk * (st.bg.y || 0) + (1 - kk) * fy
      });
    }, { passive: false });

    stage.addEventListener('dblclick', (ev) => {
      if (!hasBgImage()) return;
      if (ev.target.closest('button, .stage-empty')) return;
      resetBgView(true);
    });

    /* a simple tap on the title text in the preview opens the title sheet —
       the most direct way to "write my own title". Drags/pinches are ignored. */
    let tap = null;
    stage.addEventListener('pointerdown', (ev) => {
      tap = (ev.pointerType === 'mouse' && ev.button > 0)
        ? null
        : { id: ev.pointerId, x: ev.clientX, y: ev.clientY, t: performance.now() };
    });
    stage.addEventListener('pointerup', (ev) => {
      const t0 = tap; tap = null;
      if (!t0 || t0.id !== ev.pointerId) return;
      if (Math.hypot(ev.clientX - t0.x, ev.clientY - t0.y) > 8) return;
      if (performance.now() - t0.t > 600) return;
      if (ev.target.closest('button, a, input, textarea, select, .stage-empty, .stage-fs-bar')) return;
      if (stage.classList.contains('landscape-rotated')) return;
      if (hitTitle(ev.clientX, ev.clientY)) openTitleEditor();
    });
    stage.addEventListener('pointercancel', () => { tap = null; });
  }

  /** is this screen point on the title block that is drawn in the video? */
  function hitTitle(cx, cy) {
    const rect = S.Renderer.titleRect;
    const cv = document.getElementById('preview');
    if (!rect || !cv) return false;
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const x = ((cx - r.left) / r.width) * (S.Renderer.W || 1920);
    const y = ((cy - r.top) / r.height) * (S.Renderer.H || 1080);
    const pad = 20;
    return x >= rect.x0 - pad && x <= rect.x1 + pad && y >= rect.y0 - pad && y <= rect.y1 + pad;
  }

  async function addBgFiles(files) {
    const list = Array.from(files || []).filter((f) => /^image\//.test(f.type));
    if (!list.length) { S.toast('이미지 파일을 골라 주세요', 'err'); return; }
    let lastId = null;
    for (const f of list) {
      try {
        const rec = await loadImageFile(f);
        S.images.set(rec.id, rec);
        lastId = rec.id;
      } catch (e) {
        S.toast(`이미지를 읽지 못했어요: ${f.name}`, 'err');
      }
    }
    if (lastId) applyBgImage(lastId);
    S.toast(`${list.length}장의 배경을 추가했어요`, 'ok');
  }

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      const done = () => resolve({ id: S.uid(), name: file.name, url, img, w: img.naturalWidth, h: img.naturalHeight });
      img.onload = () => {
        // decode() makes sure the pixels are ready before the first draw —
        // otherwise a big photo can paint as an empty frame for a moment
        if (img.decode) img.decode().then(done, done);
        else done();
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image decode')); };
      img.src = url;
    });
  }

  /** the preview always shows the playhead's track, so applying a photo to the
      selected track also moves the playhead there — otherwise the new photo is
      stored (and marked as active) while the frame does not change at all */
  function focusTrack(tr) {
    if (!tr) return;
    const act = S.trackAt(st.time || 0);
    if (act && act.track && act.track.id === tr.id) return;
    const idx = S.trackIndex(tr.id);
    if (idx < 0) return;
    const start = (S.tl.starts && S.tl.starts[idx]) || 0;
    seek(Math.min(Math.max(0, S.tl.total - 0.05), start + 0.05));
  }

  function applyBgImage(id) {
    const prevId = effBgId();
    if (st.bg.target === 'track') {
      const tr = S.activeTrack();
      if (tr) tr.bgImageId = id;
      focusTrack(tr);
    } else {
      st.bg.imageId = id;
    }
    // a photo always starts at 100% and centred: a zoom/pan that was set for the
    // previous photo would crop the new one into a corner
    if (prevId !== id) resetBgView(true);
    renderBgGrid();
    S.Timeline.render();
    syncBgView();
    draw();
    S.saveLookSoon();
  }

  function renderBgGrid() {
    const grid = document.getElementById('bg-grid');
    grid.innerHTML = '';
    const tr = S.activeTrack();
    const effective = (st.bg.target === 'track' && tr) ? (tr.bgImageId || null) : st.bg.imageId;

    const none = S.el('button', 'bg-thumb none', '배경 없음');
    none.addEventListener('click', () => {
      if (st.bg.target === 'track' && tr) tr.bgImageId = null;
      else { st.bg.imageId = null; }
      renderBgGrid(); syncBgView(); draw(); S.Timeline.render();
      document.getElementById('bg-chip').textContent = '기본 그라데이션';
    });
    if (!effective) none.classList.add('is-active');
    grid.appendChild(none);

    S.images.forEach((rec) => {
      const b = S.el('button', 'bg-thumb' + (rec.id === effective ? ' is-active' : ''));
      b.innerHTML = `<img src="${rec.url}" alt=""><span>${escapeHtml(rec.name)}</span>`;
      if (st.bg.imageId === rec.id) b.insertAdjacentHTML('beforeend', '<b class="badge">전체</b>');
      b.addEventListener('click', () => {
        applyBgImage(rec.id);
        document.getElementById('bg-chip').textContent = S.prettyName(rec.name);
      });
      const del = S.el('button', 'del', '✕');
      del.title = '이 배경 지우기';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        S.images.delete(rec.id);
        S.Renderer.forgetImage(rec.id);
        if (rec.url) URL.revokeObjectURL(rec.url);
        rec.img = null;
        if (st.bg.imageId === rec.id) st.bg.imageId = null;
        st.tracks.forEach((t) => { if (t.bgImageId === rec.id) t.bgImageId = null; });
        renderBgGrid(); syncBgView(); draw(); S.Timeline.render();
      });
      b.appendChild(del);
      grid.appendChild(b);
    });

    const chip = document.getElementById('bg-chip');
    if (effective) {
      const rec = S.images.get(effective);
      if (rec) chip.textContent = S.prettyName(rec.name);
    } else chip.textContent = '기본 그라데이션';
  }

  /* ============================================================
     equalizer
     ============================================================ */
  function bindEq() {
    const styles = document.getElementById('eq-styles');
    styles.addEventListener('click', (e) => {
      const b = e.target.closest('.eq-style'); if (!b) return;
      st.eq.style = b.dataset.style;
      S.$$('.eq-style').forEach((x) => x.classList.toggle('is-active', x === b));
      document.getElementById('eq-chip').textContent = b.querySelector('b').textContent;
      draw(); S.Timeline.render(); S.saveLookSoon();
    });
    const colors = document.getElementById('eq-colors');
    colors.addEventListener('click', (e) => {
      const b = e.target.closest('.swatch'); if (!b || b.classList.contains('custom')) return;
      st.eq.color = b.dataset.color;
      S.$$('#eq-colors .swatch').forEach((x) => x.classList.toggle('is-active', x === b));
      document.getElementById('eq-color').value = st.eq.color;
      draw(); S.saveLookSoon();
    });
    const colorInput = document.getElementById('eq-color');
    colorInput.addEventListener('input', () => {
      st.eq.color = colorInput.value;
      S.$$('#eq-colors .swatch').forEach((x) => x.classList.remove('is-active'));
      draw(); S.saveLookSoon();
    });
    const bindRange = (id, key, out, fmt, apply) => {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        st.eq[key] = +el.value;
        document.getElementById(out).textContent = fmt(+el.value);
        draw(); S.saveLookSoon();
      });
    };
    bindRange('eq-opacity', 'opacity', 'eq-opacity-val', (v) => Math.round(v * 100) + '%');
    bindRange('eq-y', 'y', 'eq-y-val', (v) => Math.round(v * 100) + '%');
    bindRange('eq-sens', 'sensitivity', 'eq-sens-val', (v) => v.toFixed(1) + '×');
  }

  /* ============================================================
     lyrics
     ============================================================ */
  function bindLyrics() {
    document.getElementById('lyric-track').addEventListener('change', (e) => {
      selectTrack(e.target.value);
    });

    document.getElementById('srt-one').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const tr = S.activeTrack(); if (!tr) { S.toast('곡을 먼저 추가해 주세요', 'err'); return; }
      try {
        const text = await f.text();
        const cues = L.cuesFromSRT(text);
        if (!cues.length) throw new Error('empty');
        tr.cues = cues; tr.srtName = f.name;
        refreshAll(); draw();
        S.toast(`${cues.length}줄 자막을 넣었어요`, 'ok');
      } catch (err) {
        S.toast('SRT를 읽지 못했어요. 형식을 확인해 주세요.', 'err');
      }
      e.target.value = '';
    });

    document.getElementById('srt-two').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []).slice(0, 2);
      if (files.length < 2) { S.toast('한국어·영어 SRT 두 개를 골라 주세요', 'err'); return; }
      const tr = S.activeTrack(); if (!tr) { S.toast('곡을 먼저 추가해 주세요', 'err'); return; }
      try {
        const texts = await Promise.all(files.map((f) => f.text()));
        const koFirst = L.hasHangul(texts[0]);
        const cues = L.cuesFromTwoSRT(koFirst ? texts[0] : texts[1], koFirst ? texts[1] : texts[0]);
        if (!cues.length) throw new Error('empty');
        tr.cues = cues; tr.srtName = files.map((f) => f.name).join(' + ');
        refreshAll(); draw();
        S.toast(`${cues.length}줄 한·영 자막을 넣었어요`, 'ok');
      } catch (err) {
        S.toast('SRT 두 개를 읽지 못했어요.', 'err');
      }
      e.target.value = '';
    });

    // colors
    document.getElementById('color-presets').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const p = b.dataset.preset;
      if (p === 'white-yellow') { st.lyrics.koColor = '#ffffff'; st.lyrics.enColor = '#ffd76a'; }
      if (p === 'yellow-white') { st.lyrics.koColor = '#ffd76a'; st.lyrics.enColor = '#ffffff'; }
      if (p === 'white-white') { st.lyrics.koColor = '#ffffff'; st.lyrics.enColor = '#ffffff'; }
      syncControls(); draw(); S.saveLookSoon();
    });
    document.getElementById('ko-color').addEventListener('input', (e) => { st.lyrics.koColor = e.target.value; draw(); S.saveLookSoon(); });
    document.getElementById('en-color').addEventListener('input', (e) => { st.lyrics.enColor = e.target.value; draw(); S.saveLookSoon(); });

    // karaoke fill colour (the bright colour that writes over the dim line)
    const kEl = document.getElementById('karaoke-color');
    if (kEl) kEl.addEventListener('input', () => { st.lyrics.karaokeColor = kEl.value; draw(); S.saveLookSoon(); });
    const kReset = document.getElementById('karaoke-color-reset');
    if (kReset) kReset.addEventListener('click', () => {
      st.lyrics.karaokeColor = '#ffe066';
      if (kEl) kEl.value = '#ffe066';
      draw(); S.saveLookSoon();
      S.toast('노래방 채움색을 기본 노랑으로 돌렸어요');
    });

    // ⏱ karaoke fill speed (how fast the sung part of a line is painted)
    const kSpeed = document.getElementById('karaoke-speed');
    if (kSpeed) {
      kSpeed.addEventListener('input', () => {
        st.lyrics.karaokeSpeed = S.clamp(parseFloat(kSpeed.value) || 1, 0.5, 1.5);
        const out = document.getElementById('karaoke-speed-val');
        if (out) out.textContent = st.lyrics.karaokeSpeed.toFixed(1) + '×';
        draw(); S.saveLookSoon();
      });
    }

    document.getElementById('lyr-anim').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn'); if (!b) return;
      st.lyrics.anim = b.dataset.anim;
      S.$$('#lyr-anim .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      syncKaraokeField();
      draw(); S.saveLookSoon();
    });
    document.getElementById('lyr-font').addEventListener('change', (e) => { st.lyrics.font = e.target.value; draw(); S.saveLookSoon(); });
    document.getElementById('lyr-style').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn'); if (!b) return;
      st.lyrics.style = b.dataset.style;
      if (b.dataset.style === 'serif' && !['notoSerif', 'gowun', 'playfair'].includes(st.lyrics.font)) st.lyrics.font = 'notoSerif';
      if (b.dataset.style === 'gothic' && !['pretendard', 'montserrat'].includes(st.lyrics.font)) st.lyrics.font = 'pretendard';
      syncControls(); draw(); S.saveLookSoon();
    });
    document.getElementById('lyr-size').addEventListener('input', (e) => {
      st.lyrics.size = +e.target.value;
      document.getElementById('lyr-size-val').textContent = e.target.value;
      draw(); S.saveLookSoon();
    });
    document.getElementById('lyr-y').addEventListener('input', (e) => {
      st.lyrics.y = +e.target.value;
      document.getElementById('lyr-y-val').textContent = Math.round(st.lyrics.y * 100) + '%';
      draw(); S.saveLookSoon();
    });

    // cue editor
    document.getElementById('btn-cue-add').addEventListener('click', () => {
      const tr = S.activeTrack(); if (!tr) return;
      const last = tr.cues[tr.cues.length - 1];
      const start = last ? Math.min(tr.duration - 0.5, last.end + 0.2) : 0;
      tr.cues.push({ start, end: Math.min(tr.duration, start + 3), ko: '', en: '' });
      tr.cues.sort((a, b) => a.start - b.start);
      refreshAll(); draw();
    });
    document.getElementById('btn-cue-clear').addEventListener('click', () => {
      const tr = S.activeTrack(); if (!tr || !tr.cues.length) return;
      if (!confirm('이 곡의 자막을 모두 지울까요?')) return;
      tr.cues = []; tr.srtName = '';
      refreshAll(); draw();
    });
    document.getElementById('btn-cue-download').addEventListener('click', () => downloadCues());

    // tap sync
    document.getElementById('btn-sync-start').addEventListener('click', startSync);
    document.getElementById('btn-sync-load').addEventListener('click', loadCuesIntoSync);
    document.getElementById('btn-sync-play').addEventListener('click', () => {
      if (S.engine.playing) { pauseAll(); }
      else if (!st.tracks.length) { S.toast('음악을 먼저 추가해 주세요', 'err'); }
      else { playFrom(st.time || 0); }
      syncPlayLabel();
    });
    document.getElementById('sync-lines').addEventListener('click', (e) => {
      const re = e.target.closest('.re');
      const row = e.target.closest('.row[data-i]');
      if (!row) return;
      const i = +row.dataset.i;
      if (re) { e.stopPropagation(); retimeLine(i); return; }
      startSyncAt(i);
    });
    document.getElementById('btn-tap').addEventListener('click', () => {
      if (!sync.active) { startSync(); return; }
      // paused mid-sync → roll the song again so the next tap lands on the beat
      if (!S.engine.playing) { playFrom(st.time || 0); return; }
      tapSync();
    });
    document.getElementById('btn-sync-undo').addEventListener('click', undoTap);
    document.getElementById('btn-sync-auto').addEventListener('click', autoDistribute);
    document.getElementById('btn-sync-apply').addEventListener('click', applySync);
    document.getElementById('btn-sync-download').addEventListener('click', downloadCues);
    document.getElementById('btn-sync-clear').addEventListener('click', () => {
      document.getElementById('sync-ko').value = '';
      document.getElementById('sync-en').value = '';
      sync.active = false; sync.taps = []; sync.idx = 0;
      renderSyncUI();
    });
    ['sync-ko', 'sync-en'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => { if (!sync.active) renderSyncUI(); });
    });
  }

  /* ============================================================
     ✨ AI로 SRT 만들기 (Gemini / Google AI Studio)
     ============================================================ */
  function bindAiSrt() {
    if (!S.AISrt) return;
    S.AISrt.bind({
      targetLabel() {
        const tr = S.activeTrack();
        if (!tr) return '먼저 곡을 추가하면 그 곡에 넣어요.';
        const name = tr.displayTitle || tr.title || '이 곡';
        return st.tracks.length > 1
          ? `지금 고른 곡 「${name}」에 넣어요. 다른 곡은 가사 탭 위 목록에서 골라 주세요.`
          : `지금 고른 곡 「${name}」에 넣어요.`;
      },
      onCues(cues, name) {
        const tr = S.activeTrack();
        if (!tr) { S.toast('곡을 먼저 추가해 주세요', 'err'); return false; }
        tr.cues = cues;
        tr.srtName = name || 'AI 자막';
        refreshAll();
        draw();
        return true;
      }
    });
  }

  function renderLyricSelect() {
    const sel = document.getElementById('lyric-track');
    if (!st.tracks.length) {
      sel.innerHTML = '<option>곡 없음</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = false;
    sel.innerHTML = st.tracks.map((t, i) => `<option value="${t.id}">${i + 1}. ${escapeHtml(t.displayTitle || t.title)}</option>`).join('');
    sel.value = st.activeId || st.tracks[0].id;
  }

  function renderCues() {
    const tr = S.activeTrack();
    const list = document.getElementById('cue-list');
    const count = document.getElementById('cue-count');
    const chip = document.getElementById('srt-chip');
    list.innerHTML = '';
    if (!tr || !tr.cues.length) {
      list.innerHTML = '<div class="cue-empty">자막이 없어요. SRT를 올리거나 아래에서 싱크를 찍어 보세요.</div>';
      count.textContent = '0줄';
      chip.textContent = '없음';
      document.getElementById('srt-status').textContent = '아직 자막이 없어요. 아래에서 직접 찍거나 SRT를 올리세요.';
      return;
    }
    count.textContent = tr.cues.length + '줄';
    chip.textContent = tr.cues.length + '줄';
    document.getElementById('srt-status').textContent = `${(tr.srtName || '직접 만든 자막')} · ${tr.cues.length}줄`;

    tr.cues.forEach((c, i) => {
      const item = S.el('div', 'cue-item');
      item.innerHTML = `
        <input class="t st" type="number" step="0.1" min="0" value="${(+c.start).toFixed(2)}" title="시작(초)">
        <input class="t en-t" type="number" step="0.1" min="0" value="${(+c.end).toFixed(2)}" title="끝(초)">
        <input class="txt ko" value="${escapeAttr(c.ko || '')}" placeholder="한국어 가사">
        <button class="c-del" title="이 줄 삭제">✕</button>
        <input class="txt en" value="${escapeAttr(c.en || '')}" placeholder="English lyric">`;
      const stI = item.querySelector('.st'), enI = item.querySelector('.en-t');
      const koI = item.querySelector('.ko'), enI2 = item.querySelector('.en');
      stI.addEventListener('change', () => {
        c.start = Math.max(0, +stI.value || 0);
        if (c.end <= c.start) c.end = c.start + 1;
        tr.cues.sort((a, b) => a.start - b.start);
        renderCues(); draw(); S.Timeline.render();
      });
      enI.addEventListener('change', () => {
        c.end = Math.max(c.start + 0.2, +enI.value || c.start + 1);
        renderCues(); draw(); S.Timeline.render();
      });
      koI.addEventListener('input', () => { c.ko = koI.value; draw(); S.Timeline.render(); });
      enI2.addEventListener('input', () => { c.en = enI2.value; draw(); });
      item.querySelector('.c-del').addEventListener('click', () => {
        tr.cues.splice(i, 1);
        renderCues(); draw(); S.Timeline.render();
      });
      list.appendChild(item);
    });
  }

  function downloadCues() {
    const tr = S.activeTrack();
    if (!tr || !tr.cues.length) return S.toast('저장할 자막이 없어요', 'err');
    const text = L.buildSRT(tr.cues);
    const name = (tr.displayTitle || tr.title).replace(/[\\/:*?"<>|]/g, '_') + '.srt';
    S.download(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
    S.toast('SRT 파일을 저장했어요', 'ok');
  }

  /* ---------------- tap sync ---------------- */
  function syncLineCount() {
    return Math.max(L.splitLines(document.getElementById('sync-ko').value).length,
      L.splitLines(document.getElementById('sync-en').value).length);
  }

  function startSync() {
    const tr = S.activeTrack();
    if (!tr) return S.toast('곡을 먼저 추가해 주세요', 'err');
    const ko = L.splitLines(document.getElementById('sync-ko').value);
    const en = L.splitLines(document.getElementById('sync-en').value);
    if (!ko.length && !en.length) return S.toast('가사를 붙여넣어 주세요', 'err');
    sync.ko = ko; sync.en = en;
    sync.taps = []; sync.idx = 0; sync.active = true; sync.only = null;
    const i = S.trackIndex(tr.id);
    if (S.engine.playing) S.engine.pause();
    playFrom(S.tl.starts[i] + 0.01);
    renderSyncUI();
  }

  /** re-record from the chosen lyric line, keeping the taps before it */
  function startSyncAt(i) {
    const tr = S.activeTrack();
    if (!tr) return S.toast('곡을 먼저 추가해 주세요', 'err');
    const ko = L.splitLines(document.getElementById('sync-ko').value);
    const en = L.splitLines(document.getElementById('sync-en').value);
    const total = Math.max(ko.length, en.length);
    if (!total) return S.toast('가사를 먼저 붙여넣어 주세요', 'err');
    if (!(i >= 0 && i < total)) return;
    sync.ko = ko; sync.en = en;
    sync.taps = sync.taps.slice(0, i);
    sync.idx = i;
    sync.active = true;
    sync.only = null;
    const start = S.tl.starts[S.trackIndex(tr.id)] || 0;
    const back = i > 0 ? Math.max(0, (sync.taps[i - 1] || 0) - 0.7) : 0;
    if (S.engine.playing) S.engine.pause();
    playFrom(start + back);
    renderSyncUI();
    S.toast(`${i + 1}번째 줄부터 다시 찍어요. 노래에 맞춰 탭하세요`);
  }

  /** re-tap a single line only (playback jumps just before it) */
  function retimeLine(i) {
    const tr = S.activeTrack();
    if (!tr) return S.toast('곡을 먼저 추가해 주세요', 'err');
    if (sync.taps[i] == null) {
      S.toast('이 줄은 아직 시간이 없어요. 줄을 누르면 그 줄부터 찍어요', 'err');
      return;
    }
    sync.ko = L.splitLines(document.getElementById('sync-ko').value);
    sync.en = L.splitLines(document.getElementById('sync-en').value);
    sync.only = i;
    sync.active = true;
    const start = S.tl.starts[S.trackIndex(tr.id)] || 0;
    if (S.engine.playing) S.engine.pause();
    playFrom(start + Math.max(0, sync.taps[i] - 1.2));
    renderSyncUI();
    S.toast(`${i + 1}번째 줄만 다시 찍어요. 그 줄이 시작할 때 탭!`);
  }

  /** bring the already-applied cues into the tap-sync editor so a line can be fixed */
  function loadCuesIntoSync() {
    const tr = S.activeTrack();
    if (!tr || !tr.cues.length) return S.toast('이 곡에 저장된 자막이 없어요', 'err');
    document.getElementById('sync-ko').value = tr.cues.map((c) => c.ko || '').join('\n');
    document.getElementById('sync-en').value = tr.cues.map((c) => c.en || '').join('\n');
    sync.ko = tr.cues.map((c) => c.ko || '');
    sync.en = tr.cues.map((c) => c.en || '');
    sync.taps = tr.cues.map((c) => +(+c.start).toFixed(2));
    sync.idx = 0;
    sync.active = false;
    sync.only = null;
    renderSyncUI();
    S.toast('이 곡 자막을 불러왔어요. 고칠 줄을 누르면 그 줄부터 다시 찍을 수 있어요');
  }

  function tapSync() {
    if (!sync.active) return;
    const tr = S.activeTrack();
    if (!tr || !S.engine.playing) return;
    const i = S.trackIndex(tr.id);
    const local = S.engine.currentTime() - S.tl.starts[i];
    if (local < 0 || local > tr.duration) return;

    // single-line retime: overwrite that tap and stop
    if (sync.only != null) {
      const at = sync.only;
      sync.taps[at] = +Math.max(0, local).toFixed(2);
      sync.only = null;
      sync.active = false;
      pauseAll();
      renderSyncUI();
      S.toast(`${at + 1}번째 줄 시간을 ${S.fmtClock(sync.taps[at])}로 고쳤어요. "적용"을 눌러 주세요`, 'ok');
      return;
    }

    const total = syncLineCount();
    if (sync.idx >= total) {
      S.toast('모든 줄을 찍었어요. "적용"을 눌러 주세요');
      return;
    }
    sync.taps[sync.idx] = +local.toFixed(2);
    sync.idx++;
    renderSyncUI();
    if (sync.idx >= total) {
      sync.active = false;
      S.toast('마지막 줄까지 찍었어요! "이 곡 자막으로 적용"을 눌러 주세요', 'ok');
      renderSyncUI();
    }
  }

  /** undo the last tapped line and rewind ~2.5s so it can be re-tapped */
  function undoTap() {
    const tr = S.activeTrack();
    if (!tr) return;
    if (!sync.taps.length) return S.toast('아직 찍은 줄이 없어요', 'err');
    const removed = sync.taps.pop();
    sync.idx = Math.max(0, Math.min(sync.idx - 1, sync.taps.length));
    sync.only = null;
    sync.active = true;
    const start = S.tl.starts[S.trackIndex(tr.id)] || 0;
    const back = Math.max(0, (+removed || 0) - 2.5);
    if (S.engine.playing) playFrom(start + back);
    else seek(start + back);
    renderSyncUI();
    S.toast(`방금 줄을 취소했어요 · ${S.fmtClock(back)}부터 다시 찍어요 (${sync.idx + 1}번째 줄)`, 'ok');
  }

  function syncPlayLabel() {
    const btn = document.getElementById('btn-sync-play');
    if (!btn) return;
    const playing = !!(S.engine && S.engine.playing);
    btn.textContent = playing ? '⏸️ 멈춤' : '▶️ 재생';
    btn.classList.toggle('is-live', playing && sync.active);
  }

  function autoDistribute() {
    const tr = S.activeTrack();
    if (!tr) return S.toast('곡을 먼저 추가해 주세요', 'err');
    const ko = L.splitLines(document.getElementById('sync-ko').value);
    const en = L.splitLines(document.getElementById('sync-en').value);
    if (!ko.length && !en.length) return S.toast('가사를 붙여넣어 주세요', 'err');
    const cues = L.autoDistribute(ko, en, tr.duration);
    tr.cues = cues;
    tr.srtName = '자동 균등 배분';
    sync.active = false; sync.taps = []; sync.idx = 0;
    refreshAll(); draw();
    S.toast(`${cues.length}줄을 곡 길이에 맞춰 고르게 배치했어요. 목록에서 미세 조정하세요.`, 'ok');
  }

  function applySync() {
    const tr = S.activeTrack();
    if (!tr) return S.toast('곡을 먼저 추가해 주세요', 'err');
    const ko = L.splitLines(document.getElementById('sync-ko').value);
    const en = L.splitLines(document.getElementById('sync-en').value);
    let cues = [];
    if (sync.taps.some((t) => typeof t === 'number')) {
      const taps = sync.taps.map((t) => (typeof t === 'number' ? t : null));
      cues = [];
      taps.forEach((t, i) => {
        if (t == null) return;
        const next = taps.slice(i + 1).find((x) => x != null);
        const start = t;
        let end = next != null ? next : Math.min(tr.duration, start + 3.2);
        end = Math.max(start + 0.4, Math.min(end, tr.duration));
        cues.push({ start, end, ko: ko[i] || '', en: en[i] || '' });
      });
    } else if (ko.length || en.length) {
      cues = L.autoDistribute(ko, en, tr.duration);
    }
    if (!cues.length) return S.toast('먼저 가사를 붙여넣고 찍어 주세요', 'err');
    tr.cues = cues;
    tr.srtName = '탭 싱크';
    sync.only = null;
    sync.active = false;
    refreshAll(); draw();
    S.toast(`${cues.length}줄 자막을 이 곡에 적용했어요`, 'ok');
  }

  function renderSyncUI() {
    const chip = document.getElementById('sync-chip');
    const box = document.getElementById('sync-lines');
    const tapBtn = document.getElementById('btn-tap');
    const total = syncLineCount();
    if (chip) chip.textContent = sync.only != null
      ? `${sync.only + 1}번 줄 다시 찍는 중`
      : sync.active ? `찍는 중 ${sync.idx}/${total}` : (sync.taps.length ? `찍음 ${sync.taps.length}/${total}` : '대기');
    if (tapBtn) tapBtn.classList.toggle('is-live', sync.active);
    if (!box) return;
    const ko = L.splitLines(document.getElementById('sync-ko').value);
    const en = L.splitLines(document.getElementById('sync-en').value);
    const n = Math.max(ko.length, en.length);
    if (!n) { box.innerHTML = '<span style="color:#5c6577">가사를 붙여넣으면 여기에 줄이 보여요.</span>'; return; }
    const rows = [];
    const upto = Math.min(n, Math.max(sync.idx + 4, sync.taps.length + 3, 6));
    for (let i = 0; i < upto; i++) {
      const t = sync.taps[i];
      const cls = sync.active && i === sync.idx ? 'rec'
        : (typeof t === 'number' ? 'done' : (i === sync.idx ? 'next' : ''));
      const time = typeof t === 'number' ? S.fmtClock(t) : '--:--';
      const text = (ko[i] || en[i] || '').trim();
      rows.push(`<div class="row ${cls}" data-i="${i}" title="이 줄부터 다시 찍기">`
        + `<span class="t">${time}</span><span class="tx">${escapeHtml(text)}</span>`
        + `<button class="re" type="button" title="이 줄만 다시 찍기">⏱</button></div>`);
    }
    box.innerHTML = rows.join('');
    const focus = box.querySelector('.row.rec') || box.querySelector('.row.next');
    if (sync.active && focus) {
      const top = focus.offsetTop - box.clientHeight / 2;
      box.scrollTop = Math.max(0, top);
    } else {
      box.scrollTop = box.scrollHeight;
    }
    syncPlayLabel();
  }

  /* ============================================================
     title & credits
     ============================================================ */
  /* The title box the user sees (preview overlay, ✍️ 제목 쓰기 sheet and the
     제목 tab) all write through here, so they can never disagree. */
  function setTitleMain(value) {
    st.title.main = String(value == null ? '' : value);
    const a = document.getElementById('title-main');
    const b = document.getElementById('q-title-main');
    if (a && a.value !== st.title.main) a.value = st.title.main;
    if (b && b.value !== st.title.main) b.value = st.title.main;
    syncTitleState();
    draw();
    S.saveLookSoon();
  }

  function setTitleSub(value) {
    st.title.sub = String(value == null ? '' : value);
    const a = document.getElementById('title-sub');
    const b = document.getElementById('q-title-sub');
    if (a && a.value !== st.title.sub) a.value = st.title.sub;
    if (b && b.value !== st.title.sub) b.value = st.title.sub;
    draw();
    S.saveLookSoon();
  }

  /** “직접 쓴 제목” / “곡 이름 자동” chip next to the title fields */
  function syncTitleState() {
    const typed = String(st.title.main || '').trim().length > 0;
    const label = typed ? '직접 쓴 제목' : '곡 이름 자동';
    const a = document.getElementById('title-main-state');
    if (a) a.textContent = label;
    const b = document.getElementById('q-title-state');
    if (b) b.textContent = label;
    const autoBtn = document.getElementById('title-use-auto');
    if (autoBtn) autoBtn.disabled = !typed;
    const autoBtn2 = document.getElementById('q-title-auto');
    if (autoBtn2) autoBtn2.disabled = !typed;
  }

  function firstTrackName() {
    const tr = st.tracks[0];
    return tr ? (tr.displayTitle || tr.title || '') : '';
  }

  function openTitleEditor() {
    const m = document.getElementById('title-modal');
    if (!m) return;
    const b = document.getElementById('q-title-main');
    if (b) b.value = st.title.main || '';
    const s = document.getElementById('q-title-sub');
    if (s) s.value = st.title.sub || '';
    syncTitleState();
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    setTimeout(() => { if (b) b.focus(); }, 40);
  }

  function closeTitleEditor() {
    const m = document.getElementById('title-modal');
    if (!m) return;
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
  }

  function bindTitleEditor() {
    const m = document.getElementById('title-modal');
    if (!m) return;
    document.getElementById('stage-title-edit').addEventListener('click', openTitleEditor);
    document.getElementById('title-modal-x').addEventListener('click', closeTitleEditor);
    document.getElementById('title-modal-close').addEventListener('click', closeTitleEditor);
    m.addEventListener('click', (e) => { if (e.target === m) closeTitleEditor(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && m.classList.contains('is-open')) {
        // only close the sheet: Esc must not also collapse ⛶ 크게보기
        e.preventDefault();
        e.stopImmediatePropagation();
        closeTitleEditor();
      }
    });

    const qMain = document.getElementById('q-title-main');
    qMain.addEventListener('input', () => {
      st.title.main = qMain.value;
      const a = document.getElementById('title-main');
      if (a) a.value = qMain.value;
      syncTitleState(); draw(); S.saveLookSoon();
    });
    const qSub = document.getElementById('q-title-sub');
    qSub.addEventListener('input', () => {
      st.title.sub = qSub.value;
      const a = document.getElementById('title-sub');
      if (a) a.value = qSub.value;
      draw(); S.saveLookSoon();
    });
    // ⏎ in the one-line subtitle field closes the sheet instead of doing nothing
    qSub.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); closeTitleEditor(); } });

    const useFirst = (e) => {
      e.preventDefault();
      const name = firstTrackName();
      if (!name) return S.toast('먼저 음악을 추가해 주세요', 'err');
      setTitleMain(name);
      S.toast(`제목을 "${name}"(으)로 넣었어요. 고쳐 써도 돼요`, 'ok');
    };
    const useAuto = (e) => {
      e.preventDefault();
      setTitleMain('');
      S.toast('제목을 비웠어요 — 곡 이름이 자동으로 나옵니다', 'ok');
    };
    document.getElementById('q-title-first').addEventListener('click', useFirst);
    document.getElementById('title-use-first').addEventListener('click', useFirst);
    document.getElementById('q-title-auto').addEventListener('click', useAuto);
    document.getElementById('title-use-auto').addEventListener('click', useAuto);
  }

  function bindTitle() {
    const main = document.getElementById('title-main');
    main.addEventListener('input', () => { st.title.main = main.value; syncTitleState(); updateTitleStyleUI(); draw(); S.saveLookSoon(); });
    const sub = document.getElementById('title-sub');
    sub.addEventListener('input', () => { st.title.sub = sub.value; draw(); S.saveLookSoon(); });
    const np = document.getElementById('now-playing-toggle');
    np.addEventListener('change', () => { st.title.nowPlaying = np.checked; draw(); S.saveLookSoon(); });
    S.$$('.credit-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const i = +inp.dataset.credit;
        st.title.credits[i] = inp.value;
        draw(); S.saveLookSoon();
      });
    });
    document.getElementById('title-font').addEventListener('change', (e) => {
      st.title.font = e.target.value;
      ensureTitleFont(st.title.font);
      updateTitleStyleUI();
      draw(); S.saveLookSoon();
    });
    document.getElementById('title-pos').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn'); if (!b) return;
      st.title.pos = b.dataset.pos;
      S.$$('#title-pos .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      draw(); S.saveLookSoon();
    });
    document.getElementById('title-size').addEventListener('input', (e) => {
      st.title.size = +e.target.value;
      document.getElementById('title-size-val').textContent = e.target.value;
      updateTitleStyleUI();
      draw(); S.saveLookSoon();
    });
    // 빠른 크기 버튼 (작게·기본·크게·아주 크게)
    S.$$('[data-title-size]').forEach((b) => {
      b.addEventListener('click', () => {
        st.title.size = S.clamp(+b.dataset.titleSize, S.TITLE_SIZE.min, S.TITLE_SIZE.max);
        updateTitleStyleUI();
        draw(); S.saveLookSoon();
      });
    });
    document.getElementById('title-style-reset').addEventListener('click', resetTitleStyle);
    document.getElementById('title-color').addEventListener('input', (e) => {
      st.title.color = e.target.value; updateTitleStyleUI(); draw(); S.saveLookSoon();
    });

    document.getElementById('btn-preset-save').addEventListener('click', saveTitlePreset);
    document.getElementById('preset-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveTitlePreset(); });
    renderPresetList();
  }

  function saveTitlePreset() {
    const nameEl = document.getElementById('preset-name');
    const list = S.getTitlePresets();
    const name = (nameEl.value || '').trim() || `프리셋 ${list.length + 1}`;
    const entry = { id: S.uid(), name, title: JSON.parse(JSON.stringify(st.title)), created: Date.now() };
    const idx = list.findIndex((p) => p.name === name);
    if (idx >= 0) list[idx] = entry; else list.unshift(entry);
    S.setTitlePresets(list.slice(0, 30));
    nameEl.value = '';
    renderPresetList();
    S.toast(`"${name}" 프리셋을 저장했어요`, 'ok');
  }

  function renderPresetList() {
    const wrap = document.getElementById('preset-list');
    const list = S.getTitlePresets();
    wrap.innerHTML = '';
    if (!list.length) {
      wrap.innerHTML = '<div class="cue-empty">저장된 프리셋이 없어요.</div>';
      return;
    }
    list.forEach((p) => {
      const row = S.el('div', 'preset-item');
      row.innerHTML = `<span>${escapeHtml(p.name)}</span>`;
      const load = S.el('button', null, '불러오기');
      load.addEventListener('click', () => { applyTitlePreset(p); });
      const del = S.el('button', 'del', '삭제');
      del.addEventListener('click', () => {
        S.setTitlePresets(S.getTitlePresets().filter((x) => x.id !== p.id));
        renderPresetList();
      });
      row.appendChild(load); row.appendChild(del);
      wrap.appendChild(row);
    });
  }

  function applyTitlePreset(p) {
    // presets carry the look (font, colour, size, position, credits) — the
    // text the user typed for THIS video stays as it is
    const keepMain = st.title.main, keepSub = st.title.sub;
    st.title = Object.assign({}, st.title, JSON.parse(JSON.stringify(p.title)));
    st.title.main = keepMain;
    st.title.sub = keepSub;
    if (!Array.isArray(st.title.credits)) st.title.credits = ['', '', '', ''];
    syncControls(); draw(); S.saveLookSoon();
    S.toast(`"${p.name}" 스타일을 불러왔어요`, 'ok');
  }

  /* ============================================================
     sync all controls from state
     ============================================================ */
  function syncControls() {
    // aspect
    applyAspectUI();
    // tracks
    const cf = document.getElementById('crossfade');
    cf.value = st.crossfade || 0;
    document.getElementById('cf-val').textContent = (+cf.value).toFixed(1) + '초';
    const cfNote = cf.closest('.field').querySelector('.field-note');
    if (cfNote) {
      cfNote.textContent = (st.crossfade > 0 && S.tl.cf < st.crossfade - 0.01)
        ? `짧은 곡이 있어 실제로는 ${S.tl.cf.toFixed(1)}초까지만 겹칩니다.`
        : '0초면 곡이 딱 끊겨 넘어가고, 3초면 부드럽게 겹쳐 넘어가요.';
    }
    // bg
    S.$$('#bg-target .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.target === (st.bg.target || 'global')));
    S.$$('#bg-fit .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.fit === st.bg.fit));
    document.getElementById('bg-dim').value = st.bg.dim;
    document.getElementById('dim-val').textContent = Math.round(st.bg.dim * 100) + '%';
    document.getElementById('ken-burns').checked = !!st.bg.kenBurns;
    // eq
    S.$$('.eq-style').forEach((b) => b.classList.toggle('is-active', b.dataset.style === st.eq.style));
    const eqChipNames = { center: '중앙 막대형', wave: '하단 웨이브', ring: '원형 링', line: '미니멀 라인', off: '끔' };
    document.getElementById('eq-chip').textContent = eqChipNames[st.eq.style] || '중앙 막대형';
    S.$$('#eq-colors .swatch').forEach((b) => b.classList.toggle('is-active', (b.dataset.color || '').toLowerCase() === (st.eq.color || '').toLowerCase()));
    document.getElementById('eq-color').value = st.eq.color || '#ffffff';
    document.getElementById('eq-opacity').value = st.eq.opacity;
    document.getElementById('eq-opacity-val').textContent = Math.round(st.eq.opacity * 100) + '%';
    document.getElementById('eq-y').value = st.eq.y;
    document.getElementById('eq-y-val').textContent = Math.round(st.eq.y * 100) + '%';
    document.getElementById('eq-sens').value = st.eq.sensitivity;
    document.getElementById('eq-sens-val').textContent = (+st.eq.sensitivity).toFixed(1) + '×';
    // lyrics
    document.getElementById('ko-color').value = st.lyrics.koColor;
    document.getElementById('en-color').value = st.lyrics.enColor;
    S.$$('#lyr-anim .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.anim === st.lyrics.anim));
    document.getElementById('lyr-font').value = st.lyrics.font;
    S.$$('#lyr-style .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.style === st.lyrics.style));
    document.getElementById('lyr-size').value = st.lyrics.size;
    document.getElementById('lyr-size-val').textContent = st.lyrics.size;
    document.getElementById('lyr-y').value = st.lyrics.y;
    document.getElementById('lyr-y-val').textContent = Math.round(st.lyrics.y * 100) + '%';
    // karaoke fill colour (only meaningful in 🎤 노래방 mode)
    const kFill = document.getElementById('karaoke-color');
    if (kFill) kFill.value = st.lyrics.karaokeColor || '#ffe066';
    const kSpd = document.getElementById('karaoke-speed');
    if (kSpd) {
      const v = S.clamp(Number(st.lyrics.karaokeSpeed) || 1, 0.5, 1.5);
      kSpd.value = v;
      const out = document.getElementById('karaoke-speed-val');
      if (out) out.textContent = v.toFixed(1) + '×';
    }
    syncKaraokeField();
    // title
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el && el !== document.activeElement) el.value = v == null ? '' : v;
    };
    setVal('title-main', st.title.main);
    setVal('q-title-main', st.title.main);
    setVal('title-sub', st.title.sub);
    setVal('q-title-sub', st.title.sub);
    syncTitleState();
    document.getElementById('now-playing-toggle').checked = !!st.title.nowPlaying;
    S.$$('.credit-input').forEach((inp) => { inp.value = st.title.credits[+inp.dataset.credit] || ''; });
    S.$$('#title-pos .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.pos === st.title.pos));
    document.getElementById('title-color').value = st.title.color;
    updateTitleStyleUI();
    // bg chip
    renderBgGridChipOnly();
    // photo size / position
    syncBgView();
  }

  /** the 🎤 노래방 채움색 picker only makes sense in karaoke mode */
  function syncKaraokeField() {
    const f = document.getElementById('karaoke-field');
    if (!f) return;
    f.hidden = st.lyrics.anim !== 'karaoke';
  }

  function renderBgGridChipOnly() {
    const chip = document.getElementById('bg-chip');
    const tr = S.activeTrack();
    const eff = (st.bg.target === 'track' && tr) ? tr.bgImageId : st.bg.imageId;
    const rec = eff && S.images.get(eff);
    chip.textContent = rec ? S.prettyName(rec.name) : '기본 그라데이션';
  }

  /* ============================================================
     drag & drop
     ============================================================ */
  function bindDragDrop() {
    const stage = document.getElementById('stage');
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
    ['dragenter', 'dragover'].forEach((ev) => stage.addEventListener(ev, (e) => {
      e.preventDefault();
      dragDepth++;
      stage.style.outline = '2px dashed rgba(255,138,91,.6)';
      stage.style.outlineOffset = '-8px';
    }));
    ['dragleave', 'drop'].forEach((ev) => stage.addEventListener(ev, (e) => {
      e.preventDefault();
      if (ev === 'drop' || --dragDepth <= 0) {
        dragDepth = 0;
        stage.style.outline = '';
      }
    }));
    stage.addEventListener('drop', async (e) => {
      const files = Array.from(e.dataTransfer.files || []);
      if (!files.length) return;
      const audios = files.filter((f) => /^audio\//.test(f.type) || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(f.name));
      const images = files.filter((f) => /^image\//.test(f.type));
      if (audios.length) await addAudioFiles(audios);
      if (images.length) await addBgFiles(images);
      if (!audios.length && !images.length) S.toast('음악이나 이미지 파일을 떨어뜨려 주세요', 'err');
    });
  }

  /* ============================================================
     demo
     ============================================================ */
  async function loadDemo() {
    try {
      S.toast('샘플 플리를 불러오는 중…');
      const [a1, a2, s1, s2, imgA, imgB] = await Promise.all([
        fetch('samples/demo1.wav').then((r) => r.blob()),
        fetch('samples/demo2.wav').then((r) => r.blob()),
        fetch('samples/demo1.srt').then((r) => r.text()),
        fetch('samples/demo2.srt').then((r) => r.text()),
        fetch('samples/bg-autumn.jpg').then((r) => r.blob()),
        fetch('samples/bg-night.jpg').then((r) => r.blob())
      ]);
      S.engine.ensure();

      // background images
      const recA = await loadBlobImage(new File([imgA], 'autumn-lake.jpg', { type: 'image/jpeg' }));
      const recB = await loadBlobImage(new File([imgB], 'night-sky.jpg', { type: 'image/jpeg' }));
      S.images.set(recA.id, recA);
      S.images.set(recB.id, recB);

      const mkTrack = async (blob, name, srtText, bgId) => {
        const file = new File([blob], name, { type: 'audio/wav' });
        const buffer = await S.engine.decode(file);
        return {
          id: S.uid(), name, title: S.prettyName(name), displayTitle: S.prettyName(name),
          file, url: URL.createObjectURL(file), buffer, duration: buffer.duration,
          cues: L.cuesFromSRT(srtText), bgImageId: bgId, srtName: 'demo.srt'
        };
      };
      st.tracks = [
        await mkTrack(a1, 'Demo_Autumn_Walk.wav', s1, null),
        await mkTrack(a2, 'Demo_Evening_Lights.wav', s2, recB.id)
      ];
      st.activeId = st.tracks[0].id;
      st.bg.imageId = recA.id;
      st.bg.target = 'global';
      st.bg.fit = 'cover';
      st.bg.dim = 0.28;
      // a zoom & pan saved from an earlier session belongs to a photo that is gone
      st.bg.scale = 1; st.bg.x = 0; st.bg.y = 0;
      st.eq.style = 'center'; st.eq.color = '#ffffff'; st.eq.opacity = 0.9; st.eq.y = 0.5;
      st.lyrics.anim = 'scroll'; st.lyrics.koColor = '#ffffff'; st.lyrics.enColor = '#ffd76a';
      st.lyrics.size = 46; st.lyrics.y = 0.74;
      // never throw away a title the user wrote themselves
      const typed = String(st.title.main || '').trim();
      const untouched = !typed || /^AUTUMN\s+PLAYLIST$/i.test(typed.replace(/\s+/g, ' ').trim());
      if (untouched) {
        st.title.main = 'AUTUMN\nPLAYLIST';
        st.title.sub = '가을 저녁, 호숫가 플레이리스트';
      }
      st.time = 0;
      refreshAll(); draw();
      S.toast('샘플 플리 준비 완료! 재생을 눌러 보세요 🎧', 'ok');
    } catch (e) {
      console.error(e);
      S.toast('샘플을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', 'err');
    }
  }

  function loadBlobImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ id: S.uid(), name: file.name, url, img, w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => reject(new Error('image'));
      img.src = url;
    });
  }

  /* ============================================================
     export
     ============================================================ */
  const MIME_CANDIDATES = [
    { mime: 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"', ext: 'mp4', label: 'MP4 · H.264 / AAC' },
    { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4 · H.264 / AAC' },
    { mime: 'video/mp4;codecs="avc1.4d401f,mp4a.40.2"', ext: 'mp4', label: 'MP4 · H.264 / AAC' },
    { mime: 'video/webm;codecs="vp9,opus"', ext: 'webm', label: 'WebM · VP9 / Opus' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM · VP9 / Opus' },
    { mime: 'video/webm;codecs="vp8,opus"', ext: 'webm', label: 'WebM · VP8 / Opus' },
    { mime: 'video/webm', ext: 'webm', label: 'WebM' },
    { mime: 'video/mp4', ext: 'mp4', label: 'MP4' }
  ];
  let chosenMime = null;
  let exportScope = 'all';

  function pickMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    for (const c of MIME_CANDIDATES) {
      try { if (MediaRecorder.isTypeSupported(c.mime)) return c; } catch (e) { /* ignore */ }
    }
    return { mime: '', ext: 'webm', label: '브라우저 기본 (WebM)' };
  }

  function bindExport() {
    document.getElementById('export-close').addEventListener('click', closeExportModal);
    document.getElementById('export-cancel').addEventListener('click', closeExportModal);
    document.getElementById('export-modal').addEventListener('click', (e) => {
      if (e.target.id === 'export-modal') closeExportModal();
    });
    document.getElementById('export-scope').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn'); if (!b) return;
      exportScope = b.dataset.scope;
      S.$$('#export-scope .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      updateExportSummary();
    });
    document.getElementById('export-start').addEventListener('click', startExport);
    document.getElementById('prog-cancel').addEventListener('click', () => {
      if (!exporting) return;
      exporting.cancelled = true;
      if (exporting.mode === 'rec') finishExport(true);
      else setProg(100, '저장을 취소하는 중…');
    });
    window.addEventListener('beforeunload', (e) => {
      if (exporting) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /** file name piece made from the title the user typed (falls back to song name) */
  function titleSlug() {
    const ti = st.title || {};
    const line = String(ti.main || '').split('\n').map((s) => s.trim()).find(Boolean);
    const tr = st.tracks[0];
    const base = line || (tr ? (tr.displayTitle || tr.title) : '') || '';
    const s = base.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return s ? '-' + s : '';
  }

  function exportRange() {
    if (exportScope === 'track') {
      const tr = S.activeTrack();
      const i = tr ? S.trackIndex(tr.id) : 0;
      const from = S.tl.starts[i] || 0;
      return { from, to: from + (tr ? tr.duration : 0) };
    }
    return { from: 0, to: S.tl.total };
  }

  function openExportModal() {
    if (!st.tracks.length) return S.toast('음악을 먼저 추가해 주세요', 'err');
    chosenMime = pickMime();
    const fast = hasFastCodecs();
    if (!fast && !chosenMime) return S.toast('이 브라우저는 영상 저장을 지원하지 않아요. 크롬 최신 버전을 써 주세요.', 'err');
    document.getElementById('exp-mime').textContent = fast ? 'MP4 · H.264 + AAC (고속)' : chosenMime.label;
    document.getElementById('export-start').textContent = fast ? '⚡ 고속 저장' : '🎬 녹화 시작';
    document.getElementById('exp-aspect').textContent = st.aspect === '9:16' ? '9:16 · 1080×1920' : '16:9 · 1920×1080';
    if (!st.tracks.some((t) => t.id === st.activeId)) st.activeId = st.tracks[0].id;
    updateExportSummary();
    document.getElementById('export-modal').classList.add('is-open');
    document.getElementById('export-modal').setAttribute('aria-hidden', 'false');
  }

  function updateExportSummary() {
    const r = exportRange();
    const len = S.fmtClock(Math.max(0, r.to - r.from));
    document.getElementById('exp-len').textContent = len;
    const note = document.querySelector('#export-modal .hint-box');
    if (!note) return;
    note.innerHTML = hasFastCodecs()
      ? `저장할 때 재생하지 않고 화면을 한 장씩 그려 <b>MP4 (H.264 + AAC)</b>로 바로 만듭니다. 영상 길이만큼 기다릴 필요가 없고(기기 성능에 따라 더 빠름), 저장하는 동안 <b>다른 앱으로 전환해도</b> 이어져요. (탭을 닫으면 끊깁니다)<br>이 브라우저가 빠른 저장을 지원하지 않을 때만 예전처럼 실시간 녹화로 저장합니다.`
      : `이 브라우저는 빠른 저장(WebCodecs)을 지원하지 않아 <b>실시간 녹화</b>로 저장합니다. ${len}짜리면 그만큼 걸리고, 녹화 중에는 이 탭을 닫거나 다른 앱으로 전환하지 마세요.`;
  }

  function closeExportModal() {
    document.getElementById('export-modal').classList.remove('is-open');
    document.getElementById('export-modal').setAttribute('aria-hidden', 'true');
  }

  /* ============================================================
     ⚡ 고속 저장 — 캔버스를 한 장씩 그려 WebCodecs(H.264)로 인코딩하고
     AAC 오디오와 함께 mp4-muxer 로 MP4 를 만든다.
     재생을 기다리지 않으므로 영상 길이보다 훨씬 빠르고, 그 사이 탭을
     내려놓아도 된다. (지원하지 않는 브라우저만 예비 저장으로 넘어간다)
     ============================================================ */
  const FPS = 30;

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  /* A macrotask yield that keeps running when the tab is in the background.
     setTimeout gets throttled to ~1/s in hidden tabs, which would stall the
     offline render the moment the user switches apps. */
  const nextTask = (function () {
    let channel = null, queue = [];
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

  function showProgress(title, note) {
    document.getElementById('prog-title').textContent = title || '🎬 저장 준비 중…';
    document.getElementById('prog-note').textContent = note || '';
    document.getElementById('prog-fill').style.width = '0%';
    document.getElementById('prog-cur').textContent = '0:00';
    document.getElementById('progress-modal').classList.add('is-open');
    document.getElementById('progress-modal').setAttribute('aria-hidden', 'false');
  }

  function setProg(pct, note) {
    const f = document.getElementById('prog-fill');
    if (f) f.style.width = S.clamp(pct, 0, 100).toFixed(1) + '%';
    if (note) document.getElementById('prog-note').textContent = note;
  }

  async function audioCodecWorks(codec, sampleRate, numberOfChannels, bitrate) {
    if (typeof AudioEncoder === 'undefined') return false;
    const cfg = { codec, sampleRate, numberOfChannels, bitrate };
    try {
      const sup = await AudioEncoder.isConfigSupported(cfg);
      if (!sup || !sup.supported) return false;
    } catch (e) { return false; }
    // some engines report support and then fail on the first chunk — try one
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

  /** AAC first (phone galleries, KakaoTalk, iPhone play it), Opus-in-MP4 as the
      next best when the browser has no AAC encoder (e.g. some Linux builds). */
  async function pickAudioCodec(sampleRate, numberOfChannels) {
    if (await audioCodecWorks('mp4a.40.2', sampleRate, numberOfChannels, 192000)) {
      return { mux: 'aac', enc: 'mp4a.40.2', bitrate: 192000, label: 'AAC 192k' };
    }
    if (sampleRate === 48000 && await audioCodecWorks('opus', 48000, numberOfChannels, 128000)) {
      return { mux: 'opus', enc: 'opus', bitrate: 128000, label: 'Opus 128k' };
    }
    return null;
  }

  /** mix the exported range offline (crossfade envelopes = live playback) */
  async function renderMixOffline(range) {
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC) throw new Error('OfflineAudioContext 없음');
    const sr = 48000;                         // one rate for every encoder path
    const dur = Math.max(0.1, range.to - range.from);
    const octx = new AC(2, Math.ceil(dur * sr), sr);
    const master = octx.createGain();
    master.gain.value = 1;                    // same level the recorder stream gets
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
      const ls = a - ts;                      // track-local start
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
          const val = Math.max(0.0001, 1 - (at - (fadeStart - range.from)) / fo);
          g.gain.setValueAtTime(val, at);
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

  /** tiny radix-2 FFT spectrum of the mixed audio — keeps the equalizer moving
      exactly the way it does live, frame by frame, without any playback */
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
          const half = size >> 1, step = N / size;
          for (let i = 0; i < N; i += size) {
            for (let j = 0, kk = 0; j < half; j++, kk += step) {
              const c = cosT[kk], s = sinT[kk];
              const ar = re[i + j + half], ai = im[i + j + half];
              const tr = c * ar - s * ai, ti = c * ai + s * ar;
              const ur = re[i + j], ui = im[i + j];
              re[i + j] = ur + tr; im[i + j] = ui + ti;
              re[i + j + half] = ur - tr; im[i + j + half] = ui - ti;
            }
          }
        }
        // byte scale that matches AnalyserNode (-88dB → 0, -12dB → 255)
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

  /** returns { blob, filename } or null when the fast route is not usable */
  async function runFastExport(range) {
    const W = st.aspect === '9:16' ? 1080 : 1920;
    const H = st.aspect === '9:16' ? 1920 : 1080;
    const duration = Math.max(0.1, range.to - range.from);
    const bitrate = st.aspect === '9:16' ? 9000000 : 8000000;

    // ---------- 1. audio (offline mix → AAC) ----------
    let mix = null;
    setProg(2, '음악을 MP4에 담을 수 있게 준비하는 중…');
    try { mix = await renderMixOffline(range); }
    catch (e) { console.warn('[fast export] offline mix failed', e); mix = null; }
    if (!exporting || exporting.cancelled) return null;

    const needAudio = st.tracks.some((t) => t.buffer);
    let acodec = null;
    if (mix) acodec = await pickAudioCodec(mix.sampleRate, mix.buffer.numberOfChannels);
    if (needAudio && (!mix || !acodec)) {
      console.warn('[fast export] 오디오를 넣을 수 없어 예비 저장으로 넘어갑니다');
      return null;
    }

    // ---------- 2. video codec ----------
    const codec = await pickVideoCodec(W, H, bitrate);
    if (!codec) { console.warn('[fast export] H.264 인코더 없음'); return null; }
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

    // ---------- 3. draw every frame ----------
    S.Renderer.setFullRes(true);
    const cv = S.Renderer.getCanvas();
    const spec = mix ? buildSpectrum(mix.mono, mix.sampleRate) : null;
    let frameTime = 0;
    S.engine.levelOverride = () => (spec ? spec.at(frameTime) : null);

    const totalFrames = Math.max(1, Math.round(duration * FPS));
    document.getElementById('prog-total').textContent = S.fmtClock(duration);

    for (let i = 0; i < totalFrames; i++) {
      if (!exporting || exporting.cancelled || encErr) break;
      let guard = 0;
      while (videoEncoder.encodeQueueSize >= 4 && !exporting.cancelled && !encErr && guard < 4000) {
        await nextTask();
        guard++;
      }
      if (exporting.cancelled || encErr) break;

      frameTime = i / FPS;
      S.Renderer.draw(range.from + frameTime);
      const frame = new VideoFrame(cv, {
        timestamp: Math.round((i * 1000000) / FPS),
        duration: Math.round(1000000 / FPS)
      });
      try {
        videoEncoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
      } finally {
        frame.close();
      }

      if (i % 6 === 0 || i === totalFrames - 1) {
        setProg(4 + (i / totalFrames) * 82, `화면 그리는 중 ${i + 1} / ${totalFrames} (${S.fmtClock(frameTime)})`);
        document.getElementById('prog-cur').textContent = S.fmtClock(frameTime);
        await nextTask();
      }
    }

    if (!exporting || exporting.cancelled) {
      try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch (e) { /* ignore */ }
      return null;
    }
    if (encErr) throw encErr;

    await videoEncoder.flush();
    try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch (e) { /* ignore */ }

    // ---------- 4. audio chunks ----------
    if (acodec && mix) {
      setProg(88, '음악을 MP4에 담는 중…');
      let aErr = null;
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => { try { muxer.addAudioChunk(chunk, meta); } catch (e) { aErr = aErr || e; } },
        error: (e) => { aErr = e; }
      });
      audioEncoder.configure({ codec: acodec.enc, sampleRate: mix.sampleRate, numberOfChannels: mix.buffer.numberOfChannels, bitrate: acodec.bitrate });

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
          format: 'f32-planar',
          sampleRate: rate,
          numberOfFrames: n,
          numberOfChannels: numCh,
          timestamp: Math.round((at / rate) * 1000000),
          data: planar
        });
        try { audioEncoder.encode(ad); } finally { ad.close(); }
        if (at % (CH * 40) === 0) {
          setProg(88 + (at / total) * 10, '음악을 MP4에 담는 중…');
          await nextTask();
        }
      }
      if (aErr) throw aErr;
      await audioEncoder.flush();
      try { if (audioEncoder.state !== 'closed') audioEncoder.close(); } catch (e) { /* ignore */ }
    }

    if (!exporting || exporting.cancelled) return null;

    setProg(99, 'MP4 파일 마무리 중…');
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    if (!blob || blob.size < 1024) throw new Error('빈 MP4 파일이 만들어졌어요');
    const slug = exportScope === 'track' ? '-' + String((S.activeTrack() || {}).title || 'track').replace(/[^\w가-힣]+/g, '-').slice(0, 24) : '';
    const filename = `suno-playlist-${st.aspect === '9:16' ? '9x16' : '16x9'}${titleSlug()}${slug}.mp4`;
    return { blob, filename };
  }

  async function startExport() {
    if (!st.tracks.length) return;
    if (exporting) return;
    const range = exportRange();
    if (range.to - range.from < 0.3) return S.toast('내보낼 길이가 너무 짧아요', 'err');

    const fast = hasFastCodecs();
    const chosen = chosenMime || pickMime();
    if (!fast && !chosen) return S.toast('이 브라우저는 영상 저장을 지원하지 않아요. 크롬 최신 버전을 써 주세요.', 'err');

    closeExportModal();
    if (fsMode) setFsMode(false);
    if (S.engine.playing) S.engine.pause();
    stopLoop();

    if (fast) {
      exporting = { mode: 'fast', cancelled: false, range };
      showProgress('⚡ 고속 저장 (MP4 · H.264 + AAC)', '화면을 한 장씩 그려 MP4로 만드는 중이에요. 다른 앱으로 전환해도 이어집니다. (탭을 닫으면 끊겨요)');
      document.getElementById('prog-total').textContent = S.fmtClock(range.to - range.from);
      let out = null;
      try {
        out = await runFastExport(range);
      } catch (e) {
        console.warn('[fast export] 실패 → 예비 저장', e);
        out = null;
      }
      const cancelled = !!(exporting && exporting.cancelled);
      S.engine.levelOverride = null;
      S.Renderer.setFullRes(false);
      fitStage();
      st.time = range.from;
      draw();
      updateTransport();
      S.Timeline.tick(st.time);
      exporting = null;
      closeProgress();
      if (out && out.blob) {
        S.download(out.blob, out.filename);
        S.toast(`MP4 저장 완료 (${(out.blob.size / 1048576).toFixed(1)}MB) — 다운로드 폴더를 확인하세요`, 'ok');
        return;
      }
      if (cancelled) { S.toast('저장을 취소했어요'); return; }
      S.toast('빠른 저장을 쓸 수 없어 실시간 녹화로 저장합니다', 'err');
    }

    startRecorderExport(range);
  }

  async function startRecorderExport(range) {
    const chosen = chosenMime || pickMime();
    if (!chosen) return S.toast('이 브라우저는 영상 녹화(MediaRecorder)를 지원하지 않아요. 크롬 최신 버전을 써 주세요.', 'err');
    if (range.to - range.from < 0.3) return S.toast('내보낼 길이가 너무 짧아요', 'err');

    const cv = S.Renderer.getCanvas();

    await S.engine.resume();

    // record at the real output size (the preview canvas is backed by fewer pixels)
    S.Renderer.setFullRes(true);
    S.Renderer.draw(range.from);

    let canvasStream;
    try { canvasStream = cv.captureStream(30); }
    catch (e) {
      S.Renderer.setFullRes(false);
      fitStage(); draw();
      S.toast('화면 캡처를 시작할 수 없어요: ' + e.message, 'err');
      return;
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
        S.Renderer.setFullRes(false);
        fitStage(); draw();
        S.toast('녹화기를 시작할 수 없어요: ' + e2.message, 'err');
        canvasStream.getTracks().forEach((t) => t.stop());
        return;
      }
    }

    const slug = exportScope === 'track' ? '-' + (S.activeTrack()?.title || 'track').replace(/[^\w가-힣]+/g, '-').slice(0, 24) : '';
    const filename = `suno-playlist-${st.aspect === '9:16' ? '9x16' : '16x9'}${titleSlug()}${slug}.${chosen.ext}`;

    exporting = {
      mode: 'rec',
      rec, stream, canvasStream, chunks: [], range, mime: chosen.mime || 'video/webm',
      cancelled: false, ext: chosen.ext, filename, startedAt: performance.now()
    };

    rec.ondataavailable = (e) => { if (e.data && e.data.size) exporting && exporting.chunks.push(e.data); };
    rec.onstop = () => {
      const ex = exporting;
      // cleanup regardless
      try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
      S.Renderer.setFullRes(false);
      fitStage();
      draw();
      closeProgress();
      if (!ex) return;
      if (!ex.cancelled) {
        const blob = new Blob(ex.chunks, { type: ex.mime });
        if (blob.size < 800) {
          S.toast('녹화된 영상이 비어 있어요. 다시 시도해 주세요.', 'err');
        } else {
          S.download(blob, ex.filename);
          S.toast(`영상 저장 완료 (${(blob.size / 1048576).toFixed(1)}MB) — 다운로드 폴더를 확인하세요`, 'ok');
        }
      }
      exporting = null;
    };

    // seek to start and roll
    st.time = range.from;
    S.engine.play(range.from);
    S.Renderer.draw(range.from);

    document.getElementById('prog-total').textContent = S.fmtClock(range.to - range.from);
    document.getElementById('prog-cur').textContent = '0:00';
    document.getElementById('prog-fill').style.width = '0%';
    document.getElementById('prog-note').textContent = '실시간 녹화 중… 이 화면을 닫지 마세요. 끝나면 자동으로 저장됩니다.';
    document.getElementById('prog-title').textContent = '🎬 영상 녹화 중…';
    document.getElementById('progress-modal').classList.add('is-open');
    document.getElementById('progress-modal').setAttribute('aria-hidden', 'false');

    setTimeout(() => {
      try { rec.start(1000); } catch (e) { S.toast('녹화를 시작하지 못했어요: ' + e.message, 'err'); finishExport(true); return; }
      startLoop();
    }, 220);
  }
  function updateProgress(t) {
    if (!exporting) return;
    const { from, to } = exporting.range;
    const p = S.clamp((t - from) / Math.max(0.001, to - from), 0, 1);
    document.getElementById('prog-fill').style.width = (p * 100).toFixed(1) + '%';
    document.getElementById('prog-cur').textContent = S.fmtClock(Math.max(0, t - from));
  }

  function finishExport(cancelled) {
    if (!exporting) return;
    const ex = exporting;
    ex.cancelled = !!cancelled;
    let rolling = false;
    try { rolling = ex.rec.state !== 'inactive'; } catch (e) { /* ignore */ }
    try { ex.rec.stop(); } catch (e) { /* already stopped */ }
    S.engine.pause();
    st.time = ex.range.from;
    stopLoop();
    draw();
    updateTransport();
    S.Timeline.tick(st.time);
    document.getElementById('prog-title').textContent = cancelled ? '녹화 취소됨' : '마무리 중…';
    if (rolling) {
      if (cancelled) closeProgress();
      return;
    }
    // the recorder never rolled, so onstop will not fire — clean up here
    try { ex.stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
    S.Renderer.setFullRes(false);
    fitStage();
    draw();
    closeProgress();
    exporting = null;
  }

  function closeProgress() {
    document.getElementById('progress-modal').classList.remove('is-open');
    document.getElementById('progress-modal').setAttribute('aria-hidden', 'true');
    document.getElementById('prog-title').textContent = '⚡ 고속 저장 준비 중…';
  }

  /* ============================================================
     misc
     ============================================================ */
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/`/g, '&#96;'); }
})();
