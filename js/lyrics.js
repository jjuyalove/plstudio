/* ============================================================
   lyrics.js — SRT parsing / building, bilingual merge, helpers
   ============================================================ */
(function (global) {
  'use strict';
  const S = global.SPS;
  const L = (S.Lyrics = {});

  const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/;

  L.hasHangul = (s) => HANGUL.test(String(s || ''));

  L.parseTime = function (str) {
    const m = String(str).trim().match(/(\d{1,2}):(\d{1,2}):(\d{1,2})[,.](\d{1,3})/);
    if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
    const m2 = String(str).trim().match(/(\d{1,2}):(\d{1,2})[,.](\d{1,3})/);
    if (m2) return (+m2[1]) * 60 + (+m2[2]) + (+m2[3]) / 1000;
    return null;
  };

  /** parse an .srt file into raw cues: [{start, end, lines:[]}] */
  L.parseSRT = function (text) {
    const out = [];
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const blocks = src.split(/\n{2,}/);
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter((l) => l.length);
      if (!lines.length) continue;
      let i = 0;
      if (/^\d+$/.test(lines[0])) i = 1;
      const timeLine = lines[i] || '';
      const tm = timeLine.match(/(.+?)\s*-+>\s*(.+?)(?:\s+.*)?$/);
      if (!tm) continue;
      const start = L.parseTime(tm[1]);
      const end = L.parseTime(tm[2]);
      if (start == null || end == null) continue;
      const body = lines.slice(i + 1);
      if (!body.length) continue;
      out.push({ start, end: Math.max(end, start + 0.2), lines: body });
    }
    out.sort((a, b) => a.start - b.start);
    return out;
  };

  /** split a cue's lines into Korean / English text */
  L.splitBilingual = function (lines) {
    const ko = [], en = [];
    lines.forEach((line) => {
      if (L.hasHangul(line)) ko.push(line);
      else en.push(line);
    });
    if (!ko.length && en.length) {
      // no Korean at all — keep as "ko" so it still shows
      return { ko: en.join(' '), en: '' };
    }
    return { ko: ko.join(' '), en: en.join(' ') };
  };

  /** bilingual cues from a single SRT (two lines per cue allowed) */
  L.cuesFromSRT = function (text) {
    return L.parseSRT(text).map((c) => {
      const sp = L.splitBilingual(c.lines);
      return { start: c.start, end: c.end, ko: sp.ko, en: sp.en };
    });
  };

  /** merge Korean + English SRTs (separate files) */
  L.cuesFromTwoSRT = function (koText, enText) {
    const k = L.parseSRT(koText).map((c) => {
      const sp = L.splitBilingual(c.lines);
      return { start: c.start, end: c.end, ko: sp.ko, en: sp.en };
    });
    const e = L.parseSRT(enText || '').map((c) => ({ start: c.start, end: c.end, en: c.lines.join(' ') }));
    if (!e.length) return k.map((c) => ({ start: c.start, end: c.end, ko: c.ko, en: c.en }));
    if (!k.length) return e.map((c) => ({ start: c.start, end: c.end, ko: '', en: c.en }));
    return k.map((c, i) => {
      let match = e[i];
      if (!match) {
        // nearest by time
        let best = null, bd = 1e9;
        e.forEach((x) => { const d = Math.abs(x.start - c.start); if (d < bd) { bd = d; best = x; } });
        match = best && bd < 6 ? best : null;
      }
      return { start: c.start, end: c.end, ko: c.ko, en: (match && match.en) || c.en || '' };
    });
  };

  /** build .srt text from cues */
  L.buildSRT = function (cues) {
    const list = (cues || []).slice().sort((a, b) => a.start - b.start);
    return list.map((c, i) => {
      const body = [c.ko, c.en].filter((x) => x && String(x).trim()).join('\n');
      return `${i + 1}\n${S.fmtSrt(c.start)} --> ${S.fmtSrt(c.end)}\n${body || ' '}\n`;
    }).join('\n');
  };

  /** index of the cue that covers t (or -1) */
  L.activeIndex = function (cues, t) {
    if (!cues || !cues.length) return -1;
    for (let i = 0; i < cues.length; i++) {
      if (t >= cues[i].start && t < cues[i].end) return i;
    }
    return -1;
  };

  /** nearest upcoming cue index */
  L.nextIndex = function (cues, t) {
    if (!cues || !cues.length) return -1;
    for (let i = 0; i < cues.length; i++) if (cues[i].start >= t) return i;
    return -1;
  };

  /** evenly distribute lines across duration, returns cues */
  L.autoDistribute = function (koLines, enLines, duration) {
    const n = Math.max(koLines.length, enLines.length);
    if (!n) return [];
    const lead = Math.min(2.2, duration * 0.03);
    const tail = Math.min(1.2, duration * 0.06);
    const usable = Math.max(1, duration - lead - tail);
    const step = usable / n;
    const out = [];
    for (let i = 0; i < n; i++) {
      const start = lead + step * i;
      const end = Math.min(duration - 0.1, start + step * 0.94);
      out.push({
        start: Math.round(start * 100) / 100,
        end: Math.round(Math.max(end, start + 0.4) * 100) / 100,
        ko: koLines[i] || '',
        en: enLines[i] || ''
      });
    }
    return out;
  };

  L.splitLines = function (text) {
    return String(text || '').replace(/\r\n?/g, '\n').split('\n').map((s) => s.trim()).filter((s) => s.length);
  };

  L.generateSRT = function (cues) { return L.buildSRT(cues); };
})(window);
