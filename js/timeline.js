/* ============================================================
   timeline.js — CapCut/VLLO style multi-track timeline
   ============================================================ */
(function (global) {
  'use strict';
  const S = global.SPS;

  const TL = (S.Timeline = {
    onSeek: null,
    onScrub: null,
    onSelect: null,
    _drag: false,
    _id: null
  });

  let inner, ruler, rowA, rowL, rowV, head, totalEl;
  let rafP = 0, lastT = 0;

  function timeAt(ev) {
    const total = S.tl.total;
    if (!total || !inner) return null;
    const rect = inner.getBoundingClientRect();
    const cx = (ev.clientX != null ? ev.clientX
      : (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 0));
    return S.clamp((cx - rect.left) / rect.width, 0, 1) * total;
  }

  /** live preview while dragging: never restarts audio mid-drag */
  function scrub(t) {
    if (t == null) return;
    lastT = t;
    if (rafP) return;
    rafP = requestAnimationFrame(() => {
      rafP = 0;
      if (TL.onScrub) TL.onScrub(lastT);
    });
  }

  TL.init = function () {
    inner = document.getElementById('tl-inner');
    ruler = document.getElementById('tl-ruler');
    rowA = document.getElementById('row-audio');
    rowL = document.getElementById('row-lyric');
    rowV = document.getElementById('row-visual');
    head = document.getElementById('tl-playhead');
    totalEl = document.getElementById('tl-total');
    if (!inner) return;

    inner.addEventListener('pointerdown', (ev) => {
      if (ev.button != null && ev.button > 0) return;      // right / middle click
      if (!S.tl.total) return;
      TL._drag = true;
      TL._id = ev.pointerId;
      try { inner.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      ev.preventDefault();
      scrub(timeAt(ev));
    });
    inner.addEventListener('pointermove', (ev) => {
      if (!TL._drag) return;
      ev.preventDefault();
      scrub(timeAt(ev));
    });
    const end = (ev) => {
      if (!TL._drag) return;
      TL._drag = false;
      TL._id = null;
      if (rafP) { cancelAnimationFrame(rafP); rafP = 0; }
      const t = ev ? timeAt(ev) : lastT;
      if (t != null && TL.onSeek) TL.onSeek(t);
    };
    inner.addEventListener('pointerup', end);
    inner.addEventListener('pointercancel', end);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', () => { if (TL._drag) end(null); });

    // ruler ticks are click targets too
    ruler.addEventListener('pointerdown', (ev) => { if (ev.target.closest('.tl-tick')) { ev.preventDefault(); } });
  };

  TL.render = function () {
    const st = S.state, tl = S.tl;
    const total = tl.total;
    if (totalEl) totalEl.textContent = S.fmtClock(total);

    if (ruler) ruler.innerHTML = '';
    if (rowA) rowA.innerHTML = '';
    if (rowL) rowL.innerHTML = '';
    if (rowV) rowV.innerHTML = '';
    if (!total) {
      if (head) head.style.display = 'none';
      const e = S.el('div', 'tl-empty', '음악을 추가하면 여기에 곡이 놓여요');
      if (rowA) rowA.appendChild(e);
      return;
    }
    if (head) head.style.display = '';

    // ---- ruler ----
    S.$$('.tl-gridline', inner).forEach((n) => n.remove());
    let step = 30;
    if (total <= 90) step = 10;
    else if (total <= 300) step = 30;
    else if (total <= 900) step = 60;
    else step = 120;
    for (let s = 0; s <= total + 0.001; s += step) {
      const tick = S.el('div', 'tl-tick', S.fmtClock(s));
      tick.style.left = ((s / total) * 100) + '%';
      if (s > 0) {
        const line = S.el('div', 'tl-gridline');
        line.style.cssText = `position:absolute;left:${(s / total) * 100}%;top:0;bottom:0;width:1px;background:rgba(255,255,255,.045);pointer-events:none`;
        inner.appendChild(line);
      }
      ruler.appendChild(tick);
    }

    // ---- audio blocks ----
    st.tracks.forEach((tr, i) => {
      const b = S.el('div', 'tl-block' + (tr.id === st.activeId ? ' sel' : ''));
      const left = (tl.starts[i] / total) * 100;
      const w = (tr.duration / total) * 100;
      b.style.left = left + '%';
      b.style.width = Math.max(0.6, w) + '%';
      b.title = `${tr.displayTitle || tr.title} · ${S.fmtClock(tr.duration)}`;
      b.innerHTML = `<span class="tt">${escapeHtml(tr.displayTitle || tr.title)}</span><span class="du">${S.fmtClock(tr.duration)}</span>`;
      b.addEventListener('pointerdown', (ev) => {
        if (TL.onSelect) TL.onSelect(tr.id);
      });
      rowA.appendChild(b);
    });

    // ---- lyric cues ----
    st.tracks.forEach((tr, i) => {
      if (!tr.cues || !tr.cues.length) return;
      tr.cues.forEach((c) => {
        const el = S.el('div', 'tl-cue' + (tr.id === st.activeId ? ' sel' : ''));
        const left = ((tl.starts[i] + c.start) / total) * 100;
        const w = (Math.max(0.15, c.end - c.start) / total) * 100;
        el.style.left = left + '%';
        el.style.width = Math.max(0.12, w) + '%';
        el.title = `${S.fmtClock(tl.starts[i] + c.start)} ${c.ko || c.en || ''}`;
        rowL.appendChild(el);
      });
    });

    // ---- visual row ----
    const fill = S.el('div', 'tl-visual-fill');
    rowV.appendChild(fill);
    const names = { center: '중앙 막대형 이퀄라이저', wave: '하단 웨이브', ring: '원형 링', line: '미니멀 라인', off: '이퀄라이저 꺼짐' };
    const lbl = S.el('div', 'tl-visual-label', `${names[st.eq.style] || '이퀄라이저'} · 배경 ${st.bg.fit === 'blur' ? '블러 여백' : '꽉 채우기'}`);
    rowV.appendChild(lbl);

    TL.tick(S.state.time || 0);
  };

  TL.tick = function (t) {
    if (!head) return;
    const total = S.tl.total;
    if (!total) { head.style.display = 'none'; return; }
    head.style.display = '';
    head.style.left = (S.clamp(t / total, 0, 1) * 100) + '%';
  };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})(window);
