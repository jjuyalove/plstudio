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

  /** 한 큐의 원문 줄들 — SRT 파일에 쓴 순서 그대로.
      예전에 저장된 큐(lines 없음)는 ko·en에서 되살린다. */
  L.linesOf = function (cue) {
    if (!cue) return [];
    if (Array.isArray(cue.lines) && cue.lines.length) return cue.lines.filter((x) => String(x || '').trim());
    return [cue.ko, cue.en].filter((x) => x && String(x).trim());
  };

  /** parseSRT의 큐 하나 → 화면용 큐.
      lines: 파일에 쓴 줄 순서 그대로 (첫 줄·둘째 줄을 한국어/영어로 바꿔치기하지 않는다)
      ko·en: 예전 코드(색·수정·buildSRT·AI)와 맞추기 위한 보조 값 */
  L.cueFromParsed = function (c) {
    const sp = L.splitBilingual(c.lines);
    return { start: c.start, end: c.end, lines: c.lines.slice(), ko: sp.ko, en: sp.en };
  };

  /** bilingual cues from a single SRT (two lines per cue allowed) */
  L.cuesFromSRT = function (text) {
    return L.parseSRT(text).map(L.cueFromParsed);
  };

  /** merge Korean + English SRTs (separate files) */
  L.cuesFromTwoSRT = function (koText, enText) {
    const k = L.parseSRT(koText).map(L.cueFromParsed);
    const e = L.parseSRT(enText || '').map((c) => ({ start: c.start, end: c.end, lines: c.lines.slice(), en: c.lines.join(' ') }));
    if (!e.length) return k.map((c) => ({ start: c.start, end: c.end, lines: c.lines, ko: c.ko, en: c.en }));
    if (!k.length) return e.map((c) => ({ start: c.start, end: c.end, lines: c.lines, ko: '', en: c.en }));
    return k.map((c, i) => {
      let match = e[i];
      if (!match) {
        // nearest by time
        let best = null, bd = 1e9;
        e.forEach((x) => { const d = Math.abs(x.start - c.start); if (d < bd) { bd = d; best = x; } });
        match = best && bd < 6 ? best : null;
      }
      const en = (match && match.en) || c.en || '';
      /* 두 파일을 합친 큐는 원문 줄들 뒤에 번역 줄을 붙인다 */
      const lines = (c.lines || []).slice();
      if (en && lines.indexOf(en) < 0) lines.push(en);
      return { start: c.start, end: c.end, lines, ko: c.ko, en };
    });
  };

  /** 가사 수정에서 고친 한국어·영어 글자를 큐의 줄 순서에 다시 끼워 넣는다 */
  L.rebuildLines = function (cue, ko, en) {
    const koParts = String(ko == null ? '' : ko).split('\n').map((s) => s.trim()).filter(Boolean);
    const enParts = String(en == null ? '' : en).split('\n').map((s) => s.trim()).filter(Boolean);
    const base = (cue && Array.isArray(cue.lines) && cue.lines.length) ? cue.lines : null;
    if (!base) {
      const out = koParts.slice();
      enParts.forEach((x) => { if (out.indexOf(x) < 0) out.push(x); });
      return out;
    }
    /* 한 언어만 있는 큐(영어만 있는 SRT 등)는 고친 줄을 그대로 쓴다 */
    const cu = cue || {};
    const onlyOne = !enParts.length && !String(cu.en || '').trim();
    if (onlyOne) return koParts.length ? koParts : base.slice();
    const out = [];
    let ki = 0, ei = 0;
    base.forEach((ln) => {
      if (L.hasHangul(ln)) { if (ki < koParts.length) out.push(koParts[ki++]); }
      else if (ei < enParts.length) out.push(enParts[ei++]);
    });
    while (ki < koParts.length) out.push(koParts[ki++]);
    while (ei < enParts.length) out.push(enParts[ei++]);
    return out;
  };

  /** build .srt text from cues — 파일에 쓴 줄 순서 그대로 */
  L.buildSRT = function (cues) {
    const list = (cues || []).slice().sort((a, b) => a.start - b.start);
    return list.map((c, i) => {
      const body = L.linesOf(c).join('\n');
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
      const ko = koLines[i] || '';
      const en = enLines[i] || '';
      out.push({
        start: Math.round(start * 100) / 100,
        end: Math.round(Math.max(end, start + 0.4) * 100) / 100,
        lines: [ko, en].filter((x) => String(x || '').trim()),
        ko,
        en
      });
    }
    return out;
  };

  L.splitLines = function (text) {
    return String(text || '').replace(/\r\n?/g, '\n').split('\n').map((s) => s.trim()).filter((s) => s.length);
  };

  L.generateSRT = function (cues) { return L.buildSRT(cues); };
})(window);
