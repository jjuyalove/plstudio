/* ============================================================
   timeline.js — CapCut/VLLO style multi-track timeline
   (+ horizontal zoom 1×–4× for close inspection / scrubbing)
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

  let inner, ruler, rowA, rowL, rowV, head, totalEl, scrollEl, zoomValEl, zoomInBtn, zoomOutBtn;
  let rafP = 0, lastT = 0;

  const ZOOM_MIN = 1, ZOOM_MAX = 4, ZOOM_STEP = 0.5;
  let zoom = 1;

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

  /* ---- zoom ---------------------------------------------------------- */
  function applyZoom() {
    if (!inner) return;
    inner.style.width = (zoom * 100) + '%';
    inner.style.minWidth = '100%';
    if (scrollEl) scrollEl.classList.toggle('tl-zoomed', zoom > 1);
    if (zoomValEl) zoomValEl.textContent = (Math.round(zoom * 10) / 10) + '×';
    if (zoomInBtn) zoomInBtn.disabled = zoom >= ZOOM_MAX - 0.001;
    if (zoomOutBtn) zoomOutBtn.disabled = zoom <= ZOOM_MIN + 0.001;
  }

  function scrollMax() {
    if (!scrollEl) return 0;
    return Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
  }

  /** keep the playhead (or the view centre) where it was after a zoom change */
  function keepView(fracBefore) {
    if (!scrollEl) return;
    const frac = typeof fracBefore === 'number' ? fracBefore : headFrac();
    const x = S.clamp(frac, 0, 1) * scrollEl.scrollWidth;
    scrollEl.scrollLeft = S.clamp(x - scrollEl.clientWidth / 2, 0, scrollMax());
  }

  function headFrac() {
    const total = S.tl.total || 0;
    if (!total) return 0.5;
    return S.clamp((S.state && S.state.time ? S.state.time : 0) / total, 0, 1);
  }

  TL.zoom = () => zoom;

  TL.setZoom = function (z, opts) {
    const next = S.clamp(z, ZOOM_MIN, ZOOM_MAX);
    if (Math.abs(next - zoom) < 0.001) return;
    const before = (opts && typeof opts.keep === 'number') ? opts.keep : headFrac();
    zoom = next;
    applyZoom();
    TL.render();
    keepView(before);
  };

  TL.init = function () {
    inner = document.getElementById('tl-inner');
    ruler = document.getElementById('tl-ruler');
    rowA = document.getElementById('row-audio');
    rowL = document.getElementById('row-lyric');
    rowV = document.getElementById('row-visual');
    head = document.getElementById('tl-playhead');
    totalEl = document.getElementById('tl-total');
    scrollEl = document.getElementById('tl-scroll');
    zoomValEl = document.getElementById('tl-zoom-val');
    zoomInBtn = document.getElementById('tl-zoom-in');
    zoomOutBtn = document.getElementById('tl-zoom-out');
    if (!inner) return;

    applyZoom();

    if (zoomInBtn) zoomInBtn.addEventListener('click', () => TL.setZoom(zoom + ZOOM_STEP));
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => TL.setZoom(zoom - ZOOM_STEP));
    if (zoomValEl) zoomValEl.addEventListener('click', () => TL.setZoom(1));

    // two fingers on the timeline pan while zoomed; one finger still scrubs
    const pts = new Map();
    let panBase = null;

    inner.addEventListener('pointerdown', (ev) => {
      if (ev.button != null && ev.button > 0) return;      // right / middle click
      if (!S.tl.total) return;
      pts.set(ev.pointerId, ev.clientX);
      if (pts.size >= 2 && zoom > 1 && scrollEl) {
        // hand the gesture over to horizontal panning
        TL._drag = false;
        const xs = Array.from(pts.values());
        panBase = { x: (xs[0] + xs[1]) / 2, left: scrollEl.scrollLeft };
        ev.preventDefault();
        return;
      }
      TL._drag = true;
      TL._id = ev.pointerId;
      try { inner.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      ev.preventDefault();
      scrub(timeAt(ev));
    });

    inner.addEventListener('pointermove', (ev) => {
      if (pts.has(ev.pointerId)) pts.set(ev.pointerId, ev.clientX);
      if (panBase && pts.size >= 2 && scrollEl) {
        const xs = Array.from(pts.values());
        const x = (xs[0] + xs[1]) / 2;
        scrollEl.scrollLeft = S.clamp(panBase.left - (x - panBase.x), 0, scrollMax());
        ev.preventDefault();
        return;
      }
      if (!TL._drag) return;
      ev.preventDefault();
      scrub(timeAt(ev));
    });

    const end = (ev) => {
      if (ev && pts.has(ev.pointerId)) pts.delete(ev.pointerId);
      if (panBase && pts.size < 2) panBase = null;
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
    window.addEventListener('pointercancel', () => { if (TL._drag) end(null); else { pts.clear(); panBase = null; } });

    // wheel over the timeline pans when zoomed in (page never scrolls here)
    if (scrollEl) {
      scrollEl.addEventListener('wheel', (ev) => {
        if (zoom <= 1) return;
        if (ev.ctrlKey) return;                            // keep browser zoom
        const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
        if (!d) return;
        ev.preventDefault();
        scrollEl.scrollLeft = S.clamp(scrollEl.scrollLeft + d, 0, scrollMax());
      }, { passive: false });
    }

    // ruler ticks are click targets too
    ruler.addEventListener('pointerdown', (ev) => { if (ev.target.closest('.tl-tick')) { ev.preventDefault(); } });
    window.addEventListener('resize', () => { if (zoom > 1) keepView(); });
  };

  /** ruler step that keeps labels readable at any zoom */
  function rulerStep(total, pxPerSec) {
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900];
    for (let i = 0; i < steps.length; i++) {
      if (steps[i] * pxPerSec >= 62) return steps[i];
    }
    return 900;
  }

  TL.render = function () {
    const st = S.state, tl = S.tl;
    const total = tl.total;
    if (totalEl) totalEl.textContent = S.fmtClock(total);
    if (inner) inner.style.width = (zoom * 100) + '%';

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

    // ---- ruler ---- (step follows the zoom so labels never crowd)
    S.$$('.tl-gridline', inner).forEach((n) => n.remove());
    const viewW = (scrollEl && scrollEl.clientWidth) || 640;
    const pxPerSec = (viewW * zoom) / Math.max(0.001, total);
    const step = rulerStep(total, pxPerSec);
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
    const frac = S.clamp(t / total, 0, 1);
    head.style.left = (frac * 100) + '%';

    // zoomed in: follow the playhead so the current moment never drifts off-screen
    if (zoom > 1 && scrollEl && !TL._drag) {
      const x = frac * scrollEl.scrollWidth;
      const pad = Math.min(140, scrollEl.clientWidth * 0.32);
      if (x < scrollEl.scrollLeft + pad || x > scrollEl.scrollLeft + scrollEl.clientWidth - pad) {
        scrollEl.scrollLeft = S.clamp(x - scrollEl.clientWidth * 0.42, 0, scrollMax());
      }
    }
  };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})(window);
