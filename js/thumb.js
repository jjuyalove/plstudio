/* ============================================================
   thumb.js — 📸 썸네일 만들기 (기본 화면 · 시니어용 공용)
   · 현재 배경 사진 + 화면 비율(16:9 · 1:1 · 9:16)을 그대로 쓰고
   · 문구 · 폰트 · 색 · 검은 테두리 · 크기 · 위치를 골라
   · 유튜브 플리 썸네일처럼 큰 글씨 PNG(1280×720 / 1080×1080 / 1080×1920)로 저장한다.
   ============================================================ */
(function (global) {
  'use strict';
  const S = global.SPS;
  const T = (S.Thumb = {});

  const KEY = 'pls.thumb.v1';

  const FONTS = {
    dandi: { label: '단디체(명조)', family: 'Dandi', stack: "'Dandi','Gowun Batang','Nanum Myeongjo',serif", weight: 700 },
    gothic: { label: '굵은 고딕', family: 'Pretendard Variable', stack: "'Pretendard Variable',Pretendard,'Apple SD Gothic Neo','Malgun Gothic',sans-serif", weight: 800 },
    round: { label: '둥글체', family: 'Jua', stack: "'Jua','Malgun Gothic','Apple SD Gothic Neo',sans-serif", weight: 400 },
    serif: { label: '영문 세리프', family: 'Playfair Display', stack: "'Playfair Display',Georgia,'Times New Roman',serif", weight: 700 }
  };

  const COLORS = [
    { key: 'white', label: '흰색', css: '#ffffff' },
    { key: 'yellow', label: '노랑', css: '#ffe066' },
    { key: 'mix', label: '흰+노랑', css: '#ffffff' },
    { key: 'cream', label: '크림', css: '#fff2cf' },
    { key: 'black', label: '검정', css: '#141414' }
  ];

  const SIZES = { '16:9': { w: 1280, h: 720 }, '1:1': { w: 1080, h: 1080 }, '9:16': { w: 1080, h: 1920 } };

  const opt = {
    text: '',
    font: 'dandi',
    color: 'white',
    outline: true,
    size: 100,
    align: 'center',
    y: 0.5
  };

  let cv = null, ctx = null, modal = null, ta = null, ready = false;
  let fontRowEl = null;          // 글꼴 칩 줄 — 제목 탭 글꼴을 따라가게 할 때 다시 칠한다
  let hasPrefs = false;          // 썸네일에서 직접 고른 적이 있는지

  /* 제목 탭에서 고른 글꼴을 썸네일 글꼴로 옮긴다 (단디·명조 → 단디체, 고딕 → 굵은 고딕 …) */
  function titleFontKey() {
    const f = (S.state && S.state.title && S.state.title.font) || '';
    if (f === 'pretendard') return 'gothic';
    if (f === 'montserrat' || f === 'playfair') return 'serif';
    if (f === 'jua') return 'round';
    return 'dandi';   // dandi · notoSerif · gowun · 그 밖
  }

  function setRowOn(row, key) {
    if (!row) return;
    Array.from(row.querySelectorAll('button[data-key]')).forEach((c) => c.classList.toggle('is-on', c.dataset.key === key));
  }

  /* ---------- 저장해 둔 설정 ---------- */
  function loadPrefs() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!d) return;
      hasPrefs = true;
      if (typeof d.text === 'string') opt.text = d.text;
      if (FONTS[d.font]) opt.font = d.font;
      if (COLORS.some((c) => c.key === d.color)) opt.color = d.color;
      if (typeof d.outline === 'boolean') opt.outline = d.outline;
      if (typeof d.size === 'number') opt.size = S.clamp(d.size, 60, 200);
      if (['left', 'center', 'right'].includes(d.align)) opt.align = d.align;
      if (typeof d.y === 'number') opt.y = S.clamp(d.y, 0.1, 0.9);
    } catch (e) { /* ignore */ }
  }

  function savePrefs() {
    try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch (e) { /* ignore */ }
  }

  /* ---------- 웹폰트 ---------- */
  function ensureCss() {
    if (document.getElementById('th-fonts')) return;
    const l = document.createElement('link');
    l.id = 'th-fonts';
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Jua&family=Playfair+Display:wght@700&display=swap';
    document.head.appendChild(l);
  }

  function ensureFont(key, text) {
    if (!document.fonts || !document.fonts.load) return;
    const f = FONTS[key];
    if (!f) return;
    document.fonts.load(`${f.weight} 100px "${f.family}"`, text || '가나다ABC 123')
      .then(() => draw())
      .catch(() => {});
  }

  /* ---------- 그리기 ---------- */
  function currentAspect() {
    const a = (S.state && S.state.aspect) || '16:9';
    return SIZES[a] ? a : '16:9';
  }

  function autoTitle() {
    const st = S.state;
    const main = String((st.title && st.title.main) || '').trim();
    if (main) return main;
    const tr = (S.activeTrack && S.activeTrack()) || (st.tracks && st.tracks[0]) || null;
    const name = tr ? String(tr.displayTitle || tr.title || '').trim() : '';
    return name || 'PLAYLIST';
  }

  function textLines() {
    const raw = String(opt.text || '').trim() ? opt.text : autoTitle();
    return String(raw).replace(/\r/g, '').split('\n').map((s) => s.trim()).filter((s) => s.length).slice(0, 6);
  }

  function colorFor(i, n) {
    if (opt.color === 'mix') return i === 0 ? '#ffffff' : '#ffe066';
    const c = COLORS.find((x) => x.key === opt.color);
    return (c && c.css) || '#ffffff';
  }

  function paintBackground(w, h) {
    const st = S.state;
    const rec = st.bg && st.bg.imageId ? S.images.get(st.bg.imageId) : null;
    let ok = false;

    if (rec && rec.img) {
      const scale = Math.max(w / rec.w, h / rec.h) * (st.bg.scale || 1);
      const iw = rec.w * scale, ih = rec.h * scale;
      const ox = (st.bg.x || 0) * w, oy = (st.bg.y || 0) * h;
      ctx.drawImage(rec.img, (w - iw) / 2 + ox, (h - ih) / 2 + oy, iw, ih);
      ok = true;
    }
    if (!ok) {
      const g = ctx.createLinearGradient(0, 0, w * 0.3, h);
      g.addColorStop(0, '#2b1c18');
      g.addColorStop(0.45, '#17141a');
      g.addColorStop(1, '#080a0f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const rg = ctx.createRadialGradient(w * 0.5, h * 0.72, 10, w * 0.5, h * 0.72, h * 0.85);
      rg.addColorStop(0, 'rgba(255,150,90,.16)');
      rg.addColorStop(1, 'rgba(255,150,90,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }

    const dim = Math.max(0, Math.min(0.85, Number(st.bg && st.bg.dim) || 0));
    if (dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${dim})`;
      ctx.fillRect(0, 0, w, h);
    }
    // 썸네일 글씨가 잘 보이게 위·아래 살짝 어둡게
    const top = ctx.createLinearGradient(0, 0, 0, h * 0.42);
    top.addColorStop(0, 'rgba(0,0,0,.34)');
    top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, w, h * 0.42);
    const bot = ctx.createLinearGradient(0, h * 0.6, 0, h);
    bot.addColorStop(0, 'rgba(0,0,0,0)');
    bot.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = bot;
    ctx.fillRect(0, h * 0.6, w, h * 0.4);
  }

  function draw() {
    if (!cv || !ctx) return;
    const aspect = currentAspect();
    const { w, h } = SIZES[aspect];
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    paintBackground(w, h);

    const lines = textLines();
    if (!lines.length) return;

    const f = FONTS[opt.font] || FONTS.dandi;
    const base = Math.min(h * 0.135, w * 0.16);
    let fs = base * (opt.size / 100);

    const setF = (size) => {
      ctx.font = `${f.weight} ${size}px ${f.stack}`;
      try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
    };

    // 넘치면 글자를 줄여서 폭 안에 넣는다
    const maxW = w * 0.86;
    setF(fs);
    let widest = 0;
    lines.forEach((ln) => { widest = Math.max(widest, ctx.measureText(ln).width); });
    if (widest > maxW) {
      fs = Math.max(12, Math.floor(fs * (maxW / widest) * 0.995));
      setF(fs);
    }

    const lh = fs * 1.16;
    const blockH = lh * lines.length;
    let cy = S.clamp(opt.y, 0.1, 0.9) * h - blockH / 2 + lh / 2;

    let x = w / 2;
    ctx.textAlign = 'center';
    if (opt.align === 'left') { x = w * 0.07; ctx.textAlign = 'left'; }
    else if (opt.align === 'right') { x = w * 0.93; ctx.textAlign = 'right'; }

    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;

    lines.forEach((line, i) => {
      const y = cy + i * lh;

      if (opt.outline) {
        // 유튜브 썸네일처럼 검은 테두리 + 그림자
        ctx.shadowColor = 'rgba(0,0,0,.55)';
        ctx.shadowBlur = fs * 0.3;
        ctx.shadowOffsetY = fs * 0.05;
        ctx.strokeStyle = 'rgba(0,0,0,.94)';
        ctx.lineWidth = Math.max(3, fs * 0.17);
        ctx.strokeText(line, x, y);
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      } else {
        ctx.shadowColor = 'rgba(0,0,0,.42)';
        ctx.shadowBlur = fs * 0.22;
        ctx.shadowOffsetY = fs * 0.03;
      }

      ctx.fillStyle = colorFor(i, lines.length);
      ctx.fillText(line, x, y);
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    });
  }

  /* ---------- 모달 만들기 ---------- */
  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  function chipRow(label, items, current, onPick) {
    const wrap = h('div', 'th-field');
    wrap.appendChild(h('p', 'th-label', label));
    const row = h('div', 'th-chips');
    items.forEach((it) => {
      const b = h('button', 'th-chip' + (it.key === current ? ' is-on' : ''), it.label);
      b.type = 'button';
      b.dataset.key = it.key;
      b.addEventListener('click', () => {
        Array.from(row.children).forEach((c) => c.classList.toggle('is-on', c === b));
        onPick(it.key);
      });
      row.appendChild(b);
    });
    wrap.appendChild(row);
    return wrap;
  }

  function slider(label, min, max, value, fmt, onInput) {
    const wrap = h('div', 'th-field');
    const top = h('div', 'th-row');
    top.appendChild(h('p', 'th-label', label));
    const out = h('output', 'th-out', fmt(value));
    top.appendChild(out);
    wrap.appendChild(top);
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.className = 'th-range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = '1';
    inp.value = String(value);
    inp.setAttribute('aria-label', label);
    inp.addEventListener('input', () => {
      out.textContent = fmt(Number(inp.value));
      onInput(Number(inp.value));
    });
    inp.addEventListener('change', savePrefs);
    wrap.appendChild(inp);
    return wrap;
  }

  const STYLE = `
  .th-modal{position:fixed;inset:0;z-index:400;display:none;background:rgba(10,12,16,.62);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);align-items:flex-end;justify-content:center}
  .th-modal.is-open{display:flex}
  .th-card{width:100%;max-width:760px;max-height:calc(100dvh - 8px);display:flex;flex-direction:column;background:#fff;color:#14130e;border-radius:20px 20px 0 0;box-shadow:0 -10px 40px rgba(0,0,0,.32);font-family:'Pretendard Variable',Pretendard,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif}
  @media(min-width:900px){.th-modal{align-items:center;padding:20px}.th-card{border-radius:20px;border:1px solid #dcd7c8;max-height:calc(100dvh - 40px)}}
  .th-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;border-bottom:1px solid #e6e1d4;flex:0 0 auto}
  .th-head h3{margin:0;font-size:18px;font-weight:900}
  .th-x{flex:0 0 auto;width:44px;height:44px;border-radius:12px;border:2px solid #d6d0c0;background:#f7f5ef;color:#14130e;font-size:18px;font-weight:900;cursor:pointer}
  .th-prevwrap{flex:0 0 auto;padding:10px 14px 10px;background:#fff;border-bottom:1px solid #f0ece0}
  .th-body{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:12px 14px;display:flex;flex-direction:column;gap:12px}
  .th-prev{background:#0b0d12;border-radius:14px;padding:8px;display:grid;place-items:center}
  .th-prev canvas{max-width:100%;max-height:30vh;display:block;border-radius:10px}
  .th-field{display:flex;flex-direction:column;gap:6px}
  .th-label{margin:0;font-size:13.5px;font-weight:800;color:#57534a}
  .th-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
  .th-out{font-size:14px;font-weight:900;color:#0e3a86;font-variant-numeric:tabular-nums}
  .th-chips{display:flex;flex-wrap:wrap;gap:6px}
  .th-chip{min-height:42px;padding:8px 12px;border-radius:11px;border:2px solid #dcd7c8;background:#fff;color:#14130e;font-size:14.5px;font-weight:800;cursor:pointer;font-family:inherit}
  .th-chip.is-on{border-color:#1652b8;background:#e9effb;color:#0e3a86}
  .th-ta{width:100%;min-height:66px;padding:10px 12px;border-radius:11px;border:2px solid #dcd7c8;background:#fbfaf6;color:#14130e;font-family:inherit;font-size:17px;line-height:1.4;font-weight:600;resize:vertical}
  .th-ta:focus{outline:none;border-color:#1652b8;background:#fff}
  .th-hint{margin:0;font-size:12.5px;color:#7a756a;line-height:1.35}
  .th-range{-webkit-appearance:none;appearance:none;width:100%;height:42px;background:transparent;margin:0}
  .th-range::-webkit-slider-runnable-track{height:12px;border-radius:8px;background:#ddd7c8;border:1px solid #cdc6b5}
  .th-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:34px;height:34px;border-radius:50%;margin-top:-12px;background:#1652b8;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.28);cursor:pointer}
  .th-range::-moz-range-track{height:12px;border-radius:8px;background:#ddd7c8}
  .th-range::-moz-range-thumb{width:30px;height:30px;border-radius:50%;background:#1652b8;border:3px solid #fff;cursor:pointer}
  .th-foot{flex:0 0 auto;display:flex;gap:8px;padding:10px 14px calc(12px + env(safe-area-inset-bottom));border-top:1px solid #e6e1d4;background:#fff}
  .th-btn{flex:1 1 0;min-height:54px;border-radius:14px;border:2px solid #dcd7c8;background:#f7f5ef;color:#14130e;font-family:inherit;font-size:16.5px;font-weight:900;cursor:pointer}
  .th-btn.primary{background:linear-gradient(145deg,#1b64d6,#12439a);border-color:#0e3a86;color:#fff}
  .th-btn:active{transform:translateY(1px)}
  body.ai-modal-open{overflow:hidden}
  `;

  function build() {
    if (modal) return;

    const style = document.createElement('style');
    style.id = 'th-style';
    style.textContent = STYLE;
    document.head.appendChild(style);

    modal = h('div', 'th-modal');
    modal.id = 'th-modal';
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', '📸 썸네일 만들기');

    const card = h('div', 'th-card');

    const head = h('div', 'th-head');
    head.appendChild(h('h3', null, '📸 썸네일 만들기'));
    const x = h('button', 'th-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', '닫기');
    x.addEventListener('click', close);
    head.appendChild(x);
    card.appendChild(head);

    const body = h('div', 'th-body');

    const prevWrap = h('div', 'th-prevwrap');
    const prev = h('div', 'th-prev');
    cv = document.createElement('canvas');
    cv.width = 1280; cv.height = 720;
    cv.setAttribute('aria-label', '썸네일 미리보기');
    prev.appendChild(cv);
    ctx = cv.getContext('2d');
    prevWrap.appendChild(prev);
    card.appendChild(head);
    card.appendChild(prevWrap);

    // 문구
    const tf = h('div', 'th-field');
    tf.appendChild(h('p', 'th-label', '문구 (여러 줄 가능 · 비우면 영상 제목)'));
    ta = document.createElement('textarea');
    ta.className = 'th-ta';
    ta.rows = 2;
    ta.value = opt.text;
    ta.setAttribute('aria-label', '썸네일 문구');
    ta.addEventListener('input', () => { opt.text = ta.value; draw(); savePrefs(); });
    tf.appendChild(ta);
    tf.appendChild(h('p', 'th-hint', '줄을 바꾸면 다음 줄로 나와요.'));
    body.appendChild(tf);

    fontRowEl = chipRow('글꼴', Object.keys(FONTS).map((k) => ({ key: k, label: FONTS[k].label })), opt.font, (k) => {
      opt.font = k;
      hasPrefs = true;
      ensureFont(k, textLines().join(' '));
      draw();
      savePrefs();
    });
    body.appendChild(fontRowEl);

    const colorWrap = chipRow('색', COLORS.map((c) => ({ key: c.key, label: c.label })), opt.color, (k) => {
      opt.color = k;
      draw();
      savePrefs();
    });
    body.appendChild(colorWrap);
    colorWrap.querySelector('.th-chips')?.classList.add('th-colors');

    // 테두리 토글
    const of = h('div', 'th-field');
    of.appendChild(h('p', 'th-label', '검은 테두리 · 그림자'));
    const ob = h('button', 'th-chip' + (opt.outline ? ' is-on' : ''), opt.outline ? '✅ 테두리 켜짐' : '⬜ 테두리 꺼짐');
    ob.type = 'button';
    ob.addEventListener('click', () => {
      opt.outline = !opt.outline;
      ob.classList.toggle('is-on', opt.outline);
      ob.textContent = opt.outline ? '✅ 테두리 켜짐' : '⬜ 테두리 꺼짐';
      draw();
      savePrefs();
    });
    of.appendChild(ob);
    body.appendChild(of);

    body.appendChild(slider('글자 크기', 60, 200, opt.size, (v) => `${v}%`, (v) => {
      opt.size = v;
      draw();
    }));

    const af = h('div', 'th-field');
    af.appendChild(h('p', 'th-label', '가로 정렬'));
    const arow = h('div', 'th-chips');
    [['left', '← 왼쪽'], ['center', '가운데'], ['right', '오른쪽 →']].forEach(([k, label]) => {
      const b = h('button', 'th-chip' + (opt.align === k ? ' is-on' : ''), label);
      b.type = 'button';
      b.addEventListener('click', () => {
        opt.align = k;
        Array.from(arow.children).forEach((c) => c.classList.toggle('is-on', c === b));
        draw();
        savePrefs();
      });
      arow.appendChild(b);
    });
    af.appendChild(arow);
    body.appendChild(af);

    body.appendChild(slider('세로 위치', 10, 90, Math.round(opt.y * 100), (v) => `${v}%`, (v) => {
      opt.y = v / 100;
      draw();
    }));

    card.appendChild(body);

    const foot = h('div', 'th-foot');
    const saveBtn = h('button', 'th-btn primary', '📥 썸네일 저장 (PNG)');
    saveBtn.type = 'button';
    saveBtn.addEventListener('click', save);
    const closeBtn = h('button', 'th-btn', '닫기');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', close);
    foot.appendChild(saveBtn);
    foot.appendChild(closeBtn);
    card.appendChild(foot);

    modal.appendChild(card);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) close();
    });
    document.body.appendChild(modal);
    ready = true;
  }

  /* ---------- 열기 · 닫기 · 저장 ---------- */
  function syncControls() {
    if (!ta) return;
    if (ta.value !== opt.text) ta.value = opt.text;
    ta.placeholder = autoTitle();
  }

  function open() {
    build();
    // 썸네일에서 아직 글꼴을 고른 적이 없으면 제목 탭 글꼴을 그대로 따라간다
    if (!hasPrefs) {
      opt.font = titleFontKey();
      setRowOn(fontRowEl, opt.font);
    }
    syncControls();
    ensureCss();
    ensureFont(opt.font, textLines().join(' '));
    draw();
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('ai-modal-open');
  }

  function close() {
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('ai-modal-open');
  }

  function save() {
    if (!cv) return;
    draw();
    const aspect = currentAspect();
    const name = `썸네일-${aspect.replace(':', 'x')}.png`;
    const done = (blob) => {
      if (!blob) { S.toast('썸네일을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err'); return; }
      S.download(blob, name);
      S.toast('썸네일 PNG를 저장했어요. 다운로드 폴더를 확인하세요.', 'ok');
    };
    if (cv.toBlob) cv.toBlob(done, 'image/png');
    else done(null);
  }

  T.open = open;
  T.close = close;
  T.draw = draw;

  /** 버튼에 연결 — S.Thumb.bind('#btn-thumb') */
  T.bind = function (sel) {
    const btn = document.querySelector(sel);
    if (!btn) return;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      open();
    });
  };

  function init() {
    loadPrefs();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
