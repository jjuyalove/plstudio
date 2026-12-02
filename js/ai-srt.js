/* ============================================================
   ai-srt.js — ✨ AI로 SRT 만들기 (공용)
   기본 화면(index.html)과 시니어용(senior.html)이 같은 부품을 씁니다.
   · 프롬프트 문구
   · AI가 준 답에서 SRT만 뽑아내는 정리(코드 블록·인사말 제거)
   · 모달 열기/닫기 · 프롬프트 복사 · 붙여넣어 적용
   ============================================================ */
(function (global) {
  'use strict';
  const S = global.SPS;
  const L = S.Lyrics;
  const AI = (S.AISrt = {});

  AI.AISTUDIO_URL = 'https://aistudio.google.com/prompts/new_chat';

  /* ---------- AI 스튜디오에 붙여넣을 프롬프트 ---------- */
  AI.PROMPT = [
    '첨부한 노래 파일을 처음부터 끝까지 듣고, 이 노래의 자막(.srt) 내용을 만들어 줘.',
    '',
    '[지켜야 할 것]',
    '1. 자막 시간은 실제로 노래가 들리는 순간에 맞춰 줘. 시간은 00:00:12,300 --> 00:00:16,800 처럼 시:분:초,밀리초 형식이야.',
    '2. 자막 하나는 1~2줄로 짧게. 첫 줄은 원곡 언어 가사, 둘째 줄은 그 가사의 한국어 번역이야.',
    '   · 영어 노래 → 1줄: 영어 가사 / 2줄: 한국어 번역',
    '   · 한국어 노래 → 1줄: 한국어 가사 / 2줄: 영어 번역',
    '3. 노래를 부르는 부분에만 자막을 넣고, 전주·간주·후주처럼 노래가 없는 곳에는 넣지 마.',
    '4. 번호는 1부터 차례대로 붙이고, 아래처럼 표준 SRT 형식 그대로 써 줘.',
    '   1',
    '   00:00:12,300 --> 00:00:16,800',
    '   첫 번째 가사',
    '   First lyric line',
    '5. 코드 블록(```)이나 인사말, 설명은 쓰지 말고 SRT 내용만 출력해 줘. 내가 전체를 복사해서 그대로 붙여넣을 거야.',
    '6. 내가 이 아래에 가사 글을 붙여넣으면 그 가사를 그대로 쓰고 시간만 노래에 맞춰 줘. 가사가 없으면 네가 듣고 받아 적어 줘.',
    '7. 확실히 안 들리는 부분은 억지로 지어내지 말고 자연스럽게 이어 줘.'
  ].join('\n');

  /* ---------- 시니어용: 딱 한 줄 프롬프트 ---------- */
  AI.PROMPT_SIMPLE = '노래에 맞게 가사를 srt 코드로 구성해줘.';

  /* ---------- 뮤직공방(시니어용) 프롬프트 — 화면에서 고쳐 쓸 수 있는 기본값 ---------- */
  AI.PROMPT_SENIOR = [
    '첨부한 노래를 처음부터 끝까지 듣고 자막(.srt)을 만들어 줘.',
    '',
    '[지켜야 할 것]',
    '1. 자막 시간은 실제로 노래가 들리는 순간에 맞춰 줘. 00:00:12,300 --> 00:00:16,800 처럼 시:분:초,밀리초로 적어.',
    '2. 자막 하나는 1~2줄로 짧게. 외국어 노래면 첫 줄은 원곡 가사, 둘째 줄은 한국어 번역으로.',
    '3. 노래를 부르는 부분에만 넣고, 전주·간주·후주에는 넣지 마.',
    '4. 번호는 1부터 차례로, 표준 SRT 모양 그대로.',
    '5. ``` 표시나 인사말·설명은 쓰지 말고 SRT 내용만 출력해 줘.',
    '6. 저장할 파일 이름에는 꼭 음원 제목을 넣어 줘. (예: 사랑은-늘-도망가.srt)'
  ].join('\n');

  /* ---------- 타임스탬프 한 줄 ---------- */
  const TIME_LINE = /^\s*\d{1,2}:\d{1,2}(?::\d{1,2})?(?:[,.]\d{1,3})?\s*-+>\s*\d{1,2}:\d{1,2}(?::\d{1,2})?(?:[,.]\d{1,3})?/;
  const NUM_LINE = /^\s*\d{1,3}\s*$/;

  /**
   * AI가 준 답을 표준 SRT 텍스트로 정리한다.
   * - ```srt … ``` 같은 코드 블록 표시 제거
   * - 앞에 붙은 인사말·설명은 버리고 첫 타임스탬프부터 사용
   * - 뒤에 붙은 마무리 말은 버림
   * - →, –, ： 같은 다른 기호도 알아서 맞춤
   */
  AI.extractSrtText = function (raw) {
    let s = String(raw == null ? '' : raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    // ```srt  …  ```  → 내용만 남긴다
    s = s.replace(/[ \t]*```[a-zA-Z0-9_+-]*[ \t]*/g, '\n');
    // AI가 쓰는 여러 모양의 화살표·기호
    s = s.replace(/[→➔➜➡⇒➤]/g, '-->').replace(/[–—−]/g, '-').replace(/＞/g, '>').replace(/：/g, ':');
    // 밀리초가 빠진 시간(00:00:12)도 받아 준다
    s = s.replace(/(\d{1,2}:\d{1,2}(?::\d{1,2})?)(?![\d,.:])\s*(?=-+>)/g, '$1,000 ');
    s = s.replace(/((?:^|\n)\s*[^\n]*?-+>\s*\d{1,2}:\d{1,2}(?::\d{1,2})?)(?![\d,.:])/g, '$1,000');

    const lines = s.split('\n');
    const buf = [];
    let started = false;

    for (let k = 0; k < lines.length; k++) {
      const line = lines[k];
      const isTime = TIME_LINE.test(line);

      if (!started) {
        // 첫 타임스탬프가 나오기 전의 인사말·설명은 버린다
        if (!isTime) continue;
        started = true;
        buf.push(line.trim());
        continue;
      }

      if (!line.trim()) {
        // 빈 줄: 다음이 새 자막이면 이어 가고, 아니면(AI의 마무리 말) 여기서 끝
        let j = k + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        const nextCue = j < lines.length && (TIME_LINE.test(lines[j]) || (NUM_LINE.test(lines[j]) && TIME_LINE.test(lines[j + 1] || '')));
        if (!nextCue) break;
        buf.push('');
        continue;
      }

      if (NUM_LINE.test(line) && TIME_LINE.test(lines[k + 1] || '')) {
        buf.push(line.trim());       // 자막 번호
        continue;
      }
      if (isTime) { buf.push(line.trim()); continue; }

      buf.push(line.replace(/\s+$/, ''));   // 자막 내용
    }

    return buf.join('\n').trim();
  };

  /** AI 답 → 자막 줄(cues). { cues, srt } 반환 */
  AI.cuesFromAI = function (raw) {
    const srt = AI.extractSrtText(raw);
    const cues = srt ? L.cuesFromSRT(srt) : [];
    if (cues.length) return { cues, srt };
    // 정리하다 비었으면 원문 그대로 한 번 더 (이미 깨끗한 SRT일 수 있으니)
    const direct = L.cuesFromSRT(String(raw || ''));
    return { cues: direct, srt: direct.length ? String(raw || '') : '' };
  };

  /** 프롬프트를 클립보드로 (실패하면 false). 글이 없으면 기본 프롬프트 */
  AI.copyPrompt = function (text) { return S.copyText(text == null ? AI.PROMPT : String(text)); };

  /** 클립보드에서 읽기 (브라우저가 막으면 '') */
  AI.readClipboard = async function () {
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) return '';
      const t = await navigator.clipboard.readText();
      return t || '';
    } catch (e) { return ''; }
  };

  /**
   * 모달을 붙인다.
   * opts.onCues(cues, name) → 적용. 넣지 못했으면 false를 돌려주면 모달을 닫지 않는다.
   * opts.targetLabel() → '이 곡에 넣어요' 같은 안내 문구
   */
  AI.bind = function (opts) {
    const o = Object.assign({ onCues: null, targetLabel: null, prompt: null, simple: false }, opts || {});
    const PROMPT = o.prompt == null ? AI.PROMPT : String(o.prompt);
    const simple = !!o.simple;
    const modal = document.getElementById('ai-srt-modal');
    if (!modal) return null;

    const promptEl = document.getElementById('ai-prompt');
    const badge = document.getElementById('ai-copied');
    const copyBtn = document.getElementById('ai-copy');
    const textarea = document.getElementById('ai-text');
    const parseNote = document.getElementById('ai-parse');
    const targetEl = document.getElementById('ai-target');
    const applyBtn = document.getElementById('ai-apply');
    const fileInput = document.getElementById('ai-file');

    if (promptEl) promptEl.textContent = PROMPT;

    // 모달 안에 프롬프트 한 줄을 그대로 보여 주는 자리 (시니어용)
    const promptLine = document.getElementById('ai-prompt-line');
    if (promptLine) promptLine.textContent = PROMPT;

    function setBadge(state) {
      if (!badge) return;
      badge.classList.remove('is-ok', 'is-warn');
      if (state === 'ok') {
        badge.classList.add('is-ok');
        badge.innerHTML = '📋 프롬프트를 복사했어요 — AI 스튜디오에 그대로 붙여넣으세요';
        if (copyBtn) copyBtn.textContent = '📋 프롬프트 다시 복사';
      } else if (state === 'warn') {
        badge.classList.add('is-warn');
        badge.innerHTML = '복사가 막혔어요 — 아래 <b>프롬프트 복사</b> 버튼을 한 번 눌러 주세요';
      } else {
        badge.innerHTML = simple
          ? 'AI 스튜디오에 붙여넣을 프롬프트가 준비됐어요'
          : '아래 프롬프트를 복사해서 AI 스튜디오에 붙여넣으세요';
      }
    }

    function refreshTarget() {
      if (!targetEl || !o.targetLabel) return;
      const t = o.targetLabel();
      targetEl.textContent = t || '';
      targetEl.hidden = !t;
    }

    function open() {
      setBadge('idle');
      refreshTarget();
      if (parseNote) parseNote.textContent = '';
      // 지난번에 불여넣은 내용은 닫았다 열어도 남겨 둔다
      if (textarea && textarea.value.trim()) showParse(textarea.value);
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      document.body.classList.add('ai-modal-open');
      // 열리자마자 프롬프트를 복사해 둔다 (안 되면 버튼 안내로)
      AI.copyPrompt(PROMPT).then((ok) => setBadge(ok ? 'ok' : 'warn'));
    }

    function close() {
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('ai-modal-open');
    }

    function showParse(text) {
      if (!parseNote) return;
      const t = String(text || '').trim();
      if (!t) { parseNote.textContent = ''; parseNote.classList.remove('is-ok', 'is-warn'); return; }
      const res = AI.cuesFromAI(t);
      if (res.cues.length) {
        parseNote.textContent = `✅ 자막 ${res.cues.length}줄을 알아봤어요`;
        parseNote.classList.add('is-ok'); parseNote.classList.remove('is-warn');
      } else {
        parseNote.textContent = '자막을 못 알아봤어요. 00:00:12,300 --> 00:00:16,800 같은 시간 줄이 있어야 해요.';
        parseNote.classList.add('is-warn'); parseNote.classList.remove('is-ok');
      }
    }

    async function applyRaw(raw, name) {
      const text = String(raw || '').trim();
      if (!text) {
        S.toast('AI가 만든 결과를 입력칸에 붙여넣어 주세요.', 'err');
        return false;
      }
      const res = AI.cuesFromAI(text);
      if (!res.cues.length) {
        S.toast('SRT 형식이 아니에요. 시간 줄(00:00:12,300 --> …)이 있는지 확인해 주세요.', 'err');
        return false;
      }
      let ok = true;
      if (o.onCues) ok = o.onCues(res.cues.map((c) => ({ start: c.start, end: c.end, ko: c.ko, en: c.en })), name || 'AI 자막');
      if (ok === false) return false;
      // 적용했으니 입력칸은 비워 둔다 (다음 곡은 새로 불여넣기)
      if (textarea) textarea.value = '';
      if (parseNote) { parseNote.textContent = ''; parseNote.classList.remove('is-ok', 'is-warn'); }
      close();
      S.toast(`${res.cues.length}줄 자막을 넣었어요 ✨`, 'ok');
      return true;
    }

    // 진입 버튼
    const openers = Array.from(document.querySelectorAll('[data-ai-srt-open]'));
    openers.forEach((b) => b.addEventListener('click', open));

    const x = document.getElementById('ai-close');
    if (x) x.addEventListener('click', close);
    const okBtn = document.getElementById('ai-ok');   // 시니어용 「확인」 — 닫기만
    if (okBtn) okBtn.addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal.classList.contains('is-open')) close();
    });

    if (copyBtn) copyBtn.addEventListener('click', async () => {
      const ok = await AI.copyPrompt(PROMPT);
      setBadge(ok ? 'ok' : 'warn');
      S.toast(ok ? '프롬프트를 복사했어요. AI 스튜디오에 붙여넣으세요.' : '복사가 막혔어요. 프롬프트 내용을 길게 눌러 직접 복사해 주세요.', ok ? 'ok' : 'err');
    });

    if (textarea) {
      let t = null;
      textarea.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(() => showParse(textarea.value), 350);
      });
    }

    if (applyBtn) applyBtn.addEventListener('click', async () => {
      let raw = textarea ? textarea.value : '';
      if (!raw.trim()) {
        raw = await AI.readClipboard();
        if (raw.trim() && textarea) textarea.value = raw.trim();
      }
      if (!raw.trim()) {
        S.toast('입력칸을 길게 눌러 AI가 만든 결과를 붙여넣어 주세요.', 'err');
        if (textarea) textarea.focus();
        return;
      }
      await applyRaw(raw);
    });

    if (fileInput) fileInput.addEventListener('change', async () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!f) return;
      try {
        const text = await f.text();
        await applyRaw(text, f.name);
      } catch (e) {
        console.error(e);
        S.toast('파일을 읽지 못했어요. .srt 파일인지 확인해 주세요.', 'err');
      }
    });

    return { open, close };
  };
})(window);
