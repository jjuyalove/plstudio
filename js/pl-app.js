/* ============================================================
   pl-app.js — 🎵 플리 공방
   1. 사진선택 · 2. 음악 · 3. 가사 업로드 · 4. 효과 → 미리보기 → 빠른 저장
   화면 구조와 동선은 프레임공방과 같다.
   ============================================================ */
(function () {
  'use strict';

  const S = window.SPS;
  const L = S.Lyrics;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const st = S.state;

  const FPS = 30;
  const PHOTO_MAX = 24;
  const ASPECTS = { '16:9': { w: 1920, h: 1080 }, '9:16': { w: 1080, h: 1920 }, '1:1': { w: 1080, h: 1080 } };

  const DEFAULT_TRACKS = [
    { key: 'star', name: '별 헤는 밤', src: 'music/1star_plimaker.mp3', alts: ['1star_plimaker.mp3'], emoji: '🌙' },
    { key: 'story', name: '오래된 별 이야기', src: 'music/2story_plimaker.mp3', alts: ['music/2stroy_plimaker.mp3', '2story_plimaker.mp3'], emoji: '✨' },
    { key: 'flower', name: '담장끝에 핀 능소화', src: 'music/3flower_plimaker.mp3', alts: ['3flower_plimaker.mp3'], emoji: '🌺' }
  ];

  const PROMPT_DEFAULT = '첨부된 음원파일을 분석해서 SRT 코드로 파일을 만들어줘.';
  const PROMPT_KEY = 'plshop.prompt.v1';
  const PREFS_KEY = 'plshop.prefs.v1';

  let current = 'home';
  let playing = false;
  let rafId = 0;
  let lastFrameAt = 0;
  let visualTime = 0;
  let exporting = null;
  let lastOut = null;
  let savedBlobUrl = null;
  let modalStack = [];
  let photoSeq = 0;
  let holdTimer = 0;
  let dragPhoto = null;
  let selId = 'title';
  let panZoom = false;
  let avail = {};       // 기본 음악 파일이 실제로 있는지
  let trackSrc = {};    // 실제로 찾은 파일 주소
  const builtinCache = new Map();   // 한 번 불러온 기본 곡은 다시 쓰기
  let customTrack = null;           // 내가 가져온 음악 (기본 곡을 골라도 남아 있게)
  let busyMusic = false;

  /* ============================================================
     기본값 · 시작
     ============================================================ */
  function applyDefaults() {
    st.aspect = '16:9';
    st.tracks = [];
    st.activeId = null;
    st.crossfade = 0;
    st.imageFallback = null;
    st.bg = { photos: [], photoDur: 4, fade: 0.7, view: {}, imageId: null };
    st.fx = { kind: 'none' };
    st.eq = { style: 'bar' };
    st.font = 'dandi';
    st.cues = [];
    st.cueName = '';
    st.els = {
      title: { text: '나의 플레이리스트', x: 0.5, y: 0.30, scale: 1, color: '#FFFFFF' },
      sub: { text: '', x: 0.5, y: 0.42, scale: 1, color: '#FFFFFF' },
      eq: { x: 0.5, y: 0.60, scale: 1 },
      lyrics: { x: 0.5, y: 0.80, scale: 1, color: '#FFFFFF' }
    };
    st.extras = [];
    st.time = 0;
  }

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    try {
      applyDefaults();
      S.engine = new S.AudioEngine();
      S.Renderer.init($('#sceneCanvas'));

      bindHome();
      bindGallery();
      bindMusic();
      bindLyrics();
      bindEffect();
      bindPreview();
      bindGestures();
      bindSave();
      bindHistory();
      restorePrefs();

      syncHome();
      syncGallery();
      syncMusic();
      syncLyrics();
      syncEffect();
      syncFonts();
      syncEq();
      syncTextFields();
      syncPlayBtn();
      updateTimer();
      setSel('title');
      R().resize();
      draw();
      checkTrackFiles();

      window.addEventListener('resize', () => { fitStage(); draw(); });
      window.addEventListener('orientationchange', () => setTimeout(() => { fitStage(); draw(); }, 260));
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => { if (current === 'preview') { fitStage(); draw(); } });
        ro.observe($('#previewStage'));
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => draw()).catch(() => {});
        if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => draw());
      }
      /* 글꼴을 미리 받아 둔다 (전환할 때 글자가 튀지 않게) */
      ['700 40px "Dandi"', '700 40px "Dongle"', '400 40px "SchoolSafetyOcarina"', '400 40px "Jeongmeokbawi"']
        .forEach((f) => {
          try {
            const pr = document.fonts.load(f);
            if (pr && pr.catch) pr.catch(() => {});
          } catch (e) { /* ignore */ }
        });
    } catch (e) {
      console.error('[plshop] init', e);
    }
  }

  function R() { return S.Renderer; }
  function draw() { R().draw(st.time || 0); }

  function toast(msg, kind) { S.toast(msg, kind); }
  function clock(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }

  /* ============================================================
     화면 전환
     ============================================================ */
  const VIEW_NAMES = { home: '홈', gallery: '1. 사진선택', music: '2. 음악', lyrics: '3. 가사 업로드', effect: '4. 효과', preview: '미리보기' };

  function showView(name, push) {
    $$('.view').forEach((v) => v.classList.remove('is-open'));
    const v = $('#view-' + name);
    if (v) v.classList.add('is-open');
    current = name;

    if (name === 'preview') {
      const tr = activeTrack();
      const pt = $('#previewTitle');
      if (pt) pt.textContent = tr ? tr.name : '미리보기';
      fitStage();
      setSel(selId || 'title');
      startLoop();
      draw();
    } else {
      stopLoop();
      if (playing) stopAudio();
    }
    if (name === 'home') syncHome();
    if (push !== false && name !== 'saving') {
      try { history.pushState({ view: name }, ''); } catch (e) { /* ignore */ }
    }
  }

  function goHome() {
    closeAllModals();
    showView('home', false);
    try { history.replaceState({ view: 'home' }, ''); } catch (e) { /* ignore */ }
  }

  function bindHistory() {
    try { history.replaceState({ view: 'home' }, ''); } catch (e) { /* ignore */ }
    window.addEventListener('popstate', () => {
      if (modalStack.length) {
        /* 팝업이 떠 있으면 뒤로가기는 팝업만 닫는다 */
        closeAllModalsDirect();
        try { history.pushState({ view: current }, ''); } catch (e) { /* ignore */ }
        return;
      }
      if (current !== 'home' && current !== 'saving') { showView('home', false); }
    });
  }

  /* ============================================================
     팝업
     ============================================================ */
  function openModal(id) {
    const m = $('#' + id);
    if (!m) return;
    m.classList.add('is-open');
    if (!modalStack.includes(id)) modalStack.push(id);
  }
  function closeAllModalsDirect() {
    modalStack.forEach((id) => { const m = $('#' + id); if (m) m.classList.remove('is-open'); });
    modalStack = [];
  }
  function closeModal(id) {
    const m = $('#' + id);
    if (m) m.classList.remove('is-open');
    modalStack = modalStack.filter((x) => x !== id);
  }
  function closeAllModals() { closeAllModalsDirect(); }

  /* ============================================================
     홈
     ============================================================ */
  function bindHome() {
    $('#card-photo').addEventListener('click', () => { syncGallery(); showView('gallery'); });
    $('#card-music').addEventListener('click', () => { syncMusic(); showView('music'); });
    $('#card-lyrics').addEventListener('click', () => { syncLyrics(); showView('lyrics'); });
    $('#card-effect').addEventListener('click', () => { syncEffect(); showView('effect'); });
    $('#btnOpenPreview').addEventListener('click', openPreview);
    $('#btnReset').addEventListener('click', () => openModal('resetModal'));
    $('#btnResetCancel').addEventListener('click', () => closeModal('resetModal'));
    $('#btnResetOk').addEventListener('click', () => {
      closeModal('resetModal');
      resetAll();
    });
  }

  function resetAll() {
    stopAudio();
    S.images.clear();
    builtinCache.clear();
    customTrack = null;
    try { localStorage.removeItem(PREFS_KEY); } catch (e) { /* ignore */ }
    photoSeq = 0;
    applyDefaults();
    R().resize();
    syncHome(); syncGallery(); syncMusic(); syncLyrics(); syncEffect(); syncFonts(); syncEq(); syncTextFields();
    setSel('title');
    draw();
    toast('처음 상태로 돌아갔어요');
  }

  function syncHome() {
    const bg = $('#homeBg');
    if (bg) {
      const first = st.bg.photos.length ? S.images.get(st.bg.photos[0]) : null;
      if (first) {
        bg.style.backgroundImage = `url("${first.url}")`;
        bg.classList.add('is-on');
      } else {
        bg.style.backgroundImage = '';
        bg.classList.remove('is-on');
      }
      const mark = $('#homeMark');
      if (mark) mark.classList.toggle('is-off', !!first);
    }
    const ph = $('#badge-photo');
    ph.textContent = st.bg.photos.length ? `${st.bg.photos.length}장 선택` : '사진 선택';
    $('#card-photo').classList.toggle('is-filled', st.bg.photos.length > 0);

    const tr = activeTrack();
    $('#badge-music').textContent = tr ? tr.name : '음악 없음';
    $('#card-music').classList.toggle('is-filled', !!tr);

    $('#badge-lyrics').textContent = st.cues.length ? `${st.cues.length}줄` : '가사 없음';
    $('#card-lyrics').classList.toggle('is-filled', st.cues.length > 0);

    const fxName = { none: '없음', snow: '하얀 눈', sparkle: '반짝이', bokeh: '빛망울' }[st.fx.kind] || '없음';
    $('#badge-effect').textContent = fxName;
    $('#card-effect').classList.toggle('is-filled', st.fx.kind !== 'none');
  }

  /* ============================================================
     1. 사진선택
     ============================================================ */
  function bindGallery() {
    $('#photoInput').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) await addPhotos(files);
    });
    $('#ratioChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ratio]');
      if (!b) return;
      setAspect(b.dataset.ratio);
    });
    $('#durChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-dur]');
      if (!b) return;
      st.bg.photoDur = Number(b.dataset.dur);
      syncGallery();
      draw();
      savePrefs();
    });
    $('#btnGalleryOk').addEventListener('click', () => { syncHome(); showView('home'); });
    $$('[data-close]').forEach((b) => b.addEventListener('click', () => { syncHome(); showView('home'); }));

    $('#galleryGrid').addEventListener('pointerdown', onThumbDown);
    $('#galleryGrid').addEventListener('pointermove', onThumbMove);
    $('#galleryGrid').addEventListener('pointerup', onThumbUp);
    $('#galleryGrid').addEventListener('pointercancel', onThumbUp);
  }

  function setAspect(a) {
    if (!ASPECTS[a]) return;
    st.aspect = a;
    R().resize();
    syncGallery();
    fitStage();
    draw();
    savePrefs();
  }

  function syncGallery() {
    $('#galleryCount').textContent = `${st.bg.photos.length} / ${PHOTO_MAX}`;
    $$('#ratioChips [data-ratio]').forEach((b) => b.classList.toggle('is-on', b.dataset.ratio === st.aspect));
    $$('#durChips [data-dur]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.dur) === Number(st.bg.photoDur)));
    renderGallery();
  }

  function renderGallery() {
    const grid = $('#galleryGrid');
    grid.innerHTML = '';
    st.bg.photos.forEach((id, i) => {
      const rec = S.images.get(id);
      if (!rec) return;
      const el = document.createElement('div');
      el.className = 'thumb';
      el.dataset.id = id;
      el.dataset.idx = String(i);
      el.innerHTML = `<img src="${rec.url}" alt="" draggable="false" />
        <span class="thumb-no">${i + 1}</span>
        <button type="button" class="thumb-del" data-del="${id}" aria-label="이 사진 빼기">✕</button>`;
      grid.appendChild(el);
    });
    $('#galleryEmpty').style.display = st.bg.photos.length ? 'none' : 'block';
  }

  async function addPhotos(files) {
    const room = PHOTO_MAX - st.bg.photos.length;
    if (room <= 0) { toast(`사진은 ${PHOTO_MAX}장까지 넣을 수 있어요`, 'err'); return; }
    const list = files.filter((f) => /^image\//.test(f.type)).slice(0, room);
    if (!list.length) return;
    for (const file of list) {
      try {
        const rec = await loadImage(file);
        st.bg.photos.push(rec.id);
      } catch (e) {
        console.warn('[plshop] photo', e);
      }
    }
    if (files.length > room) toast(`사진은 ${PHOTO_MAX}장까지예요`);
    syncGallery();
    syncHome();
    draw();
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const id = 'p' + (++photoSeq) + S.uid();
        S.images.set(id, { id, name: file.name, url, img, w: img.naturalWidth, h: img.naturalHeight });
        resolve(S.images.get(id));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load')); };
      img.src = url;
    });
  }

  function removePhoto(id) {
    const i = st.bg.photos.indexOf(id);
    if (i < 0) return;
    st.bg.photos.splice(i, 1);
    const rec = S.images.get(id);
    if (rec && rec.url) { try { URL.revokeObjectURL(rec.url); } catch (e) { /* ignore */ } }
    S.images.delete(id);
    if (st.bg.view) delete st.bg.view[id];
    syncGallery();
    syncHome();
    draw();
  }

  /* 꾹 눌러 순서 바꾸기 */
  function onThumbDown(e) {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.preventDefault();
      removePhoto(del.dataset.del);
      return;
    }
    const card = e.target.closest('.thumb');
    if (!card) return;
    clearTimeout(holdTimer);
    const startX = e.clientX, startY = e.clientY;
    const idx = Number(card.dataset.idx);
    holdTimer = setTimeout(() => {
      dragPhoto = { card, idx, startX, startY, ghost: null, moved: false };
      card.classList.add('is-hold');
      try { card.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      makeGhost(card, startX, startY);
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) { /* ignore */ } }
    }, 260);
  }

  function makeGhost(card, x, y) {
    const rect = card.getBoundingClientRect();
    const g = document.createElement('div');
    g.className = 'thumb-ghost';
    g.style.width = rect.width + 'px';
    g.style.height = rect.height + 'px';
    g.style.left = (x - rect.width / 2) + 'px';
    g.style.top = (y - rect.height / 2) + 'px';
    g.innerHTML = card.querySelector('img') ? `<img src="${card.querySelector('img').src}" alt="" />` : '';
    document.body.appendChild(g);
    dragPhoto.ghost = g;
  }

  function onThumbMove(e) {
    if (!dragPhoto) return;
    e.preventDefault();
    if (dragPhoto.ghost) {
      const w = parseFloat(dragPhoto.ghost.style.width) || 80;
      const h = parseFloat(dragPhoto.ghost.style.height) || 80;
      dragPhoto.ghost.style.left = (e.clientX - w / 2) + 'px';
      dragPhoto.ghost.style.top = (e.clientY - h / 2) + 'px';
    }
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const target = under && under.closest ? under.closest('.thumb') : null;
    if (target && target !== dragPhoto.card) {
      const to = Number(target.dataset.idx);
      const from = st.bg.photos.indexOf(dragPhoto.card.dataset.id);
      if (from >= 0 && to >= 0 && from !== to) {
        const [moved] = st.bg.photos.splice(from, 1);
        st.bg.photos.splice(to, 0, moved);
        dragPhoto.card.dataset.idx = String(to);
        target.dataset.idx = String(from);
        /* 다시 그리면 잡고 있던 카드가 사라지므로 자리만 바꿔 끼운다 */
        if (from < to) target.after(dragPhoto.card); else target.before(dragPhoto.card);
        renumber();
      }
    }
  }

  function onThumbUp() {
    clearTimeout(holdTimer);
    if (!dragPhoto) return;
    dragPhoto.card.classList.remove('is-hold');
    if (dragPhoto.ghost) dragPhoto.ghost.remove();
    dragPhoto = null;
    renderGallery();
    draw();
  }

  function renumber() {
    $$('#galleryGrid .thumb').forEach((el, i) => {
      el.dataset.idx = String(i);
      const no = el.querySelector('.thumb-no');
      if (no) no.textContent = String(i + 1);
    });
  }

  /* ============================================================
     2. 음악
     ============================================================ */
  function bindMusic() {
    $('#btnMusicOk').addEventListener('click', () => { syncHome(); showView('home'); });
    $('#audioInput').addEventListener('change', onImportAudio);
    $('#btnImportedOk').addEventListener('click', () => {
      closeModal('importedModal');
      syncMusic();
      syncHome();
      goHome();
    });
  }

  function checkTrackFiles() {
    DEFAULT_TRACKS.forEach((t) => {
      avail[t.key] = null;
      resolveTrackSrc(t).then((src) => {
        trackSrc[t.key] = src;
        avail[t.key] = !!src;
        syncMusic();
      });
    });
  }

  /** 저장소에 있는 실제 파일을 찾는다 (이름이 살짝 달라도 찾아 쓴다) */
  async function resolveTrackSrc(def) {
    const list = [def.src].concat(def.alts || []);
    for (const url of list) {
      try {
        const r = await fetch(url, { method: 'HEAD' });
        if (r.ok) return url;
      } catch (e) { /* next */ }
    }
    return null;
  }

  function activeTrack() {
    return st.tracks.find((t) => t.id === st.activeId) || st.tracks[0] || null;
  }

  /** 영상에 쓰는 곡은 늘 한 곡 — 고른 곡만 남긴다 */
  function setActiveTrack(tr) {
    st.tracks = [tr];
    st.activeId = tr.id;
    S.recalc();
    updateSaveUI();
  }

  function syncMusic() {
    const wrap = $('#trackList');
    wrap.innerHTML = '';
    DEFAULT_TRACKS.forEach((t, i) => {
      const tr = st.tracks.find((x) => x.builtin === t.key);
      const on = !!tr && st.activeId === tr.id;
      const has = avail[t.key] !== false;
      const row = document.createElement('div');
      row.className = 'track-row' + (on ? ' is-on' : '');
      row.innerHTML = `
        <button type="button" class="track-main" data-pick="${t.key}">
          <span class="track-ico">${t.emoji}</span>
          <span class="track-name">${t.name}</span>
        </button>
        <span class="track-state">${on ? '▶ 선택됨' : (has ? '▶ 듣기' : '파일 준비 중')}</span>
        <a class="track-dl${has ? '' : ' is-off'}" href="${trackSrc[t.key] || t.src}" download="${t.name}.mp3" aria-label="${t.name} 내려받기">⬇</a>`;
      wrap.appendChild(row);
    });

    const custom = customTrack;
    if (custom) {
      const on = st.activeId === custom.id;
      const row = document.createElement('div');
      row.className = 'track-row' + (on ? ' is-on' : '');
      row.innerHTML = `
        <button type="button" class="track-main" data-pick="custom">
          <span class="track-ico">🎧</span>
          <span class="track-name">${escapeHtml(custom.name)}</span>
        </button>
        <span class="track-state">${on ? '▶ 선택됨' : '내 음악'}</span>`;
      wrap.appendChild(row);
    }

    $('#importName').textContent = custom ? custom.name : '내 음악 가져오기';
    updateSaveUI();
  }

  function bindTrackClicks() {
    $('#trackList').addEventListener('click', async (e) => {
      const dl = e.target.closest('.track-dl');
      if (dl) {
        if (dl.classList.contains('is-off')) {
          e.preventDefault();
          toast('이 곡의 음원 파일이 아직 없어요. 저장소에 올리면 바로 연결돼요.', 'err');
        } else {
          toast(dl.getAttribute('download') + ' 내려받아요');
        }
        return;
      }
      const pick = e.target.closest('[data-pick]');
      if (!pick) return;
      const key = pick.dataset.pick;
      if (busyMusic) return;
      busyMusic = true;
      try {
        await pickTrack(key);
      } finally { busyMusic = false; }
    });
  }

  async function pickTrack(key) {
    try { await S.engine.resume(); } catch (e) { /* ignore */ }
    if (key === 'custom') {
      const tr = customTrack;
      if (!tr) { toast('내 음악을 먼저 가져와 주세요', 'err'); return; }
      setActiveTrack(tr);
      applyTrackToLook(tr);
      syncMusic(); syncHome();
      playTrack(tr);
      return;
    }
    const def = DEFAULT_TRACKS.find((t) => t.key === key);
    if (!def) return;
    let tr = builtinCache.get(key);
    if (!tr) {
      if (avail[key] === false) { toast('이 곡의 음원 파일이 아직 없어요', 'err'); return; }
      toast(`${def.name} 불러오는 중…`);
      try {
        const url = trackSrc[key] || await resolveTrackSrc(def);
        if (!url) throw new Error('파일 없음');
        trackSrc[key] = url;
        const res = await fetch(url);
        if (!res.ok) throw new Error('fetch ' + res.status);
        const blob = await res.blob();
        const file = new File([blob], def.name + '.mp3', { type: blob.type || 'audio/mpeg' });
        const buffer = await S.engine.decode(file);
        tr = { id: 'd-' + key, name: def.name, builtin: key, buffer, duration: buffer.duration };
        builtinCache.set(key, tr);
        avail[key] = true;
      } catch (e) {
        console.warn('[plshop] track load failed', e);
        avail[key] = false;
        syncMusic();
        toast('음원을 불러오지 못했어요. 파일이 있는지 확인해 주세요.', 'err');
        return;
      }
    }
    setActiveTrack(tr);
    applyTrackToLook(tr);
    syncMusic(); syncHome();
    playTrack(tr);
  }

  function applyTrackToLook(tr) {
    /* 제목을 아직 안 썼으면 곡 이름을 넣어 준다 */
    const ti = st.els.title;
    if (!ti.text || ti.text === '나의 플레이리스트' || DEFAULT_TRACKS.some((d) => d.name === ti.text)) {
      ti.text = tr.name;
      syncTextFields();
    }
    savePrefs();
    draw();
  }

  function playTrack(tr) {
    try {
      S.recalc();
      S.engine.play(0);
      playing = true;
      updateSaveUI();
    } catch (e) { console.warn('[plshop] play', e); }
  }

  function stopAudio() {
    try { S.engine.stop(); } catch (e) { /* ignore */ }
    playing = false;
  }

  async function onImportAudio(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const file = files[0];
    if (!/^audio\//.test(file.type) && !/\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name)) {
      toast('음악 파일이 아니에요', 'err');
      return;
    }
    toast('음악을 불러오는 중…');
    try { await S.engine.resume(); } catch (err) { /* ignore */ }
    try {
      const buffer = await S.engine.decode(file);
      const tr = { id: 'c-' + S.uid(), name: S.prettyName(file.name), builtin: null, buffer, duration: buffer.duration };
      customTrack = tr;
      setActiveTrack(tr);
      applyTrackToLook(tr);
      syncMusic(); syncHome();
      $('#importedName').textContent = tr.name;
      openModal('importedModal');
      draw();
    } catch (err) {
      console.warn('[plshop] import audio', err);
      toast('이 음악 파일은 열 수 없어요', 'err');
    }
  }

  /* ============================================================
     3. 가사 업로드
     ============================================================ */
  function bindLyrics() {
    $('#btnLyricsOk').addEventListener('click', () => { syncHome(); showView('home'); });
    $('#srtInput').addEventListener('change', onSrtFile);
    $('#btnAiPrompt').addEventListener('click', openAi);
    $('#btnAiClose').addEventListener('click', () => closeModal('aiModal'));
    $('#btnAiCopy').addEventListener('click', async () => {
      const ok = await S.copyText($('#aiPrompt').value);
      toast(ok ? '프롬프트를 복사했어요' : '복사하지 못했어요', ok ? '' : 'err');
    });
    $('#aiPrompt').addEventListener('input', () => {
      try { localStorage.setItem(PROMPT_KEY, $('#aiPrompt').value); } catch (e) { /* ignore */ }
    });

    /* AI 스튜디오에서 파일을 저장하고 돌아오면 프롬프트 창을 저절로 닫는다 */
    let awayAt = 0;
    const markAway = () => { awayAt = Date.now(); };
    const backAgain = () => {
      if (!awayAt) return;
      const away = Date.now() - awayAt;
      awayAt = 0;
      if (away < 250) return;
      if (!modalStack.includes('aiModal')) return;
      closeModal('aiModal');
      toast('돌아왔네요. 만든 SRT 파일을 올려 주세요');
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') markAway();
      else backAgain();
    });
    window.addEventListener('blur', markAway);
    window.addEventListener('focus', backAgain);
    window.addEventListener('pageshow', () => { if (modalStack.includes('aiModal')) backAgain(); });
  }

  function openAi() {
    try {
      const saved = localStorage.getItem(PROMPT_KEY);
      if (saved) $('#aiPrompt').value = saved;
      else $('#aiPrompt').value = PROMPT_DEFAULT;
    } catch (e) { /* ignore */ }
    openModal('aiModal');
  }

  async function onSrtFile(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const file = files[0];
    try {
      const text = await file.text();
      const cues = L.cuesFromSRT(text);
      if (!cues.length) { toast('가사를 읽지 못했어요. SRT 파일인지 확인해 주세요.', 'err'); return; }
      st.cues = cues;
      st.cueName = file.name;
      syncLyrics();
      syncHome();
      draw();
      toast(`${cues.length}줄 가사를 올렸어요`);
    } catch (err) {
      console.warn('[plshop] srt', err);
      toast('가사 파일을 읽지 못했어요', 'err');
    }
  }

  function syncLyrics() {
    const box = $('#lyricStatus');
    if (st.cues.length) {
      box.classList.add('is-on');
      box.textContent = `✅ ${st.cueName || '가사'} · ${st.cues.length}줄을 올렸어요. 미리보기에서 노래에 맞춰 보여요.`;
      $('#btnSrtUpload').classList.add('is-done');
    } else {
      box.classList.remove('is-on');
      box.textContent = '아직 가사 파일이 없어요.';
      $('#btnSrtUpload').classList.remove('is-done');
    }
  }

  /* ============================================================
     4. 효과
     ============================================================ */
  function bindEffect() {
    $('#effectGrid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-fx]');
      if (!b) return;
      st.fx.kind = b.dataset.fx;
      syncEffect();
      syncHome();
      draw();
      savePrefs();
    });
    $('#btnEffectOk').addEventListener('click', () => { syncHome(); showView('home'); });
  }

  function syncEffect() {
    $$('#effectGrid [data-fx]').forEach((b) => b.classList.toggle('is-on', b.dataset.fx === st.fx.kind));
  }

  /* ============================================================
     미리보기
     ============================================================ */
  function openPreview() {
    if (!activeTrack()) toast('2. 음악에서 노래를 먼저 골라 주세요');
    showView('preview');
  }

  function bindPreview() {
    $('#btnPreviewBack').addEventListener('click', () => { showView('home', false); });
    $('#btnPlay').addEventListener('click', togglePlay);
    $('#btnReplay').addEventListener('click', () => {
      st.time = 0;
      if (playing) { S.engine.seek(0); }
      draw(); updateTimer();
    });
    $('#btnPanZoom').addEventListener('click', () => {
      panZoom = !panZoom;
      $('#btnPanZoom').classList.toggle('is-on', panZoom);
      $('#btnPanZoom').setAttribute('aria-pressed', panZoom ? 'true' : 'false');
      R().showSel = !panZoom;
      setSel(panZoom ? null : (selId || 'title'));
      draw();
      toast(panZoom ? '사진을 손가락으로 움직이고 키울 수 있어요' : '글자를 손가락으로 움직여 보세요');
    });
    $('#btnAddText').addEventListener('click', addExtra);
    $('#btnDelExtra').addEventListener('click', delExtra);

    $('#fontChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-font]');
      if (!b) return;
      st.font = b.dataset.font;
      syncFonts();
      draw();
      savePrefs();
    });
    $('#eqChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-eq]');
      if (!b) return;
      st.eq.style = b.dataset.eq;
      syncEq();
      draw();
      savePrefs();
    });
    $('#inputTitle').addEventListener('input', (e) => { st.els.title.text = e.target.value; draw(); savePrefsSoon(); });
    $('#inputSub').addEventListener('input', (e) => { st.els.sub.text = e.target.value; draw(); savePrefsSoon(); });
    $('#inputExtra').addEventListener('input', (e) => {
      const ex = st.extras.find((x) => 'x-' + x.id === selId);
      if (ex) { ex.text = e.target.value; draw(); savePrefsSoon(); }
    });
    ['inputTitle', 'inputSub', 'inputExtra'].forEach((id) => {
      $('#' + id).addEventListener('focus', () => {
        const map = { inputTitle: 'title', inputSub: 'sub', inputExtra: selId && selId.indexOf('x-') === 0 ? selId : null };
        if (map[id]) setSel(map[id]);
        $('#previewMenu').style.transform = '';
      });
    });
  }

  function startLoop() {
    if (rafId) return;
    lastFrameAt = 0;
    visualTime = st.time || 0;
    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      const fps = 30;
      if (now - lastFrameAt < 1000 / fps) return;
      lastFrameAt = now;
      if (playing) {
        st.time = S.engine.currentTime();
        if (st.time >= (S.tl.total || 0) - 0.03) { st.time = S.tl.total || 0; pauseAudio(); }
        visualTime = st.time;
      } else {
        /* 멈춰 있어도 이퀄라이저·효과는 살아 있게 */
        visualTime += 1 / fps;
      }
      R().showSel = !panZoom && !playing && !!selId;
      const tag = $('#selTag');
      if (tag && !tag.hidden && playing) tag.hidden = true;
      else if (tag && tag.hidden && !playing && selId && !panZoom) tag.hidden = false;
      R().draw(visualTime);
      updateTimer();
    };
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  async function togglePlay() {
    if (!activeTrack()) { toast('먼저 2. 음악에서 노래를 골라 주세요', 'err'); return; }
    if (playing) { pauseAudio(); return; }
    try { await S.engine.resume(); } catch (e) { /* ignore */ }
    if (st.time >= (S.tl.total || 0) - 0.05) st.time = 0;
    S.engine.play(st.time);
    playing = true;
    syncPlayBtn();
  }

  function pauseAudio() {
    if (playing) { st.time = S.engine.currentTime(); S.engine.pause(); }
    playing = false;
    syncPlayBtn();
  }

  function syncPlayBtn() {
    $('#btnPlay').textContent = playing ? '❚❚' : '▶';
  }

  function updateTimer() {
    const total = S.tl.total || 0;
    $('#timer').textContent = `${clock(st.time)} / ${clock(total)}`;
  }

  function fitStage() {
    const stage = $('#previewStage');
    const box = $('#frameBox');
    if (!stage || !box) return;
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    const rect = stage.getBoundingClientRect();
    const padX = 12, padY = 8;
    const availW = Math.max(80, rect.width - padX * 2);
    const availH = Math.max(60, rect.height - padY * 2);
    const ratio = A.w / A.h;
    let w = availW;
    let h = w / ratio;
    if (h > availH) { h = availH; w = h * ratio; }
    box.style.width = Math.round(w) + 'px';
    box.style.height = Math.round(h) + 'px';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    R().setDisplayScale(Math.min(1, Math.max(0.3, (w * dpr) / A.w)));
  }

  /* ---------- 글자 선택 / 추가 ---------- */
  function setSel(id) {
    selId = id;
    R().selId = id;
    R().showSel = !panZoom && !!id;
    const extra = id && id.indexOf('x-') === 0;
    $('#extraRow').hidden = !extra;
    $$('#fontChips .font-chip').forEach(() => {});
    $('#inputTitle').classList.toggle('is-active', id === 'title');
    $('#inputSub').classList.toggle('is-active', id === 'sub');
    if (extra) {
      const ex = st.extras.find((x) => 'x-' + x.id === id);
      $('#inputExtra').value = ex ? ex.text : '';
      $('#inputExtra').classList.add('is-active');
    } else {
      $('#inputExtra').classList.remove('is-active');
    }
    const tag = $('#selTag');
    if (id && !panZoom) {
      tag.hidden = false;
      tag.textContent = { title: '큰제목', sub: '소제목', eq: '이퀄라이저', lyrics: '가사' }[id] || '추가 글자';
    } else tag.hidden = true;
  }

  function addExtra() {
    const ex = { id: S.uid(), text: '글자를 입력하세요', x: 0.5, y: 0.50, scale: 1, color: '#FFFFFF' };
    st.extras.push(ex);
    setSel('x-' + ex.id);
    syncTextFields();
    draw();
    savePrefsSoon();
    setTimeout(() => { try { $('#inputExtra').focus(); $('#inputExtra').select(); } catch (e) { /* ignore */ } }, 30);
  }

  function delExtra() {
    const ex = st.extras.find((x) => 'x-' + x.id === selId);
    if (!ex) return;
    st.extras = st.extras.filter((x) => x !== ex);
    setSel('title');
    draw();
    savePrefsSoon();
  }

  function syncTextFields() {
    $('#inputTitle').value = st.els.title.text || '';
    $('#inputSub').value = st.els.sub.text || '';
    const ex = st.extras.find((x) => 'x-' + x.id === selId);
    if (ex) $('#inputExtra').value = ex.text || '';
  }

  function syncFonts() {
    $$('#fontChips [data-font]').forEach((b) => b.classList.toggle('is-on', b.dataset.font === st.font));
  }
  function syncEq() {
    $$('#eqChips [data-eq]').forEach((b) => b.classList.toggle('is-on', b.dataset.eq === st.eq.style));
  }

  /* ---------- 미리보기 손짓: 끌어서 옮기기 · 두 손가락으로 크기 ---------- */
  function bindGestures() {
    const box = $('#frameBox');
    const pts = new Map();
    let drag = null;

    const toCanvas = (clientX, clientY) => {
      const r = box.getBoundingClientRect();
      const { W, H } = R().size();
      return { x: ((clientX - r.left) / r.width) * W, y: ((clientY - r.top) / r.height) * H };
    };

    const hit = (p) => {
      const rects = R().rects || {};
      let best = null, bestArea = Infinity;
      Object.keys(rects).forEach((id) => {
        const r = rects[id];
        if (!r) return;
        if (p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1) {
          const area = (r.x1 - r.x0) * (r.y1 - r.y0);
          if (area < bestArea) { bestArea = area; best = id; }
        }
      });
      return best;
    };

    const mid = () => {
      const arr = Array.from(pts.values());
      const s = arr.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
      return { x: s.x / arr.length, y: s.y / arr.length };
    };
    const dist = () => {
      const arr = Array.from(pts.values());
      if (arr.length < 2) return 0;
      return Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
    };

    box.addEventListener('pointerdown', (e) => {
      if (current !== 'preview') return;
      if (e.target.closest && e.target.closest('button')) return;   /* 재생 버튼은 손짓과 상관없이 눌리게 */
      box.setPointerCapture(e.pointerId);
      const p = toCanvas(e.clientX, e.clientY);
      pts.set(e.pointerId, p);
      const { W, H } = R().size();

      if (panZoom) {
        const n = st.bg.photos.length;
        const idx = n ? Math.floor(Math.max(0, st.time) / Math.max(1.5, Number(st.bg.photoDur) || 4)) % n : -1;
        const id = idx >= 0 ? st.bg.photos[idx] : null;
        const rec = id ? S.images.get(id) : null;
        const view = rec ? (st.bg.view[id] = st.bg.view[id] || { s: 1, x: 0, y: 0 }) : null;
        drag = { mode: 'photo', id, view, start: p, startView: view ? { s: view.s, x: view.x, y: view.y } : null, startDist: dist() };
        return;
      }

      if (pts.size >= 2) {
        const id = selId;
        const el = elFor(id);
        if (el && el.scale != null) {
          drag = { mode: 'pinch', id, startDist: dist(), startScale: el.scale, startMid: mid(), startPos: { x: el.x, y: el.y } };
        }
        return;
      }

      const id = hit(p);
      setSel(id || null);
      draw();
      if (!id) { drag = null; return; }
      const el = elFor(id);
      if (!el) { drag = null; return; }
      drag = { mode: 'move', id, start: p, startPos: { x: el.x, y: el.y }, W, H };
    });

    box.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = toCanvas(e.clientX, e.clientY);
      if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
      const { W, H } = R().size();

      if (drag.mode === 'move') {
        const el = elFor(drag.id);
        if (!el) return;
        el.x = S.clamp(drag.startPos.x + (p.x - drag.start.x) / W, 0.04, 0.96);
        el.y = S.clamp(drag.startPos.y + (p.y - drag.start.y) / H, 0.04, 0.96);
        draw();
        savePrefsSoon();
      } else if (drag.mode === 'pinch' && drag.id) {
        const el = elFor(drag.id);
        if (!el) return;
        const d = dist();
        if (drag.startDist > 6 && d > 6) {
          el.scale = S.clamp(drag.startScale * (d / drag.startDist), 0.25, 4);
        }
        const m = mid();
        el.x = S.clamp(drag.startPos.x + (m.x - drag.startMid.x) / W, 0.04, 0.96);
        el.y = S.clamp(drag.startPos.y + (m.y - drag.startMid.y) / H, 0.04, 0.96);
        draw();
        savePrefsSoon();
      } else if (drag.mode === 'photo' && drag.view && drag.startView) {
        const r = box.getBoundingClientRect();
        drag.view.x = S.clamp(drag.startView.x + ((p.x - drag.start.x) / (r.width || 1)) * 2, -1, 1);
        drag.view.y = S.clamp(drag.startView.y + ((p.y - drag.start.y) / (r.height || 1)) * 2, -1, 1);
        const d = dist();
        if (drag.startDist > 6 && d > 6) {
          drag.view.s = S.clamp(drag.startView.s * (d / drag.startDist), 1, 3.5);
        }
        draw();
      }
    });

    const end = (e) => {
      pts.delete(e.pointerId);
      if (pts.size === 0) drag = null;
      else if (drag && drag.mode === 'pinch' && pts.size === 1) {
        const id = drag.id;
        const el = elFor(id);
        const p = Array.from(pts.values())[0];
        drag = el ? { mode: 'move', id, start: p, startPos: { x: el.x, y: el.y } } : null;
      }
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
  }

  function elFor(id) {
    if (!id) return null;
    if (id.indexOf('x-') === 0) return st.extras.find((x) => 'x-' + x.id === id) || null;
    if (id === 'eq') return st.els.eq;
    return st.els[id] || null;
  }

  /* ============================================================
     빠른 저장 (WebCodecs + mp4-muxer)
     ============================================================ */
  function bindSave() {
    $('#btnSave').addEventListener('click', startSave);
    $('#btnCancelSave').addEventListener('click', () => {
      if (exporting) exporting.cancelled = true;
      stopAudio();
      showView('preview', false);
      setProgress(null);
    });
    $('#btnGoHome').addEventListener('click', () => { revokeBlob(); goHome(); });
    $('#btnShare').addEventListener('click', shareVideo);
  }

  function updateSaveUI() {
    const tr = activeTrack();
    const total = tr ? (S.tl.total || (tr.duration || 0)) : 0;
    const btn = $('#btnSave');
    if (tr) {
      btn.disabled = false;
      $('#saveLabel').textContent = '영상 저장';
      $('#saveSub').textContent = `${clock(total)} · ${tr.name}`;
    } else {
      btn.disabled = true;
      $('#saveLabel').textContent = '영상 저장';
      $('#saveSub').textContent = '노래를 먼저 골라 주세요';
    }
  }

  function startSave() {
    if (exporting) return;
    if (!activeTrack()) { toast('2. 음악에서 노래를 먼저 골라 주세요', 'err'); showView('music'); return; }
    S.recalc();
    if (S.tl.total < 1) { toast('노래가 너무 짧아요', 'err'); return; }
    pauseAudio();
    st.time = 0;
    exporting = { cancelled: false };
    showView('saving', false);
    setProgress({ pct: 1, note: '시작하는 중…' });
    exportVideo()
      .then((out) => {
        if (!exporting || exporting.cancelled) return;
        exporting = null;
        if (!out || !out.blob) {
          showView('preview', false);
          setProgress(null);
          toast('영상을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err');
          return;
        }
        lastOut = out;
        showComplete(out);
      })
      .catch((e) => {
        console.error('[plshop] export', e);
        exporting = null;
        showView('preview', false);
        setProgress(null);
        toast('영상을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err');
      });
  }

  function setProgress(p) {
    if (!p) return;
    $('#savePct').textContent = Math.round(p.pct) + '%';
    $('#saveBar').style.width = S.clamp(p.pct, 0, 100) + '%';
    if (p.note) $('#saveNote').textContent = p.note;
  }

  function showComplete(out) {
    revokeBlob();
    savedBlobUrl = URL.createObjectURL(out.blob);
    const v = $('#completeVideo');
    v.src = savedBlobUrl;
    try { v.play().catch(() => {}); } catch (e) { /* ignore */ }
    /* 프레임공방처럼 바로 내려받아 준다 */
    try { S.download(out.blob, out.filename || '플리.mp4'); } catch (e) { /* ignore */ }
    showView('complete', false);
  }

  function revokeBlob() {
    if (savedBlobUrl) { try { URL.revokeObjectURL(savedBlobUrl); } catch (e) { /* ignore */ } }
    savedBlobUrl = null;
  }

  async function shareVideo() {
    if (!lastOut || !lastOut.blob) return;
    const file = new File([lastOut.blob], lastOut.filename || '플리.mp4', { type: 'video/mp4' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: lastOut.filename });
        return;
      }
    } catch (e) { /* ignore */ }
    S.download(lastOut.blob, file.name);
    toast('영상을 내려받았어요');
  }

  async function exportVideo() {
    if (!hasFastCodecs()) {
      return await startRecExport();
    }
    try {
      const blob = await runFastExport();
      if (!blob) return null;
      return { blob, filename: exportFileName() };
    } catch (e) {
      console.warn('[plshop] fast export failed', e);
      toast('빠른 저장이 안 돼서 녹화로 저장해요', 'err');
      return await startRecExport();
    }
  }

  function exportFileName() {
    const tr = activeTrack();
    const typed = String(st.els.title.text || '').split('\n').map((s) => s.trim()).find(Boolean);
    const base = (typed || (tr && tr.name) || '플리').replace(/[\\/:*?"<>|]/g, '');
    return `${base} 플리.mp4`;
  }

  const nextTask = (function () {
    let channel = null;
    const queue = [];
    return function () {
      if (!channel) {
        channel = new MessageChannel();
        channel.port1.onmessage = () => { const fn = queue.shift(); if (fn) fn(); };
      }
      return new Promise((resolve) => { queue.push(resolve); channel.port2.postMessage(0); });
    };
  })();

  function hasFastCodecs() {
    try {
      return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
        && typeof AudioData !== 'undefined' && typeof window.Mp4Muxer !== 'undefined';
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
    if (await audioCodecWorks('mp4a.40.2', sampleRate, channels, 192000)) return { mux: 'aac', enc: 'mp4a.40.2', bitrate: 192000 };
    if (sampleRate === 48000 && await audioCodecWorks('opus', 48000, channels, 128000)) return { mux: 'opus', enc: 'opus', bitrate: 128000 };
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

  async function runFastExport() {
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    const W = A.w, H = A.h;
    const outScale = Math.min(1, 1280 / Math.max(W, H));
    const OW = Math.max(2, Math.round((W * outScale) / 2) * 2);
    const OH = Math.max(2, Math.round((H * outScale) / 2) * 2);
    const range = { from: 0, to: S.tl.total };
    const duration = Math.max(0.1, range.to - range.from);
    const bitrate = Math.min(4000000, Math.max(2200000, Math.round(OW * OH * 3.2)));

    setProgress({ pct: 3, note: '음악을 담을 준비 중…' });
    let mix = null;
    try { mix = await renderMixOffline(range); }
    catch (e) { console.warn('[plshop] offline mix failed', e); mix = null; }
    if (!exporting || exporting.cancelled) return null;

    const needAudio = st.tracks.some((t) => t.buffer);
    let acodec = null;
    if (mix) acodec = await pickAudioCodec(mix.sampleRate, mix.buffer.numberOfChannels);
    if (needAudio && (!mix || !acodec)) throw new Error('오디오 인코더를 쓸 수 없어요');

    const codec = await pickVideoCodec(OW, OH, bitrate);
    if (!codec) throw new Error('영상 인코더를 쓸 수 없어요');
    if (!exporting || exporting.cancelled) return null;

    const muxerOptions = {
      target: new window.Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width: OW, height: OH },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    };
    if (acodec && mix) muxerOptions.audio = { codec: acodec.mux, sampleRate: mix.sampleRate, numberOfChannels: mix.buffer.numberOfChannels };
    const muxer = new window.Mp4Muxer.Muxer(muxerOptions);

    let encErr = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta); } catch (e) { encErr = encErr || e; } },
      error: (e) => { encErr = e; }
    });
    videoEncoder.configure({ codec, width: OW, height: OH, bitrate, framerate: FPS, avc: { format: 'avc' } });

    let fit = null;
    if (OW !== W || OH !== H) {
      fit = document.createElement('canvas');
      fit.width = OW; fit.height = OH;
    }
    const fitCtx = fit ? fit.getContext('2d', { alpha: false }) : null;

    const spec = mix ? buildSpectrum(mix.buffer, mix.sampleRate) : null;
    let frameTime = 0;
    S.engine.levelOverride = () => (spec ? spec.at(frameTime) : null);

    R().showSel = false;
    R().setFullRes(true);
    const cv = R().getCanvas();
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
        R().draw(range.from + frameTime);
        let src = cv;
        if (fitCtx) { fitCtx.drawImage(cv, 0, 0, OW, OH); src = fit; }
        const frame = new VideoFrame(src, { timestamp: Math.round((i * 1000000) / FPS), duration: Math.round(1000000 / FPS) });
        try { videoEncoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 }); }
        finally { frame.close(); }

        if (i % 4 === 0 || i === totalFrames - 1) {
          setProgress({ pct: 4 + (i / totalFrames) * 82, note: `영상 만드는 중 ${i + 1}/${totalFrames}` });
          await nextTask();
        }
      }
      if (!exporting || exporting.cancelled) return null;
      if (encErr) throw encErr;
      await videoEncoder.flush();
    } finally {
      try { if (videoEncoder.state !== 'closed') videoEncoder.close(); } catch (e) { /* ignore */ }
      S.engine.levelOverride = null;
      R().setFullRes(false);
      R().showSel = !panZoom;
    }

    if (acodec && mix) {
      setProgress({ pct: 88, note: '음악을 담는 중…' });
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
          setProgress({ pct: 88 + (at / total) * 10, note: '음악을 담는 중…' });
          await nextTask();
        }
      }
      if (aErr) throw aErr;
      await audioEncoder.flush();
      try { if (audioEncoder.state !== 'closed') audioEncoder.close(); } catch (e) { /* ignore */ }
    }

    if (!exporting || exporting.cancelled) return null;
    setProgress({ pct: 99, note: '파일을 마무리하는 중…' });
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    if (!blob || blob.size < 1024) throw new Error('빈 MP4 파일');
    return blob;
  }

  /* ---------- 예비: 화면 녹화 저장 (WebCodecs가 없을 때) ---------- */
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
      if (!chosen) { resolve(null); return; }
      const cv = R().getCanvas();
      try { await S.engine.resume(); } catch (e) { /* ignore */ }
      R().showSel = false;
      R().setFullRes(true);
      R().draw(0);
      let stream;
      try { stream = cv.captureStream(30); }
      catch (e) {
        R().setFullRes(false);
        R().showSel = !panZoom;
        resolve(null);
        return;
      }
      try {
        S.engine.getRecordStream().getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch (e) { /* ignore */ }
      let rec;
      try { rec = new MediaRecorder(stream, chosen.mime ? { mimeType: chosen.mime, videoBitsPerSecond: 8000000 } : undefined); }
      catch (e) { try { rec = new MediaRecorder(stream); } catch (e2) { resolve(null); return; } }

      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
        stopAudio();
        R().setFullRes(false);
        R().showSel = !panZoom;
        fitStage(); draw();
        const cancelled = !exporting || exporting.cancelled;
        exporting = null;
        if (cancelled) { resolve(null); return; }
        const blob = new Blob(chunks, { type: chosen.mime || 'video/webm' });
        resolve(blob.size > 800 ? { blob, filename: exportFileName().replace(/\.mp4$/, '.' + chosen.ext) } : null);
      };

      st.time = 0;
      try { S.engine.play(0); } catch (e) { /* ignore */ }
      playing = true;
      if (!rafId) startLoop();
      const startedAt = performance.now();
      const total = Math.max(0.1, S.tl.total);
      const timer = setInterval(() => {
        const t = Math.min(total, (performance.now() - startedAt) / 1000);
        setProgress({ pct: (t / total) * 98, note: '영상 녹화하는 중… 이 화면을 닫지 마세요' });
        if (t >= total) clearInterval(timer);
      }, 250);
      rec.start(1000);
    });
  }

  /* ============================================================
     저장한 설정 (새로 열어도 글꼴·글자 위치 유지)
     ============================================================ */
  let prefsTimer = 0;
  function savePrefsSoon() { clearTimeout(prefsTimer); prefsTimer = setTimeout(savePrefs, 350); }
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        aspect: st.aspect, font: st.font, eq: st.eq.style, fx: st.fx.kind,
        els: st.els, extras: st.extras, photoDur: st.bg.photoDur
      }));
    } catch (e) { /* ignore */ }
  }
  function restorePrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (ASPECTS[d.aspect]) st.aspect = d.aspect;
      if (d.font && R().FONT[d.font]) st.font = d.font;
      if (d.eq) st.eq.style = d.eq;
      if (d.fx) st.fx.kind = d.fx;
      if (d.photoDur) st.bg.photoDur = d.photoDur;
      if (d.els) {
        ['title', 'sub', 'lyrics'].forEach((k) => {
          if (d.els[k]) Object.assign(st.els[k], d.els[k]);
        });
        if (d.els.eq) Object.assign(st.els.eq, d.els.eq);
      }
      if (Array.isArray(d.extras)) st.extras = d.extras.filter((x) => x && x.id);
    } catch (e) { /* ignore */ }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* 음악 목록 클릭은 한 번만 묶는다 */
  document.addEventListener('DOMContentLoaded', bindTrackClicks);
})();
