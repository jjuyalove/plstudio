/* ============================================================
   core.js — state, utilities, fonts, timeline math, storage
   ============================================================ */
(function (global) {
  'use strict';
  const S = (global.SPS = global.SPS || {});

  /* ---------- fonts ---------- */
  S.FONTS = {
    pretendard: { label: 'Pretendard · 깔끔 고딕', stack: "'Pretendard Variable',Pretendard,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif", weight: 400 },
    /* 단디체 — 프레임스튜디오(framestudio)와 같은 웹폰트('Dandi' = Gowun Batang Bold).
       시니어용 화면의 기본 글꼴이에요. 부드러운 명조라 가사가 차분하게 보입니다. */
    dandi: { label: '단디체 · 부드러운 명조', stack: "'Dandi','Gowun Batang','Nanum Myeongjo','Batang',serif", weight: 700 },
    notoSerif: { label: 'Noto Serif KR · 명조', stack: "'Noto Serif KR',serif", weight: 300 },
    gowun: { label: 'Gowun Batang · 감성', stack: "'Gowun Batang',serif", weight: 400 },
    /* 주아 — 동글동글한 한글 둥글체. 제목을 귀엽게 뽑고 싶을 때 (썸네일의 '둥글체'와 같은 글꼴) */
    jua: { label: '주아 · 둥글체', stack: "'Jua','Malgun Gothic','Apple SD Gothic Neo',sans-serif", weight: 400, track: 0.06 },
    montserrat: { label: 'Montserrat · 영문 산세리프', stack: "'Montserrat',sans-serif", weight: 300 },
    playfair: { label: 'Playfair Display · 클래식', stack: "'Playfair Display',serif", weight: 400 }
  };

  /* ---------- defaults ---------- */
  S.defaults = function () {
    return {
      aspect: '16:9',
      tracks: [],
      activeId: null,
      crossfade: 0,
      bg: { imageId: null, fit: 'cover', dim: 0.25, kenBurns: true, target: 'global', scale: 1, x: 0, y: 0 },
      eq: { style: 'center', color: '#ffffff', opacity: 0.85, y: 0.5, sensitivity: 1.0 },
      lyrics: { anim: 'scroll', koColor: '#ffffff', enColor: '#ffd76a', karaokeColor: '#ffe066', karaokeSpeed: 1, font: 'pretendard', style: 'gothic', size: 46, y: 0.74 },
      title: {
        main: 'AUTUMN\nPLAYLIST',
        sub: '',
        nowPlaying: false,
        credits: [
          'Artist | Bella Daisy',
          'Lyrics | jjuya (Original Lyrics)',
          'Music Production | Suno AI-Assisted',
          'Channel | jjuya Music'
        ],
        font: 'montserrat',
        size: 104,
        color: '#ffffff',
        pos: 'top'
      },
      time: 0
    };
  };

  S.state = S.defaults();

  /* ---------- title style (제목 전용 글꼴·크기) ---------- */
  /* 기본 제목 스타일 — 아무것도 건드리지 않았을 때의 값.
     '제목 탭 → 기본값으로' 버튼이 여기로 되돌린다. */
  S.TITLE_DEFAULT = (function () {
    const t = S.defaults().title;
    return { font: t.font, size: t.size };
  })();
  /* 빠른 제목 스타일 — 글꼴과 크기만 바꾼다(색·위치·크레딧은 그대로) */
  S.TITLE_STYLES = [
    { key: 'default', name: '기본', font: 'montserrat', size: 104 },
    { key: 'poster', name: '큰 고딕', font: 'pretendard', size: 140 },
    { key: 'dandi', name: '단디체', font: 'dandi', size: 118 },
    { key: 'serif', name: '차분한 명조', font: 'notoSerif', size: 100 },
    { key: 'jua', name: '둥글체', font: 'jua', size: 112 },
    { key: 'classic', name: '클래식 세리프', font: 'playfair', size: 112 }
  ];
  /* 제목 px 크기의 허용 범위 — 슬라이더·빠른 버튼이 같이 쓴다 */
  S.TITLE_SIZE = { min: 48, max: 220, step: 1 };
  S.images = new Map();       // id -> { id, name, url, img, w, h, blur }
  S.tl = { starts: [], total: 0, cf: 0 };
  S.engine = null;
  S.renderer = null;

  /* ---------- utils ---------- */
  S.uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  S.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  S.lerp = (a, b, t) => a + (b - a) * t;

  S.fmtClock = function (sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
  };
  S.fmtSS = function (sec) { // 0:00 style always minutes
    const m = Math.floor(Math.max(0, sec) / 60), s = Math.floor(Math.max(0, sec) % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };
  S.fmtSrt = function (sec) {
    sec = Math.max(0, sec || 0);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    const ms = Math.round((sec - Math.floor(sec)) * 1000);
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`;
  };
  S.prettyName = function (name) {
    return String(name || '')
      .replace(/\.[a-z0-9]{2,4}$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || '제목 없음';
  };

  /* ---------- timeline ---------- */
  S.recalc = function () {
    const st = S.state;
    const starts = [];
    let acc = 0;
    const cfWanted = Math.max(0, Math.min(3, st.crossfade || 0));
    let cf = cfWanted;
    if (st.tracks.length > 1) {
      const minDur = Math.min.apply(null, st.tracks.map((t) => t.duration || 0));
      cf = Math.min(cfWanted, Math.max(0, minDur * 0.6));
    } else cf = 0;
    st.tracks.forEach((tr, i) => {
      starts.push(acc);
      acc += (tr.duration || 0) - (i < st.tracks.length - 1 ? cf : 0);
    });
    const last = st.tracks[st.tracks.length - 1];
    const total = last ? starts[starts.length - 1] + (last.duration || 0) : 0;
    S.tl = { starts, total: Math.max(0, total), cf };
    return S.tl;
  };

  S.trackAt = function (t) {
    const st = S.state, tl = S.tl;
    if (!st.tracks.length) return null;
    for (let i = st.tracks.length - 1; i >= 0; i--) {
      const st0 = tl.starts[i], end = st0 + st.tracks[i].duration;
      if (t >= st0 - 0.001 && t < end) {
        return { track: st.tracks[i], index: i, local: Math.max(0, t - st0), start: st0, end };
      }
    }
    // before first / after last
    if (t < 0) return { track: st.tracks[0], index: 0, local: 0, start: tl.starts[0], end: tl.starts[0] + st.tracks[0].duration };
    const i = st.tracks.length - 1;
    return { track: st.tracks[i], index: i, local: st.tracks[i].duration, start: tl.starts[i], end: tl.starts[i] + st.tracks[i].duration };
  };

  S.activeTrack = function () {
    const st = S.state;
    return st.tracks.find((t) => t.id === st.activeId) || st.tracks[0] || null;
  };
  S.trackIndex = function (id) { return S.state.tracks.findIndex((t) => t.id === id); };

  /* ---------- storage of "look" settings ---------- */
  const LOOK_KEY = 'sps.look.v1';
  const LOOK_VER = 2;   // v2: 제목을 직접 쓰는 방식 + '곡 이름 표시' 기본 꺼짐
  const PRESET_KEY = 'sps.titlePresets.v1';
  const LS_OK = (function () { try { localStorage.setItem('__sps_t', '1'); localStorage.removeItem('__sps_t'); return true; } catch (e) { return false; } })();

  S.saveLook = function () {
    if (!LS_OK) return;
    const st = S.state;
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify({
        v: LOOK_VER,
        aspect: st.aspect,
        crossfade: st.crossfade,
        bg: { fit: st.bg.fit, dim: st.bg.dim, kenBurns: st.bg.kenBurns, scale: st.bg.scale, x: st.bg.x, y: st.bg.y },
        eq: st.eq,
        lyrics: st.lyrics,
        title: st.title
      }));
    } catch (e) { /* ignore */ }
  };
  S.loadLook = function () {
    if (!LS_OK) return;
    try {
      const raw = localStorage.getItem(LOOK_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      const st = S.state;
      if (d.aspect === '9:16' || d.aspect === '16:9') st.aspect = d.aspect;
      if (typeof d.crossfade === 'number') st.crossfade = S.clamp(d.crossfade, 0, 3);
      if (d.bg) {
        st.bg.fit = d.bg.fit || st.bg.fit;
        st.bg.dim = typeof d.bg.dim === 'number' ? d.bg.dim : st.bg.dim;
        st.bg.kenBurns = d.bg.kenBurns !== false;
        st.bg.scale = typeof d.bg.scale === 'number' ? S.clamp(d.bg.scale, 0.4, 4) : 1;
        st.bg.x = typeof d.bg.x === 'number' ? S.clamp(d.bg.x, -1, 1) : 0;
        st.bg.y = typeof d.bg.y === 'number' ? S.clamp(d.bg.y, -1, 1) : 0;
      }
      if (d.eq) st.eq = Object.assign({}, st.eq, d.eq);
      if (d.lyrics) st.lyrics = Object.assign({}, st.lyrics, d.lyrics);
      if (d.title) st.title = Object.assign({}, st.title, d.title, { credits: Array.isArray(d.title.credits) ? d.title.credits : st.title.credits });
      // one-time move to the new default: the song name is no longer printed
      // under the title unless the user turns it back on
      if (d.v !== LOOK_VER) {
        st.title.nowPlaying = false;
        S.saveLook();
      }
    } catch (e) { /* ignore */ }
  };
  S.saveLookSoon = (function () {
    let t = null;
    return function () { clearTimeout(t); t = setTimeout(S.saveLook, 400); };
  })();

  /* ---------- theme ---------- */
  const THEME_KEY = 'sps.theme.v1';
  S.applyTheme = function (t) {
    const v = t === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', v);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', v === 'light' ? '#f4f6fb' : '#0b0d12');
  };
  S.getTheme = function () {
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === 'light' || t === 'dark') return t;
    } catch (e) { /* private mode */ }
    return 'dark';
  };
  S.setTheme = function (t) {
    const v = t === 'light' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, v); } catch (e) { /* ignore */ }
    S.applyTheme(v);
  };

  S.getTitlePresets = function () {    if (!LS_OK) return [];
    try { return JSON.parse(localStorage.getItem(PRESET_KEY) || '[]'); } catch (e) { return []; }
  };
  S.setTitlePresets = function (list) {
    if (!LS_OK) return;
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(list)); } catch (e) { /* ignore */ }
  };

  /* ---------- small DOM + toast helpers ---------- */
  S.$ = (sel, root) => (root || document).querySelector(sel);
  S.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  S.el = function (tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };
  S.toast = function (msg, kind) {
    const wrap = document.getElementById('toast-wrap');
    if (!wrap) return;
    const text = String(msg == null ? '' : msg);
    /* 알림은 한 번에 하나만 — 새 알림이 오면 앞의 알림은 바로 지운다.
       (같은 말이 짧은 사이에 여러 번 오면 하나만 남겨 겹쳐 뜨는 버그를 막는다) */
    const lastAt = Number(wrap.dataset.at || 0);
    if (wrap.dataset.msg === text && Date.now() - lastAt < 1400 && wrap.firstElementChild) {
      wrap.dataset.at = String(Date.now());
      return;
    }
    while (wrap.firstElementChild) wrap.firstElementChild.remove();
    wrap.dataset.msg = text;
    wrap.dataset.at = String(Date.now());
    const t = S.el('div', 'toast' + (kind ? ' ' + kind : ''), text);
    wrap.appendChild(t);
    setTimeout(() => {
      t.style.transition = 'opacity .3s, transform .3s';
      t.style.opacity = '0';
      t.style.transform = 'translateY(8px)';
      setTimeout(() => t.remove(), 320);
    }, kind === 'err' ? 4200 : 2600);
  };
  S.download = function (blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  };
  S.copyText = async function (text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) { return false; }
    }
  };
})(window);
