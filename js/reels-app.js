/* ============================================================
   reels-app.js — 🎬 릴스 플리 공방
   인스타그램 릴스처럼 화면 가득 미리보기 + 오른쪽 세로 메뉴,
   메뉴를 누르면 아래에서 바텀 시트가 올라오고 미리보기가 줄어든다.
   (기존 pl-app.js 는 그대로 두고 이 파일만 릴스용으로 고쳤다.
    캔버스 그리기는 pl-render.js 를 그대로 쓴다 — \n 줄바꿈도 거기서 그려진다.)
   ============================================================ */
(function () {
  'use strict';

  const S = window.SPS;
  const L = S.Lyrics;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const st = S.state;

  /* 저장 프레임레이트 — 2026-12-11 사용자 승인으로 30 → 24fps.
     (프레임공방과 같은 값. 화질 체감 차이 없이 프레임 수가 20% 줄어 저장이 그만큼 빨라진다.
      미리보기 재생은 startLoop 안의 자기 fps(30)를 그대로 쓴다 — 화면 움직임은 예전과 같다) */
  const FPS = 24;
  const PHOTO_MAX = 24;
  /* 4:5 — 인스타그램 세로 급 피드 비율. 그리는 판은 1080×1350, 저장(MP4)은 9:16과 같은 짧은 변 720 → 720×900 */
  const ASPECTS = { '16:9': { w: 1920, h: 1080 }, '9:16': { w: 1080, h: 1920 }, '4:5': { w: 1080, h: 1350, outW: 720 }, '1:1': { w: 1080, h: 1080 } };

  const DEFAULT_TRACKS = [
    { key: 'star', name: '별 헤는 밤', src: 'music/1star_plimaker.mp3', alts: ['1star_plimaker.mp3'], emoji: '🌙' },
    { key: 'story', name: '오래된 별 이야기', src: 'music/2story_plimaker.mp3', alts: ['music/2stroy_plimaker.mp3', '2story_plimaker.mp3'], emoji: '✨' },
    { key: 'flower', name: '은행잎이 내리던 날', src: 'music/3flower_plimaker.mp3?v=20261208h', alts: ['music/3flower_plimaker.mp3', '3flower_plimaker.mp3'], emoji: '🍂',
      icon: '<svg class="ginkgo" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17.8 C9.2 16.2 4.6 14.4 1.7 12.6 C5.2 8.4 8.2 6.6 10.6 6.6 C11.2 7.0 11.7 7.5 12 7.9 C12.3 7.5 12.8 7.0 13.4 6.6 C15.8 6.6 18.8 8.4 22.3 12.6 C19.4 14.4 14.8 16.2 12 17.8 Z" fill="url(#ginkgo-grad)"/><path d="M12 17.8V21.6" stroke="#CA8A04" stroke-width="1.7" stroke-linecap="round"/></svg>' }
  ];

  const PROMPT_DEFAULT = '첨부된 음원파일을 분석해서 SRT 코드로 파일을 만들어줘';
  /* AI 가사만들기 — 프롬프트 두 가지 (각각 복사 단추가 있다). reels.html 의 각 textarea 와 글자까지 같아야 한다 */
  const PROMPTS = [
    {
      id: 'aiPrompt1',
      name: '원문 그대로',
      text: '첨부된 음원파일을 분석해서 SRT 코드로 파일을 만들어줘\n가사와 가사 사이에 반주만 짧게 흐르는 숨(1~2초)이 있으면 앞 가사 자막이 사라지지 않고 그 숨 구간 끝까지 화면에 계속 보이게 해줘. 자막의 끝 시간은 다음 가사가 시작하기 직전까지 늘려서, 앞 가사가 다음 가사로 자연스럽게 이어지게 해줘. 반주만 3초 넘게 이어지는 긴 간주에서만 앞 가사를 내보내고, 노래가 다시 시작할 때 다음 가사를 띄워줘. 자막 한 줄이 화면에 머무는 시간은 1초보다 짧아지지 않게 해줘.'
    },
    {
      id: 'aiPrompt2',
      name: '한글·영어 같이',
      text: '첨부된 음원파일을 분석해서 SRT 코드로 파일을 만들어줘\n음원의 자막이 한글이면 영어로 번역해서 한글 아래에 표시하고\n음원의 자막이 외국어이면 한글로 번역해서 외국어 아래에 표시한다.\n가사와 가사 사이에 반주만 짧게 흐르는 숨(1~2초)이 있으면 앞 가사 자막이 사라지지 않고 그 숨 구간 끝까지 화면에 계속 보이게 해줘. 자막의 끝 시간은 다음 가사가 시작하기 직전까지 늘려서, 앞 가사가 다음 가사로 자연스럽게 이어지게 해줘. 반주만 3초 넘게 이어지는 긴 간주에서만 앞 가사를 내보내고, 노래가 다시 시작할 때 다음 가사를 띄워줘. 자막 한 줄이 화면에 머무는 시간은 1초보다 짧아지지 않게 해줘.'
    }
  ];
  /* v3 — 프롬프트 기본 문구가 바뀌었다(짧은 숨 구간 자막 유지).
     예전에 손으로 고쳐 저장해 둔 v2 값이 새 기본 문구를 가리지 않게 키를 올리고, v2 는 지운다. */
  const PROMPT_KEY = 'plshop.prompt.v3';
  const PROMPT_KEY_OLD = 'plshop.prompt.v2';
  /* 릴스 화면은 자기 설정을 따로 기억한다 (뮤직공방 설정을 덮어쓰지 않게) */
  /* v2 — 예전에 폰에 남아 있던 v1 설정(지난번 곡 제목·16:9·이퀄 등)은 읽지도 쓰지도 않고 지운다 */
  /* v3 — 2026-12-10 기본값이 바뀌었다: 자막 스타일 없음, 가사 색 '기본'(1줄 흰색 / 2줄 노랑+흰색).
     v2 에 남아 있던 '위로 슬라이드·흰색'이 새 기본값을 가리지 않게 키를 올리고 v2 는 지운다. */
  const PREFS_KEY = 'plreels.prefs.v3';
  const PREFS_KEY_OLD = 'plreels.prefs.v2';
  /* 설정도 임시 저장과 같은 10분만 산다 — 그 뒤에 열면 언제나 처음 화면에서 시작한다 */
  const PREFS_TTL_MS = 10 * 60 * 1000;

  /* 화면 배치 — 미리보기 플레이 단추 위 단추를 누를 때마다 이 순서로 돈다 (채우기 ↔ 끼우기) */
  const FITS = ['cover', 'contain'];
  const FIT_LABEL = { cover: '채우기', contain: '끼우기' };
  /* 뒷 배경 — 끼우기에서 미리보기를 왼쪽으로 밀면 이 순서로 바뀐다 */
  const BGS = ['white', 'black', 'blur'];
  const BG_LABEL = { white: '흰색', black: '검정', blur: '블러' };

  /* 이퀄라이저 — 블록은 pl-render 것을 그대로 쓰고, 나머지는 릴스에서 직접 그린다.
     예전 이름(progress·wave·baseline)은 새 그림으로 옮겨 쓴다. */
  /* PC 판(index.html)의 이퀄라이저 이름 그대로 — center·wave·ring·line·off.
     예전 릴스에서 쓰던 이름은 가까운 모양으로 옮겨 읽는다. */
  const EQ_OLD = { progress: 'capsule', wave: 'center', baseline: 'bars' };
  const EQ_STYLES = { capsule: 1, player: 1, progressbar: 1, bars: 1, center: 1, block: 1, pc_center: 1, line: 1, heartbeat: 1, dotpulse: 1, fadebars: 1, smoothwave: 1, dotmatrix: 1, hills: 1, off: 1 };
  function normEq(style) {
    if (style == null || style === '') return null;   // 아무것도 고르지 않은 처음 상태
    const s = EQ_OLD[style] || style;
    return EQ_STYLES[s] ? s : null;
  }

  let current = 'home';
  let stageView = 'home';
  let big = false;
  let playing = false;
  let muted = false;
  let rafId = 0;
  let lastFrameAt = 0;
  let visualTime = 0;
  let gallerySelId = null;   // 사진 메뉴에서 골라 손으로 만지는 사진
  let galleryPinT = null;    // 사진 메뉴가 열려 있는 동안 미리보기를 그 사진에 붙잡아 두는 시간
  /* 영상 컷편집 — 고른 영상의 양끝을 자르는 동안과 미리보기 재생 상태 (2026-12-28) */
  const cutPlay = { active: false, id: null, raf: 0, video: null };
  const cutDrag = { active: false, which: null };
  const DRAFT_VIDEO_MAX = 25 * 1024 * 1024;     // 임시저장에 넣는 영상 한 개 최대 크기
  const DRAFT_VIDEO_TOTAL = 60 * 1024 * 1024;   // 임시저장에 넣는 영상 전체 최대 크기
  let exporting = null;
  let lastOut = null;
  let savedBlobUrl = null;
  let modalStack = [];
  let photoSeq = 0;
  let holdTimer = 0;
  let dragPhoto = null;
  let thumbTap = null;   // 사진 카드를 짧게 톡 했는지 (톡하면 그 사진을 미리보기에 띄운다)
  let selId = null;
  let panZoom = false;
  let titleAuto = true;   // 예전에 '곡 이름에서 자동으로 채운 제목'인지 표시하던 값 — 이제 곡을 골라도 제목은 건드리지 않는다
  let eqChosen = false;   // 이퀄라이저 모양을 사용자가 직접 골랐는지 (처음엔 아무것도 고르지 않은 상태)
  let lyColorTab = 1;     // 가사 색 탭 — 1: 첫째 줄, 2: 둘째 줄
  let styleTab = 'font';  // 글꼴·색상 시트의 갈래 — 'font' 글꼴 / 'lyric' 가사 (이번 화면 안에서만 기억)
  let dragFreezeT = null; // 글자를 끄는 동안 배경이 흔들리지 않게 시간을 멈춘다
  let playIdx = 0;        // 지금 재생 중인 곡 번호 (플레이리스트)
  let trackStartAt = 0;   // 곡을 튼 시각 — 곡 끝과 시간추적이 겹처 두 번 넘어가는 것을 막는다
  let selDrag = null;     // 모서리 점으로 글자 크기를 바꾸는 중
  let selAtDown = null;   // 누른 순간 이미 선택돼 있던 글자 (한 번 더 톡 → 글자 고치기)
  let editingExtraId = null;
  /* 글자를 끌어 옮기는 동안 화면 한가운데에 맞춰졌는지 (가운데 안내선을 그린다) */
  const guideOn = { x: false, y: false };
  let avail = {};       // 기본 음악 파일이 실제로 있는지
  let trackSrc = {};    // 실제로 찾은 파일 주소
  const builtinCache = new Map();   // 한 번 불러온 기본 곡은 다시 쓰기
  const warmCache = new Map();      // 음악 파일 미리 받기 (누르면 바로 들리게)
  let customTrack = null;           // 내가 가져온 음악 (기본 곡을 골라도 남아 있게)
  let busyMusic = false;

  /* ============================================================
     기본값 · 시작
     ============================================================ */
  function applyDefaults() {
    eqChosen = false;
    gallerySelId = null;
    galleryPinT = null;
    st.aspect = '9:16';
    st.tracks = [];
    st.activeId = null;
    st.crossfade = 0;
    /* 음악 구간 — start/end 초(플레이리스트 전체 시간). end 0 은 '끝까지'(전곡) */
    st.seg = { start: 0, end: 0 };
    st.imageFallback = null;
    /* 사진이 없을 때의 바탕은 미리보기·저장 모두 pl-render 의 같은 남색 그라데이션을 쓴다
       (2026-12-17 — 예전 화면 전용 회색 emptyColor 는 없앴다) */
    st.bg = { photos: [], photoDur: 4, fade: 0.7, view: {}, fit: 'cover', bgKind: 'black', opacity: 1, imageId: null, kenBurns: false, panMode: 'off' };
    st.fx = { kinds: [], kind: 'none', amount: 0.6, speed: 1, size: 1 };
    st.eq = { style: null, amp: 1, color: 'white' };   // 처음에는 아무 모양도 고르지 않는다 (칩 강조·그림 없음)
    st.font = 'dandi';
    st.anim = 'none';         // 자막 스타일 기본값 — 없음 (사용자가 고르게 한다)
    st.saveQ = '1080';        // 저장 화질 — 유튜브에 올리는 1080p가 기본
    st.lyricPt = 15;          // (예전 이름) 가사 크기 — lyricPtKo 와 같이 맞춰 둔다
    st.lyricPtKo = 15;        // 한국어 가사 크기 15pt
    st.lyricPtEn = 15;        // 영어 가사 크기 15pt (기본은 둘 다 같은 크기)
    st.cues = [];
    st.cueName = '';
    st.els = {
      title: { text: '나의 플레이리스트', x: 0.5, y: 0.30, scale: 1, color: '#FFFFFF' },
      sub: { text: '', x: 0.5, y: 0.42, scale: 1, color: '#FFFFFF' },
      eq: { x: 0.5, y: 0.60, scale: 1 },
      /* 가사 색 — 'auto' 는 기본: 1줄이면 흰색, 2줄이면 첫째 줄 노랑 + 둘째 줄 흰색 */
      lyrics: { x: 0.5, y: 0.80, scale: 1, color: 'auto', color2: null, karaokeColor: '#FFC93C' }
    };
    st.extras = [];
    st.time = 0;
    st.template = null;   // 마지막으로 넣은 템플릿 키 (메뉴 테두리 표시용)
  }

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    try {
      /* 예전 프롬프트(v2)는 새 기본 문구를 가리므로 지운다 — 남겨 두면 옛 문구가 다시 뜬다 */
      try { localStorage.removeItem(PROMPT_KEY_OLD); } catch (e) { /* ignore */ }
      applyDefaults();
      S.engine = new S.AudioEngine();
      S.engine.onEnded = onTrackEnded;
      /* 엔진이 소리를 켜기 전에 부르는 훅 — 이 화면의 다른 소리(완성 영상 등)를 모두 멈춘다.
         앱 안에서 소리는 언제나 하나만 나게 하는 마지막 안전장치. */
      S.pauseOtherMedia = function (except) {
        const cv = document.getElementById('completeVideo');
        if (cv && cv !== except) { try { if (!cv.paused) cv.pause(); } catch (e) { /* ignore */ } }
        document.querySelectorAll('audio,video').forEach((m) => {
          if (!m || m === except) return;
          try { if (!m.paused) { m.pause(); } } catch (e) { /* ignore */ }
        });
      };
      /* 실제로 소리가 안 나는데 화면만 재생 중으로 남지 않게 */
      S.engine.onBlocked = function () {
        if (!playing) return;
        pauseAudio();
        toast('소리를 켤 수 없어요 — 다시 한 번 눌러 주세요', 'err');
      };
      S.Renderer.init($('#sceneCanvas'));
      /* 글자·가사를 한 장으로 구워 붙이는 캐시는 릴스 화면에서만 켠다
         (pl-render 를 같이 쓰는 senior.html·index.html 은 예전 그대로 그린다) */
      S.Renderer.textCacheOn = true;
      installEqPainter();

      bindHome();
      updateSheetBaseHeight();
      bindSheet();
      bindGallery();
      bindMusic();
      bindLyrics();
      bindEffect();
      bindEq();
      bindTemplate();
      bindPreview();
      bindGestures();
      bindStageZoom();
      bindSelBox();
      bindSave();
      bindHistory();
      bindUndoWatch();
      restorePrefs();

      syncAspect();
      syncFit();
      syncPanZoom();
      syncHome();
      syncGallery();
      syncMusic();
      syncLyrics();
      syncEffect();
      syncFonts();
      syncEq();
      syncAnim();
      syncTemplates();
      syncTextFields();
      syncPlayBtn();
      syncSoundBtn();
      updateTimer();
      setSel(null);
      updateSelHandles();
      R().resize();
      placeStage('home');
      measureStageInsets();
      fitStage();
      draw();
      updateSaveUI();
      startLoop();
      setInterval(clockTick, 250);
      checkTrackFiles();
      warmFirstTrackSoon();
      undoReset();   /* 첫 화면을 '되돌리기 0단계'로 잡아 둔다 */

      /* 10분 안에 나갔다 들어오면 사진·음악·가사까지 그대로 되살린다 */
      restoreDraftOnStart().then((back) => {
        if (back) toast('하던 작업을 그대로 불러왔어요');
      }).catch(() => {}).finally(() => undoReset());
      /* 홈으로 나가거나 탭을 내릴 때도 남긴다 (모바일 뒤로 가기 대비) */
      const flushDraft = () => {
        try { savePrefs(); } catch (e) { /* ignore */ }
        saveDraftNow();
      };
      window.addEventListener('pagehide', () => { flushDraft(); onPageHidden(); });
      window.addEventListener('pageshow', () => onPageVisible());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') { flushDraft(); onPageHidden(); }
        else onPageVisible();
      });
      /* 안드로이드가 탭을 얼리기 직전에도 소리를 남기지 않는다 */
      document.addEventListener('freeze', onPageHidden);

      window.addEventListener('resize', () => { measureStageInsets(); fitStage(); draw(); });
      /* 크게보기에서 검은 여백을 눌러 닫힐 때, 그 손가락이 아래 단추로 이어지지 않게 */
      document.addEventListener('click', (e) => {
        if (performance.now() < swallowClickUntil) { e.preventDefault(); e.stopPropagation(); }
      }, true);
      window.addEventListener('orientationchange', () => setTimeout(() => { measureStageInsets(); fitStage(); draw(); }, 260));
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => { fitStage(); draw(); });
        ['#stageArea'].forEach((sel) => {
          const n = $(sel); if (n) ro.observe(n);
        });
        /* 곡 정보 높이가 달라지면(제목이 두 줄이 되는 등) 재생 줄 자리도 따라 옮긴다 */
        const capEl = $('.reels-caption');
        if (capEl) new ResizeObserver(() => measureStageInsets()).observe(capEl);
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => { measureStageInsets(); fitStage(); draw(); }).catch(() => {});
        if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { measureStageInsets(); fitStage(); draw(); });
      }
      /* 글꼴을 미리 받아 둔다 (전환할 때 글자가 튀지 않게) — 지금 쓰는 글꼴 전부 */
      Object.keys(R().FONT).forEach((k) => {
        const ft = R().FONT[k];
        try {
          const pr = document.fonts.load(`${ft.weight} 40px ${ft.family}`);
          if (pr && pr.catch) pr.catch(() => {});
        } catch (e) { /* ignore */ }
      });
    } catch (e) {
      console.error('[plshop] init', e);
    }
  }

  function R() { return S.Renderer; }
  /* 화면 시간 — 글자를 끄는 동안에는 멈춰서 배경·사진이 흔들리지 않게 한다.
     재생 중이면 노래 시간, 멈춰 있으면 이퀄라이저가 살아 있게 흐르는 시간을 쓴다.
     (그리는 곳이 여러 곳이라 시간을 한 군데로 모아야 화면이 떨리지 않는다) */
  function nowT() {
    /* 사진 메뉴에서는 고른 사진 하나에 화면을 붙잡아 둔다 */
    if (current === 'gallery' && galleryPinT != null) return galleryPinT;
    if (dragFreezeT != null) return dragFreezeT;
    /* 가사 메뉴에서는 첫 줄을 미리보기에 띄워 둔다 — 멈춰 있어도 글자 색이 바로 보이게.
       (막 나오기 시작한 0.05초는 페이드인 중이라 흐릿해서, 살짝 지난 자리에 세운다)
       단, **첫 가사가 시작되기 전(시간을 그대로 둔 처음 자리)** 에서만이다.
       시간바를 뒤로 당겼거나 뒤쪽에서 멈춘 자리(st.time이 첫 가사 시작 이후)는
       그 시간에 걸린 가사를 그대로 보여 준다 — 예전에는 늘 첫 줄로 돌아가서
       1:30에 멈춰도 첫 가사가 떠 버렸다. */
    if ((current === 'lyrics' || (current === 'style' && styleTab === 'lyric')) && !playing && st.cues && st.cues.length) {
      const t0 = Math.max(0, Number(st.time) || 0);
      const c0 = st.cues[0];
      const s0 = Math.max(0, Number(c0.start) || 0);
      if (t0 < s0) {
        const e0 = Number(c0.end) > s0 ? Number(c0.end) : s0 + 1;
        return s0 + Math.min(0.45, Math.max(0.08, (e0 - s0) * 0.5));
      }
      /* 가사가 막 시작되는 자리(0:00 등)에는 페이드인이 0이라 아무것도 안 보인다 —
         조금 지난 자리로 세워 글자가 또렷하게 보이게 한다.
         노래방은 채워지는 색까지 보이도록 그 가사의 중간 자리에 선다. */
      const i = cueIndexAtT(t0);
      if (i >= 0) {
        const c = st.cues[i];
        const s = Math.max(0, Number(c.start) || 0);
        const e = Number(c.end) > s ? Number(c.end) : s + 1;
        const a = lyricAnim() === 'karaoke'
          ? s + (e - s) * 0.5
          : s + Math.min(0.45, Math.max(0.08, (e - s) * 0.5));
        if (t0 < a) return a;
      }
      return t0;
    }
    return playing ? (st.time || 0) : (visualTime || 0);
  }
  function draw() {
    const t = nowT();
    syncPreviewVideo(t);
    R().draw(t);
    updateSelHandles();
  }

  /** 미리보기 시각 t 에 맞는 영상 프레임을 <video> 에 맞춰 둥다.
      · 멈춰 있을 때는 그 프레임으로 정확히 옮기고(seeked 가 오면 다시 그림)
      · 재생 중에는 무음으로 그 영상을 같이 틀어 자연스럽게 움직이게 한다 (소리 없음)
      · 활자가 영상이 아닌 원소는 모두 멈춘다 */
  function syncPreviewVideo(t) {
    if (!S.images || !S.images.forEach || !R().mediaAt) return;
    const at = R().mediaAt(t);
    const active = (at && at.rec && at.rec.kind === 'video') ? at.rec : null;
    S.images.forEach((rec) => {
      if (!rec || rec.kind !== 'video' || !rec.video) return;
      const v = rec.video;
      if (rec !== active) {
        if (!v.paused) { try { v.pause(); } catch (e) { /* ignore */ } }
        rec._vidWant = null;
        return;
      }
      if (cutPlay.active && cutPlay.id === rec.id) return;   // 컷 미리보기가 직접 재생한다
      const tr = recTrim(rec);
      const local = Math.max(0, Math.min(at.local, Math.max(0, at.dur - 0.001)));
      let want = tr.start + local;
      const vmax = Math.max(0, (Number(rec.duration) || tr.end) - 0.002);
      want = Math.max(0, Math.min(want, vmax));
      if (playing) {
        if (v.paused) {
          if (Math.abs((v.currentTime || 0) - want) > 0.06) { try { v.currentTime = want; } catch (e) { /* ignore */ } }
          rec._vidWant = null;
          try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
        } else if (Math.abs((v.currentTime || 0) - want) > 0.22) {
          try { v.currentTime = want; } catch (e) { /* ignore */ }
        }
        return;
      }
      if (!v.paused) { try { v.pause(); } catch (e) { /* ignore */ } }
      if (v.readyState < 2 || Math.abs((v.currentTime || 0) - want) > 0.035) {
        if (rec._vidWant !== want) {
          rec._vidWant = want;
          try { v.currentTime = want; } catch (e) { /* ignore */ }
        }
      } else {
        rec._vidWant = null;
      }
    });
  }

  function toast(msg, kind) { S.toast(msg, kind); }
  function clock(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }

  /* ============================================================
     화면 전환
     ============================================================ */
  const VIEW_NAMES = { home: '홈', template: '템플릿', gallery: '사진', music: '음악', lyrics: '가사', effect: '효과', eq: '이퀄라이저', style: '글꼴 · 색상', preview: '꾸미기 · 저장' };
  /* 오른쪽 메뉴 단추 — 열린 화면의 단추에만 굵은 테두리를 두른다 */
  const MENU_BTN = { template: 'card-template', gallery: 'card-photo', music: 'card-music', lyrics: 'card-lyrics', effect: 'card-effect', eq: 'card-eq', style: 'card-style', preview: 'btnOpenPreview' };
  function markOpenMenu(name) {
    Object.keys(MENU_BTN).forEach((k) => {
      const b = $('#' + MENU_BTN[k]);
      if (b) b.classList.toggle('is-open', k === name);
    });
  }
  /* 무대(미리보기)는 첫 화면 한 곳에만 있다 — 시트는 그 아래로 올라온다 */
  const STAGE_HOSTS = { home: 'stageHome', preview: 'stageHome' };
  /* 메뉴(시트)에 들어가면 재생 중이던 음악을 바로 멈춘다 —
     어떤 메뉴든 음악·사진·이퀄·자막·효과가 **함께** 정지 상태가 되고,
     다시 보려면 사용자가 ▶ 를 누른다. (음악만 멈추고 화면이 계속 흐르던 불일치를 없앤다) */
  const MENU_VIEWS = { template: 1, gallery: 1, music: 1, lyrics: 1, effect: 1, eq: 1, style: 1, preview: 1 };

  /** 편집화면은 늘 같은 자리에 있다 (옮겨 담지 않는다) */
  function placeStage(name) {
    stageView = STAGE_HOSTS[name] ? name : stageView;
    requestAnimationFrame(() => { fitStage(); draw(); });
  }

  /* 캔버스는 어느 화면에서나 보인다 (시트가 열려 있어도 위에서 계속 움직인다) */
  function isStageView(name) {
    const n = name || current;
    return n !== 'saving' && n !== 'complete';
  }

  /* ---------- 바텀 시트 ---------- */
  let sheetName = '';
  let sheetOffset = 0;      // 지금 시트가 아래로 내려가 있는 거리(px) — 0이면 펼침
  let sheetExpanded = 0;    // 손잡이를 당겨 올려 더 키운 높이(px) — 0이면 CSS 기본 높이
  const SHEET_CLOSE_RATIO = 0.45; // 시트 높이의 이만큼 넘게 내리면 손을 뗄 때 닫힌다
  const SHEET_FLING = 0.55;       // 이보다 빠르게(px/ms) 아래로 튕기면 조금만 내려도 닫힌다
  const SHEET_TITLES = { template: '템플릿', gallery: '사진', music: '음악', lyrics: '가사', effect: '효과', eq: '이퀄라이저', style: '글꼴 · 색상', preview: '꾸미기 · 저장' };

  function sheetH() {
    const sheet = $('#reelsSheet');
    return sheet ? (sheet.getBoundingClientRect().height || 0) : 0;
  }

  /** 시트 기본 높이 = 첫 화면 아래 프로필 테일(.reels-caption) 높이 + 머리(손잡이·뒤로·확인)
      + 첫 메뉴 줄이 보일 만큼. 2026-12-09 사용자 요청:
      "기본높이를 프로필 테일 높이로 하고 길면 올릴수있게하고 끝까지 내리면 닫히게 해"
      — 테일 높이(390 폭에서 약 150px)만큼만 잡으면 손잡이·뒤로·확인만 차서 내용이
        안 보인다. 그래서 테일 높이만큼의 **내용 자리**가 남도록 테일 + 150px 로 잡는다
        (390×844 에서 300px → 화면의 약 1/3, 미리보기는 위 2/3 그대로). */
  function updateSheetBaseHeight() {
    const cap = document.querySelector('.reels-caption');
    const capH = cap ? (cap.getBoundingClientRect().height || 0) : 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const base = Math.round(Math.min(Math.max(capH + 150, 300), Math.max(300, vh - 240)));
    document.documentElement.style.setProperty('--sheet-base-h', base + 'px');
    return base;
  }

  /** 시트를 내린 만큼 미리보기 자리·재생 단추 자리도 같이 따라 움직인다.
      손가락을 뗀 자리에서 그대로 멈추고(자유 정지), 끝까지 내리면 closeSheet()로 사라진다. */
  function applySheetOffset(px) {
    const h = sheetH();
    const off = S.clamp(Math.round(Number(px) || 0), 0, h);
    sheetOffset = off;
    const sheet = $('#reelsSheet');
    if (sheet) sheet.style.transform = off > 0 ? 'translateY(' + off + 'px)' : '';
    const vis = Math.max(0, h - off);
    document.documentElement.style.setProperty('--sheet-vis', vis + 'px');
    document.body.classList.toggle('sheet-lowered', off > 8);
    /* 오른쪽 메뉴는 시트가 열려 있는 동안 CSS 로 통째로 숨긴다.
       시트를 닫으면 원래 자리(가운데)로 그대로 돌아오도록 여기서는 건드리지 않는다. */
    const grip = $('#sheetGrip');
    if (grip) grip.setAttribute('aria-expanded', off > 8 ? 'false' : 'true');
    updateSelHandles();
  }

  function openSheet(name) {
    sheetName = name;
    const sheet = $('#reelsSheet');
    if (!sheet) return;
    sheet.setAttribute('aria-hidden', 'false');
    const wasOpen = document.body.classList.contains('sheet-open');
    if (!wasOpen) document.body.classList.add('sheet-open');
    /* 열 때마다 프로필 테일 높이를 다시 재서 기본 높이를 맞춘다 (화면이 돌아가도) */
    updateSheetBaseHeight();
    /* 다른 메뉴로 들어오면 다시 펼친 자리(기본 높이)로 */
    setSheetHeight(0);
    /* 템플릿은 미리보기 카드 5개가 한 화면에 다 보이도록 조금 더 크게 연다
       (손잡이로 더 키우거나 내릴 수 있는 것은 다른 메뉴와 같다) */
    if (name === 'template') {
      const base = updateSheetBaseHeight();
      setSheetHeight(Math.min(Math.round(base + 130), sheetMaxHeight()), base);
    }
    /* 이퀄은 작은 그림 카드 15칸(4열×4줄)이라 기본 높이에서 잘린다 — 한 화면에 다 보이게 더 크게 */
    if (name === 'eq') {
      const base = updateSheetBaseHeight();
      setSheetHeight(Math.min(Math.round(base + 250), sheetMaxHeight()), base);
    }
    /* 음악 — 곡이 담겨 있으면 구간 고르기 카드가 한눈에 들어오게 시트를 넓게 연다 */
    if (name === 'music' && st.tracks.length) segGrowMusicSheet();
    /* 꾸미기·저장 — '저장 구간' 줄까지 잘리지 않고 한 번에 보이도록 조금 더 크게 (24px 넘침 + 여유) */
    if (name === 'preview') {
      const baseP = updateSheetBaseHeight();
      setSheetHeight(Math.min(Math.round(baseP + 46), sheetMaxHeight()), baseP);
    }
    applySheetOffset(0);
    measureStageInsets();   /* 시트가 열리면 위 막대 높이가 달라져 미리보기 자리를 다시 잰다 */
    if (!wasOpen) animateFit();
    else { fitStage(); draw(); }
  }

  function closeSheet() {
    sheetName = '';
    const sheet = $('#reelsSheet');
    if (sheet) {
      sheet.setAttribute('aria-hidden', 'true');
      sheet.classList.remove('is-dragging');
      /* 내려가 있던 자리에서도 그대로 아래로 사라진다 (한 번만 미끄러지는 애니메이션) */
      sheet.style.transform = '';
    }
    sheetOffset = 0;
    setSheetHeight(0);
    document.body.classList.remove('sheet-lowered');
    const menu = $('#reelsMenu');
    if (menu) menu.style.top = '';
    document.documentElement.style.setProperty('--sheet-vis', sheetH() + 'px');
    if (document.body.classList.contains('sheet-open')) {
      document.body.classList.remove('sheet-open');
      measureStageInsets();
      animateFit();
    }
    /* 시트를 손으로 끝까지 내려 닫았을 때도 사진 만지기를 멈춘다 */
    if (current === 'gallery') endGalleryEdit();
  }

  /* 시트가 오르내리는 동안 미리보기 크기를 부드럽게 따라가게 한다 */
  let fitRaf = 0;
  function animateFit() {
    const t0 = performance.now();
    if (fitRaf) cancelAnimationFrame(fitRaf);
    const step = () => {
      fitStage();
      draw();
      if (performance.now() - t0 < 360) fitRaf = requestAnimationFrame(step);
      else fitRaf = 0;
    };
    fitRaf = requestAnimationFrame(step);
  }

  /** 지금 열린 메뉴에 스크롤할 내용이 있는지 — 있을 때만 손잡이를 위로 당겨 시트를 키울 수 있다 */
  function panelCanPullUp() {
    const body = $('.panel.is-open .view-body');
    if (!body) return false;
    return body.scrollHeight > body.clientHeight + 6;
  }
  /** 시트를 당겨 올릴 수 있는 가장 높은 자리 (위 막대·미리보기 한 줄은 남긴다) */
  function sheetMaxHeight() {
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    return Math.max(220, vh - 118);
  }
  /** 시트 높이를 직접 잡는다 (0이면 CSS 기본 높이로) */
  function setSheetHeight(px, baseH) {
    const sheet = $('#reelsSheet');
    if (!sheet) return;
    if (px > 0) sheet.style.height = Math.round(px) + 'px';
    else { sheet.style.height = ''; sheetExpanded = 0; return; }
    sheetExpanded = Math.max(0, Math.round(px) - Math.round(baseH || 0));
  }

  /** 손잡이(ㅡ)를 톡 누르면 메뉴가 **바로 닫힌다**.
      손잡이를 아래로 내리면 손가락을 뗀 그 자리에서 멈추고, 절반쯤 내리거나
      빠르게 튕기면 닫힌다 (화면 끝까지 끌지 않아도 되게).
      스크롤이 있는 메뉴는 손잡이를 **위로 당겨** 시트를 더 크게 올릴 수 있다. */
  function bindSheet() {
    const sheet = $('#reelsSheet');
    const grip = $('#sheetGrip');
    if (!sheet || !grip) return;
    let drag = null;
    let moveRaf = 0;
    /* 미리보기 다시 그리기는 한 프레임에 한 번만 — 손가락은 끊김 없이 따라간다 */
    const queueFit = () => {
      if (moveRaf) return;
      moveRaf = requestAnimationFrame(() => { moveRaf = 0; fitStage(); draw(); });
    };
    /* ㅡ 를 톡 누르거나 끝까지 내려 닫으면 **메뉴를 나와 첫 화면으로** 돌아간다
       (◀ 뒤로 와 같은 자리 — 메뉴 화면에 머물러 있으면 빈 곳 톡으로 재생이 안 된다) */
    const closeMenu = () => {
      if (MENU_VIEWS[current] || sheetName) { syncHome(); showView('home'); }
      else closeSheet();
    };

    grip.addEventListener('pointerdown', (ev) => {
      if (!sheetName) return;
      ev.preventDefault();
      try { grip.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      const nowH = sheetH();
      drag = {
        y0: ev.clientY,
        prevY: ev.clientY,
        baseH: Math.max(120, nowH - sheetExpanded),   // 늘리기 전(CSS 기본) 높이
        extra: sheetExpanded,                          // 이미 늘려 둔 높이
        moved: 0,
        vel: 0,                                        // 아래로 가는 속도 (px/ms)
        lastY: ev.clientY,
        lastT: ev.timeStamp || performance.now(),
        canUp: panelCanPullUp()
      };
      sheet.classList.add('is-dragging');
    });
    grip.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      const dy = ev.clientY - drag.y0;
      drag.moved = Math.max(drag.moved, Math.abs(dy));
      const step = ev.clientY - drag.prevY;      // 이번에 움직인 만큼(위로는 -)
      drag.prevY = ev.clientY;
      const now = ev.timeStamp || performance.now();
      const dt = now - drag.lastT;
      if (dt > 0) {
        const v = (ev.clientY - drag.lastY) / dt;
        drag.vel = drag.vel * 0.55 + v * 0.45;   // 손떨림은 조금 눅여 준다
        drag.lastY = ev.clientY;
        drag.lastT = now;
      }
      if (step < 0) {
        /* 위로 — 먼저 내려가 있던 시트를 제자리로 올리고, 그 다음 높이를 키운다 */
        let up = -step;
        if (sheetOffset > 0) {
          const back = Math.min(sheetOffset, up);
          applySheetOffset(sheetOffset - back);
          up -= back;
        }
        if (up > 0 && drag.canUp) {
          const room = Math.max(0, sheetMaxHeight() - drag.baseH);
          const extra = Math.min(drag.extra + up, room);
          if (extra > 0) {
            drag.extra = extra;
            setSheetHeight(drag.baseH + extra, drag.baseH);
          }
        }
        queueFit();
        return;
      }
      /* 아래로 — 늘려 둔 만큼을 먼저 줄이고, 그 다음 시트를 내린다 */
      let rest = step;
      if (drag.extra > 0) {
        const cut = Math.min(drag.extra, rest);
        drag.extra -= cut;
        rest -= cut;
        /* 다 줄였으면 직접 잡아 둔 높이를 풀어 CSS 기본 높이로 되돌린다 */
        if (drag.extra > 0) setSheetHeight(drag.baseH + drag.extra, drag.baseH);
        else setSheetHeight(0);
      }
      if (rest > 0) applySheetOffset(sheetOffset + rest);
      queueFit();
    });
    const end = (ev) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = 0; }
      sheet.classList.remove('is-dragging');
      if (!sheetName) return;
      const h = sheetH();
      if (d.moved < 6) {
        /* 손잡이(ㅡ)를 톡 — 메뉴를 바로 닫고 첫 화면으로 */
        closeMenu();
        return;
      }
      /* 손을 떼기 직전에 멈춰 있었으면 튕긴 것으로 보지 않는다 */
      const now = (ev && ev.timeStamp) || performance.now();
      const vel = now - d.lastT > 120 ? 0 : d.vel;
      const closeAt = Math.min(h * SHEET_CLOSE_RATIO, h - 80);
      if (d.extra <= 0.5 && (sheetOffset >= closeAt || (vel > SHEET_FLING && sheetOffset > 24))) {
        /* 절반쯤 내렸거나 빠르게 튕기면 메뉴가 사라진다 */
        closeMenu();
        return;
      }
      /* 멈춘 그 높이에서 그대로 */
      applySheetOffset(sheetOffset);
      fitStage();
      draw();
      animateFit();
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('lostpointercapture', end);
    grip.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        if (sheetName) closeMenu();
      }
    });
    /* 화면이 돌아가거나 커졌을 때 내려가 있던 시트가 화면 밖으로 나가지 않게 */
    window.addEventListener('resize', () => {
      if (!sheetName) return;
      updateSheetBaseHeight();
      if (sheet.style.height) setSheetHeight(Math.min(sheetH(), sheetMaxHeight()), sheetH() - sheetExpanded);
      applySheetOffset(Math.min(sheetOffset, sheetH()));
      fitStage();
    });
  }

  function showView(name, push) {
    if (inlineEdit) commitInlineEdit(true);
    if (pzOpen) togglePzPop(false);   // 메뉴를 열면 팬줌 팝업은 닫는다
    /* 저장 화면으로 넘어가면 미리보기 확대는 풀어 둔다 (다음에 돌아왔을 때 1배로) */
    if (name === 'saving' || name === 'complete') resetStageZoom();
    const prevName = current;
    $$('.panel, .overlay-view').forEach((v) => v.classList.toggle('is-open', v.id === 'view-' + name));
    current = name;
    markOpenMenu(name);

    /* 완성 화면을 떠나면 저장한 영상은 멈춘다 — 소리가 남아 본 재생과 겹치지 않게 */
    if (name !== 'complete') {
      const cv = $('#completeVideo');
      if (cv && !cv.paused) { try { cv.pause(); } catch (e) { /* ignore */ } }
    }
    /* 메뉴(시트)에서 나오면 소리를 먼저 멈춘다 — 미리듣기가 남은 채 무대로 돌아와
       화면(▶)과 소리가 어긋나는 것, ▶ 를 눌렀을 때 겹쳐 들리는 것을 막는다 */
    if (prevName !== name && prevName !== 'home' && MENU_VIEWS[prevName] && name !== 'saving') pauseAudio();

    /* 이퀄라이저·꾸미기·사진 시트는 내용에 맞춰 높이를 잡는다 */
    document.body.classList.toggle('eq-sheet', name === 'eq');
    document.body.classList.toggle('design-sheet', name === 'preview');
    document.body.classList.toggle('gallery-sheet', name === 'gallery');
    document.body.classList.toggle('lyrics-sheet', name === 'lyrics');
    document.body.classList.toggle('effect-sheet', name === 'effect');
    document.body.classList.toggle('music-sheet', name === 'music');
    document.body.classList.toggle('style-sheet', name === 'style');

    if (name === 'home' || name === 'saving' || name === 'complete') closeSheet();
    else openSheet(name);

    /* 1~4 메뉴에 들어가면 소리는 바로 멈춘다 */
    if (MENU_VIEWS[name]) pauseAudio();

    /* 사진 메뉴: 고른 사진 하나를 미리보기에 붙잡아 두고 손으로 옮기고 키운다 */
    if (name === 'gallery') beginGalleryEdit();
    else endGalleryEdit();

    if (name === 'style') {
      /* 글꼴·색상 머리말에도 지금 곡 이름을 (다른 시트와 같게) */
      const tr = activeTrack();
      const stl = $('#styleTitle');
      if (stl) stl.textContent = tr ? tr.name : '';
      syncLyrics();
      syncFonts();
      syncAnim();
      setStyleTab(styleTab);   /* 마지막에 보던 갈래(글꼴/가사) 그대로 열린다 */
    }
    if (name === 'preview') {
      const tr = activeTrack();
      const pt = $('#previewTitle');
      if (pt) pt.textContent = tr ? tr.name : '';
      setSel(selId || null);
      updateSaveUI();
    }
    if (name === 'saving' || name === 'complete') pauseAudio();
    if (name === 'home') syncHome();

    /* 캔버스는 언제나 살아 있어야 한다 — 시트 안에서 고치는 값이 바로 보이게 */
    if (name === 'saving' || name === 'complete') stopLoop();
    else startLoop();
    animateFit();

    if (push !== false && name !== 'saving') {
      try { history.pushState({ view: name }, ''); } catch (e) { /* ignore */ }
    }
  }

  function goHome() {
    closeAllModals();
    setBig(false);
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
    /* 템플릿 — 사진 버튼 바로 위. 글자·이퀄만 바꾸고 사진은 그대로 둔다 */
    $('#card-template').addEventListener('click', () => { syncTemplates(); showView('template'); });
    $('#card-photo').addEventListener('click', () => { syncGallery(); showView('gallery'); });
    $('#card-music').addEventListener('click', () => { syncMusic(); showView('music'); warmAllTracks(); });
    $('#card-lyrics').addEventListener('click', () => { syncLyrics(); showView('lyrics'); });
    $('#card-effect').addEventListener('click', () => { syncEffect(); showView('effect'); });
    /* 이퀄라이저는 따로 뺀 메뉴 — 누르면 자기 시트가 올라온다 */
    $('#card-eq').addEventListener('click', () => { syncEq(); showView('eq'); });
    /* 글꼴·색상 — 가사 색과 글꼴을 한 시트에서 */
    $('#card-style').addEventListener('click', () => { syncLyrics(); syncFonts(); showView('style'); });
    $('#btnOpenPreview').addEventListener('click', openPreview);
    $('#btnReset').addEventListener('click', () => openModal('resetModal'));
    $('#btnResetCancel').addEventListener('click', () => closeModal('resetModal'));
    $('#btnResetOk').addEventListener('click', () => {
      closeModal('resetModal');
      resetAll();
    });

    /* 화면 비율은 릴스 위쪽에서 바로 바꾼다 */
    const top = $('#ratioChipsTop');
    if (top) top.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ratio]');
      if (b) setAspect(b.dataset.ratio);
    });

    /* 배경 투명도 — 비율 막대 바로 아래 오른쪽 슬라이더 (홈에서 바로 만질 수 있다) */
    const opRange = $('#opacityRange');
    if (opRange) {
      opRange.addEventListener('input', (e) => {
        st.bg.opacity = S.clamp(Number(e.target.value) / 100, 0.2, 1);
        syncOpacity();
        draw();
        savePrefsSoon();
      });
      freezeWhileDrag(opRange);
    }

    /* 팬줌 — 톡 하면 팝업(끄기·기본·오른쪽·왼쪽), 바깥을 누르면 닫힌다 */
    $('#btnPanZoom').addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      togglePzPop();
    });
    $('#pzPop').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-pz]');
      if (!b) return;
      ev.preventDefault();
      ev.stopPropagation();
      togglePzPop(false);
      setPanMode(b.dataset.pz);
    });
    document.addEventListener('click', (ev) => {
      if (!pzOpen) return;
      if (ev.target.closest && ev.target.closest('.rt-pz-wrap')) return;
      togglePzPop(false);
    });

    /* 편집화면 위의 버튼 */
    $('#btnPlay').addEventListener('click', togglePlay);
    $('#btnSound').addEventListener('click', toggleSound);
    bindSeek();
    /* 플레이 단추 위 — 누를 때마다 채우기 → 끼우기 */
    $('#btnFit').addEventListener('click', cycleFit);
  }

  /* 미리보기 플레이 단추 위 화면 배치 단추 — 픽토그램과 이름을 지금 설정에 맞춘다 */
  function syncFit() {
    const b = $('#btnFit');
    if (!b) return;
    const fit = FITS.indexOf(st.bg.fit) >= 0 ? st.bg.fit : 'cover';
    const use = b.querySelector('use');
    if (use) use.setAttribute('href', '#fit-' + fit);
    const lb = $('#fitLabel');
    if (lb) lb.textContent = FIT_LABEL[fit];
    const next = FITS[(FITS.indexOf(fit) + 1) % FITS.length];
    b.classList.toggle('is-swapped', fit !== 'cover');
    b.setAttribute('aria-pressed', fit !== 'cover' ? 'true' : 'false');
    b.setAttribute('aria-label', `화면 배치 ${FIT_LABEL[fit]} — 누르면 ${FIT_LABEL[next]}`);
    b.title = `화면 배치 · ${FIT_LABEL[fit]}`;
  }

  function cycleFit() {
    const fit = FITS.indexOf(st.bg.fit) >= 0 ? st.bg.fit : 'cover';
    const next = FITS[(FITS.indexOf(fit) + 1) % FITS.length];
    st.bg.fit = next;
    syncFit();
    draw();
    savePrefs();
    if (next === 'cover') toast('화면 배치 · 채우기');
    else toast(`${FIT_LABEL[next]} · 왼쪽으로 밀면 뒷 배경`);
  }

  /* 끼우기에서만 — 미리보기를 왼쪽으로 밀면 뒷 배경이 흰색 → 검정 → 블러 순서로 */
  function cycleBg() {
    const cur = BGS.indexOf(st.bg.bgKind) >= 0 ? st.bg.bgKind : 'black';
    const next = BGS[(BGS.indexOf(cur) + 1) % BGS.length];
    st.bg.bgKind = next;
    draw();
    savePrefs();
    toast(`뒷 배경 · ${BG_LABEL[next]}`);
    return next;
  }

  /* 비율 · 릴스 전체 배치를 화면에 반영한다 */
  function syncAspect() {
    const area = $('#stageArea');
    if (area) area.dataset.aspect = st.aspect;
    $$('#ratioChipsTop [data-ratio]').forEach((b) => b.classList.toggle('is-on', b.dataset.ratio === st.aspect));
  }

  /* 크게보기는 쓰지 않는다 (릴스 화면은 이미 화면 가득이다) */
  function setBig() { /* no-op */ }
  function bigOutside() { /* no-op */ }
  let swallowClickUntil = 0;

  function resetAll() {
    /* 0) 열려 있던 편집·팝업·메뉴를 모두 닫는다 —
       편집 중이던 글자가 뒤늦게 되살아나거나 이퀄 메뉴가 열린 채 남지 않게 */
    cancelInlineEdit();
    editingExtraId = null;
    closeAllModalsDirect();
    /* 대기 중이거나 저장 중이던 임시 저장이 지운 뒤에 다시 남기지 않게 세대를 올린다 */
    draftEpoch++;
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = 0; }
    if (prefsTimer) { clearTimeout(prefsTimer); prefsTimer = 0; }
    draftAgain = false;

    stopAudio();
    stopCutPlay(true);
    pauseAllVideos();
    /* 영상의 blob 주소도 사진처럼 바로 회수하지 않는다 — 되돌리기(↶)로 되살릴 수 있게
       돌리기 기록(photoGraveSweep)이 놓아줄 때 회수한다 */
    if (S.images && S.images.forEach) {
      S.images.forEach((rec) => { if (rec && rec.url) { rec.removed = true; photoGrave.add(rec); } });
    }
    S.images.clear();
    builtinCache.clear();
    warmCache.clear();
    if (customTrack && customTrack.objectUrl && customTrack.url) {
      revokeFileUrl(customTrack.file, customTrack.url);
    }
    st.tracks.forEach((t) => {
      if (t.objectUrl && t.url && (!customTrack || t.url !== customTrack.url)) {
        revokeFileUrl(t.file, t.url);
      }
    });
    customTrack = null;
    titleAuto = true;
    panZoom = false;
    playIdx = 0;
    dragFreezeT = null;
    gallerySelId = null;
    galleryPinT = null;
    selDrag = null;
    if (st.bg) st.bg.kenBurns = false;
    const pz = $('#btnPanZoom');
    if (pz) { pz.classList.remove('is-on'); pz.setAttribute('aria-pressed', 'false'); }
    togglePzPop(false);
    syncPanZoom();
    try { localStorage.removeItem(PREFS_KEY); } catch (e) { /* ignore */ }
    draftDelete();
    photoSeq = 0;
    muted = false;
    try { if (S.engine && S.engine.setMuted) S.engine.setMuted(false); } catch (e) { /* ignore */ }
    applyDefaults();
    /* 곡을 모두 비웠으니 전체 재생 길이도 다시 계산한다 —
       이걸 건너뛰면 #timer 가 예전 곡 길이(0:00 / 3:12)를 그대로 들고 남는다 */
    S.recalc();
    R().resize();
    setSel(null);
    /* 홈으로 돌아와 메뉴 테두리(is-open)·시트도 처음 상태로 */
    showView('home', false);
    syncHome(); syncGallery(); syncMusic(); syncLyrics(); syncEffect(); syncFonts(); syncEq(); syncAnim(); syncTemplates(); syncTextFields(); syncSoundBtn(); syncAspect(); syncFit(); syncPanZoom();
    /* 칸에 남아 있던 글자도 지운다 (글자 고치기 팝업·제목/가수 칸) */
    const ta = $('#textEditArea');
    if (ta) ta.value = '';
    syncOpacity();
    resetStageZoom();   /* '새로 시작'하면 미리보기 확대도 1배로 돌아간다 */
    fitStage();
    draw();
    toast('처음 상태로 돌아갔어요');
  }

  /** 오른쪽 메뉴 단추에 글자를 쓰지 않는다 — 고른 것이 있으면 테두리로만 알리고,
      읽을 이름은 aria-label/title 로 남긴다 */
  function setMenu(id, filled, label) {
    const b = $('#' + id);
    if (!b) return;
    b.classList.toggle('is-filled', !!filled);
    if (label) { b.setAttribute('aria-label', label); b.title = label; }
  }

  function syncHome() {
    const bg = $('#homeBg');    if (bg) {
      const first = st.bg.photos.length ? S.images.get(st.bg.photos[0]) : null;
      const bgUrl = first ? (first.kind === 'video' ? (first.thumb || first.thumbMid || '') : first.url) : '';
      if (bgUrl) {
        bg.style.backgroundImage = `url("${bgUrl}")`;
        bg.classList.add('is-on');
      } else {
        bg.style.backgroundImage = '';
        bg.classList.remove('is-on');
      }
    }
    const ph = st.bg.photos.length;
    setMenu('card-photo', ph > 0, ph ? `사진 — ${ph}장 고름` : '사진 — 고른 사진 없음');
    /* 템플릿 — 넣어 둔 템플릿이 있으면 테두리로 알린다 */
    const tplNow = TEMPLATES.find((x) => x.key === st.template);
    setMenu('card-template', !!tplNow, tplNow ? `템플릿 — ${tplNow.name}` : '템플릿 — 고른 것 없음');

    const tr = activeTrack();
    const n = st.tracks.length;
    setMenu('card-music', n > 0, n ? `음악 — ${n > 1 ? n + '곡' : tr.name}` : '음악 — 없음');

    setMenu('card-lyrics', st.cues.length > 0, st.cues.length ? `가사 — ${st.cues.length}줄` : '가사 — 없음');

    const fxName = fxLabel();
    setMenu('card-effect', fxKindsNow().length > 0, `효과 — ${fxName}`);

    /* 이퀄라이저는 따로 뺐다 — 모양이나 크기를 바꿔 두면 테두리로 알린다 */
    const eqSc = Math.round((st.els.eq.scale == null ? 1 : st.els.eq.scale) * 100);
    const eqName = { capsule: '캡슐파형', player: '플레이어', progressbar: '진행바', bars: '바닥스펙트럼', center: '센터파형', block: '블록', pc_center: '중앙 막대형', line: '얇은 선', heartbeat: '심장박동수', dotpulse: '점선 펄스', fadebars: '그라데이션 페이드', smoothwave: '연속 곡선', dotmatrix: '도트 매트릭스', hills: '산봉우리 파동', off: '없음' }[st.eq.style] || '선택 안 함';
    const eqCustom = st.eq.style != null || eqSc !== 100;
    setMenu('card-eq', eqCustom, `이퀄라이저 — ${eqName} · ${eqSc}%`);

    const ex = (st.extras || []).length;
    setMenu('btnAddText', ex > 0, ex ? `글자 — ${ex}개` : '글자 추가');

    /* 글꼴·색상 — 기본(단디체·기본 색)에서 바꿔 두었으면 테두리로 알린다 */
    const FONT_NAME = { pretendard: '프리텐다드', paperlogy: '페이퍼로지', neujoh: '느좋체', memoment: '메모먼트 꾹꾹체', gamdasal: '감다살체', maruburi: '마루부리', heejoy: '히조이', bookk: '부크크명조', chosungs: '조선궁서체', dandi: '단디체', kyobohand: '교보손글씨2019', eulyoo: '을유1945' };
    const lyEl = st.els.lyrics || {};
    const lyCol = String(lyEl.color || LY_AUTO).toUpperCase();
    const colorCustom = (lyCol !== 'AUTO' && lyCol !== '#FFFFFF') || !!lyEl.color2
      || (!!lyEl.karaokeColor && String(lyEl.karaokeColor).toUpperCase() !== '#FFC93C');
    const styleCustom = st.font !== 'dandi' || colorCustom;
    setMenu('card-style', styleCustom,
      '글꼴·색상' + (styleCustom ? ` — ${st.font !== 'dandi' ? (FONT_NAME[st.font] || '글꼴') : '색 바꿈'}` : ''));

    /* 릴스 아래쪽 곡 정보 — 줄바꿈은 '/'가 아니라 한 칸 띄우기 */
    const capT = $('#capTitle');
    if (capT) capT.textContent = String(st.els.title.text || '').split(/\r?\n+/).map((s) => s.trim()).filter(Boolean).join(' ') || '나의 플레이리스트';
    /* 제목이 바뀌어 캡션 높이가 달라지면 재생 줄 자리도 다시 잡는다 */
    requestAnimationFrame(measureStageInsets);

    syncSoundBtn();
    updateTimer();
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
    $('#galleryGrid').addEventListener('pointerup', (e) => onThumbUp(e, true));
    $('#galleryGrid').addEventListener('pointercancel', (e) => onThumbUp(e, false));
    bindCut();
  }

  function setAspect(a) {
    if (!ASPECTS[a]) return;
    st.aspect = a;
    resetStageZoom();   /* 비율을 바꾸면 미리보기 확대도 풀린다 */
    R().resize();
    syncAspect();
    syncGallery();
    animateFit();
    draw();
    savePrefs();
  }

  /* ---------- 사진 메뉴에서 고른 사진 하나 다루기 ----------
     사진 메뉴가 열려 있을 때만 그 사진을 끌어 옮기고 두 손가락으로 키운다. */
  function galleryPinTimeFor(id) {
    const i = st.bg.photos.indexOf(id);
    if (i < 0) return null;
    const rec = S.images.get(id);
    const dur = Math.max(1.5, Number(st.bg.photoDur) || 4);
    const anyVideo = (st.bg.photos || []).some((pid) => { const r = S.images.get(pid); return r && r.kind === 'video'; });
    if (rec && rec.kind === 'video') {
      /* 영상은 잘라 낸 첫 프레임(trim.start)에서 잡아 둔다 */
      return anyVideo && R().mediaStart ? R().mediaStart(rec) : i * dur;
    }
    if (anyVideo && R().mediaStart) return R().mediaStart(rec) + Math.min(dur * 0.4, dur - 0.9);
    /* 사진이 바뀌는 경계(페이드)에서 떨어진 자리에 세운다 */
    return i * dur + Math.min(dur * 0.4, dur - 0.9);
  }

  /** 사진 하나의 이동·배율 값 (pl-render 가 그대로 읽는 st.bg.view[사진id])
      영상은 양끝 자르기만 하므로 끌어 옮기기·키우기를 하지 않는다 */
  function galleryView(id) {
    if (!id || st.bg.photos.indexOf(id) < 0) return null;
    const rec = S.images.get(id);
    if (!rec || rec.kind === 'video') return null;
    const view = (st.bg.view[id] = st.bg.view[id] || { s: 1, x: 0, y: 0 });
    if (typeof view.s !== 'number' || !isFinite(view.s)) view.s = 1;
    if (typeof view.x !== 'number' || !isFinite(view.x)) view.x = 0;
    if (typeof view.y !== 'number' || !isFinite(view.y)) view.y = 0;
    return { id, rec, view };
  }

  function markGallerySel() {
    $$('#galleryGrid .thumb').forEach((el) => {
      const on = !!gallerySelId && el.dataset.id === gallerySelId;
      el.classList.toggle('is-selected', on);
      if (on) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    });
  }

  function selectGalleryPhoto(id, opts) {
    if (!id || st.bg.photos.indexOf(id) < 0) return;
    const changed = gallerySelId !== id;
    if (changed) stopCutPlay(true);
    gallerySelId = id;
    galleryPinT = galleryPinTimeFor(id);
    galleryView(id);
    markGallerySel();
    setSel(null);
    const rec = S.images.get(id);
    const isVid = !!(rec && rec.kind === 'video');
    if (isVid) {
      /* 영상을 고르면 양끝 자르기 카드를 띄우고, 미리보기를 첫 프레임에 세운다 */
      galleryPinT = R().mediaStart ? R().mediaStart(rec) : galleryPinT;
      refreshCutUI();
    } else {
      refreshCutUI();
    }
    draw();
    if (changed && (!opts || opts.silent !== true)) {
      if (isVid) toast('영상 — 양끝 손잡이를 끌어 자를 구간을 정해요');
      else toast(`사진 ${st.bg.photos.indexOf(id) + 1}번 — 끌어서 옮기고, 두 손가락으로 키워요`);
    }
  }

  /** 사진 메뉴를 열 때 — 지금 보이던 사진부터 잡아 두고, 아니면 기억해 둔 사진 */
  function beginGalleryEdit() {
    if (!st.bg.photos.length) {
      gallerySelId = null;
      galleryPinT = null;
      refreshCutUI();
      markGallerySel();
      return;
    }
    let id = gallerySelId;
    if (!id || st.bg.photos.indexOf(id) < 0) {
      const at = R().mediaAt ? R().mediaAt(Math.max(0, visualTime || st.time || 0)) : null;
      if (at && at.rec) id = at.rec.id;
      else {
        const n = st.bg.photos.length;
        const dur = Math.max(1.5, Number(st.bg.photoDur) || 4);
        const idx = Math.floor(Math.max(0, visualTime || st.time || 0) / dur) % n;
        id = st.bg.photos[idx];
      }
    }
    selectGalleryPhoto(id, { silent: true });
  }

  /** 사진 메뉴를 닫을 때 — 보던 사진에서 그대로 이어지게 (재생 위치 st.time 은 건드리지 않는다) */
  function endGalleryEdit() {
    stopCutPlay(true);
    refreshCutUI();
    if (galleryPinT == null) return;
    visualTime = galleryPinT;
    galleryPinT = null;
  }

  function syncGallery() {
    $('#galleryCount').textContent = `${st.bg.photos.length} / ${PHOTO_MAX}`;
    $$('#durChips [data-dur]').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.dur) === Number(st.bg.photoDur)));
    renderGallery();
    /* 사진 길이가 바뀌면 붙잡아 둔 자리도 다시 계산한다 */
    if (current === 'gallery' && gallerySelId) galleryPinT = galleryPinTimeFor(gallerySelId);
    refreshCutUI();
  }

  function renderGallery() {
    const grid = $('#galleryGrid');
    grid.innerHTML = '';
    st.bg.photos.forEach((id, i) => {
      const rec = S.images.get(id);
      if (!rec) return;
      const vid = rec.kind === 'video';
      const el = document.createElement('div');
      el.className = 'thumb' + (vid ? ' is-video' : '');
      el.dataset.id = id;
      el.dataset.idx = String(i);
      const src = vid ? (rec.thumb || rec.thumbMid || '') : rec.url;
      const badge = vid ? `<span class="thumb-vid">🎬 ${videoLenLabel(rec)}</span>` : '';
      el.innerHTML = `<img src="${src}" alt="" draggable="false" />
        <span class="thumb-no">${i + 1}</span>
        ${badge}
        <button type="button" class="thumb-del" data-del="${id}" aria-label="${vid ? '이 영상 빼기' : '이 사진 빼기'}">✕</button>`;
      grid.appendChild(el);
    });
    $('#galleryEmpty').style.display = st.bg.photos.length ? 'none' : 'block';
    /* 사진이 없으면 시트를 낮춰 빈 상자가 크게 남지 않게 (있으면 다시 높게) */
    document.body.classList.toggle('has-no-photos', st.bg.photos.length === 0);
    refreshSheetHeight();
    markGallerySel();
  }

  /** 시트 높이가 바뀌었을 때(사진이 생기거나 없어질 때) 미리보기 자리도 다시 맞춘다 */
  function refreshSheetHeight() {
    if (!sheetName) return;
    requestAnimationFrame(() => {
      if (!sheetName) return;
      applySheetOffset(Math.min(sheetOffset, sheetH()));
      fitStage();
      draw();
    });
  }

  async function addPhotos(files) {
    const room = PHOTO_MAX - st.bg.photos.length;
    if (room <= 0) { toast(`사진·영상은 ${PHOTO_MAX}개까지 넣을 수 있어요`, 'err'); return; }
    const list = files.filter((f) => /^image\//.test(f.type) || /^video\//.test(f.type)
      || /\.(mp4|mov|m4v|webm|ogg|ogv|3gp|mkv)$/i.test(f.name || '')).slice(0, room);
    if (!list.length) return;
    let addedVideo = false;
    for (const file of list) {
      const isVid = /^video\//.test(file.type) || /\.(mp4|mov|m4v|webm|ogg|ogv|3gp|mkv)$/i.test(file.name || '');
      try {
        const rec = isVid ? await loadVideo(file) : await loadImage(file);
        st.bg.photos.push(rec.id);
        if (isVid) addedVideo = true;
      } catch (e) {
        console.warn('[plshop] media', e);
        if (isVid) toast('이 영상은 불러올 수 없어요', 'err');
      }
    }
    if (files.length > room) toast(`사진·영상은 ${PHOTO_MAX}개까지예요`);
    syncGallery();
    if (current === 'gallery' && st.bg.photos.length) {
      /* 방금 넣은 것을 바로 잡아 준다 — 사진은 끌어 옮기고, 영상은 양끝을 자를 수 있게 */
      const lastId = st.bg.photos[st.bg.photos.length - 1];
      const lastRec = S.images.get(lastId);
      selectGalleryPhoto(lastId, { silent: true });
      if (lastRec && lastRec.kind === 'video') toast('영상을 넣었어요 — 양끝 손잡이를 끌어 자를 구간을 정해요');
      else toast('사진을 끌어서 옮기고, 두 손가락으로 키워요');
    }
    syncHome();
    draw();
    savePrefs();
  }

  /* 사진을 불러올 때 긴 변을 이 값 안팎으로 줄여 보관한다 (2026-12-17)
     — 폰 카메라 원본(4000×3000 ≈ 디코딩 후 48MB)을 그대로 들고 있지 않게 해
       메모리·발열·저장 속도를 함께 줄인다. 핀치 확대 4배·1080p 저장 화질은 충분히 남는다. */
  const PHOTO_LOAD_MAX = 2160;
  function loadImage(file, keepId) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const id = keepId || ('p' + (++photoSeq) + S.uid());
        const put = (u, im) => {
          S.images.set(id, { id, name: file.name, url: u, img: im, w: im.naturalWidth, h: im.naturalHeight });
          resolve(S.images.get(id));
        };
        const iw = img.naturalWidth, ih = img.naturalHeight;
        const longSide = Math.max(iw, ih);
        /* 2160px 이하 사진은 늘리지 않고 원본 그대로. 움직이는 GIF 도 건드리지 않는다 */
        if (longSide <= PHOTO_LOAD_MAX || /^image\/gif/i.test(file.type || '')) { put(url, img); return; }
        try {
          const s = PHOTO_LOAD_MAX / longSide;
          const cw = Math.max(1, Math.round(iw * s));
          const ch = Math.max(1, Math.round(ih * s));
          const c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          const g = c.getContext('2d');
          if (!g) { put(url, img); return; }
          g.imageSmoothingEnabled = true;
          if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, cw, ch);
          c.toBlob((blob) => {
            if (!blob) { put(url, img); return; }
            const nurl = URL.createObjectURL(blob);
            const nimg = new Image();
            nimg.onload = () => {
              /* 원본 blob 주소는 놓아준다 — rec.url 은 줄인 사진의 주소를 쓴다 */
              URL.revokeObjectURL(url);
              put(nurl, nimg);
            };
            nimg.onerror = () => { URL.revokeObjectURL(nurl); put(url, img); };
            nimg.src = nurl;
          }, 'image/webp', 0.93);
        } catch (e) {
          put(url, img);   /* 줄이지 못하면 예전처럼 원본 그대로 */
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load')); };
      img.src = url;
    });
  }

  /* ---------- 영상 불러오기 (2026-12-28) ----------
     영상은 사진과 달리 리사이즈하지 않고 원본 파일을 ObjectURL 로 그대로 둔다.
     메타데이터(길이·크기)와 첫/중간 프레임 썸네일만 뽑아 둔다.
     <video> 는 문서에 붙이지 않고(화면 밖) 조용히 쓴다 — 기본 무음·playsInline. */
  function onceEvent(el, name, ms) {
    return new Promise((resolve) => {
      let done = false;
      const fin = (ok) => { if (done) return; done = true; el.removeEventListener(name, h); clearTimeout(tm); resolve(ok); };
      const h = () => fin(true);
      const tm = setTimeout(() => fin(false), ms || 4000);
      el.addEventListener(name, h);
    });
  }
  function grabVideoFrame(v, maxW) {
    try {
      const vw = v.videoWidth, vh = v.videoHeight;
      if (!vw || !vh) return null;
      const s = Math.min(1, (maxW || 400) / Math.max(vw, vh));
      const c = document.createElement('canvas');
      c.width = Math.max(2, Math.round(vw * s));
      c.height = Math.max(2, Math.round(vh * s));
      const g = c.getContext('2d');
      if (!g) return null;
      g.drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82);
    } catch (e) { return null; }
  }
  async function seekVideoStill(v, t) {
    if (v.readyState < 2) await onceEvent(v, 'loadeddata', 5000);
    if (Math.abs((v.currentTime || 0) - t) < 0.002) return true;
    const p = onceEvent(v, 'seeked', 4000);
    try { v.currentTime = t; } catch (e) { return false; }
    return await p;
  }
  /** 영상 파일 하나 — 메타데이터·썸네일을 읽어 S.images 에 담는다 (사진과 같은 id 체계) */
  async function loadVideo(file, keepId) {
    const url = URL.createObjectURL(file);
    let v = null;
    try {
      v = document.createElement('video');
      v.preload = 'auto';
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('muted', '');
      v.src = url;
      const meta = await new Promise((resolve) => {
        let done = false;
        const ok = () => { if (done) return; done = true; clearTimeout(tm); resolve(true); };
        const bad = () => { if (done) return; done = true; clearTimeout(tm); resolve(false); };
        const tm = setTimeout(bad, 20000);
        v.addEventListener('loadedmetadata', ok, { once: true });
        v.addEventListener('error', bad, { once: true });
        try { v.load(); } catch (e) { /* ignore */ }
      });
      if (!meta || !(v.videoWidth > 0)) throw new Error('video meta');
      if (v.readyState < 2) await onceEvent(v, 'loadeddata', 6000);
      const dur0 = Number(v.duration);
      const d = (isFinite(dur0) && dur0 > 0.05) ? dur0 : 0.1;
      /* 첫 프레임·중간 프레임 썸네일 (목록·홈 배경에 쓴다) */
      let thumb = null, thumbMid = null;
      try { thumb = grabVideoFrame(v, 400); } catch (e) { /* ignore */ }
      if (d > 0.4) {
        try {
          if (await seekVideoStill(v, d / 2)) thumbMid = grabVideoFrame(v, 400);
        } catch (e) { /* ignore */ }
      }
      if (!thumb) thumb = thumbMid;
      try { v.pause(); v.currentTime = 0; } catch (e) { /* ignore */ }
      const id = keepId || ('v' + (++photoSeq) + S.uid());
      const rec = {
        id, name: file.name || 'video', url, kind: 'video', video: v,
        w: v.videoWidth, h: v.videoHeight, duration: d,
        trim: { start: 0, end: d }, thumb, thumbMid, file, size: file.size || 0
      };
      /* 멈춰 있을 때 위치 이동(seek)이 끝나거나 첫 장이 올라오면 미리보기를 다시 그린다 */
      v.addEventListener('seeked', () => {
        if (rec.removed || exporting) return;
        if (cutPlay.active && cutPlay.id === rec.id) return;
        if (!playing) draw();
      });
      v.addEventListener('loadeddata', () => {
        if (rec.removed || exporting) return;
        if (!playing) draw();
      });
      S.images.set(id, rec);
      return rec;
    } catch (e) {
      try { if (v) { v.pause(); v.removeAttribute('src'); v.load(); } } catch (err) { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch (err) { /* ignore */ }
      throw e;
    }
  }

  /** 영상 레코드 정리 — blob 주소 회수 + <video> 디코더 놓기 (되돌리기 기록이 놓아준 뒤에만 부름) */
  function disposeMediaRec(rec) {
    if (!rec) return;
    try { if (rec.url) URL.revokeObjectURL(rec.url); } catch (e) { /* ignore */ }
    if (rec.kind === 'video' && rec.video) {
      const v = rec.video;
      try { v.pause(); } catch (e) { /* ignore */ }
      try { v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ }
      rec.video = null;
    }
    rec.revoked = true;
  }
  /** 화면에 나와 있는 모든 영상 <video> 를 멈춘다 */
  function pauseAllVideos() {
    if (!S.images || !S.images.forEach) return;
    S.images.forEach((rec) => {
      if (rec && rec.kind === 'video' && rec.video) {
        try { if (!rec.video.paused) rec.video.pause(); } catch (e) { /* ignore */ }
      }
    });
  }

  /* ---------- 영상 양끝 자르기(컷편집) ---------- */
  function recTrim(rec) {
    const d = Math.max(0, Number(rec && rec.duration) || 0);
    const t = (rec && rec.trim) || {};
    let s = S.clamp(Number(t.start) || 0, 0, d);
    let e = Number(t.end) > s ? Math.min(Number(t.end), d) : d;
    if (!(e - s > 0.03)) { s = 0; e = d; }
    return { start: s, end: e };
  }
  function cutMinFor(dur) {
    if (!(dur > 0)) return 0.05;
    return dur < 2 ? Math.max(0.05, Math.min(dur, 0.5)) : 1.0;
  }
  function r1(x) { return Math.round((Number(x) || 0) * 10) / 10; }
  function cutLenOf(rec) { const tr = recTrim(rec); return Math.max(0, tr.end - tr.start); }
  function videoLenLabel(rec) {
    const sec = Math.max(1, Math.round(cutLenOf(rec)));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function selectedVideoRec() {
    if (!gallerySelId || current !== 'gallery') return null;
    const rec = S.images.get(gallerySelId);
    return rec && rec.kind === 'video' ? rec : null;
  }
  /** 영상을 골라 컷편집 카드가 처음 보일 때 — 사진 시트를 넓혀 카드가 다 보이게 (음악 구간 카드와 같은 방식) */
  function growCutSheet() {
    const sheet = $('#reelsSheet');
    if (!sheet) return;
    const base = updateSheetBaseHeight();
    const want = Math.min(Math.round(base + 380), sheetMaxHeight());
    if (want > sheetH() + 10) {
      setSheetHeight(want, base);
      applySheetOffset(0);
      measureStageInsets();
      animateFit();
      fitStage();
    }
  }
  /** 영상이 고른 상태일 때만 컷편집 카드를 띄우고 숫자·손잡이·배지를 지금 구간에 맞춘다 */
  function refreshCutUI() {
    const card = $('#cutCard');
    if (!card) return;
    const rec = selectedVideoRec();
    const wasHidden = card.hidden;
    card.hidden = !rec;
    if (!rec) { if (cutPlay.active) stopCutPlay(true); return; }
    if (wasHidden && current === 'gallery') {
      growCutSheet();
      requestAnimationFrame(() => {
        requestAnimationFrame(() => { try { card.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } });
      });
    }
    const tr = recTrim(rec);
    const dur = Math.max(0.05, Number(rec.duration) || tr.end);
    const len = Math.max(0, tr.end - tr.start);
    const sp = dur > 0 ? (tr.start / dur) * 100 : 0;
    const ep = dur > 0 ? (tr.end / dur) * 100 : 100;
    const minLen = cutMinFor(dur);
    const h0 = $('#cutH0'), h1 = $('#cutH1');
    if (h0) {
      h0.style.left = sp + '%';
      h0.setAttribute('aria-valuemin', '0');
      h0.setAttribute('aria-valuemax', String(Math.max(0, r1(dur - minLen))));
      h0.setAttribute('aria-valuenow', String(r1(tr.start)));
      h0.setAttribute('aria-valuetext', tr.start.toFixed(1) + '초');
    }
    if (h1) {
      h1.style.left = ep + '%';
      h1.setAttribute('aria-valuemin', String(Math.ceil(minLen)));
      h1.setAttribute('aria-valuemax', String(Math.round(dur)));
      h1.setAttribute('aria-valuenow', String(r1(tr.end)));
      h1.setAttribute('aria-valuetext', tr.end.toFixed(1) + '초');
    }
    const hi = $('#cutHi');
    if (hi) { hi.style.left = sp + '%'; hi.style.width = Math.max(0.8, ep - sp) + '%'; }
    const num = $('#cutLenNum'); if (num) num.textContent = len.toFixed(1);
    const det = $('#cutLenDetail'); if (det) det.textContent = `${clock(tr.start)} ~ ${clock(tr.end)}`;
    const tot = $('#cutTotal'); if (tot) tot.textContent = `원본 ${clock(dur)}`;
    const sl = $('#cutStartLbl'); if (sl) sl.textContent = clock(tr.start);
    const el = $('#cutEndLbl'); if (el) el.textContent = clock(tr.end);
    const badge = $('#cutBadge'); if (badge) badge.classList.toggle('is-dragging', !!cutDrag.active);
    const play = $('#btnCutPlay');
    if (play) play.textContent = (cutPlay.active && cutPlay.id === rec.id) ? '❚❚ 정지' : '▶ 재생';
    const full = $('#btnCutFull');
    if (full) full.classList.toggle('is-on', tr.start <= 0.001 && tr.end >= dur - 0.001);
    /* 목록 썸네일의 길이 배지도 바로 따라간다 */
    const tb = document.querySelector(`#galleryGrid .thumb[data-id="${rec.id}"] .thumb-vid`);
    if (tb) tb.textContent = `🎬 ${videoLenLabel(rec)}`;
  }
  function cutSecondsFromX(clientX) {
    const rec = selectedVideoRec();
    const area = $('#cutTrackArea');
    if (!rec || !area) return 0;
    const rect = area.getBoundingClientRect();
    const dur = Math.max(0.05, Number(rec.duration) || 0.05);
    if (!rect.width) return 0;
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return r1(pct * dur);
  }
  /** 손잡이 하나만 움직인다 — 반대쪽을 넘어가면 최소 길이만큼 떨어져 멈춘다. 미리보기도 그 프레임으로 */
  function cutMoveHandle(which, sec) {
    const rec = selectedVideoRec();
    if (!rec) return;
    const dur = Math.max(0.05, Number(rec.duration) || 0.05);
    const minLen = cutMinFor(dur);
    const tr = recTrim(rec);
    let start = tr.start, end = tr.end;
    const v = r1(S.clamp(Number(sec) || 0, 0, dur));
    if (which === 'start') {
      start = Math.min(v, r1(end - minLen));
      if (start < 0) start = 0;
      if (end - start < minLen) end = Math.min(dur, r1(start + minLen));
    } else {
      end = Math.max(v, r1(start + minLen));
      if (end > dur) end = dur;
      if (end - start < minLen) start = Math.max(0, r1(end - minLen));
    }
    rec.trim = { start: r1(start), end: r1(end) };
    /* 미리보기를 손잡이 자리 프레임으로 옮긴다 */
    const base = R().mediaStart ? R().mediaStart(rec) : 0;
    const len = Math.max(0.05, rec.trim.end - rec.trim.start);
    let vlocal = which === 'start' ? 0 : Math.max(0, len - 0.001);
    vlocal = Math.max(0, Math.min(vlocal, len - 0.001));
    galleryPinT = base + vlocal;
    refreshCutUI();
    draw();
  }
  function attachCutHandle(el, which) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      if (!selectedVideoRec()) return;
      e.preventDefault();
      e.stopPropagation();
      stopCutPlay(false);
      cutDrag.active = true;
      cutDrag.which = which;
      el.classList.add('is-dragging');
      try { el.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) { /* ignore */ }
      cutMoveHandle(which, cutSecondsFromX(e.clientX));
    });
    el.addEventListener('pointermove', (e) => {
      if (!cutDrag.active || cutDrag.which !== which) return;
      cutMoveHandle(which, cutSecondsFromX(e.clientX));
    });
    const finish = (e) => {
      if (!cutDrag.active || cutDrag.which !== which) return;
      cutDrag.active = false;
      cutDrag.which = null;
      el.classList.remove('is-dragging');
      try { el.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      refreshCutUI();
      savePrefsSoon();
      /* 손을 떼면 고른 구간을 깔끔하게 미리 보여 준다 */
      startCutPlay();
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 1 : 0.1;
      const rec = selectedVideoRec();
      if (!rec) return;
      const tr = recTrim(rec);
      const cur = which === 'start' ? tr.start : tr.end;
      let next = cur;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur - step;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = cur + step;
      else return;
      e.preventDefault();
      e.stopPropagation();
      stopCutPlay(true);
      cutMoveHandle(which, next);
      savePrefsSoon();
    });
  }
  /** 고른 구간 [trim.start, trim.end) 을 미리보기에서 되풀이 재생한다 (소리 없음) */
  function startCutPlay() {
    const rec = selectedVideoRec();
    if (!rec || !rec.video) return;
    stopCutPlay(false);
    const v = rec.video;
    const tr = recTrim(rec);
    const len = Math.max(0.05, tr.end - tr.start);
    if (playing) pauseAudio();
    try { v.pause(); } catch (e) { /* ignore */ }
    try { v.currentTime = tr.start; } catch (e) { /* ignore */ }
    cutPlay.active = true;
    cutPlay.id = rec.id;
    cutPlay.video = v;
    let viaVideo = false;
    try {
      v.muted = true;
      const p = v.play();
      viaVideo = true;
      if (p && p.catch) p.catch(() => { /* 재생이 막히면 시각으로 위치를 옮겨 가며 보여 준다 */ });
    } catch (e) { viaVideo = false; }
    let startedAt = performance.now();
    const tick = () => {
      if (!cutPlay.active || cutPlay.id !== rec.id) return;
      const cur = recTrim(rec);
      const l2 = Math.max(0.05, cur.end - cur.start);
      const usingVideo = viaVideo && !v.paused;
      let el = usingVideo ? (v.currentTime - cur.start) : (performance.now() - startedAt) / 1000;
      if (el < -0.05 && usingVideo) {
        /* 아직 시작 위치로 옮기는 중 */
        cutPlay.raf = requestAnimationFrame(tick);
        return;
      }
      if (el >= l2 - 0.004 || el < -0.001) {
        startedAt = performance.now();
        try { v.currentTime = cur.start; } catch (e) { /* ignore */ }
        if (usingVideo) { try { const p2 = v.play(); if (p2 && p2.catch) p2.catch(() => {}); } catch (e) { /* ignore */ } }
        el = 0;
      }
      if (!usingVideo) { try { v.currentTime = cur.start + Math.max(0, Math.min(l2 - 0.001, el)); } catch (e) { /* ignore */ } }
      const base = R().mediaStart ? R().mediaStart(rec) : 0;
      galleryPinT = base + Math.max(0, Math.min(l2 - 0.001, el));
      draw();
      cutPlay.raf = requestAnimationFrame(tick);
    };
    refreshCutUI();
    draw();
    cutPlay.raf = requestAnimationFrame(tick);
  }
  function stopCutPlay(resetFrame) {
    if (cutPlay.raf) { try { cancelAnimationFrame(cutPlay.raf); } catch (e) { /* ignore */ } cutPlay.raf = 0; }
    const was = cutPlay.active;
    const vid = cutPlay.video;
    cutPlay.active = false;
    cutPlay.id = null;
    cutPlay.video = null;
    if (vid) { try { vid.pause(); } catch (e) { /* ignore */ } }
    if (was && resetFrame) {
      const rec = selectedVideoRec();
      if (rec && rec.video) {
        const tr = recTrim(rec);
        try { rec.video.pause(); } catch (e) { /* ignore */ }
        try { rec.video.currentTime = tr.start; } catch (e) { /* ignore */ }
        if (R().mediaStart) galleryPinT = R().mediaStart(rec);
      }
    }
  }
  function bindCut() {
    const card = $('#cutCard');
    if (!card) return;
    attachCutHandle($('#cutH0'), 'start');
    attachCutHandle($('#cutH1'), 'end');
    const track = $('#cutTrackArea');
    if (track) track.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.seg-handle')) return;
      const rec = selectedVideoRec();
      if (!rec) return;
      e.preventDefault();
      e.stopPropagation();
      const sec = cutSecondsFromX(e.clientX);
      const tr = recTrim(rec);
      const which = Math.abs(sec - tr.start) <= Math.abs(sec - tr.end) ? 'start' : 'end';
      stopCutPlay(false);
      cutMoveHandle(which, sec);
      startCutPlay();
    });
    $('#btnCutFull').addEventListener('click', () => {
      const rec = selectedVideoRec();
      if (!rec) return;
      stopCutPlay(false);
      rec.trim = { start: 0, end: Math.max(0.05, Number(rec.duration) || 0.05) };
      galleryPinT = R().mediaStart ? R().mediaStart(rec) : galleryPinT;
      refreshCutUI();
      draw();
      savePrefsSoon();
      startCutPlay();
    });
    $('#btnCutPlay').addEventListener('click', () => {
      const rec = selectedVideoRec();
      if (!rec) return;
      if (cutPlay.active && cutPlay.id === rec.id) {
        stopCutPlay(true);
        refreshCutUI();
        draw();
      } else {
        startCutPlay();
      }
    });
  }

  function removePhoto(id) {
    const i = st.bg.photos.indexOf(id);
    if (i < 0) return;
    if (gallerySelId === id) stopCutPlay(true);
    st.bg.photos.splice(i, 1);
    const rec = S.images.get(id);
    /* 지운 사진의 blob 주소는 여기서 회수하지 않는다 — 돌리기(↶)로 되살리려면 주소가 살아 있어야 한다.
       주소는 돌리기 기록이 이 사진을 놓아줄 때(photoGraveSweep) 회수한다 */
    if (rec) { rec.removed = true; photoGrave.add(rec); }
    S.images.delete(id);
    if (st.bg.view) delete st.bg.view[id];
    /* 지우던 사진을 잡고 있었으면 옆 사진으로 넘긴다 */
    if (gallerySelId === id) {
      const next = st.bg.photos[Math.min(i, st.bg.photos.length - 1)] || null;
      gallerySelId = null;
      galleryPinT = null;
      if (next) selectGalleryPhoto(next, { silent: true });
    }
    syncGallery();
    syncHome();
    draw();
    savePrefs();
    photoGraveSweep();
  }

  /* 꾹 눌러 순서 바꾸기 */
  function onThumbDown(e) {
    const del = e.target.closest('[data-del]');
    if (del) {
      e.preventDefault();
      thumbTap = null;
      removePhoto(del.dataset.del);
      return;
    }
    const card = e.target.closest('.thumb');
    if (!card) return;
    /* 짧게 톡 하면 이 사진을 미리보기에 띄운다 (꾹 누르면 순서 바꾸기) */
    thumbTap = { id: card.dataset.id, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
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
    if (thumbTap && !dragPhoto && Math.hypot(e.clientX - thumbTap.x, e.clientY - thumbTap.y) > 9) thumbTap.moved = true;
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

  function onThumbUp(e, canSelect) {
    clearTimeout(holdTimer);
    const tap = thumbTap;
    thumbTap = null;
    if (!dragPhoto) {
      /* 꾹 누르지 않고 짧게 톡 → 그 사진을 미리보기로 (스크롤이면 고르지 않는다) */
      if (canSelect !== false && tap && !tap.moved && performance.now() - tap.t < 500) {
        selectGalleryPhoto(tap.id);
      }
      return;
    }
    dragPhoto.card.classList.remove('is-hold');
    if (dragPhoto.ghost) dragPhoto.ghost.remove();
    dragPhoto = null;
    renderGallery();
    draw();
    savePrefsSoon();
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
    const tabs = $('#musicTabs');
    if (tabs) tabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mtab]');
      if (b) setMusicTab(b.dataset.mtab);
    });
    bindSeg();
  }

  /* ============================================================
     음악 구간 — 프레임공방처럼 곡 전체가 아니라 고른 구간만 미리듣고 저장한다
     ------------------------------------------------------------
     · 구간은 플레이리스트 전체 시간(초) 기준 [start, end).  st.seg.end = 0 은 '끝까지'.
     · 자막(SRT)·사진·이퀄·재생바는 모두 **실제 음악 시각**(전체 시간)을 그대로 쓴다.
       그래서 0:45~1:45 를 고르면 0:45 의 그림·가사가 그대로 나오고,
       저장은 0:45~1:45 구간만(정확히 그 길이) 잘려 나간다.
     · 미리듣기: 음악 메뉴 안에서는 고른 구간을 되풀이해 들려주고,
       무대(첫 화면·꾸미기)에서는 구간 끝에서 멈춘다. 다시 누르면 구간 처음부터.
     ============================================================ */
  function segMinFor(total) {
    if (!(total > 0)) return 0;
    return Math.min(total, total >= 20 ? 5 : 3);
  }
  /** 지금 유효한 음악 구간 — 곡 길이가 바뀌었으면 그 안으로 다듬어 돌려준다 */
  function segRange() {
    const total = Math.max(0, S.tl.total || 0);
    if (!(total > 0.05)) return { total: 0, minSeg: 0, start: 0, end: 0, length: 0, full: true };
    const minSeg = segMinFor(total);
    const rawEnd = Number(st.seg && st.seg.end) || 0;
    let start = Math.round(Number(st.seg && st.seg.start) || 0);
    let end = rawEnd > 0 ? Math.round(rawEnd) : total;
    start = Math.max(0, Math.min(start, Math.floor(total - minSeg)));
    end = Math.min(total, Math.max(end, start + minSeg));
    if (end - start < minSeg) start = Math.max(0, Math.min(start, end - minSeg));
    if (end <= start) end = Math.min(total, start + minSeg);
    const full = start <= 0 && (rawEnd <= 0 || end >= total - 0.001);
    return { total, minSeg, start, end, length: Math.max(0, end - start), full };
  }
  /** 다듬은 구간을 st.seg 에 되돌려 둔다 (끝이 곡 끝이면 0 = '끝까지'로 보관) */
  function segNormalize() {
    const r = segRange();
    if (r.total > 0) st.seg = { start: r.start, end: (r.end >= r.total - 0.001) ? 0 : r.end };
    else st.seg = { start: 0, end: 0 };
    return segRange();
  }
  /** 짧은 길이 이름 (60 → '1분', 71 → '1분 11초') */
  function segKoShort(sec) {
    const t = Math.max(1, Math.round(sec || 0));
    const m = Math.floor(t / 60), s = t % 60;
    if (m === 0) return `${s}초`;
    if (s === 0) return `${m}분`;
    return `${m}분 ${s}초`;
  }
  function segSetChip(btn, on) {
    if (!btn) return;
    btn.classList.toggle('is-on', !!on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  /** 곡이 담겼을 때 음악 시트를 넓혀 구간 카드가 보이게 (한 번만, 사용자가 내려 둔 것을 두 번에는 건드리지 않는다) */
  function segGrowMusicSheet() {
    const sheet = $('#reelsSheet');
    if (!sheet) return;
    const base = updateSheetBaseHeight();
    const want = Math.min(Math.round(base + 380), sheetMaxHeight());
    if (want > sheetH() + 10) {
      setSheetHeight(want, base);
      applySheetOffset(0);
      measureStageInsets();
      animateFit();
    }
  }

  /** 음악 메뉴 안 구간 카드의 숫자·손잡이·버튼을 지금 구간에 맞춘다 */
  function refreshSegUI() {
    const card = $('#segCard');
    if (!card) return;
    const r = segNormalize();
    const has = st.tracks.length > 0 && r.total > 0.05;
    const wasHidden = card.hidden;
    card.hidden = !has;
    /* 곡을 막 담아 카드가 처음 보일 때 — 시트를 잡아 펴고 카드를 화면 안으로 가져온다 */
    if (has && wasHidden && current === 'music') {
      segGrowMusicSheet();
      requestAnimationFrame(() => {
        try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (err) { try { card.scrollIntoView(); } catch (e2) { /* ignore */ } }
      });
    }
    if (!has) {
      /* 곡이 하나도 없으면 구간도 처음(전곡)으로 — 다음 곡을 담았을 때 예전 구간이 남지 않게 */
      if (!st.tracks.length && st.seg && (st.seg.start || st.seg.end)) st.seg = { start: 0, end: 0 };
      return;
    }
    const sPct = r.total > 0 ? (r.start / r.total) * 100 : 0;
    const ePct = r.total > 0 ? (r.end / r.total) * 100 : 100;
    const h0 = $('#segH0'), h1 = $('#segH1');
    if (h0) {
      h0.style.left = sPct + '%';
      h0.setAttribute('aria-valuemin', '0');
      h0.setAttribute('aria-valuemax', String(Math.max(0, Math.floor(r.total - r.minSeg))));
      h0.setAttribute('aria-valuenow', String(r.start));
      h0.setAttribute('aria-valuetext', segKoShort(r.start) + ' 지점');
    }
    if (h1) {
      h1.style.left = ePct + '%';
      h1.setAttribute('aria-valuemin', String(Math.ceil(r.minSeg)));
      h1.setAttribute('aria-valuemax', String(Math.round(r.total)));
      h1.setAttribute('aria-valuenow', String(Math.round(r.end)));
      h1.setAttribute('aria-valuetext', segKoShort(r.end) + ' 지점');
    }
    const hi = $('#segHi');
    if (hi) { hi.style.left = sPct + '%'; hi.style.width = Math.max(0.8, ePct - sPct) + '%'; }
    const num = $('#segLenNum');
    if (num) num.textContent = String(Math.round(r.length));
    const det = $('#segLenDetail');
    if (det) det.textContent = `${clock(r.start)} ~ ${clock(r.end)}`;
    const tot = $('#segTotal');
    if (tot) tot.textContent = `총 ${clock(r.total)}`;
    const sl = $('#segStartLbl'); if (sl) sl.textContent = clock(r.start);
    const el = $('#segEndLbl'); if (el) el.textContent = clock(r.end);
    const badge = $('#segBadge');
    if (badge) badge.classList.toggle('is-dragging', Boolean(segDrag.active));
    const summary = $('#segSummary');
    if (summary) summary.textContent = `선택 구간: ${clock(r.start)} ~ ${clock(r.end)} (${Math.round(r.length)}초)`;
    /* 빠른 선택 — 지금 구간과 맞는 단추에 불을 켠다 */
    const chorusStart = Math.max(0, Math.min(Math.floor(r.total - r.minSeg), Math.round(r.total * 0.32)));
    const chorusEnd = Math.min(r.total, chorusStart + 60);
    const isFull = r.full;
    const isChorus = !isFull && Math.abs(r.start - chorusStart) <= 1 && Math.abs(r.end - chorusEnd) <= 1;
    const isOne = !isFull && !isChorus && Math.abs(r.length - Math.min(60, r.total)) <= 1;
    segSetChip($('#btnSegFull'), isFull);
    segSetChip($('#btnSegClip'), isOne);
    segSetChip($('#btnSegChorus'), isChorus);
    /* 듣기 단추 — 음악 메뉴에서 듣고 있으면 '멈춤' */
    const pb = $('#btnSegPlay');
    if (pb) pb.textContent = (playing && current === 'music') ? '❚❚ 멈춤' : '▶ 듣기';
    /* 저장 화면의 '저장 구간' 줄도 같이 맞춘다 */
    syncSaveSegInfo();
  }

  /** 구간이 바뀌었을 때 — 멈춰 있으면 미리보기를 구간 시작 자리로 옮긴다 (가사·그림이 그 시각 그대로) */
  function segSyncPreview() {
    if (playing) return;
    const r = segRange();
    if (!(r.total > 0)) return;
    st.time = r.start;
    visualTime = r.start;
    dragFreezeT = null;
    updateTimer();
    draw();
  }

  /** 구간을 직접 지정한다 (null 이면 끝까지) */
  function segSet(startSec, endSec, opts) {
    const total = Math.max(0, S.tl.total || 0);
    if (!(total > 0.05)) return;
    const minSeg = segMinFor(total);
    let start = Math.round(Number(startSec) || 0);
    start = Math.max(0, Math.min(start, Math.floor(total - minSeg)));
    let end;
    if (endSec == null) end = total;
    else end = Math.max(start + minSeg, Math.min(Math.round(Number(endSec) || 0), total));
    if (end - start < minSeg) start = Math.max(0, Math.min(start, end - minSeg));
    st.seg = { start, end: (end >= total - 0.001) ? 0 : end };
    refreshSegUI();
    segSyncPreview();
    updateSaveUI();
    if (opts && opts.play) segPlayFromStart();
  }

  /** 손잡이 하나만 움직인다 — 반대쪽 손잡이를 넘어가면 최소 구간만큼 떨어져 멈춘다 */
  function segMoveHandle(which, sec) {
    const total = Math.max(0, S.tl.total || 0);
    if (!(total > 0.05)) return;
    const minSeg = segMinFor(total);
    const r = segRange();
    if (which === 'start') {
      const start = Math.max(0, Math.min(Math.round(sec), Math.floor(r.end - minSeg)));
      st.seg = { start, end: r.end >= total - 0.001 ? 0 : r.end };
    } else {
      const end = Math.max(r.start + minSeg, Math.min(Math.round(sec), total));
      st.seg = { start: r.start, end: end >= total - 0.001 ? 0 : end };
    }
    refreshSegUI();
    segSyncPreview();
    updateSaveUI();
  }

  /** 구간 전체를 5초씩 옆으로 옮긴다 (길이는 그대로) */
  function segShift(delta) {
    const r = segRange();
    if (!(r.total > 0)) return;
    const start = Math.max(0, Math.min(Math.floor(r.total - r.length), r.start + delta));
    segSet(start, Math.min(r.total, start + r.length), { play: true });
  }

  /** 고른 구간을 처음부터 들려준다 (음악 메뉴 안에서는 끝나면 다시 처음으로 돌아와 되풀이) */
  function segPlayFromStart() {
    S.recalc();
    const r = segRange();
    if (!st.tracks.length || !(r.total > 0.05)) return;
    startPlayback(r.start);
  }

  const segDrag = { active: false, which: null };
  function segSecFromX(clientX) {
    const area = $('#segTrackArea');
    if (!area) return 0;
    const rect = area.getBoundingClientRect();
    if (!rect.width) return 0;
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(pct * segRange().total);
  }
  function attachSegHandle(el, which) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      /* 끄는 동안은 화면(구간 시작 자리)만 따라오게 — 손을 떼면 그 구간을 들려준다 */
      if (playing) pauseAudio();
      segDrag.active = true;
      segDrag.which = which;
      el.classList.add('is-dragging');
      try { el.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      try { if (navigator.vibrate) navigator.vibrate(10); } catch (err) { /* ignore */ }
      segMoveHandle(which, segSecFromX(e.clientX));
    });
    el.addEventListener('pointermove', (e) => {
      if (!segDrag.active || segDrag.which !== which) return;
      segMoveHandle(which, segSecFromX(e.clientX));
    });
    const finish = (e) => {
      if (!segDrag.active || segDrag.which !== which) return;
      segDrag.active = false;
      segDrag.which = null;
      el.classList.remove('is-dragging');
      try { el.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      refreshSegUI();
      segPlayFromStart();
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 5 : 1;
      const r = segRange();
      const cur = which === 'start' ? r.start : r.end;
      let next = cur;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur - step;
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = cur + step;
      else return;
      e.preventDefault();
      e.stopPropagation();
      /* 소리를 듣는 중에 키로 옮길 때도 손잡이를 집었을 때처럼 먼저 멈춘다 —
         소리 위치와 화면 시각이 어긋나지 않게 (멈춘 채 새 구간 시작 자리를 보여 준다) */
      if (playing) pauseAudio();
      segMoveHandle(which, next);
    });
  }
  function segTrackTap(e) {
    if (e.target.closest('.seg-handle')) return;
    if (playing) pauseAudio();
    const sec = segSecFromX(e.clientX);
    const r = segRange();
    const which = Math.abs(sec - r.start) <= Math.abs(sec - r.end) ? 'start' : 'end';
    segMoveHandle(which, sec);
    segPlayFromStart();
  }
  function bindSeg() {
    const card = $('#segCard');
    if (!card) return;
    attachSegHandle($('#segH0'), 'start');
    attachSegHandle($('#segH1'), 'end');
    const track = $('#segTrackArea');
    if (track) track.addEventListener('pointerdown', segTrackTap);
    $('#btnSegFull').addEventListener('click', () => segSet(0, null, { play: true }));
    $('#btnSegClip').addEventListener('click', () => {
      const r = segRange();
      if (!(r.total > 0)) return;
      const start = Math.min(r.start, Math.max(0, Math.floor(r.total - Math.min(60, r.total))));
      segSet(start, Math.min(r.total, start + 60), { play: true });
    });
    $('#btnSegChorus').addEventListener('click', () => {
      const r = segRange();
      if (!(r.total > 0)) return;
      const start = Math.max(0, Math.min(Math.floor(r.total - r.minSeg), Math.round(r.total * 0.32)));
      segSet(start, Math.min(r.total, start + 60), { play: true });
    });
    $('#btnSegBack5').addEventListener('click', () => segShift(-5));
    $('#btnSegFwd5').addEventListener('click', () => segShift(5));
    $('#btnSegPlay').addEventListener('click', () => {
      if (playing && current === 'music') pauseAudio();
      else segPlayFromStart();
    });
  }

  /* 음악 메뉴의 두 갈래 — 내 음원 가져오기(앞·기본) / 기본음악(연습용) */
  let musicTab = 'mine';
  function setMusicTab(name) {
    musicTab = name === 'mine' ? 'mine' : 'basic';
    $$('#musicTabs [data-mtab]').forEach((b) => {
      const on = b.dataset.mtab === musicTab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const basic = $('#paneBasic');
    const mine = $('#paneMine');
    if (basic) basic.hidden = musicTab !== 'basic';
    if (mine) mine.hidden = musicTab !== 'mine';
    fitStage();
    draw();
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

  /* 기본 곡은 화면에 들어오는 순간 **주소만** 확인해 둔다 → 누르면 바로 들린다.
     (예전에는 4~11MB짜리 음원을 통째로 받아 두었는데, 그 버퍼는 쓰이지 않으면서
      회선을 다 잡아먹어 첫 터치가 늦었다. 이제는 <audio> 가 주소에서 바로 흘려 받는다) */
  function warmTrack(key) {
    if (warmCache.has(key)) return warmCache.get(key);
    const def = DEFAULT_TRACKS.find((t) => t.key === key);
    if (!def) return Promise.resolve(null);
    const p = (async () => {
      const url = trackSrc[key] || (await resolveTrackSrc(def));
      if (!url) return null;
      trackSrc[key] = url;
      avail[key] = true;
      return { url };
    })().catch(() => null);
    warmCache.set(key, p);
    return p;
  }

  function warmAllTracks() {
    const conn = navigator.connection || {};
    if (conn.saveData) return;
    DEFAULT_TRACKS.forEach((t) => { warmTrack(t.key); });
  }

  /* 첫 곡 하나는 미리 받아 둔다 — 음악 화면을 열자마자 눌러도 바로 들리게 */
  function warmFirstTrackSoon() {
    const conn = navigator.connection || {};
    if (conn.saveData) return;
    setTimeout(() => { warmTrack('star'); }, 1500);
  }

  function activeTrack() {
    return st.tracks.find((t) => t.id === st.activeId) || st.tracks[0] || null;
  }

  /** 이 시간에 재생되는 곡 번호 */
  function trackIndexAt(t) {
    if (!st.tracks.length) return -1;
    const starts = S.tl.starts || [];
    let idx = 0;
    for (let i = 1; i < st.tracks.length; i++) {
      const s = starts[i] || 0;
      /* 곡 길이를 아직 몰라 시작점이 모두 0일 때는 첫 곡으로 — 마지막 곡부터 틀어지지 않게 */
      if (s <= 0.01) continue;
      if (t >= s - 0.001) idx = i;
      else break;
    }
    return idx;
  }

  /** 플레이리스트에 한 곡 담기 (이미 있으면 그대로) */
  function addTrack(tr) {
    if (!tr) return;
    if (!st.tracks.some((t) => t.id === tr.id)) st.tracks.push(tr);
    /* 듣고 있는 곡이 있으면 그 곡 표시는 그대로 두고, 없으면 새로 담은 곡을 골라 둔다 */
    if (!playing) st.activeId = tr.id;
    S.recalc();
    updateSaveUI();
  }

  function removeTrack(id) {
    const i = st.tracks.findIndex((t) => t.id === id);
    if (i < 0) return;
    const gone = st.tracks[i];
    const wasPlaying = playing && playIdx === i;
    const playingId = playing && st.tracks[playIdx] ? st.tracks[playIdx].id : null;
    const local = playingId ? Math.max(0, S.engine.currentTime() || 0) : 0;
    st.tracks.splice(i, 1);
    if (customTrack && customTrack.id === id) {
      const rest = st.tracks.filter((t) => !t.builtin);
      customTrack = rest.length ? rest[rest.length - 1] : null;
    }
    if (wasPlaying) stopAudio();
    /* 내가 가져온 곡을 빼면 그 파일 주소를 돌려준다 (메모리·저장공간 누수 방지) */
    if (gone && gone.objectUrl && gone.url) {
      revokeFileUrl(gone.file, gone.url);
    }
    if (st.tracks.length && !st.tracks.some((t) => t.id === st.activeId)) st.activeId = st.tracks[0].id;
    if (!st.tracks.length) { st.activeId = null; stopAudio(); }
    S.recalc();
    /* 듣던 곡이 남아 있으면 그 곡을 계속 듣게 자리를 다시 잡는다 */
    if (playingId && !wasPlaying) {
      const ni = st.tracks.findIndex((t) => t.id === playingId);
      if (ni >= 0) {
        playIdx = ni;
        st.time = ((S.tl.starts && S.tl.starts[ni]) || 0) + local;
        visualTime = st.time;
      }
    } else if (playIdx > st.tracks.length - 1) {
      playIdx = Math.max(0, st.tracks.length - 1);
    }
    updateSaveUI();
    syncMusic(); syncHome(); updateTimer(); draw();
    savePrefsSoon();
  }

  function moveTrack(id, dir) {
    const i = st.tracks.findIndex((t) => t.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= st.tracks.length) return;
    const playingId = playing && st.tracks[playIdx] ? st.tracks[playIdx].id : null;
    const local = playingId ? Math.max(0, S.engine.currentTime() || 0) : 0;
    const [m] = st.tracks.splice(i, 1);
    st.tracks.splice(j, 0, m);
    S.recalc();
    if (playingId) {
      const ni = st.tracks.findIndex((t) => t.id === playingId);
      if (ni >= 0) {
        playIdx = ni;
        st.time = ((S.tl.starts && S.tl.starts[ni]) || 0) + local;
        visualTime = st.time;
      }
    }
    syncMusic(); updateSaveUI(); updateTimer();
    savePrefsSoon();
  }

  /** 한 곡만 듣기 — 플레이리스트에서 그 곡 처음부터 */
  function playTrack(tr) {
    if (!tr) return;
    S.recalc();
    const i = st.tracks.indexOf(tr);
    const start = (S.tl.starts && S.tl.starts[i]) || 0;
    /* 고른 음악 구간 밖의 곡을 눌러도 구간 밖은 틀지 않는다 — 구간 안이면 그 곡 시작부터, 밖이면 구간 시작부터 */
    const rg = segRange();
    const inRange = start >= rg.start - 0.01 && start < rg.end - 0.02;
    if (playing && playIdx === i) { pauseAudio(); syncMusic(); return; }
    if (inRange) startPlayback(start, i);
    else startPlayback(rg.start || 0);
  }

  function syncMusic() {
    /* ---- 플레이리스트 ---- */
    const box = $('#playlistBox');
    const list = $('#playlistList');
    if (box && list) {
      box.hidden = !st.tracks.length;
      const cnt = $('#plCount');
      if (cnt) cnt.textContent = `${st.tracks.length}곡`;
      const tot = $('#plTotal');
      if (tot) tot.textContent = clock(S.tl.total || 0);
      list.innerHTML = '';
      st.tracks.forEach((tr, i) => {
        const live = playing && playIdx === i;
        const on = st.activeId === tr.id || live;
        const row = document.createElement('div');
        row.className = 'pl-row' + (on ? ' is-on' : '');
        row.innerHTML = `
          <button type="button" class="pl-main" data-play="${tr.id}" aria-label="${escapeHtml(tr.name)} ${live ? '멈춤' : '재생'}">
            <span class="pl-no">${live ? '❚❚' : i + 1}</span>
            <span class="pl-name">${escapeHtml(tr.name)}</span>
            <span class="pl-dur">${tr.duration ? clock(tr.duration) : '–'}</span>
          </button>
          <button type="button" class="pl-btn" data-mv="${tr.id}" data-dir="-1"${i === 0 ? ' disabled' : ''} aria-label="한 칸 위로">▲</button>
          <button type="button" class="pl-btn" data-mv="${tr.id}" data-dir="1"${i === st.tracks.length - 1 ? ' disabled' : ''} aria-label="한 칸 아래로">▼</button>
          <button type="button" class="pl-btn pl-rm" data-rm="${tr.id}" aria-label="${escapeHtml(tr.name)} 빼기">✕</button>`;
        list.appendChild(row);
      });
    }

    /* ---- 기본 곡 ---- */
    const wrap = $('#trackList');
    wrap.innerHTML = '';
    DEFAULT_TRACKS.forEach((t) => {
      const tr = st.tracks.find((x) => x.builtin === t.key);
      const live = !!tr && playing && st.tracks[playIdx] === tr;
      /* 방금 터치해 튼 곡(또는 담아 둔 곡)은 줄 전체를 색으로 표시한다 */
      const on = !!tr && (st.activeId === tr.id || live);
      const has = avail[t.key] !== false;
      const state = live ? '❚❚ 멈춤' : (tr ? '담김' : (has ? '＋ 담기' : '준비 중'));
      const row = document.createElement('div');
      row.className = 'track-row' + (on ? ' is-on' : '') + (live ? ' is-live' : '');
      row.innerHTML = `
        <button type="button" class="track-main" data-pick="${t.key}">
          <span class="track-ico">${t.icon || t.emoji}</span>
          <span class="track-name">${t.name}</span>
          <span class="track-state">${state}</span>
        </button>
        ${tr ? `<button type="button" class="track-cancel" data-cancel="${t.key}" aria-label="${t.name} 담기 취소">취소</button>` : ''}
        <a class="track-dl${has ? '' : ' is-off'}" href="${trackSrc[t.key] || t.src}" download="${t.name}.mp3" aria-label="${t.name} 내려받기">⬇</a>`;
      wrap.appendChild(row);
    });

    /* ---- 내 음원 (담은 곡 전체 — 기본 곡·가져온 곡 모두) ---- */
    const imp = $('#btnImport');
    const name = $('#importName');
    const sub = $('#importSub');
    const act = $('#importAction');
    if (imp && name && act) {
      const mine = st.tracks.filter((t) => !t.builtin);
      const on = !!customTrack && (st.activeId === customTrack.id || (playing && st.tracks[playIdx] === customTrack));
      imp.classList.toggle('is-done', mine.length > 0);
      imp.classList.toggle('is-on', on);
      imp.classList.toggle('is-off', mine.length > 0 && !on);
      const ico = $('#importIco');
      if (ico) ico.textContent = on ? '🎵' : (mine.length ? '🎧' : '📂');
      name.textContent = customTrack ? customTrack.name : '내 음악 가져오기';
      if (sub) {
        sub.hidden = !(mine.length > 1);
        sub.textContent = mine.length > 1 ? `내 음악 ${mine.length}곡 담김` : '';
      }
      act.textContent = mine.length ? '더 담기' : '파일 열기';
    }
    const mineEmpty = $('#mineEmpty');
    if (mineEmpty) mineEmpty.hidden = st.tracks.length > 0;
    updateSaveUI();
    refreshSegUI();
  }

  function bindTrackClicks() {
    $('#trackList').addEventListener('click', async (e) => {
      /* 담기 취소 — 이미 담은 기본곡 카드 오른쪽의 '취소' 단추.
         곡 카드(재생/멈춤)와 분리돼 있어 소리는 그대로 두고 목록에서만 뺀다. */
      const cx = e.target.closest('[data-cancel]');
      if (cx) {
        e.preventDefault();
        e.stopPropagation();
        const key = cx.dataset.cancel;
        const tr = st.tracks.find((x) => x.builtin === key);
        if (tr) {
          const nm = tr.name;
          removeTrack(tr.id);
          toast(`${nm} 뺐어요 — 되돌리기로 다시 담을 수 있어요`);
        }
        return;
      }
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
      if (busyMusic) return;
      busyMusic = true;
      try {
        await pickTrack(pick.dataset.pick);
      } finally { busyMusic = false; }
    });

    const pl = $('#playlistList');
    if (pl) {
      pl.addEventListener('click', (e) => {
        const rm = e.target.closest('[data-rm]');
        if (rm) { removeTrack(rm.dataset.rm); return; }
        const mv = e.target.closest('[data-mv]');
        if (mv) { moveTrack(mv.dataset.mv, Number(mv.dataset.dir)); return; }
        const go = e.target.closest('[data-play]');
        if (go) {
          const tr = st.tracks.find((t) => t.id === go.dataset.play);
          if (tr) { playTrack(tr); syncMusic(); syncHome(); }
        }
      });
    }
  }

  async function pickTrack(key) {
    const def = DEFAULT_TRACKS.find((t) => t.key === key);
    if (!def) return;
    /* 손가락이 닿은 바로 그 순간에 소리를 열어 둔다 — 음원을 기다린 뒤에도 바로 재생되게 */
    try { S.engine.resume(); } catch (e) { /* ignore */ }

    /* 이미 담은 곡을 다시 누르면 그 곡을 듣거나 멈춘다 */
    const existing = st.tracks.find((t) => t.builtin === key);
    if (existing) { playTrack(existing); syncMusic(); syncHome(); return; }

    let tr = builtinCache.get(key);
    if (!tr) {
      if (avail[key] === false) { toast('이 곡의 음원 파일이 아직 없어요', 'err'); return; }
      /* 음원 주소만 알면 바로 틀 수 있다 — 다섯 장짜리 파일을 다 받을 때까지
         기다리던 것을 없앴다(그 기다림에 첫 터치가 묵음이 됐다).
         소리는 <audio> 가 주소에서 바로 흘려 받는다. */
      let url = trackSrc[key] || '';
      if (!url) {
        try {
          url = await Promise.race([
            resolveTrackSrc(def).catch(() => null),
            new Promise((res) => setTimeout(() => res(def.src), 1200))
          ]) || def.src;
        } catch (e) {
          url = def.src;
        }
      }
      trackSrc[key] = url;
      tr = { id: 'd-' + key, name: def.name, builtin: key, url, duration: 0 };
      builtinCache.set(key, tr);
    }
    const first = st.tracks.length === 0;
    addTrack(tr);
    applyTrackToLook(tr, first);
    /* 한 번 톡 누르면 **바로 들린다.** 예전에는 담기만 하고
       "들으려면 한 번 더 톡" 안내만 띄워, 두 번째 터치에야 소리가 났다.
       (2026-12-10 사용자 지시 "기본음악 선택했는데 음악이 안나와서 다시 터치하니 되더라")
       ※ 내 음원 가져오기(onImportAudio)·완성 화면은 그대로 자동재생하지 않는다. */
    playTrack(tr);
    syncMusic(); syncHome();
    toast(`${tr.name} 재생할게요`);
  }

  /** 예전에 곡 이름으로 자동 채운 제목인지 알아보던 함수 (지금은 제목을 자동으로 바꾸지 않는다) */
  function isAutoTitle(text) {
    const s = String(text == null ? '' : text).trim();
    if (!s) return true;
    if (s === '나의 플레이리스트') return true;
    if (DEFAULT_TRACKS.some((d) => d.name === s)) return true;
    if (st.tracks.some((t) => !t.builtin && t.name === s)) return true;
    if (customTrack && customTrack.name === s) return true;
    return false;
  }

  /** 곡을 골라도 **제목·가수명은 건드리지 않는다.**
      제목은 사용자가 직접 고쳐 쓰는 값이라, 곡 이름으로 자동으로 바꾸지 않는다.
      (예전에는 곡을 고르면 제목이 곡 이름으로 덮어써져서 써 둔 제목이 사라졌다) */
  function applyTrackToLook(tr) {
    if (!tr) return;
    syncHome();
    savePrefs();
    draw();
  }

  /** 누른 순간 바로 소리가 나야 하니, 기다리는 동작 없이 play까지 간다.
      from은 플레이리스트 전체 시간(초) — 그 시간이 속한 곡을 찾아 그 곡 안 위치로 튼다.
      preferIdx 는 그 곡 번호를 바로 튼다 (곡 길이를 아직 몰라 시작점이 모두 0일 때,
      방금 고른 곡 대신 첫 곡이 틀어지던 것을 막는다). */
  function startPlayback(from, preferIdx) {
    if (!st.tracks.length) return;
    S.recalc();
    const rgS = segRange();
    const total = rgS.total || 0;
    /* 시작은 늘 고른 음악 구간 안에서 — 구간 밖이거나 끝에 닿았으면 구간 처음부터 */
    let t = from == null ? rgS.start : (Number(from) || 0);
    if (rgS.total > 0 && (t < rgS.start - 0.01 || t >= rgS.end - 0.02)) t = rgS.start;
    t = S.clamp(t, 0, total || 0);
    let i = -1;
    if (preferIdx != null && st.tracks[preferIdx]) {
      const ps = (S.tl.starts && S.tl.starts[preferIdx]) || 0;
      if (rgS.total <= 0 || (ps >= rgS.start - 0.01 && ps < rgS.end - 0.02)) i = preferIdx;
    }
    if (i < 0) i = trackIndexAt(t);
    if (i < 0) i = 0;
    const tr = st.tracks[i];
    if (!tr) return;
    playIdx = i;
    st.activeId = tr.id;
    const local = Math.max(0, t - ((S.tl.starts && S.tl.starts[i]) || 0));
    try { S.engine.resume(); } catch (e) { /* ignore */ }
    if (muted) S.engine.setMuted(true);
    st.time = t;
    visualTime = t;
    dragFreezeT = null;
    resetCenterSmooth();
    playing = true;
    /* 곡을 갈아 끼운다 — 소리(local)는 그 곡 안에서의 위치 */
    try { S.engine.startAt(tr.url, local); } catch (e) { console.warn('[plshop] play', e); playing = false; }
    claimAudio();
    trackStartAt = performance.now();
    if (isStageView()) startLoop();
    /* 미리보기 제목도 지금 듣는 곡 이름을 따라간다 */
    const pt = $('#previewTitle');
    if (pt && current === 'preview') pt.textContent = tr.name;
    syncPlayBtn();
    syncSoundBtn();
    syncMusic();
    syncHome();
    updateSaveUI();
    updateTimer();

    /* 다음 곡을 미리 받아 두고, 곡 길이를 확인해 영상 길이를 다시 계산 */
    const next = st.tracks[i + 1];
    if (next && next.url) S.engine.prefetch(next.url);
    ensureDuration(tr);
  }

  /* 내가 가져온 음원의 blob 주소 — 같은 파일은 한 번만 만들어 계속 쓴다.
     (되돌리기를 여러 번 해도 같은 곡에 blob 주소가 새로 쌓이지 않는다) */
  const fileUrlCache = new WeakMap();
  function fileUrlOf(file) {
    if (!file) return null;
    const hit = fileUrlCache.get(file);
    if (hit) return hit;
    let url = null;
    try { url = URL.createObjectURL(file); } catch (e) { return null; }
    fileUrlCache.set(file, url);
    return url;
  }
  /* 주소를 돌려줄 때는 기억도 같이 지운다 — 다음에 같은 파일을 다시 쓸 때 새 주소를 만들 수 있게 */
  function revokeFileUrl(file, url) {
    if (file && fileUrlCache.get(file) === url) fileUrlCache.delete(file);
    if (!url) return;
    try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
  }

  /** 곡 길이를 확실히 알아 둔다 (모르면 전체 길이가 0이 되어 다음 곡에서 멈춘다) */
  function ensureDuration(tr) {
    if (!tr || !tr.url) return Promise.resolve(0);
    if (tr.duration && isFinite(tr.duration) && tr.duration > 0) return Promise.resolve(tr.duration);
    if (tr._durTrying) return tr._durTrying;
    tr._durTrying = S.engine.load(tr.url).then((d) => {
      tr._durTrying = null;
      if (!d) return 0;
      if (Math.abs((tr.duration || 0) - d) > 0.02) {
        tr.duration = d;
        S.recalc();
        updateSaveUI();
        updateTimer();
        syncMusic();
        syncHome();
      }
      return d;
    }).catch(() => { tr._durTrying = null; return 0; });
    return tr._durTrying;
  }

  /** 다음 곡으로 — 곡이 끝났을 때 한 번만 넘어가게 잠금.
      고른 음악 구간의 끝에 닿으면: 음악 메뉴에서는 구간 처음으로 되돌아가 되풀이,
      무대(첫 화면·꾸미기)에서는 구간 끝에서 멈춘다. */
  function goNextTrack() {
    if (performance.now() - trackStartAt < 320) return;
    if (!playing) return;
    const rg = segRange();
    const nextStart = (S.tl.starts && S.tl.starts[playIdx + 1]);
    if (playIdx + 1 < st.tracks.length && nextStart != null && nextStart < rg.end - 0.02) {
      startPlayback(nextStart);
      return;
    }
    if (current === 'music') { startPlayback(rg.start); return; }
    finishPlayback(rg.end);
  }

  function finishPlayback(endT) {
    playing = false;
    try { S.engine.stop(); } catch (e) { /* ignore */ }
    const rg = segRange();
    st.time = (endT != null) ? endT : rg.end;
    visualTime = st.time;
    dragFreezeT = null;
    stopLoop();
    syncPlayBtn();
    syncMusic();
    syncHome();
    updateTimer();
    draw();
  }

  function onTrackEnded() {
    /* <audio>가 곡 끝에 닿았을 때 — 시간을 따라가는 쪽과 겹쳐 두 번 넘어가지 않게 잠금으로 막다 */
    if (!playing) return;
    goNextTrack();
  }

  function stopAudio() {
    try { S.engine.stop(); } catch (e) { /* ignore */ }
    playing = false;
    pauseAllVideos();
    playIdx = 0;
    trackStartAt = 0;
    const rg = segRange();
    st.time = rg.start || 0;
    visualTime = st.time;
    dragFreezeT = null;
    seekDragging = false;
    resetCenterSmooth();
    stopLoop();
    syncPlayBtn();
  }

  function toggleSound() {
    if (!activeTrack()) return;
    muted = !muted;
    try { S.engine.setMuted(muted); } catch (e) { /* ignore */ }
    syncSoundBtn();
    toast(muted ? '소리를 껐어요' : '소리를 켰어요');
  }

  function syncSoundBtn() {
    const b = $('#btnSound');
    if (!b) return;
    b.hidden = !st.tracks.length;
    b.textContent = muted ? '🔇' : '🔊';
    b.classList.toggle('is-off', muted);
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
  }

  async function onImportAudio(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    toast('음악을 불러오는 중…');
    let added = 0;
    let firstTr = null;
    for (const file of files) {
      if (!/^audio\//.test(file.type) && !/\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(file.name)) continue;
      try { await S.engine.resume(); } catch (err) { /* ignore */ }
      try {
        const url = fileUrlOf(file);
        if (!url) { toast('이 음원은 열 수 없어요 — 파일을 확인해 주세요', 'err'); continue; }
        const tr = { id: 'c-' + S.uid(), name: S.prettyName(file.name), builtin: null, url, objectUrl: true, duration: 0, file };
        const first = st.tracks.length === 0;
        customTrack = tr;
        addTrack(tr);
        applyTrackToLook(tr, first);
        syncMusic(); syncHome();
        draw();
        /* 곡 길이는 듣는 중인 소리를 건드리지 않고 따로 알아본다.
           열 수 없는(깨진) 파일은 길이가 0으로 나온다 — 목록에서 빼고 알린다 */
        const dur = await ensureDuration(tr);
        if (!(dur > 0)) {
          removeTrack(tr.id);
          syncMusic(); syncHome(); draw();
          toast('이 음원은 열 수 없어요 — 파일을 확인해 주세요', 'err');
          continue;
        }
        if (!firstTr) firstTr = tr;
        added++;
      } catch (err) {
        console.warn('[plshop] import audio', err);
        toast('이 음악 파일은 열 수 없어요', 'err');
      }
    }
    syncMusic();
    /* 가져온 곡도 **담기만** 한다 — 저장하자마자 자동재생되지 않게 (사용자 지시) */
    if (added) setMusicTab('mine');
    if (added) toast(`${added === 1 ? firstTr.name : added + '곡'} 플레이리스트에 담았어요`);
    if (added) savePrefs();
  }

  /* ============================================================
     3. 가사 업로드
     ============================================================ */
  function bindLyrics() {
    $('#btnLyricsOk').addEventListener('click', () => { syncHome(); showView('home'); });
    $('#srtInput').addEventListener('change', onSrtFile);

    $('#btnAiPrompt').addEventListener('click', openAi);

    /* 가사 색 — 흰색(기본)·노랑주황 등. 한 줄이든 두 줄이든, 저장 영상에도 그대로 */
    $('#lyricColorChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lycolor]');
      if (!b) return;
      st.els.lyrics.color = b.dataset.lycolor;
      syncLyricColor();
      draw();
      savePrefs();
    });
    /* 첫째 줄 / 둘째 줄 탭 — 아래 색 칩은 한 줄만 보여 준다 */
    const lyTabs = $('#lyColorTabs');
    if (lyTabs) lyTabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lyline]');
      if (!b) return;
      setLyColorTab(Number(b.dataset.lyline));
    });
    /* 둘째 줄 색 — '첫째 줄과 같게'면 color2 를 비워 둔다 */
    const lyChips2 = $('#lyricColorChips2');
    if (lyChips2) lyChips2.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lycolor]');
      if (!b) return;
      const v = b.dataset.lycolor;
      st.els.lyrics.color2 = (v === 'same') ? null : v;
      syncLyricColor();
      draw();
      savePrefs();
    });
    $('#btnAiClose').addEventListener('click', () => closeModal('aiModal'));
    /* 프롬프트는 두 가지 — 각 카드의 복사 단추가 자기 칸을 복사한다 */
    $$('.apc-copy').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ta = $('#' + btn.dataset.copy);
        const ok = await S.copyText(ta ? ta.value : '');
        toast(ok ? '프롬프트를 복사했어요' : '복사하지 못했어요', ok ? '' : 'err');
      });
    });
    PROMPTS.forEach((p) => {
      const ta = $('#' + p.id);
      if (ta) ta.addEventListener('input', savePromptSoon);
    });

    /* 가사 수정 — 기본 가사 코드(SRT)로 보여 주고 고쳐서 저장 */
    $('#btnLyricEdit').addEventListener('click', openLyricEdit);
    $('#btnLyricEditClose').addEventListener('click', () => closeModal('lyricEditModal'));
    $('#btnLyricEditCancel').addEventListener('click', () => closeModal('lyricEditModal'));
    $('#btnLyricEditSave').addEventListener('click', saveLyricEdit);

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
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(PROMPT_KEY) || 'null'); } catch (e) { saved = null; }
    PROMPTS.forEach((p, i) => {
      const ta = $('#' + p.id);
      if (!ta) return;
      const v = saved && typeof saved[i] === 'string' ? saved[i] : p.text;
      ta.value = v;
    });
    openModal('aiModal');
  }

  /* 고쳐 쓴 프롬프트는 기억해 둔다 (다음에 열면 그대로) */
  let promptTimer = 0;
  function savePromptSoon() {
    clearTimeout(promptTimer);
    promptTimer = setTimeout(() => {
      try {
        localStorage.setItem(PROMPT_KEY, JSON.stringify(PROMPTS.map((p) => {
          const ta = $('#' + p.id);
          return ta ? ta.value : p.text;
        })));
      } catch (e) { /* ignore */ }
    }, 400);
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
      savePrefs();
      toast(`${cues.length}줄 가사를 올렸어요`);
    } catch (err) {
      console.warn('[plshop] srt', err);
      toast('가사 파일을 읽지 못했어요', 'err');
    }
  }

  /* 가사 색 탭 — 첫째 줄/둘째 줄을 바꿔 가며 한 줄의 칩만 보여 준다 */
  function setLyColorTab(n) {
    lyColorTab = Number(n) === 2 ? 2 : 1;
    syncLyricColor();
  }

  /* 글꼴·색상 시트의 두 갈래 — 글꼴 / 가사 (같은 크기의 시트에서 화면만 바뀐다) */
  function setStyleTab(name) {
    styleTab = name === 'lyric' ? 'lyric' : 'font';
    $$('#styleTabs [data-stab]').forEach((b) => {
      const on = b.dataset.stab === styleTab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const f = $('#paneStyleFont');
    const l = $('#paneStyleLyric');
    if (f) f.hidden = styleTab !== 'font';
    if (l) l.hidden = styleTab !== 'lyric';
    const body = $('#view-style .view-body');
    if (body) body.scrollTop = 0;
    /* 가사 탭에서는 미리보기에 첫 가사를 띄워 둔다 (크기·색이 바로 보이게) */
    draw();
  }

  function syncLyricColor() {
    /* '기본'(auto) 이면 줄 수에 따라 노랑/흰색이 자동으로 갈린다 — 칩도 '기본'이 켜진다 */
    const auto = isLyricAuto();
    const cur = String((st.els.lyrics && st.els.lyrics.color) || '#FFFFFF').toUpperCase();
    $$('#lyricColorChips [data-lycolor]').forEach((b) => {
      const v = String(b.dataset.lycolor);
      const on = v === LY_AUTO ? auto : (!auto && v.toUpperCase() === cur);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    /* 둘째 줄 칩 — color2 가 없으면 '첫째 줄과 같게'.
       기본(auto) 에서는 둘째 줄이 언제나 흰색이라 '흰색' 칩을 켠다 */
    const raw2 = st.els.lyrics && st.els.lyrics.color2;
    const cur2 = raw2 ? String(raw2).toUpperCase() : (auto ? '#FFFFFF' : 'SAME');
    $$('#lyricColorChips2 [data-lycolor]').forEach((b) => {
      const v = String(b.dataset.lycolor);
      const on = v === 'same' ? cur2 === 'SAME' : v.toUpperCase() === cur2;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    /* 탭도 현재 상태에 맞춘다 */
    const t1 = $('#lyTab1');
    const t2 = $('#lyTab2');
    if (t1) { t1.classList.toggle('is-on', lyColorTab === 1); t1.setAttribute('aria-selected', lyColorTab === 1 ? 'true' : 'false'); }
    if (t2) { t2.classList.toggle('is-on', lyColorTab === 2); t2.setAttribute('aria-selected', lyColorTab === 2 ? 'true' : 'false'); }
    const c1 = $('#lyricColorChips');
    const c2 = $('#lyricColorChips2');
    if (c1) c1.hidden = lyColorTab !== 1;
    if (c2) c2.hidden = lyColorTab !== 2;
  }

  /* 노래방 색 — 자막 스타일에서 '노래방 자막'을 골랐을 때만 그 줄이 열린다 */
  function syncKaraokeColor() {
    const box = $('#karaokeColorSection');
    const show = lyricAnim() === 'karaoke';
    if (box) box.hidden = !show;
    const cur = String(karaokeColor()).toUpperCase();
    $$('#karaokeColorChips [data-kcolor]').forEach((b) => {
      const on = String(b.dataset.kcolor).toUpperCase() === cur;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function syncLyrics() {
    syncLyricColor();
    document.body.classList.toggle('has-lyrics', st.cues.length > 0);
    const box = $('#lyricStatus');
    const edit = $('#btnLyricEdit');
    const has = st.cues.length > 0;
    if (has) {
      box.hidden = false;
      box.classList.add('is-on');
      box.innerHTML = `<b>✓ ${escapeHtml(st.cueName || '가사')} (${st.cues.length}줄)</b>`
        + '<span class="ls-hint">크기·색·자막 스타일은 오른쪽 글꼴·색상(AA) 메뉴에서 바꿔요</span>';
      $('#btnSrtUpload').classList.add('is-done');
      edit.hidden = false;
    } else {
      box.hidden = true;
      box.classList.remove('is-on');
      box.textContent = '';
      $('#btnSrtUpload').classList.remove('is-done');
      edit.hidden = true;
    }
    /* 크기·색·자막 스타일은 가사를 올리기 전에도 미리 맞춰 둘 수 있게 늘 그대로 둔다
       (가사가 없을 때는 맨 위에 짧은 안내 한 줄만) */
    const hint = $('#lyricStyleHint');
    if (hint) hint.hidden = has;
    syncAnim();
  }

  /* 가사 수정 — 줄마다 입력칸(텍스트박스)으로 보여 준다 */
  function openLyricEdit() {
    if (!st.cues.length) { toast('먼저 가사를 올려 주세요', 'err'); return; }
    const rows = $('#lyricRows');
    rows.innerHTML = '';
    st.cues.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'lyric-row';
      const ko = String(c.ko || c.en || '');
      row.innerHTML = `<span class="ly-time">${i + 1} · ${clock(c.start)} → ${clock(c.end)}</span>
        <textarea rows="2" data-i="${i}" spellcheck="false" aria-label="${i + 1}번째 가사">${escapeHtml(ko)}</textarea>`;
      if (c.en && c.ko) {
        const en = document.createElement('input');
        en.type = 'text';
        en.className = 'ly-en';
        en.dataset.i = String(i);
        en.dataset.en = '1';
        en.value = c.en;
        en.setAttribute('spellcheck', 'false');
        en.setAttribute('aria-label', `${i + 1}번째 영어 가사`);
        row.appendChild(en);
      }
      rows.appendChild(row);
    });
    openModal('lyricEditModal');
  }

  function saveLyricEdit() {
    if (!st.cues.length) { closeModal('lyricEditModal'); return; }
    const next = st.cues.map((c) => ({ start: c.start, end: c.end, lines: (c.lines || []).slice(), ko: c.ko || '', en: c.en || '' }));
    $$('#lyricRows [data-i]').forEach((el) => {
      const i = Number(el.dataset.i);
      if (!next[i]) return;
      if (el.dataset.en) next[i].en = el.value.trim();
      else next[i].ko = el.value.trim();
    });
    /* 고친 글자를 원래 줄 순서에 다시 끼워 넣는다 (SRT에 쓴 순서 유지) */
    next.forEach((c) => { c.lines = L.rebuildLines(c, c.ko, c.en); });
    if (!next.some((c) => (c.ko || '').trim() || (c.en || '').trim())) {
      toast('가사가 비었어요. 한 줄이라도 적어 주세요.', 'err');
      return;
    }
    st.cues = next;
    if (!st.cueName) st.cueName = '가사';
    closeModal('lyricEditModal');
    syncLyrics();
    syncHome();
    draw();
    savePrefs();
    toast(`${next.length}줄 가사를 고쳤어요`);
  }

  /* ============================================================
     4. 효과
     ============================================================ */
  function bindEffect() {
    $('#effectGrid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-fx]');
      if (!b) return;
      const k = b.dataset.fx;
      if (k === 'none') {
        st.fx.kinds = [];
      } else {
        /* 여러 개를 함께 켤 수 있다 — 누를 때마다 켜고 끈다 */
        const cur = fxKindsNow().slice();
        const i = cur.indexOf(k);
        if (i >= 0) cur.splice(i, 1); else cur.push(k);
        st.fx.kinds = cur;
      }
      st.fx.kind = st.fx.kinds[0] || 'none';   // 예전 필드도 같이 맞춰 둔다
      syncEffect();
      syncHome();
      draw();
      savePrefs();
    });
    $('#fxAmount').addEventListener('input', (e) => {
      st.fx.amount = S.clamp(Number(e.target.value) / 100, 0, 1);
      $('#fxAmountVal').textContent = Math.round(st.fx.amount * 100) + '%';
      draw();
      savePrefsSoon();
    });
    /* 속도 — 모든 효과의 움직임에 같이 적용 */
    $('#fxSpeed').addEventListener('input', (e) => {
      st.fx.speed = S.clamp(Number(e.target.value) / 100, 0.3, 2.5);
      $('#fxSpeedVal').textContent = st.fx.speed.toFixed(1) + '×';
      draw();
      savePrefsSoon();
    });
    /* 굵기(크기) — 모든 효과의 알갱이 크기에 같이 적용 */
    $('#fxSize').addEventListener('input', (e) => {
      st.fx.size = S.clamp(Number(e.target.value) / 100, 0.4, 2.2);
      $('#fxSizeVal').textContent = Math.round(st.fx.size * 100) + '%';
      draw();
      savePrefsSoon();
    });
    $('#btnEffectOk').addEventListener('click', () => { syncHome(); showView('home'); });
  }

  const FX_KEYS = ['snow', 'petal', 'rain', 'star', 'sparkle', 'bokeh'];
  const FX_LABEL = { snow: '하얀 눈', petal: '꽃잎', rain: '비', star: '별빛', sparkle: '반짝이', bokeh: '따뜻한 빛망울' };
  /* 지금 켜 둔 효과 목록 (예전 저장처럼 kind 하나짜리도 읽는다) */
  function fxKindsNow() {
    let list = st.fx && st.fx.kinds;
    if (!Array.isArray(list)) {
      const one = st.fx && st.fx.kind;
      list = (one && one !== 'none') ? [one] : [];
    }
    return list.filter((k) => FX_KEYS.indexOf(k) >= 0);
  }
  function fxLabel() {
    const kinds = fxKindsNow();
    if (!kinds.length) return '없음';
    return kinds.map((k) => FX_LABEL[k] || k).join(' + ');
  }

  function syncEffect() {
    const kinds = fxKindsNow();
    $$('#effectGrid [data-fx]').forEach((b) => {
      const k = b.dataset.fx;
      const on = k === 'none' ? kinds.length === 0 : kinds.indexOf(k) >= 0;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const pct = Math.round((st.fx.amount == null ? 0.6 : st.fx.amount) * 100);
    const range = $('#fxAmount');
    if (range) range.value = String(pct);
    const val = $('#fxAmountVal');
    if (val) val.textContent = pct + '%';
    const spd = st.fx.speed == null ? 1 : st.fx.speed;
    const sr = $('#fxSpeed');
    if (sr) sr.value = String(Math.round(spd * 100));
    const sv = $('#fxSpeedVal');
    if (sv) sv.textContent = Number(spd).toFixed(1) + '×';
    const sz = st.fx.size == null ? 1 : st.fx.size;
    const zr = $('#fxSize');
    if (zr) zr.value = String(Math.round(sz * 100));
    const zv = $('#fxSizeVal');
    if (zv) zv.textContent = Math.round(sz * 100) + '%';
  }

  /* ============================================================
     5. 이퀄라이저 (따로 뺀 메뉴)
     ============================================================ */
  function bindEq() {
    /* 이퀄 크기는 슬라이더가 아니라 미리보기 테두리를 끌어 맞춘다 (st.els.eq.scale) */
    /* 파형 크기 — 막대·파형의 높이만 키우고 줄인다 */
    $('#eqAmpRange').addEventListener('input', (e) => {
      st.eq.amp = S.clamp(Number(e.target.value) / 100, 0.4, 2);
      $('#eqAmpVal').textContent = Math.round(st.eq.amp * 100) + '%';
      draw();
      savePrefsSoon();
    });
    freezeWhileDrag($('#eqAmpRange'));
    /* 이퀄 색 */
    $('#eqColorChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-eqcolor]');
      if (!b) return;
      st.eq.color = b.dataset.eqcolor;
      syncEq();
      syncHome();
      draw();
      savePrefs();
    });
    $('#btnEqOk').addEventListener('click', () => { syncHome(); showView('home'); });
  }

  /* ============================================================
     템플릿 5종 — 2026-12-09 사용자 요청
     "사진탭 위에 템플릿 ... 글자와 이퀄 만 보고 넣어주고 / 비율상관없이 상단·가운데·좌측 /
      템플릿은 버튼으로 터치하듯"
     · 바뀌는 것은 **글자(제목·소제목·추가글자)와 이퀄라이저** 뿐이다. 사진·음악·가사·효과는 그대로.
     · 항목마다 글꼴(el.font)·정렬(el.align)·자간(el.tracking)을 따로 가질 수 있다(예외 허용).
     · 위치는 모두 정규화 좌표라 9:16·4:5·16:9·1:1 어디서나 안전한 자리에 들어간다.
     ============================================================ */
  const TEMPLATES = [
    {
      key: 'daily',
      name: '데일리 굿바이브',
      desc: '가운데 강조',
      title: { text: 'DAILY\nGOOD VIBES', x: 0.5, y: 0.455, scale: 1.16, color: '#FFFFFF', font: 'anton' },
      sub: { text: 'MADE FOR THE GOOD DAYS !', x: 0.5, y: 0.285, scale: 0.46, color: '#FFFFFF', font: 'playfair', italic: true, tracking: 0.09 },
      extras: [
        { text: 'Blue rain', x: 0.5, y: 0.165, scale: 0.38, color: '#FFFFFF', font: 'playfair', italic: true, capsule: true },
        { text: 'A little sunshine to brighten up your everyday\nSlow moments that make everything feel a little lighter\nGood vibes for wherever the day takes you', x: 0.5, y: 0.79, scale: 0.34, color: '#FFFFFF', font: 'pretendard' }
      ],
      eq: { style: 'line', color: 'white', x: 0.5, y: 0.678, scale: 0.5 }
    },
    {
      key: 'newyork',
      name: '뉴욕 스노우',
      desc: '세리프 가운데',
      title: { text: 'New York', x: 0.5, y: 0.435, scale: 1.10, color: '#FFFFFF', font: 'playfair', tracking: 0.01 },
      sub: { text: 'in the snow', x: 0.5, y: 0.53, scale: 0.95, color: '#FFFFFF', font: 'playfair' },
      extras: [],
      eq: { style: 'pc_center', color: 'white', x: 0.5, y: 0.638, scale: 0.45 }
    },
    {
      key: 'workday',
      name: '워크데이 그루브',
      desc: '좌측 정렬',
      title: { text: 'WORK\nDAY\nGROOVE', x: 0.085, y: 0.315, scale: 1.08, color: '#FFD400', font: 'archivo', align: 'left' },
      sub: { text: '', x: 0.085, y: 0.10, scale: 0.5, color: '#FFFFFF', font: 'archivo', align: 'left' },
      extras: [
        { text: 'Morning rides through city streets, coffee in hand,\nsunlight between tall buildings, and a smooth city groove\nstarting the day with calm energy and quiet momentum.', x: 0.085, y: 0.685, scale: 0.38, color: '#FFFFFF', font: 'pretendard', align: 'left' }
      ],
      eq: { style: 'heartbeat', color: 'white', x: 0.235, y: 0.545, scale: 0.36 }
    },
    {
      key: 'christmas',
      name: '크리스마스 감성',
      desc: '손글씨 가운데',
      title: { text: 'We\nWish\nYou a Very\nMerry Christmas', x: 0.5, y: 0.45, scale: 0.88, color: '#FFFCF4', font: 'caveat' },
      sub: { text: '', x: 0.5, y: 0.30, scale: 0.5, color: '#FFFFFF', font: 'caveat' },
      extras: [
        { text: 'Blue rain', x: 0.5, y: 0.115, scale: 0.36, color: '#FFF7E8', font: 'caveat' },
        { text: 'Soft jazz, warm coffee, and snow outside the window\nA quiet morning to slow down and breathe\nCozy music for reading, working, and resting', x: 0.5, y: 0.875, scale: 0.32, color: '#FFFFFF', font: 'pretendard' }
      ],
      eq: { style: 'line', color: 'white', x: 0.5, y: 0.808, scale: 0.44 }
    },
    {
      key: 'playlist',
      name: '플레이리스트 인 시드',
      desc: '상단 집중',
      title: { text: 'PLAYLIST', x: 0.5, y: 0.185, scale: 1.12, color: '#FFFFFF', font: 'playfair', tracking: 0.12 },
      sub: { text: 'IN SYD', x: 0.5, y: 0.272, scale: 0.66, color: '#FFFFFF', font: 'playfair', tracking: 0.10 },
      extras: [
        { text: '나의 플레이리스트\n- 플리 공방 -', x: 0.5, y: 0.365, scale: 0.42, color: '#FFFFFF', font: 'playfair' }
      ],
      eq: { style: 'bars', color: 'white', x: 0.5, y: 0.70, scale: 0.44 }
    }
  ];

  /** 글자 하나에 템플릿 값을 넣는다 — 정하지 않은 서식은 지워서 전역 값을 따르게 한다 */
  function setTemplateEl(el, src) {
    if (!el || !src) return;
    el.text = src.text == null ? '' : String(src.text);
    el.x = src.x == null ? 0.5 : src.x;
    el.y = src.y == null ? 0.5 : src.y;
    el.scale = src.scale == null ? 1 : src.scale;
    el.color = src.color || '#FFFFFF';
    if (src.font) el.font = src.font; else delete el.font;
    if (src.align && src.align !== 'center') el.align = src.align; else delete el.align;
    if (src.italic) el.italic = true; else delete el.italic;
    if (typeof src.tracking === 'number') el.tracking = src.tracking; else delete el.tracking;
    if (src.capsule) el.capsule = true; else delete el.capsule;
  }

  /** 템플릿에 쓰이는 글꼴을 미리 받아 둔다 (처음 눌렀을 때 다른 글씨체로 깜빡이지 않게) */
  function warmTemplateFonts(tpl) {
    if (!document.fonts || !document.fonts.load) return;
    const text = collectText() || 'DAILY GOOD VIBES We Wish You a Very Merry Christmas Playlist New York';
    const keys = [];
    ['title', 'sub'].forEach((k) => { if (tpl[k] && tpl[k].font) keys.push(tpl[k].font); });
    (tpl.extras || []).forEach((x) => { if (x.font) keys.push(x.font); });
    keys.forEach((k) => {
      const f = R().FONT[k];
      if (!f) return;
      try {
        const p = document.fonts.load(`${f.weight} 40px ${f.family}`, text);
        if (p && p.catch) p.catch(() => {});
      } catch (e) { /* ignore */ }
    });
  }

  /** 템플릿 하나를 누를 때 — 글자·이퀄만 바꾸고 사진은 손대지 않는다 */
  function applyTemplate(tpl) {
    if (!tpl) return;
    warmTemplateFonts(tpl);
    setTemplateEl(st.els.title, tpl.title);
    setTemplateEl(st.els.sub, tpl.sub);
    /* 추가 글자 — 앞서 템플릿이 넣은 줄만 걸어 내고, 사용자가 T+ 로 직접 넣은 글자·직접 고쳐 쓴 글자는 그대로 둔다 */
    const mine = (st.extras || []).filter((x) => x && !x.fromTpl);
    st.extras = mine.concat((tpl.extras || []).map((src) => {
      const ex = { id: S.uid(), text: '', x: 0.5, y: 0.5, scale: 1, color: '#FFFFFF', fromTpl: tpl.key };
      setTemplateEl(ex, src);
      return ex;
    }));
    /* 이퀄라이저 — 모양·색·위치·크기 */
    if (tpl.eq) {
      st.eq.style = tpl.eq.style;
      st.eq.color = tpl.eq.color || 'white';
      eqChosen = true;
      st.els.eq.x = tpl.eq.x == null ? 0.5 : tpl.eq.x;
      st.els.eq.y = tpl.eq.y == null ? 0.5 : tpl.eq.y;
      st.els.eq.scale = tpl.eq.scale == null ? 1 : tpl.eq.scale;
      if (typeof tpl.eq.amp === 'number') st.eq.amp = tpl.eq.amp;
    }
    st.template = tpl.key;
    titleAuto = false;
    editingExtraId = null;
    setSel(null);
    syncTextFields();
    syncHome();
    syncEq();
    syncTemplates();
    draw();
    savePrefs();
    preloadFontsSoon();
    toast(mine.length
      ? `‘${tpl.name}’ 템플릿을 넣었어요 · 직접 넣은 글자 ${mine.length}개는 그대로 뒀어요`
      : `‘${tpl.name}’ 템플릿을 넣었어요`);
  }

  function syncTemplates() {
    $$('#templateChips [data-tpl]').forEach((b) => {
      b.classList.toggle('is-on', b.dataset.tpl === st.template);
    });
  }

  function bindTemplate() {
    const grid = $('#templateChips');
    if (!grid) return;
    grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tpl]');
      if (!b) return;
      const tpl = TEMPLATES.find((x) => x.key === b.dataset.tpl);
      if (tpl) applyTemplate(tpl);
    });
    const ok = $('#btnTemplateOk');
    if (ok) ok.addEventListener('click', () => { syncHome(); showView('home'); });
  }

  /* ============================================================
     미리보기
     ============================================================ */
  function openPreview() {
    syncTextFields();
    syncFonts();
    syncEq();
    syncAnim();
    syncOpacity();
    updateSaveUI();
    showView('preview');
    setSel(selId || null);
    if (!st.tracks.length) toast('2. 음악에서 노래를 먼저 골라 주세요');
  }

  /* 미리보기 조절 — 배경 투명도(위 오른쪽) · 이퀄라이저 크기(이퀄라이저 메뉴) */
  function syncOpacity() {
    const pct = S.clamp(Math.round((st.bg.opacity == null ? 1 : st.bg.opacity) * 100), 20, 100);
    const op = $('#opacityRange');
    const ov = $('#opacityVal');
    if (op) {
      op.value = String(pct);
      op.style.setProperty('--op-fill', Math.round(((pct - 20) / 80) * 100) + '%');
    }
    if (ov) ov.textContent = pct + '%';
  }

  /* 슬라이더를 만지는 동안에는 화면 시간을 멈춰 배경이 떨리지 않게 한다 */
  function freezeWhileDrag(range) {
    if (!range) return;
    const start = () => { dragFreezeT = nowT(); };
    const end = () => { dragFreezeT = null; draw(); };
    range.addEventListener('pointerdown', start);
    range.addEventListener('touchstart', start, { passive: true });
    ['pointerup', 'pointercancel', 'touchend', 'blur'].forEach((ev) => range.addEventListener(ev, end));
    range.addEventListener('change', end);
  }

  function bindPreview() {
    $('#btnPreviewBack').addEventListener('click', () => { showView('home', false); });
    /* 글꼴·색상 시트 — 뒤로 / 확인 (다른 시트와 같은 방식) */
    $('#btnStyleBack').addEventListener('click', () => { showView('home', false); });
    $('#btnStyleOk').addEventListener('click', () => { syncHome(); showView('home'); });
    /* 글꼴·색상 안의 두 갈래 — 글꼴 / 가사 (같은 시트에서 내용만 바뀐다) */
    const styleTabs = $('#styleTabs');
    if (styleTabs) styleTabs.addEventListener('click', (e) => {
      const b = e.target.closest('[data-stab]');
      if (!b) return;
      setStyleTab(b.dataset.stab);
    });
    /* 노래방 자막 — 채워지는 글자 색 (노래방을 골랐을 때만 보인다) */
    const kChips = $('#karaokeColorChips');
    if (kChips) kChips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kcolor]');
      if (!b) return;
      st.els.lyrics.karaokeColor = b.dataset.kcolor;
      syncKaraokeColor();
      draw();
      savePrefs();
    });
    $('#btnAddText').addEventListener('click', addExtra);

    /* 투명도 슬라이더는 위 오른쪽(홈)으로 옮겼다 — 아래 꾸미기 화면에는 두지 않는다 */

    $('#fontChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-font]');
      if (!b) return;
      applyFont(b.dataset.font);
    });
    $('#eqChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-eq]');
      if (!b) return;
      st.eq.style = b.dataset.eq;
      eqChosen = true;
      syncEq();
      syncHome();
      draw();
      savePrefs();
    });
    $('#animChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-anim]');
      if (!b) return;
      st.anim = animName(b.dataset.anim);
      syncAnim();
      draw();
      savePrefs();
      /* 노래방을 고르면 방금 열린 '노래방 색상' 줄이 바로 보이게 시트 안을 스크롤한다 */
      if (st.anim === 'karaoke') {
        const kc = $('#karaokeColorSection');
        if (kc && !kc.hidden) { try { kc.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (err) { /* ignore */ } }
      }
    });
    /* 가사 크기 — 한국어·영어를 따로. 끌어 보면 미리보기에 바로 보이고,
       손을 떼면 저장한다 (미리보기·저장 영상이 같은 값을 쓴다) */
    const onSize = (which) => (e) => {
      const v = S.clamp(Number(e.target.value) || LYRIC_PT_DEF, LYRIC_PT_MIN, LYRIC_PT_MAX);
      if (which === 'ko') { st.lyricPtKo = v; st.lyricPt = v; }
      else st.lyricPtEn = v;
      syncAnim();
      draw();
    };
    const bindSize = (sel, which) => {
      const el = $(sel);
      if (!el) return;
      el.addEventListener('input', onSize(which));
      el.addEventListener('change', () => savePrefs());
    };
    bindSize('#lyKoRange', 'ko');
    bindSize('#lyEnRange', 'en');

    /* 글자 고치기 팝업 */
    $('#btnTextClose').addEventListener('click', () => { editingExtraId = null; closeModal('textModal'); });
    $('#btnTextCancel').addEventListener('click', () => { editingExtraId = null; closeModal('textModal'); });
    $('#btnTextSave').addEventListener('click', saveTextEdit);
    $('#btnTextDelete').addEventListener('click', deleteEditingText);
  }

  /* 제목·가수 칸을 내용 높이에 맞춰 늘린다 (엔터로 여러 줄) */
  function growField(ta) {
    if (!ta || ta.tagName !== 'TEXTAREA') return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(160, Math.max(38, ta.scrollHeight)) + 'px';
  }

  /* ---------- 팬줌 — 미리보기 위(비율 막대 아래) 단추 + 팝업 ----------
     끄기 / 기본(느린 팬줌) / 오른쪽 팬줌 / 왼쪽 팬줌.
     움직임의 속도는 언제나 지금 사진 길이(4·8·10초)에 맞춰 한 장이 보이는 동안
     처음부터 끝까지 완주한다 (미리보기·MP4 저장이 같은 그림). */
  const PZ_MODES = ['off', 'in', 'right', 'left'];
  const PZ_LABEL = { off: '끄기', in: '기본', right: '오른쪽', left: '왼쪽' };
  let pzOpen = false;

  function panMode() {
    const m = st.bg && st.bg.panMode;
    return PZ_MODES.indexOf(m) >= 0 ? m : 'off';
  }

  function syncPanZoom() {
    const m = panMode();
    const b = $('#btnPanZoom');
    if (b) {
      b.classList.toggle('is-on', m !== 'off');
      b.setAttribute('aria-pressed', m !== 'off' ? 'true' : 'false');
      b.setAttribute('aria-expanded', pzOpen ? 'true' : 'false');
      b.setAttribute('aria-label', `팬줌 — ${m === 'off' ? '끄기' : PZ_LABEL[m]}`);
    }
    const label = $('#pzLabel');
    if (label) label.textContent = m === 'off' ? '팬줌' : PZ_LABEL[m];
    $$('#pzPop .pz-opt').forEach((o) => o.setAttribute('aria-checked', o.dataset.pz === m ? 'true' : 'false'));
  }

  function togglePzPop(open) {
    const pop = $('#pzPop');
    if (!pop) return;
    pzOpen = (open == null) ? pop.hidden : !!open;
    pop.hidden = !pzOpen;
    syncPanZoom();
  }

  function setPanMode(mode) {
    const m = PZ_MODES.indexOf(mode) >= 0 ? mode : 'off';
    st.bg.panMode = m;
    st.bg.kenBurns = false;    // 릴스는 panMode 하나로만 움직인다
    panZoom = m !== 'off';
    syncPanZoom();
    setSel(selId || 'title');
    updateSelHandles();
    draw();
    savePrefs();
    const msg = {
      off: '팬줌을 껐어요 — 사진이 가만히 있어요',
      in: '기본 팬줌 — 사진 길이에 맞춰 천천히 커져요',
      right: '오른쪽 팬줌 — 사진 길이에 맞춰 오른쪽으로 흘러요',
      left: '왼쪽 팬줌 — 사진 길이에 맞춰 왼쪽으로 흘러요'
    }[m];
    toast(msg);
  }

  /* 글꼴을 바꿀 때 글자가 튀지 않게 — 쓸 글자를 먼저 받아 두고 그린다 */
  function collectText() {
    const out = [st.els.title.text, st.els.sub.text];
    (st.extras || []).forEach((x) => out.push(x.text));
    return out.filter(Boolean).join(' ').trim();
  }
  let fontWarmKey = '';
  let fontWarmTimer = 0;
  function preloadFontsSoon() { clearTimeout(fontWarmTimer); fontWarmTimer = setTimeout(preloadFontsForText, 250); }
  function preloadFontsForText() {
    if (!document.fonts || !document.fonts.load) return;
    const text = collectText();
    if (!text) return;
    if (text === fontWarmKey) return;
    fontWarmKey = text;
    Object.keys(R().FONT).forEach((k) => {
      const f = R().FONT[k];
      try {
        const p = document.fonts.load(`${f.weight} 40px ${f.family}`, text);
        if (p && p.catch) p.catch(() => {});
      } catch (e) { /* ignore */ }
    });
  }
  async function applyFont(next) {
    const f = R().FONT[next];
    if (!f) return;
    /* 템플릿이 항목별로 정해 둔 글꼴이 있는지 — 있으면 같은 글꼴을 골라도 전체에 적용되게 */
    const ownFonts = ['title', 'sub', 'lyrics'].some((k) => st.els[k] && st.els[k].font)
      || (st.extras || []).some((x) => x.font);
    if (next === st.font && !ownFonts) return;
    const text = collectText();
    if (document.fonts && document.fonts.load && text) {
      try {
        await Promise.race([
          document.fonts.load(`${f.weight} 40px ${f.family}`, text),
          new Promise((r) => setTimeout(r, 800))
        ]);
      } catch (e) { /* ignore */ }
    }
    st.font = next;
    /* 글꼴 메뉴에서 전체 글꼴을 새로 고르면 템플릿의 항목별 글꼴은 지운다 — 모두 이 글꼴로 */
    ['title', 'sub', 'lyrics'].forEach((k) => { if (st.els[k]) delete st.els[k].font; });
    (st.extras || []).forEach((x) => { delete x.font; });
    syncFonts();
    draw();
    savePrefs();
  }

  function startLoop() {
    if (rafId) return;
    /* 멈춰 있으면 그 프레임만 그리고 끝 — 매 프레임 캔버스 전체를 다시 그리지 않는다 (발열·배터리) */
    if (!playing) { draw(); return; }
    lastFrameAt = 0;
    visualTime = st.time || 0;
    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      const fps = 30;
      if (now - lastFrameAt < 1000 / fps) return;
      lastFrameAt = now;
      if (playing) advancePlayback();
      /* 선택한 글자의 점선박스는 첫 화면·미리보기 어디서나, 재생 중에도 보인다 */
      const showSel = !!selId && isStageView(current);
      R().showSel = showSel;
      const tag = $('#selTag');
      if (tag) tag.hidden = !showSel;
      draw();
      updateTimer();
      if (!playing) stopLoop();
    };
    rafId = requestAnimationFrame(tick);
  }

  /** 재생 중 시간 따라가기 — 곡이 끝나면 다음 곡으로, 고른 구간 끝에 닿으면 되풀이/멈춤 */
  function advancePlayback() {
    /* 시간바를 손가락으로 끄는 동안에는 화면 시간을 손가락에 맡긴다
       (소리는 그대로 흐르고, 손을 떼면 그 자리로 옮긴다) */
    if (seekDragging) { visualTime = st.time; return; }
    const tr = st.tracks[playIdx];
    if (!tr) { playing = false; return; }
    const starts = S.tl.starts || [];
    const local = Math.max(0, S.engine.currentTime() || 0);
    const dur = tr.duration || 0;
    const abs = (starts[playIdx] || 0) + (dur ? Math.min(local, dur) : local);
    const rg = segRange();
    /* 고른 음악 구간의 끝 — 음악 메뉴에서 듣는 중이면 구간 처음부터 되풀이 */
    if (rg.total > 0 && abs >= rg.end - 0.03) {
      if (current === 'music') { startPlayback(rg.start); return; }
      finishPlayback(rg.end);
      return;
    }
    st.time = Math.max(rg.start, abs);
    /* 곡 길이를 모르면(0) 끝을 판단하지 않는다 — 전체 길이 기준으로 멈춰 버리지 않게 */
    if (dur > 0 && local >= dur - 0.08) {
      const nextStart = starts[playIdx + 1];
      if (playIdx + 1 < st.tracks.length && nextStart != null && nextStart < rg.end - 0.02) { goNextTrack(); return; }
      if (current === 'music') { startPlayback(rg.start); return; }
      finishPlayback(rg.end);
      return;
    }
    visualTime = st.time;
  }

  function stopLoop() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  /* 무대(첫화면·미리보기)가 아닌 화면에서도 시간표시가 맞게 — 화면을 안 그리는 동안의 시간계산 */
  function clockTick() {
    if (!playing || rafId) return;
    advancePlayback();
    updateTimer();
    syncPlayBtn();
  }

  async function togglePlay() {
    if (!st.tracks.length) { toast('먼저 2. 음악에서 노래를 골라 주세요', 'err'); return; }
    if (playing) { pauseAudio(); return; }
    /* 고른 음악 구간의 끝에서 멈춰 있었으면 다시 구간 처음부터 */
    const rg = segRange();
    const t = (st.time >= rg.end - 0.05 || st.time < rg.start - 0.05) ? rg.start : st.time;
    startPlayback(t);
  }

  /* 미리보기 빈 곳을 톡 — 인스타 릴스처럼 재생 ↔ 멈춤 (가운데에 잠깐 표시)
     1~4 편집 메뉴에서는 소리를 일부러 멈춰 두므로 건드리지 않는다. */
  let flashTimer = 0;
  function flashTap(kind) {
    const f = $('#tapFlash');
    if (!f) return;
    f.classList.remove('is-play', 'is-pause');
    f.classList.add(kind === 'pause' ? 'is-pause' : 'is-play');
    f.classList.add('is-on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { f.classList.remove('is-on'); }, 520);
  }
  function togglePlayByTap() {
    if (MENU_VIEWS[current]) return;
    if (!st.tracks.length) { toast('먼저 2. 음악에서 노래를 골라 주세요', 'err'); return; }
    const wasPlaying = playing;
    togglePlay();
    flashTap(wasPlaying ? 'pause' : 'play');
  }

  function pauseAudio() {
    if (playing) {
      /* 곡 안에서의 시간(local)을 플레이리스트 전체 시간으로 바꿔 둔다 —
         여러 곡일 때 멈춘 자리가 처음으로 튀지 않게 */
      const starts = S.tl.starts || [];
      const tr = st.tracks[playIdx];
      const local = Math.max(0, S.engine.currentTime() || 0);
      const rgP = segRange();
      st.time = S.clamp((starts[playIdx] || 0) + (tr && tr.duration > 0 ? Math.min(local, tr.duration) : local), rgP.start, rgP.end);
      try { S.engine.pause(); } catch (e) { /* ignore */ }
    } else {
      /* 화면은 ▶ 인데 소리만 살아 있는 상태(백그라운드에서 돌아온 뒤)까지 확실히 끈다 */
      try { if (S.engine && S.engine.isElementPlaying && S.engine.isElementPlaying()) S.engine.silence(); } catch (e) { /* ignore */ }
    }
    playing = false;
    visualTime = st.time;
    dragFreezeT = null;
    seekDragging = false;
    resetCenterSmooth();
    stopLoop();
    pauseAllVideos();
    syncPlayBtn();
    syncMusic();
    draw();
  }

  function syncPlayBtn() {
    const b = $('#btnPlay');
    if (!b) return;
    b.textContent = playing ? '❚❚' : '▶';
    b.setAttribute('aria-label', playing ? '멈춤' : '재생');
  }

  /* ============================================================
     다른 앱에 다녀오기 — 소리와 화면이 어긋나지 않게 맞춘다
     · 나갈 때: 재생 중이던 소리를 확실히 멈춘다.
       (그냥 두면 다른 앱을 쓰는 동안 음악이 혼자 흐르고,
        돌아왔을 때 화면은 ▶ 인데 소리만 나는 상태가 된다)
     · 돌아올 때: 남아 있는 소리가 있으면 끄고, 화면과 같은 상태로 맞춘다.
     · 겹침 방지: 새로 틀기 전에는 언제나 엔진이 앞 소리를 먼저 멈춘다.
     ============================================================ */
  function onPageHidden() {
    if (playing) pauseAudio();
    stopCutPlay(true);
    pauseAllVideos();
    /* 화면은 멈춰 있는데 <audio> 가 아직 살아 있는 경우까지 확실히 끈다 */
    try { if (S.engine) S.engine.silence(); } catch (e) { /* ignore */ }
    syncPlayBtn();
  }

  function onPageVisible() {
    const eng = S.engine;
    if (!eng) return;
    /* 돌아왔는데 소리만 남아 있으면 즉시 끈다 (화면은 ▶ 인데 음악이 흐르던 상태) */
    if (!playing && eng.isElementPlaying && eng.isElementPlaying()) {
      try { eng.silence(); } catch (e) { /* ignore */ }
    }
    /* 화면은 재생 중인데 오디오가 죽어 있으면(브라우저가 멈춰 버린 경우) 화면도 멈춤으로 맞춘다 */
    if (playing) {
      const alive = eng.isElementPlaying ? eng.isElementPlaying() : false;
      if (!alive && !eng._pending) {
        const starts = S.tl.starts || [];
        const tr = st.tracks[playIdx];
        const local = Math.max(0, eng.currentTime() || 0);
        const rgV = segRange();
        st.time = S.clamp((starts[playIdx] || 0) + (tr && tr.duration > 0 ? Math.min(local, tr.duration) : local), rgV.start, rgV.end);
        try { eng.silence(); } catch (e) { /* ignore */ }
        playing = false;
        stopLoop();
      } else if (eng.ctx && eng.ctx.state === 'suspended') {
        /* 브라우저가 오디오를 잠깐 멈춰 둔 경우 — 손대지 않고 다시 재생을 누를 수 있게 둔다 */
        try { eng.resume(); } catch (e) { /* ignore */ }
      }
    }
    syncPlayBtn();
    updateTimer();
    draw();
  }

  function updateTimer() {
    /* 고른 음악 구간이 있으면 끝 시간은 구간 끝 — 전곡이면 지금처럼 전체 길이 */
    const rgT = segRange();
    const endT = rgT.total > 0 ? rgT.end : 0;
    const t = $('#timer');
    if (t) t.textContent = `${clock(st.time)} / ${clock(endT)}`;
    syncSeek();
  }

  /* ============================================================
     재생 시간바(시크바) — 시간 옆에서 톡 하거나 끌면 그 자리로 옮겨 간다.
     · 끄는 동안   화면(타이머·가사)만 손가락을 따라온다 (소리는 아직)
     · 손을 떼면   재생 중이면 그 위치에서 이어서, 멈춰 있으면 그 위치로 대기
                   (재생을 누르면 그 자리부터 시작)
     · 여러 곡일 때  시간은 플레이리스트 전체 기준 — #timer 와 같은 값(st.time)
     ============================================================ */
  let seekDragging = false;
  let lastSeekCommit = NaN;

  /* 같은 앱을 탭·창 두 곳에 열어 두었을 때 두 곳에서 동시에 소리가 나지 않게 —
     한쪽이 재생을 시작하면 다른 쪽은 조용히 멈춘다 (음원이 겹쳐 들리는 것 방지) */
  let audioClaim = null;
  try { if (window.BroadcastChannel) audioClaim = new BroadcastChannel('plreels-audio'); } catch (e) { audioClaim = null; }
  function claimAudio() {
    if (!audioClaim) return;
    try { audioClaim.postMessage({ type: 'play', at: Date.now() }); } catch (e) { /* ignore */ }
  }
  if (audioClaim && audioClaim.addEventListener) {
    audioClaim.addEventListener('message', (ev) => {
      const d = ev && ev.data;
      if (!d || d.type !== 'play') return;
      if (playing) pauseAudio();
      else { try { S.engine.silence(); } catch (e) { /* ignore */ } }
    });
  }

  function seekTotal() { return Math.max(0, S.tl.total || 0); }

  /** 시간바·손잡이·채움 막대를 지금 시간에 맞춘다 (재생 중에는 30fps 로 함께 움직인다)
      고른 음악 구간이 있으면 시간바 전체가 그 구간(start~end)을 가리킨다 — 실제 음악 시각 그대로 */
  function syncSeek() {
    const s = $('#seekBar');
    if (!s) return;
    const total = seekTotal();
    const rgK = segRange();
    /* 음원이 없거나(초기화 후 포함) 길이를 아직 모를 때 — 비활성 */
    const off = !st.tracks.length || !(total > 0.25);
    if (s.disabled !== off) s.disabled = off;
    const lo = off ? 0 : rgK.start;
    let hi = off ? 1 : rgK.end;
    if (!(hi - lo > 0.05)) hi = lo + 1;
    const loAttr = Math.round(lo * 10) / 10;
    const max = Math.max(lo + 0.1, Math.round(hi * 10) / 10);
    if (Math.abs((Number(s.min) || 0) - loAttr) > 0.01) s.min = String(loAttr);
    if (Math.abs((Number(s.max) || 0) - max) > 0.01) s.max = String(max);
    const tt = S.clamp(Number(st.time) || 0, lo, max);
    /* 끄는 중에는 손가락이 잡고 있는 값을 건드리지 않는다 */
    if (!seekDragging && Math.abs((Number(s.value) || 0) - tt) > 0.01) s.value = String(tt);
    const p = off ? 0 : S.clamp((tt - lo) / Math.max(0.1, max - lo), 0, 1) * 100;
    s.style.setProperty('--seek-p', p.toFixed(2) + '%');
    s.setAttribute('aria-valuetext', `${clock(tt)} / ${clock(max)}`);
  }

  /** 끄는 동안 — 타이머·가사·미리보기만 그 시간으로 (소리는 건드리지 않는다) */
  function previewSeek(t) {
    const total = seekTotal();
    if (!st.tracks.length || !(total > 0.25)) return;
    const rgP = segRange();
    const tt = S.clamp(t, rgP.start, rgP.end);
    st.time = tt;
    visualTime = tt;
    dragFreezeT = tt;
    updateTimer();
    draw();
  }

  /** 손을 뗐을 때 — 실제 재생 위치를 그 자리로 옮긴다 */
  function commitSeek(t) {
    const total = seekTotal();
    if (!st.tracks.length || !(total > 0.25)) return;
    const rgC = segRange();
    const tt = S.clamp(t, rgC.start, rgC.end);
    dragFreezeT = null;
    st.time = tt;
    visualTime = tt;
    /* pointerup 과 change 가 잇달아 와도 같은 자리로 두 번 옮기지 않는다 */
    const again = Math.abs(tt - lastSeekCommit) < 0.02;
    lastSeekCommit = tt;
    if (!again) {
      /* 구간 끝까지 끌면 그 자리에서 멈춘다 (재생 중이면 정지) */
      if (tt >= rgC.end - 0.02) {
        if (playing) { finishPlayback(rgC.end); return; }
        updateTimer();
        draw();
        return;
      }
      const i = trackIndexAt(tt);
      if (playing && i >= 0 && i !== playIdx) {
        /* 끌어서 옮긴 자리가 다른 곡이면 그 곡을 그 지점부터 튼다 */
        startPlayback(tt);
        return;
      }
      if (playing) {
        /* 같은 곡 안 — 그 곡 안 위치로 옮기고 계속 재생 */
        const tr = st.tracks[playIdx];
        const local = Math.max(0, tt - ((S.tl.starts && S.tl.starts[playIdx]) || 0));
        if (tr && S.engine.isPlaying()) {
          try { S.engine.seek(local); } catch (e) { /* ignore */ }
        } else if (tr && tr.url) {
          /* 소리가 멈춰 있었다면 그 자리부터 다시 튼다 */
          try { S.engine.startAt(tr.url, local); } catch (e) { /* ignore */ }
        }
      } else if (i >= 0) {
        /* 멈춰 있으면 그 자리로 대기 — 재생을 누르면 여기서 시작한다 */
        playIdx = i;
      }
    }
    updateTimer();
    draw();
  }

  function bindSeek() {
    const s = $('#seekBar');
    if (!s) return;
    const val = () => Number(s.value) || 0;
    /* 시간바를 만지는 손이 미리보기(재생↔멈춤)·시트·다른 단추로 번지지 않게 */
    ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick'].forEach((ev) => {
      s.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    });
    s.addEventListener('pointerdown', () => { seekDragging = true; lastSeekCommit = NaN; });
    s.addEventListener('input', (e) => {
      e.stopPropagation();
      const t = val();
      previewSeek(t);
      /* 끄는 중이 아니면(키보드·휠) 바로 옮긴다 */
      if (!seekDragging) commitSeek(t);
    });
    s.addEventListener('change', (e) => {
      e.stopPropagation();
      seekDragging = false;
      commitSeek(val());
    });
    /* change 가 오지 않는 경우를 대비한 마무리 (이미 옮겼으면 겹치지 않는다) */
    const finish = () => {
      if (!seekDragging) return;
      setTimeout(() => {
        if (!seekDragging) return;
        seekDragging = false;
        commitSeek(val());
      }, 90);
    };
    s.addEventListener('pointerup', finish);
    s.addEventListener('pointercancel', finish);
    s.addEventListener('touchend', finish);
    s.addEventListener('blur', () => { seekDragging = false; });
    /* 방향키·Home/End 는 시간바만 움직이게 (화면·시트 단축키로 새지 않게) */
    s.addEventListener('keydown', (e) => {
      if (/^(Arrow|Home$|End$|PageUp$|PageDown$)/.test(e.key)) e.stopPropagation();
    });
    updateTimer();
  }

  /** 16:9 · 4:5 · 1:1 미리보기가 **위 막대와 아래 조작(가운데 단추·재생 줄·크레딧) 사이**의
      빈 자리 한가운데에 오도록 그 자리 높이를 재서 CSS 에 넘긴다.
      (기기마다 글꼴 크기·안전 영역이 달라도 실제 높이로 맞춘다)
      시트를 닫는 중에는 재생 줄이 아직 내려오는 중이라, 지금 위치 대신
      값을 계산해서 잡는다 (--ctl-bottom + 배치 단추 위 44px + 단추 높이). */
  function measureStageInsets() {
    try {
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      const rootStyle = document.documentElement.style;
      const top = $('.reels-top');
      const topH = top ? Math.max(0, top.getBoundingClientRect().bottom) : 0;
      /* 위 막대 높이는 시트가 열려 있어도 늘 재 둔다 — 시트가 열린 동안
         미리보기를 '위 막대 아래 ~ 시트 윗선'의 가운데에 앉히는 데 쓴다 */
      rootStyle.setProperty('--stage-top', Math.round(topH) + 'px');
      /* 시트가 열려 있으면 아래 조작이 시트 위로 올라가 있으니 아래쪽은 재지 않는다 */
      if (document.body.classList.contains('sheet-open')) return;
      /* 곡 정보(캐릭터·곡 제목·태그)와 재생 줄이 겹치지 않게 —
         캡션 윗선보다 12px 위에 재생 줄을 앉힌다 (제목이 두 줄이면 그만큼 더 올라간다) */
      const cap = $('.reels-caption');
      let capTop = vh;
      if (cap) {
        const rc = cap.getBoundingClientRect();
        if (rc.height > 0) capTop = rc.top;
      }
      const ctlBottom = Math.max(120, Math.round(vh - capTop) + 12);
      rootStyle.setProperty('--ctl-bottom', ctlBottom + 'px');
      /* 디스플레이(무대) 영역 = 위 막대 아래 ~ 곡 정보(흰 띠) 윗선까지.
         화면 배치·재생·오른쪽 메뉴 단추는 이 영역 **위에 떠 있고** 영역을 줄이지 않는다.
         (예전에는 아래 단추 자리만큼 빼서 4:5·16:9·1:1 이 안으로 오므라들었다) */
      const bot = Math.max(0, Math.round(vh - capTop));
      rootStyle.setProperty('--stage-bot', bot + 'px');
      fitMenu(topH, capTop);
    } catch (e) { /* ignore */ }
  }

  /** 오른쪽 메뉴가 무대 영역보다 길면(아주 작은 폰) 넘치지 않게 조금 줄인다.
      9개 단추가 위 막대·아래 흰 띠를 침범하지 않는게 우선 — 가운데 정렬은 그대로. */
  function fitMenu(stageTop, stageBottom) {
    const menu = $('#reelsMenu');
    if (!menu) return;
    const avail = Math.max(120, (stageBottom || 0) - (stageTop || 0) - 10);
    /* scrollHeight 는 scale 과 무관한 원래 높이 */
    const natural = menu.scrollHeight || menu.offsetHeight || 0;
    if (!natural) return;
    const k = Math.min(1, avail / natural);
    menu.style.setProperty('--rm-k', k < 0.995 ? k.toFixed(3) : '1');
  }

  /* 편집화면 크기 — 릴스 무대 자리 안에서 비율 그대로 최대한 크게 앉는다.
     9:16은 위에서부터 채우고, 16:9·4:5·1:1은 가운데에 앉는다 (인스타 릴스와 같은 느낌). */
  function fitStage() {
    const wrap = $('#stageWrap');
    const box = $('#frameBox');
    if (!wrap || !box) return;
    const host = wrap.parentElement;
    if (!host || !host.classList || !host.classList.contains('stage-host')) return;
    const A = ASPECTS[st.aspect] || ASPECTS['9:16'];
    const ratio = A.w / A.h;
    const rect = host.getBoundingClientRect();
    const availW = Math.max(80, host.clientWidth || rect.width);
    const availH = Math.max(80, host.clientHeight || rect.height);
    const sheetOpen = document.body.classList.contains('sheet-open');

    let w, h;
    if (!sheetOpen) {
      /* 편집화면이 앉는 자리(디스플레이 영역)는 그 자체가 4:5 다.
         화면 폭을 다 쓰고 높이는 폭의 5/4 — 화면이 짧으면 높이에 맞춰 줄인다.
         그 4:5 영역 안에 고른 비율을 가로·세로 가운데로 꽉 맞춘다.
         (4:5 는 영역을 꽉 채우고, 16:9·1:1 은 가로를 꽉, 9:16 은 세로를 꽉) */
      let dispW = availW;
      let dispH = dispW * 5 / 4;
      if (dispH > availH) { dispH = availH; dispW = dispH * 4 / 5; }
      w = dispW;
      h = w / ratio;
      if (h > dispH) { h = dispH; w = h * ratio; }
      box.classList.toggle('is-full', w >= availW - 1);
    } else {
      w = availW;
      h = w / ratio;
      if (h > availH) { h = availH; w = h * ratio; }
      box.classList.remove('is-full');
    }
    box.style.width = Math.max(48, Math.floor(w)) + 'px';
    box.style.height = Math.max(48, Math.floor(h)) + 'px';
    /* 확대해 둔 채로 무대 크기가 바뀌어도(시트 열기·회전) 옮긴 범위가 넘치지 않게 */
    applyStageZoom();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    R().setDisplayScale(Math.min(1, Math.max(0.3, (w * dpr) / A.w)));
    updateSelHandles();
  }

  /* ============================================================
     이퀄라이저 — PC 버전(index.html · js/render.js)의 그림을 그대로 가져왔다.
     · 중앙 막대형(center)  48개 막대를 가운데 기준으로 좌우 대칭, 뒤에 은은한 빛
     · 잔잔한 파도(wave)    소리의 실제 파형을 위아래로 겹친 얇은 두 줄
     · 동그란 링(ring)      동그라미 둘레로 뻗는 72개 막대
     · 얇은 선(line)        140개의 아주 짧은 막대 + 바닥선
     미리보기와 MP4 저장이 같은 그림을 쓰도록 R().draw 자체를 감싼다.
     ============================================================ */
  let reelsFullRes = false;
  const eqBuf = new Float32Array(64);

  /* 이퀄 색 — 고른 색을 rgba 로 만들어 준다 (미리보기·MP4 저장이 같은 색) */
  const EQ_COLORS = {
    white: [255, 255, 255],
    amber: [255, 184, 48],
    sky: [96, 165, 250],
    mint: [94, 234, 212],
    pink: [249, 168, 212]
  };
  let eqRGB = EQ_COLORS.white;
  function syncEqRGB() {
    eqRGB = EQ_COLORS[(st.eq && st.eq.color) || 'white'] || EQ_COLORS.white;
  }
  function eqA(a) {
    const v = S.clamp(Number(a) || 0, 0, 1);
    return `rgba(${eqRGB[0]},${eqRGB[1]},${eqRGB[2]},${v.toFixed(3)})`;
  }
  function eqSolid() { return `rgb(${eqRGB[0]},${eqRGB[1]},${eqRGB[2]})`; }
  /* 파형 크기 — 막대·파형의 높이 배율 (40% ~ 200%) */
  function eqAmp() {
    const a = st.eq && st.eq.amp;
    return S.clamp(a == null ? 1 : a, 0.4, 2);
  }

  /** 소리 크기 64밴드 — pl-render 의 levels() 와 같은 계산 (저장할 때와 화면이 같게) */
  function eqBands(t) {
    const lv = S.engine ? S.engine.levels() : null;
    if (lv && lv.freq && lv.freq.length) {
      const n = lv.freq.length;
      const sr = (S.engine && S.engine.ctx && S.engine.ctx.sampleRate) || 48000;
      const fmin = 45;
      const fmax = Math.min(12000, sr / 2 - 500);
      let peak = 0;
      for (let i = 0; i < 64; i++) {
        const f = fmin * Math.pow(fmax / fmin, i / 63);
        const bin = Math.min(n - 1, Math.max(1, Math.round((f / sr) * n)));
        let acc = 0, cnt = 0;
        for (let k = -1; k <= 1; k++) {
          const j = bin + k;
          if (j >= 0 && j < n) { acc += lv.freq[j]; cnt++; }
        }
        const v = cnt ? (acc / cnt) / 255 : 0;
        eqBuf[i] = v;
        if (v > peak) peak = v;
      }
      const gain = peak > 0.02 ? Math.min(2.8, 0.94 / peak) : 1.5;
      const A = eqAmp();
      for (let i = 0; i < 64; i++) eqBuf[i] = S.clamp(Math.pow(eqBuf[i] * gain, 0.9) * A, 0, 1.35);
      return eqBuf;
    }
    for (let i = 0; i < 64; i++) {
      const p = i / 63;
      const v = 0.34 + 0.3 * Math.sin(t * 1.9 + p * 5.2) * Math.sin(t * 0.7 + p * 2.1)
        + 0.12 * Math.sin(p * 13 + t * 3.1);
      eqBuf[i] = S.clamp(v * eqAmp(), 0.05, 1.35);
    }
    return eqBuf;
  }

  function eqRRect(g, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
  }
  function eqTri(g, x, y, s, dir, color) {
    g.fillStyle = color || eqSolid();
    g.beginPath();
    g.moveTo(x + dir * s * 0.5, y);
    g.lineTo(x - dir * s * 0.42, y - s * 0.52);
    g.lineTo(x - dir * s * 0.42, y + s * 0.52);
    g.closePath();
    g.fill();
  }
  function eqDblTri(g, x, y, s, dir) {
    eqTri(g, x - dir * s * 0.30, y, s * 0.78, dir);
    eqTri(g, x + dir * s * 0.30, y, s * 0.78, dir);
  }
  function eqHeart(g, cx, cy, s) {
    g.beginPath();
    g.moveTo(cx, cy + s * 0.52);
    g.bezierCurveTo(cx - s * 0.98, cy - s * 0.10, cx - s * 0.44, cy - s * 1.02, cx, cy - s * 0.32);
    g.bezierCurveTo(cx + s * 0.44, cy - s * 1.02, cx + s * 0.98, cy - s * 0.10, cx, cy + s * 0.52);
    g.closePath();
    g.fill();
  }
  function eqShuffle(g, x, y, s) {
    g.strokeStyle = eqSolid();
    g.lineWidth = Math.max(1.5, s * 0.10);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const w = s, hh = s * 0.50;
    g.beginPath();
    g.moveTo(x - w / 2, y - hh); g.lineTo(x + w / 2, y + hh);
    g.moveTo(x - w / 2, y + hh); g.lineTo(x + w / 2, y - hh);
    g.stroke();
    eqTri(g, x + w / 2, y - hh, s * 0.34, 1);
    eqTri(g, x + w / 2, y + hh, s * 0.34, 1);
  }
  function eqRepeat(g, x, y, s) {
    g.strokeStyle = eqSolid();
    g.lineWidth = Math.max(1.5, s * 0.09);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const w = s, hh = s * 0.42;
    eqRRect(g, x - w / 2, y - hh, w, hh * 2, s * 0.18);
    g.stroke();
    eqTri(g, x + w * 0.30, y - hh, s * 0.26, 1);
  }

  /* ① 캡슐 파형 — 가운데 축을 기준으로 얇은 기둥이 위아래로. 조용할 때는 가로 일직선에 붙어 있다가 소리에 따라 자란다 */
  function paintCapsule(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const N = 64, c = (N - 1) / 2, slot = q.w / N;
    const bw = Math.max(1.6, slot * 0.30);
    const cy = q.cy;
    let maxH = 0;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.30)';
    g.shadowBlur = Math.max(2, q.h * 0.06);
    for (let i = 0; i < N; i++) {
      const p = Math.abs(i - c) / c;
      const v = b[Math.round(Math.pow(p, 0.92) * 63)];
      const taper = 0.55 + 0.45 * Math.sin(((i + 0.5) / N) * Math.PI);
      /* 높이의 시작이 거의 0 — 소리가 없으면 기둥이 사라지고 가로선만 남는다 */
      const hh = q.h * (0.004 + Math.pow(v, 1.12) * 1.02) * taper;
      if (hh > maxH) maxH = hh;
      const x = q.cx - q.w / 2 + slot * i + (slot - bw) / 2;
      g.fillStyle = eqA(0.72 + v * 0.28);
      eqRRect(g, x, cy - hh, bw, hh * 2, bw / 2);
      g.fill();
    }
    g.restore();
    return { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, y0: cy - Math.max(maxH, 2) - q.h * 0.03, y1: cy + Math.max(maxH, 2) + q.h * 0.03 };
  }

  /* ② 플레이어 — 하트·진행바·아이콘·캡슐 파형 (첨부 1번 전체에서 곡제목·가수 글자만 벤 것) */
  function paintPlayer(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    /* 플레이어 판은 이퀄 밴드보다 큰 단위로 그린다 — 가로 16:9에서는 화면 높이에 맞춰 줄인다 */
    const u = Math.min(q.h * 1.55, R().size().H * 0.13);
    const x0 = q.cx - q.w / 2, x1 = q.cx + q.w / 2;
    const top = q.cy - u * 1.14;
    const total = S.tl.total || 0;
    const prog = total > 0 ? S.clamp(t / total, 0, 1) : 0;

    g.save();
    g.shadowColor = 'rgba(0,0,0,.55)';
    g.shadowBlur = Math.max(2, u * 0.035);
    /* 하트 */
    g.fillStyle = eqSolid();
    eqHeart(g, x1 - u * 0.17, top + u * 0.17, u * 0.30);

    /* 진행 바 — 얇은 한 줄 */
    const py = top + u * 0.92;
    g.lineCap = 'round';
    g.lineWidth = Math.max(1.4, u * 0.013);
    g.strokeStyle = eqA(.42);
    g.beginPath(); g.moveTo(x0, py); g.lineTo(x1, py); g.stroke();
    if (prog > 0.002) {
      g.strokeStyle = eqSolid();
      g.beginPath(); g.moveTo(x0, py); g.lineTo(x0 + q.w * prog, py); g.stroke();
    }
    g.fillStyle = eqSolid();
    g.beginPath();
    g.arc(x0 + q.w * prog, py, Math.max(1.8, u * 0.026), 0, Math.PI * 2);
    g.fill();

    /* 아이콘 줄 — 섞기 · 이전 · 재생 · 다음 · 반복 */
    const iy = top + u * 1.40;
    const isz = Math.max(10, u * 0.27);
    const cols = [x0 + q.w * 0.05, x0 + q.w * 0.27, q.cx, x0 + q.w * 0.73, x0 + q.w * 0.95];
    eqShuffle(g, cols[0], iy, isz);
    eqDblTri(g, cols[1], iy, isz * 0.92, -1);
    g.fillStyle = eqSolid();
    g.beginPath(); g.arc(cols[2], iy, isz * 0.62, 0, Math.PI * 2); g.fill();
    eqTri(g, cols[2] + isz * 0.06, iy, isz * 0.44, 1, '#101014');
    eqDblTri(g, cols[3], iy, isz * 0.92, 1);
    eqRepeat(g, cols[4], iy, isz);

    /* 캡슐 파형 */
    const wy = top + u * 2.04;
    const N = 46, c = (N - 1) / 2, slot = q.w / N;
    const bw = Math.max(2.5, slot * 0.50);
    let maxH = 0;
    for (let i = 0; i < N; i++) {
      const p = Math.abs(i - c) / c;
      const v = b[Math.round(p * 63)];
      const hh = u * (0.10 + v * 0.28) * (0.7 + 0.3 * Math.sin(((i + 0.5) / N) * Math.PI));
      if (hh > maxH) maxH = hh;
      const x = x0 + slot * i + (slot - bw) / 2;
      g.fillStyle = eqA(0.76 + v * 0.24);
      eqRRect(g, x, wy - hh, bw, hh * 2, bw / 2);
      g.fill();
    }
    g.restore();
    return { x0, x1, y0: top - u * 0.05, y1: wy + maxH + u * 0.05 };
  }

  /* ③ 진행바 플레이어 — 테두리 진행바 · 시간 · ◀◀ ❚❚ ▶▶ (첨부 2번) — 진행바 높이를 낮게 */
  function paintProgressBar(g, t) {
    const q = R().eqRect();
    const total = S.tl.total || 0;
    const prog = total > 0 ? S.clamp(t / total, 0, 1) : 0;
    const x0 = q.cx - q.w / 2;
    const barH = Math.max(4, q.h * 0.13);
    const barY = q.cy - q.h * 0.44;
    const rad = Math.max(1, barH * 0.5);
    g.save();
    g.shadowColor = 'rgba(0,0,0,.42)';
    g.shadowBlur = Math.max(2, q.h * 0.05);
    /* 테두리 칸 */
    g.strokeStyle = eqA(.92);
    g.lineWidth = Math.max(1.1, q.h * 0.012);
    eqRRect(g, x0, barY, q.w, barH, rad);
    g.stroke();
    /* 찬 부분 */
    if (prog > 0.002) {
      g.save();
      eqRRect(g, x0, barY, q.w, barH, rad);
      g.clip();
      g.fillStyle = eqA(.96);
      g.fillRect(x0 + 1, barY + 1, Math.max(0, q.w * prog - 2), barH - 2);
      g.restore();
    }
    /* 시간 */
    const fs = Math.max(8, q.h * 0.12);
    g.font = `800 ${fs}px 'Pretendard Variable', Pretendard, 'Apple SD Gothic Neo', sans-serif`;
    g.fillStyle = eqA(.92);
    g.textBaseline = 'top';
    g.textAlign = 'left';
    g.fillText(clock(t), x0, barY + barH + q.h * 0.09);
    g.textAlign = 'right';
    g.fillText(clock(total), x0 + q.w, barY + barH + q.h * 0.09);
    /* 아이콘 */
    const iy = q.cy + q.h * 0.50;
    const s = Math.max(9, q.h * 0.24);
    eqDblTri(g, q.cx - q.w * 0.145, iy, s * 0.86, -1);
    eqDblTri(g, q.cx + q.w * 0.145, iy, s * 0.86, 1);
    g.fillStyle = eqSolid();
    g.beginPath(); g.arc(q.cx, iy, s * 0.62, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#101014';
    g.fillRect(q.cx - s * 0.30, iy - s * 0.34, s * 0.20, s * 0.68);
    g.fillRect(q.cx + s * 0.10, iy - s * 0.34, s * 0.20, s * 0.68);
    g.restore();
    return { x0, x1: x0 + q.w, y0: barY - q.h * 0.06, y1: iy + s * 0.72 };
  }

  /* ④ 바닥 스펙트럼 — 각진 얇은 막대가 바닥선 위로 (첨부 3번) */
  function paintBars(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const N = 64, slot = q.w / N;
    const bw = Math.max(2, slot * 0.62);
    const baseY = q.cy + q.h * 0.60;
    const maxH = q.h * 1.06;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.38)';
    g.shadowBlur = Math.max(2, q.h * 0.08);
    for (let i = 0; i < N; i++) {
      const v = b[Math.round((i / (N - 1)) * 63)];
      const hh = Math.max(q.h * 0.05, maxH * (0.05 + Math.pow(v, 0.92) * 0.95));
      const x = q.cx - q.w / 2 + slot * i + (slot - bw) / 2;
      g.fillStyle = eqA(0.66 + v * 0.34);
      g.fillRect(x, baseY - hh, bw, hh);
    }
    g.restore();
    return { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, y0: baseY - maxH, y1: baseY };
  }

  /* ⑤ 센터 파형 — 처음 뮤직공방의 물결 그대로.
      조용할 때는 가로 일직선에 붙어 있다가, 소리에 따라 얇은 선이 위아래로 흔들린다. */
  function wavePoints(t) {
    const N = 128;
    const lv = S.engine ? S.engine.levels() : null;
    if (lv && lv.wave && lv.wave.length) {
      const step = lv.wave.length / N;
      const w = new Float32Array(N);
      const A = eqAmp();
      for (let i = 0; i < N; i++) w[i] = (((lv.wave[Math.floor(i * step)] || 128) - 128) / 128) * A;
      return w;
    }
    /* 소리가 없을 때 — 살아 있는 느낌만 남기는 아주 잔 물결 */
    const b = eqBands(t);
    const w = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = i / (N - 1);
      const env = b[Math.round(p * 63)] * 0.55;
      w[i] = env * Math.sin(p * Math.PI * 7 + t * 2.0) * (0.5 + 0.5 * Math.sin(p * Math.PI));
    }
    return w;
  }

  /* ⑤-a 센터 파형을 부드럽게 — 소리의 실제 파형을 그대로 쓰면 프레임마다 너무 빨리 떨린다.
     약 0.26초에 걸쳐 천천히 따라가게 해서 노래 빠르기에 맞춰 잔잔하게 흐르게 한다. */
  const CENTER_N = 128;
  const centerBuf = new Float32Array(CENTER_N);
  let centerReady = false;
  let centerLastT = -1;

  function resetCenterSmooth() {
    centerReady = false;
    centerLastT = -1;
    centerBuf.fill(0);
  }

  function smoothWave(t) {
    const raw = wavePoints(t);
    if (!centerReady || centerLastT < 0 || Math.abs(t - centerLastT) > 0.5) {
      for (let i = 0; i < CENTER_N; i++) centerBuf[i] = raw[i] || 0;
      centerReady = true;
    } else {
      const dt = S.clamp(t - centerLastT, 1 / 120, 0.25);
      const k = S.clamp(1 - Math.exp(-dt / 0.26), 0.02, 1);
      for (let i = 0; i < CENTER_N; i++) centerBuf[i] += ((raw[i] || 0) - centerBuf[i]) * k;
    }
    centerLastT = t;
    return centerBuf;
  }

  function paintCenter(g, t) {
    const q = R().eqRect();
    const pts = smoothWave(t);
    const N = pts.length;
    const x0 = q.cx - q.w / 2;
    const stepX = q.w / (N - 1);
    const cy = q.cy;
    const amp = q.h * 0.80;
    let maxAbs = 0;
    for (let i = 0; i < N; i++) maxAbs = Math.max(maxAbs, Math.abs(pts[i]));
    g.save();
    /* 위아래로 겹친 아주 얇은 띠 (초기 뮤직공방과 같은 0.26 투명도) */
    g.beginPath();
    for (let i = 0; i < N; i++) {
      const x = x0 + stepX * i, y = cy - pts[i] * amp;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    for (let i = N - 1; i >= 0; i--) g.lineTo(x0 + stepX * i, cy + pts[i] * amp);
    g.closePath();
    const ribbon = g.createLinearGradient(x0, 0, x0 + q.w, 0);
    ribbon.addColorStop(0, eqA(0));
    ribbon.addColorStop(0.18, eqA(.26));
    ribbon.addColorStop(0.82, eqA(.26));
    ribbon.addColorStop(1, eqA(0));
    g.fillStyle = ribbon;
    g.fill();
    /* 가는 선 두 줄 — 초기 뮤직공방과 같은 굵기·번짐 */
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.lineWidth = Math.max(1.6, R().size().W * 0.0015);
    g.strokeStyle = eqA(.96);
    g.shadowColor = eqA(.45);
    g.shadowBlur = Math.max(6, Math.min(R().size().W, R().size().H) * 0.012);
    for (const dir of [-1, 1]) {
      g.beginPath();
      for (let i = 0; i < N; i++) {
        const x = x0 + stepX * i, y = cy + dir * pts[i] * amp;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.globalAlpha = dir === -1 ? 0.95 : 0.55;
      g.stroke();
    }
    g.restore();
    const half = Math.max(maxAbs * amp, q.h * 0.03);
    return { x0, x1: x0 + q.w, y0: cy - half, y1: cy + half };
  }

  /* PC 판과 똑같은 소리 분석 — idleFreq / getBars / waveData 를 그대로 옮겼다 */
  function pcIdleFreq(t, n) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const shape = 0.34 + 0.62 * Math.exp(-Math.pow((f - 0.22) / 0.42, 2)) + 0.1 * Math.exp(-f * 6);
      const wob = 0.55
        + 0.26 * Math.sin(t * 3.1 + i * 0.41)
        + 0.12 * Math.sin(t * 5.3 + i * 0.17 + 1.7)
        + 0.07 * Math.sin(t * 1.3 + i * 0.83);
      const jitter = 0.9 + 0.1 * Math.sin(i * 12.9898 + t * 0.4);
      out[i] = S.clamp(shape * wob * jitter, 0.14, 1);
    }
    return out;
  }

  function pcGetBars(n, t) {
    const lv = S.engine ? S.engine.levels() : null;
    const out = new Float32Array(n);
    if (lv && lv.live && lv.freq) {
      const maxBin = Math.floor(lv.freq.length * 0.62);
      let max = 0;
      for (let i = 0; i < n; i++) {
        const idx = Math.min(maxBin, Math.floor(Math.pow(i / n, 1.55) * maxBin));
        out[i] = (lv.freq[idx] / 255) || 0;
        if (out[i] > max) max = out[i];
      }
      /* 조용한 곡도 막대가 살아 있게 살짝 펼쳐 준다 */
      const gain = max > 0.04 ? Math.min(2.4, Math.max(1, 0.82 / max)) : 1;
      const A = eqAmp();
      for (let i = 0; i < n; i++) out[i] = S.clamp(Math.pow(S.clamp(out[i] * gain, 0, 1.3), 0.88) * A, 0, 1.4);
    } else {
      const f = pcIdleFreq(t, n);
      const A = eqAmp();
      for (let i = 0; i < n; i++) out[i] = S.clamp(f[i] * A, 0.05, 1.4);
    }
    return out;
  }

  /* ① 중앙 막대형 — 가운데를 기준으로 좌우 대칭인 막대 48개 */
  function pcDrawCenter(g, W, H, baseY, t) {
    const st = S.state;
    const N = 48;
    const bars = pcGetBars(N, t);
    const square = st.aspect === '1:1';
    /* 세로로 긴 화면(9:16·4:5)은 가로를 넓게 쓴다 */
    const portrait = st.aspect === '9:16' || st.aspect === '4:5';
    const areaW = W * (portrait ? 0.74 : square ? 0.52 : 0.42);
    const maxH = (portrait ? H * 0.085 : square ? H * 0.1 : H * 0.135);
    const slot = areaW / N;
    const bw = Math.max(2, slot * 0.52);
    const color = eqSolid();

    /* 뒤에 은은한 빛 */
    const rg = g.createRadialGradient(W / 2, baseY, 4, W / 2, baseY, areaW * 0.62);
    rg.addColorStop(0, eqA(0.13));
    rg.addColorStop(1, eqA(0));
    g.fillStyle = rg;
    g.fillRect(W / 2 - areaW * 0.62, baseY - maxH * 1.9, areaW * 1.24, maxH * 3.8);

    g.save();
    g.fillStyle = color;
    const cIdx = (N - 1) / 2;
    for (let i = 0; i < N; i++) {
      const c = cIdx;
      const win = 0.56 + 0.44 * Math.pow(Math.cos(((i - c) / c) * Math.PI * 0.5), 2);
      /* 가운데가 저음, 가장자리로 갈수록 고음 */
      const k = Math.round((Math.abs(i - c) / c) * (N - 1));
      const v = Math.pow(S.clamp(bars[k], 0, 1.4), 1.12) * win;
      const h = Math.max(maxH * 0.055, v * maxH);
      const x = W / 2 - areaW / 2 + slot * i + (slot - bw) / 2;
      eqRRect(g, x, baseY - h, bw, h * 2, bw / 2);
      g.fill();
    }
    g.restore();
    return { x0: W / 2 - areaW / 2, x1: W / 2 + areaW / 2, y0: baseY - maxH * 1.05, y1: baseY + maxH * 1.05 };
  }

  /* ④ 얇은 선 — 아주 짧은 막대 140개와 바닥선 */
  function pcDrawLine(g, W, H, baseY, t) {
    const N = 140;
    const bars = pcGetBars(N, t);
    const areaW = W * 0.46;
    const maxH = H * 0.018;

    g.save();
    g.fillStyle = eqSolid();
    for (let i = 0; i < N; i++) {
      const x = W / 2 - areaW / 2 + (areaW / N) * i;
      const h = Math.max(1.2, bars[i] * maxH);
      g.fillRect(x, baseY - h, Math.max(1.2, (areaW / N) * 0.6), h * 2);
    }
    g.globalAlpha = 0.5;
    g.fillRect(W / 2 - areaW * 0.6, baseY - 0.7, areaW * 1.2, 1.4);
    g.restore();
    return { x0: W / 2 - areaW * 0.6, x1: W / 2 + areaW * 0.6, y0: baseY - maxH * 1.2, y1: baseY + maxH * 1.2 };
  }

  const PC_EQ = { pc_center: pcDrawCenter, line: pcDrawLine };

  function paintPc(style, g, t) {
    const draw = PC_EQ[style];
    if (!draw) return null;
    const { W, H } = R().size();
    const el = st.els.eq || {};
    const sc = S.clamp(el.scale == null ? 1 : el.scale, 0.35, 2.4);
    const ex = el.x == null ? 0.5 : el.x;
    const ey = el.y == null ? 0.5 : el.y;
    const baseY = ey * H;

    g.save();
    if (Math.abs(sc - 1) > 0.001 || Math.abs(ex - 0.5) > 0.001) {
      g.translate(ex * W, baseY);
      g.scale(sc, sc);
      g.translate(-W / 2, -baseY);
    }
    let box = null;
    try { box = draw(g, W, H, baseY, t); }
    finally { g.restore(); }
    if (!box) return null;
    const mx = (x) => ex * W + sc * (x - W / 2);
    const my = (y) => baseY + sc * (y - baseY);
    return { x0: mx(box.x0), x1: mx(box.x1), y0: my(box.y0), y1: my(box.y1) };
  }

  /* ⑥ 블록 — 작은 네모를 쌓아 올린다 (색·파형 크기를 그대로 따라간다) */
  function paintBlock(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const N = 16, rows = 8, slot = q.w / N;
    const bw = Math.max(3, slot * 0.66);
    const rowH = (q.h * 1.8) / rows;
    const bh = Math.max(2, rowH * 0.64);
    g.save();
    for (let i = 0; i < N; i++) {
      const from = Math.round((i / N) * 63);
      const to = Math.max(from + 1, Math.round(((i + 1) / N) * 63));
      let acc = 0, cnt = 0;
      for (let k = from; k <= to && k < 64; k++) { acc += b[k]; cnt++; }
      const v = cnt ? acc / cnt : 0;
      const lit = Math.max(1, Math.round(v * rows));
      const x = q.cx - q.w / 2 + slot * i + (slot - bw) / 2;
      for (let r = 0; r < lit; r++) {
        const k = r / Math.max(1, rows - 1);
        g.fillStyle = eqA(0.96 - k * 0.16);
        eqRRect(g, x, q.cy + q.h * 0.80 - r * rowH - bh, bw, bh, Math.min(3, bh / 2));
        g.fill();
      }
    }
    g.restore();
    return { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, y0: q.cy - q.h * 0.98, y1: q.cy + q.h * 0.82 };
  }

  /* ⑦ 심장박동수 — 평평한 기준선 위로 심전도(ECG)가 뾰족하게 뛰는 모양.
     2026-12-09 사용자: "이퀄라이저에 ... 심장박동수 표시되는것처럼 해줘"
     · 소리가 없어도 파형 모양이 또렷이 보이고(0.62배),
     · 재생 중에는 저음이 클수록 맥박이 크게 뛴다. 위치·크기·색은 다른 이퀄과 같다. */
  function paintHeartbeat(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const shape = R().ECG_SHAPE || [[0, 0], [0.33, 1], [0.37, 0], [1, 0]];
    let low = 0;
    for (let i = 0; i < 12; i++) low += b[i] || 0;
    low = S.clamp(low / 12, 0, 1.2);
    /* 맥박 세기 — 조용할 때도 0.62배로 보인다 */
    const spike = q.h * 1.22 * (0.62 + 0.55 * Math.min(1.15, low)) * eqAmp();
    const beats = 3;
    const bw = q.w / beats;
    const x0 = q.cx - q.w / 2;
    const cy = q.cy;
    const lw = Math.max(2, Math.min(R().size().W, R().size().H) * 0.0034);

    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.lineWidth = lw;
    g.strokeStyle = eqA(0.97);
    g.shadowColor = eqA(0.5);
    g.shadowBlur = Math.max(4, lw * 3.4);
    let maxUp = 0, maxDn = 0;
    g.beginPath();
    for (let n = 0; n < beats; n++) {
      /* 맥박마다 조금씩 세기를 달리해 살아 움직이는 느낌 */
      const amp = spike * (0.80 + 0.20 * Math.sin(t * 2.1 + n * 1.7));
      for (let k = 0; k < shape.length; k++) {
        const p = shape[k];
        const x = x0 + bw * (n + p[0]);
        const y = cy - p[1] * amp;
        if (p[1] > 0) maxUp = Math.max(maxUp, p[1] * amp);
        else maxDn = Math.max(maxDn, -p[1] * amp);
        if (n === 0 && k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
    }
    g.stroke();
    g.restore();
    return {
      x0, x1: x0 + q.w,
      y0: cy - Math.max(maxUp, q.h * 0.28) - lw * 2,
      y1: cy + Math.max(maxDn, q.h * 0.16) + lw * 2
    };
  }

  /* ============================================================
     2026-12-10 추가 — 첨부 이미지에서 고른 새 이퀄라이저 5종
     사용자: "첨부이미지의 모양과 동일하게 웨이브, 이퀄라이저를 만들어줘"
     모두 다른 이퀄과 같이 색·위치·크기·파형 크기(amp)를 그대로 따르고,
     소리가 없어도 모양이 또렷이 보이게 바닥 높이를 두었다.
     ============================================================ */

  /* ⑨ 점선 펄스 — 평소에는 작은 점이 일정하게 줄을 서 있다가,
     가운데 비트 구간이 둥근 캡슐로 솟아오른다 (첨부 8137 3번째 그림) */
  function paintDotPulse(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const N = 30;
    const slot = q.w / N;
    const dot = Math.max(2.4, slot * 0.26);
    const cy = q.cy;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.28)';
    g.shadowBlur = Math.max(2, q.h * 0.05);
    for (let i = 0; i < N; i++) {
      const p = i / (N - 1);
      /* 가운데가 크고 가장자리로 갈수록 잔잔한 점선 */
      const env = 0.22 + 0.78 * Math.pow(Math.sin(p * Math.PI), 1.7);
      const v = b[Math.round(Math.abs(p - 0.5) * 2 * 63)] * env;
      const hh = Math.max(dot * 0.5, q.h * (0.02 + Math.pow(S.clamp(v, 0, 1.3), 1.12)));
      const grow = S.clamp((hh - dot) / (q.h * 0.85), 0, 1);   // 점 → 캡슐로 솟은 정도
      const bw = dot * (1 + grow * 0.95);
      const x = q.cx - q.w / 2 + slot * i + (slot - bw) / 2;
      g.fillStyle = eqA(0.52 + grow * 0.48);
      eqRRect(g, x, cy - hh, bw, hh * 2, bw / 2);
      g.fill();
    }
    g.restore();
    return { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, y0: cy - q.h * 1.08, y1: cy + q.h * 1.08 };
  }

  /* ⑩ 그라데이션 페이드 — 둥근 캡슐 막대가 왼쪽 100% → 오른쪽 15% 로 은은하게 옅어진다 (첨부 8134) */
  function paintFadeBars(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const N = 48;
    const slot = q.w / N;
    const bw = Math.max(2, slot * 0.46);
    const cy = q.cy;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.26)';
    g.shadowBlur = Math.max(2, q.h * 0.05);
    for (let i = 0; i < N; i++) {
      const p = i / (N - 1);
      const v = b[Math.round(p * 63)];
      const hh = q.h * (0.10 + Math.pow(S.clamp(v, 0, 1.3), 1.05) * 0.92);
      const x = q.cx - q.w / 2 + slot * i + (slot - bw) / 2;
      g.fillStyle = eqA(1 - 0.85 * p);
      eqRRect(g, x, cy - hh, bw, hh * 2, bw / 2);
      g.fill();
    }
    g.restore();
    return { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, y0: cy - q.h * 1.05, y1: cy + q.h * 1.05 };
  }

  /* ⑪ 연속 곡선 — 끊어지지 않는 하나의 부드러운 선이 둥글게 오르내린다 (첨부 8136 1번째·8135 우상단) */
  function paintSmoothWave(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const N = 40;
    const x0 = q.cx - q.w / 2;
    const step = q.w / (N - 1);
    const cy = q.cy;
    const ys = [];
    for (let i = 0; i < N; i++) {
      const p = i / (N - 1);
      const env = 0.34 + 0.66 * Math.pow(Math.sin(p * Math.PI), 0.75);
      const v = S.clamp(b[Math.round(p * 63)], 0, 1.3);
      /* 물결이 아주 천천히 흐른다 — 정지 상태에서도 사인 곡선 모양이 그대로 보인다 */
      const flow = Math.sin(p * Math.PI * 2.6 - t * 1.4 + 0.6);
      ys.push(cy + flow * env * q.h * 0.85 * (0.35 + 0.65 * v));
    }
    /* 점들을 지나는 둥근 곡선 — 각 점을 지나며 중간점으로 부드럽게 잇는다 */
    const curve = () => {
      g.beginPath();
      g.moveTo(x0, ys[0]);
      for (let i = 1; i < N - 1; i++) {
        const mx = x0 + step * (i + 0.5);
        const my = (ys[i] + ys[i + 1]) / 2;
        g.quadraticCurveTo(x0 + step * i, ys[i], mx, my);
      }
      g.lineTo(x0 + q.w, ys[N - 1]);
    };
    const lw = Math.max(2, Math.min(R().size().W, R().size().H) * 0.0032);
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    /* 은은한 빛 번짐 한 번, 또렷한 선 한 번 */
    g.strokeStyle = eqA(0.28);
    g.lineWidth = lw * 3.2;
    curve();
    g.stroke();
    g.strokeStyle = eqA(0.97);
    g.lineWidth = lw;
    g.shadowColor = eqA(0.45);
    g.shadowBlur = Math.max(4, lw * 3);
    curve();
    g.stroke();
    g.restore();
    return { x0, x1: x0 + q.w, y0: cy - q.h * 0.95, y1: cy + q.h * 0.95 };
  }

  /* ⑫ 도트 매트릭스 — 작은 점이 격자 칸으로 쌓여 가운데에서 위아래로 자란다 (첨부 8123 하단 1·5번째) */
  function paintDotMatrix(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const cols = 20, rows = 6;
    const slot = q.w / cols;
    const r = Math.max(1.3, slot * 0.16);
    const rowH = (q.h * 1.75) / rows;
    const cy = q.cy;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.26)';
    g.shadowBlur = Math.max(2, q.h * 0.05);
    for (let i = 0; i < cols; i++) {
      const from = Math.round((i / cols) * 63);
      const to = Math.max(from + 1, Math.round(((i + 1) / cols) * 63));
      let acc = 0, cnt = 0;
      for (let k = from; k <= to && k < 64; k++) { acc += b[k]; cnt++; }
      const v = cnt ? acc / cnt : 0;
      const lit = Math.max(1, Math.round(S.clamp(v, 0, 1.35) * rows));
      const x = q.cx - q.w / 2 + slot * i + slot / 2;
      for (let n = 0; n < rows; n++) {
        /* 0, +1, -1, +2, -2 … 가운데에서 위아래로 한 칸씩 */
        const row = n === 0 ? 0 : (n % 2 ? Math.ceil(n / 2) : -Math.ceil(n / 2));
        if (Math.abs(row) >= lit) continue;
        g.fillStyle = eqA(1 - Math.min(1, Math.abs(row) / rows) * 0.5);
        g.beginPath();
        g.arc(x, cy + row * rowH, r, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.restore();
    return { x0: q.cx - q.w / 2, x1: q.cx + q.w / 2, y0: cy - q.h * 0.95, y1: cy + q.h * 0.95 };
  }

  /* ⑬ 산봉우리 파동 — 2~3겹의 반투명 언덕이 겹쳐져 오르내린다 (첨부 8123 우측 2번째 실루엣) */
  function paintHills(g, t) {
    const q = R().eqRect();
    const b = eqBands(t);
    const N = 56;
    const x0 = q.cx - q.w / 2;
    const step = q.w / N;
    const cy = q.cy;
    const baseY = cy + q.h * 0.52;
    /* 뒤 → 앞 세 겹. 뒤로 갈수록 낮고 옅다 */
    const layers = [
      { a: 0.20, k: 1.00, ph: 0.0, spd: 0.55, lift: 0.10 },
      { a: 0.42, k: 0.76, ph: 1.9, spd: 0.80, lift: 0.02 },
      { a: 0.84, k: 0.54, ph: 3.4, spd: 1.05, lift: -0.06 }
    ];
    g.save();
    layers.forEach((L) => {
      const ys = new Array(N + 1);
      for (let i = 0; i <= N; i++) {
        const p = i / N;
        const v = S.clamp(b[Math.round(p * 63)], 0, 1.3);
        const wave = 0.52
          + 0.40 * Math.sin(p * Math.PI * 2.2 + L.ph + t * L.spd)
          + 0.18 * Math.sin(p * Math.PI * 5.1 + L.ph * 1.7);
        const hump = Math.pow(Math.sin(p * Math.PI), 0.5);
        ys[i] = baseY - q.h * (0.34 + v * 1.5) * L.k * wave * hump + q.h * L.lift;
      }
      g.beginPath();
      g.moveTo(x0, ys[0]);
      for (let i = 1; i < N; i++) {
        const mx = x0 + step * (i + 0.5);
        const my = (ys[i] + ys[i + 1]) / 2;
        g.quadraticCurveTo(x0 + step * i, ys[i], mx, my);
      }
      g.lineTo(x0 + q.w, ys[N]);
      g.lineTo(x0 + q.w, baseY + q.h * 0.02);
      g.lineTo(x0, baseY + q.h * 0.02);
      g.closePath();
      g.fillStyle = eqA(L.a);
      g.fill();
    });
    g.restore();
    return { x0, x1: x0 + q.w, y0: baseY - q.h * 1.05, y1: baseY + q.h * 0.05 };
  }

  const EQ_PAINT = {
    capsule: paintCapsule,
    player: paintPlayer,
    progressbar: paintProgressBar,
    bars: paintBars,
    center: paintCenter,
    block: paintBlock,
    heartbeat: paintHeartbeat,
    dotpulse: paintDotPulse,
    fadebars: paintFadeBars,
    smoothwave: paintSmoothWave,
    dotmatrix: paintDotMatrix,
    hills: paintHills,
    pc_center: (g, t) => paintPc('pc_center', g, t),
    line: (g, t) => paintPc('line', g, t)
  };

  function withEqCtx(fn) {
    const c = R().getCanvas();
    if (!c) return null;
    const g = c.getContext('2d');
    if (!g) return null;
    const { W, H } = R().size();
    g.save();
    g.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
    try { return fn(g); } finally { g.restore(); }
  }

  /* 선택한 이퀄라이저에 점선 상자를 그린다 (pl-render 대신 우리가 그린 그림용) */
  function drawEqSel(box) {
    if (!box) return;
    withEqCtx((g) => {
      const { W, H } = R().size();
      const pad = Math.max(6, Math.min(W, H) * 0.006);
      g.setLineDash([Math.max(8, W * 0.008), Math.max(6, W * 0.006)]);
      g.lineWidth = Math.max(2, W * 0.0035);
      g.strokeStyle = 'rgba(251,194,70,0.95)';
      eqRRect(g, box.x0 - pad, box.y0 - pad, (box.x1 - box.x0) + pad * 2, (box.y1 - box.y0) + pad * 2, pad * 1.6);
      g.stroke();
    });
  }

  /* 글자를 끌 때 보여 주는 가운데 안내선 (가로·세로) — 저장 영상에는 안 들어간다 */
  function drawGuides() {
    if (!guideOn.x && !guideOn.y) return;
    if (reelsFullRes) return;
    withEqCtx((g) => {
      const { W, H } = R().size();
      const lw = Math.max(1.6, Math.min(W, H) * 0.0026);
      g.save();
      g.lineWidth = lw;
      g.strokeStyle = 'rgba(147,197,253,0.95)';
      g.shadowColor = 'rgba(37,99,235,0.55)';
      g.shadowBlur = Math.max(4, lw * 4);
      g.setLineDash([Math.max(7, W * 0.007), Math.max(5, W * 0.005)]);
      if (guideOn.x) {
        g.beginPath();
        g.moveTo(W / 2, 0);
        g.lineTo(W / 2, H);
        g.stroke();
      }
      if (guideOn.y) {
        g.beginPath();
        g.moveTo(0, H / 2);
        g.lineTo(W, H / 2);
        g.stroke();
      }
      g.setLineDash([]);
      g.restore();
    });
  }

  /* ============================================================
     가사 — 5가지 애니메이션을 릴스가 직접 그린다
     1) scrollup 위로 스크롤 — 롤테이프. 이전(작게·흐리게) · 현재(정크기·선명) ·
                 다음(작게·흐리게) 세 줄이 세로로 서 있고, 새 가사 차례가 되면
                 한꺼번에 위로 감기며 다음 줄이 가운데로 올라온다
     2) slideup  위로 슬라이드 — 아래에서 짧게 올라오며 나타나고, 나갈 때는 살짝
                 더 위로 떠오르며 곡선으로 흐려진다
     3) karaoke  노래방 자막 — 픽셀 단위로 물 흐르듯 채워지고, 끝나면 흰 글씨와
                 노란 글씨가 같은 투명도로 함께 흐려진다
     4) fade     페이드 — S자 곡선으로 제자리에서 나타났다 사라지고, 가사 사이가
                 좁으면 앞 가사와 교차하며 깜빡이지 않는다
     5) none     애니메이션 없이 바로 표시
     줄은 **SRT에 쓴 순서 그대로** 그린다. 한국어 줄·영어 줄에 각각 따로 고른
     글자 크기(lyricPtKo·lyricPtEn)를 쓴다. 색은 첫째 줄이 기본 색, 둘째 줄부터 색2.
     (pl-render 는 건드리지 않고, 그릴 때 가사만 잠깐 꺼 두고 우리가 그린다)
     ============================================================ */
  const LYRIC_ANIMS = { scrollup: 1, slideup: 1, karaoke: 1, fade: 1, none: 1 };
  /* 예전에 저장된 값은 새 이름으로 안전하게 옮긴다 (기본: 위로 슬라이드) */
  const ANIM_LEGACY = { story: 'slideup', roll: 'slideup', updown: 'slideup', slide: 'slideup', scroll: 'scrollup' };
  const TR_SCROLL = 0.82;   // 위로 스크롤 — 롤테이프 한 칸이 감기는 시간 (천천히)
  const eOut = (v) => { v = S.clamp(v, 0, 1); return 1 - (1 - v) * (1 - v) * (1 - v); };
  /* S자 곡선 — 시작과 끝이 부드러운 smoothstep (t²(3-2t)) */
  const ss = (v) => { v = S.clamp(v, 0, 1); return v * v * (3 - 2 * v); };
  const ROLL_S = 0.74;      // 위로 스크롤 — 위·아래 칸(이전·다음) 자막 크기
  const ROLL_A = 0.45;      // 위로 스크롤 — 위·아래 칸 자막 투명도
  const LONG_GAP = 1.6;     // 이보다 긴 빈 자리(간주)에서는 자막을 서서히 비운다
  const CROSS_W = 0.22;     // 페이드 교차 — 새 가사가 들어온 뒤 앞 가사가 0이 되는 시점
  const CROSS_GAP = 0.28;   // 두 가사 사이가 이보다 좁을 때만 교차시킨다
  const LYRIC_PT_MIN = 11;
  const LYRIC_PT_MAX = 28;
  const LYRIC_PT_DEF = 15;
  /* 노래방 자막 — 아직 부르지 않은 기본 글자의 투명도 (선명한 채워지는 글자와 대비) */
  const KARAOKE_BASE_A = 0.45;

  function lyricFont() { return R().FONT[st.font] || R().FONT.dandi; }
  /* 가사 색 — 'auto'(기본)일 때는 줄 수에 따라 자동으로 정해진다:
       1줄 → 흰색,  2줄 이상 → 첫째 줄 노랑 + 둘째 줄부터 흰색 (2026-12-10 사용자 지시)
     다른 색을 직접 고르면(color 에 색값) 그 색이 그대로 쓰인다. */
  const LY_AUTO = 'auto';
  const LY_AUTO_FIRST = '#FDE047';   // 기본 2줄일 때 첫째 줄 노랑
  const LY_AUTO_REST = '#FFFFFF';    // 기본 1줄·둘째 줄 흰색
  function isLyricAuto() {
    const c = st.els && st.els.lyrics && st.els.lyrics.color;
    return !c || c === LY_AUTO;
  }
  function lyricColor() {
    const el = st.els && st.els.lyrics;
    const c = el && el.color;
    return (typeof c === 'string' && c && c !== LY_AUTO) ? c : '#FFFFFF';
  }
  /* 둘째 줄 색 — 따로 고르지 않았으면(color2 없음) 첫째 줄 색을 그대로 쓴다 */
  function lyricColor2() {
    const el = st.els && st.els.lyrics;
    const c = el && el.color2;
    return (typeof c === 'string' && c) ? c : lyricColor();
  }
  function karaokeColor() {
    const el = st.els && st.els.lyrics;
    const c = el && el.karaokeColor;
    return (typeof c === 'string' && c) ? c : '#FFC93C';
  }
  function lyricAnim() { const a = st.anim; return LYRIC_ANIMS[a] ? a : (ANIM_LEGACY[a] || 'none'); }
  function animName(a) { return LYRIC_ANIMS[a] ? a : (ANIM_LEGACY[a] || 'none'); }

  /* 가사 글자 크기 — 한국어·영어를 따로 (pt → 캔버스 px, pl-render 와 같은 환산) */
  function lyricPtOf(v) {
    const n = Number(v);
    return n > 0 ? S.clamp(n, LYRIC_PT_MIN, LYRIC_PT_MAX) : LYRIC_PT_DEF;
  }
  function lyricPtKo() { return lyricPtOf(st.lyricPtKo); }
  function lyricPtEn() { return lyricPtOf(st.lyricPtEn); }
  function ptToPx(pt) {
    const { W, H } = R().size();
    return (pt * (96 / 72)) * (Math.min(W, H) / 390);
  }
  /** 한 줄의 글자 크기(px) — 한글이 있으면 한국어 크기, 없으면 영어 크기 */
  function linePx(line, elScale) {
    const f = lyricFont();
    const pt = L.hasHangul(line) ? lyricPtKo() : lyricPtEn();
    return Math.max(10, ptToPx(pt) * f.sizeScale * (elScale || 1));
  }

  /** 큐 → 화면 줄들 (SRT 순서 그대로, 줄마다 제 크기·색) */
  /* 가사 줄 사이 — 2026-12-09 사용자 요청("가사 2줄일때 줄간격줄여")로 한 덩어리처럼 촘촘하게.
     (한 줄일 때는 쓰이지 않아 한 줄 가사의 크기·자리는 예전 그대로) */
  function lyricGap(f) {
    const r = (f && f.lineRatio) || 1.6;
    return Math.max(1.06, Math.min(r * 0.76, r - 0.34, 1.32));
  }

  function lyricRows(g, cue, elScale, maxW) {
    const f = lyricFont();
    const rows = [];
    const src = L.linesOf(cue);
    const auto = isLyricAuto();
    /* 기본(auto) 색 — 2줄 이상이면 첫째 줄만 노랑, 나머지는 흰색 (1줄이면 흰색) */
    const multi = src.length > 1;
    src.forEach((ln, i) => {
      const size = linePx(ln, elScale);
      const color = auto
        ? ((i === 0 && multi) ? LY_AUTO_FIRST : LY_AUTO_REST)
        : (i === 0 ? lyricColor() : lyricColor2());
      g.font = `${f.weight} ${Math.max(8, size)}px ${f.family}`;
      wrapLyric(g, ln, size, maxW).forEach((text) => {
        rows.push({ text, size, lh: size * lyricGap(f), color });
      });
    });
    return rows;
  }

  function rowsHeight(rows) { return rows.reduce((a, r) => a + r.lh, 0); }

  /** 줄 묶음을 가운데(cy)에 맞춰 그린다. scale 로 통째로 줄일 수 있다(이전 가사).
      모양이 그대로인 프레임(정크기·불투명)은 drawRowsBaked 가 구워 둔 한 장을 붙인다. */
  function drawRows(g, rows, cx, cy, scale, alpha) {
    if (!rows.length) return null;
    const f = lyricFont();
    const sc = scale == null ? 1 : scale;
    const total = rowsHeight(rows) * sc;
    const wa = S.clamp(alpha == null ? 1 : alpha, 0, 1);
    const top = cy - total / 2;
    /* 2026-12-11 — 같은 가사·같은 자리에서 흐려지지 않는(100%) 프레임은
       그림자까지 구워 둔 한 장을 붙인다 (매 프레임 shadowBlur 로 새로 그리지 않는다) */
    if (sc === 1 && wa >= 0.999) {
      const baked = drawRowsBaked(g, rows, cx, top, 1);
      if (baked) return { total, widest: baked.widest, top, bottom: cy + total / 2 };
    }
    let y = cy - total / 2;
    let widest = 0;
    g.shadowColor = 'rgba(0,0,0,0.6)';
    rows.forEach((r) => {
      const size = Math.max(8, r.size * sc);
      const lh = r.lh * sc;
      g.font = `${f.weight} ${size}px ${f.family}`;
      g.shadowBlur = size * 0.3;
      g.fillStyle = r.color;
      g.globalAlpha = wa;
      g.fillText(r.text, cx, y + lh / 2);
      widest = Math.max(widest, g.measureText(r.text).width);
      y += lh;
    });
    return { total, widest, top: cy - total / 2, bottom: cy + total / 2 };
  }

  /* ---------- 가사 한 덩어리 캐시 (2026-12-11 저장 속도) ----------
     같은 가사·같은 자리·정크기·불투명(100%)일 때 그림자까지 한 장으로 구워 두고 붙인다.
     글자가 움직이거나 흐려지는 순간(롤테이프·페이드 교차·노래방 채우기)은 예전처럼 그 자리에서 그린다.
     · 판 픽셀 좌표에 정수 픽셀만큼 옮겨 굽고 그 자리에 붙인다 — 글자 모양이 1픽셀도 달라지지 않는다
     · 노래방 기본 글씨처럼 투명도를 넣어 굽는 경우는 bakedA 로 넘긴다 */
  const lyLayerCache = new Map();
  const LY_KEEP = 6;

  function lyLayerClear() {
    lyLayerCache.forEach((e) => {
      e.dropped = true;
      try { if (e.bmp && e.bmp.close) e.bmp.close(); } catch (err) { /* ignore */ }
      e.bmp = null; e.cv = null;
    });
    lyLayerCache.clear();
  }

  function lyLayerGet(key) {
    const e = lyLayerCache.get(key);
    if (!e) return null;
    lyLayerCache.delete(key);
    lyLayerCache.set(key, e);
    return e;
  }

  function lyLayerSet(key, e) {
    lyLayerCache.set(key, e);
    while (lyLayerCache.size > LY_KEEP) {
      const k = lyLayerCache.keys().next().value;
      const old = lyLayerCache.get(k);
      old.dropped = true;
      try { if (old.bmp && old.bmp.close) old.bmp.close(); } catch (err) { /* ignore */ }
      old.bmp = null; old.cv = null;
      lyLayerCache.delete(k);
    }
  }

  /* 같은 글자가 같은 자리에 '두 번 연속' 요구될 때만 굽는다.
     롤테이프·슬라이드처럼 자리가 매 프레임 바뀌는 구간에서 프레임마다 새로 굽지 않게. */
  const lyPosGuard = new Map();
  function lyPosStill(baseKey, pos) {
    const last = lyPosGuard.get(baseKey);
    if (last === pos) return true;
    lyPosGuard.delete(baseKey);
    lyPosGuard.set(baseKey, pos);
    while (lyPosGuard.size > 64) lyPosGuard.delete(lyPosGuard.keys().next().value);
    return false;
  }

  /* 가사 줄 묶음을 판 픽셀 그대로 한 장에 굽고 붙인다. 실패하면 null (부르는 쪽이 직접 그린다) */
  function drawRowsBaked(g, rows, cx, top, bakedA) {
    if (!rows.length) return null;
    const cv = R().getCanvas();
    if (!cv || !cv.width || !cv.height) return null;
    const { W, H } = R().size();
    const sx = cv.width / W, sy = cv.height / H;
    const f = lyricFont();
    const align = g.textAlign || 'center';
    const baseline = g.textBaseline || 'middle';
    const offX = g.shadowOffsetX || 0, offY = g.shadowOffsetY || 0;
    const baseKey = [cv.width, cv.height, W, H, f.family, f.weight, bakedA, align, baseline, offX, offY,
      rows.map((r) => [r.text, r.size, r.lh, r.color].join('\u0001')).join('\u0002')].join('|');
    /* 자리가 매 프레임 바뀌는 중(롤테이프·슬라이드)이면 굽지 않고 그 자리에서 그린다 */
    if (!lyPosStill(baseKey, cx + '|' + top)) return null;
    const key = baseKey + '|' + cx + '|' + top;
    let e = lyLayerGet(key);
    if (!e) {
      /* 폭·높이 재기 (붙일 자리 계산용) */
      let widest = 0, maxSize = 0;
      rows.forEach((r) => {
        const size = Math.max(8, r.size);
        g.font = `${f.weight} ${size}px ${f.family}`;
        widest = Math.max(widest, g.measureText(r.text).width);
        if (size > maxSize) maxSize = size;
      });
      const total = rowsHeight(rows);
      const pad = maxSize * 0.85;
      const x0 = align === 'left' ? cx : align === 'right' ? cx - widest : cx - widest / 2;
      const dx0 = Math.max(0, Math.floor((x0 - pad) * sx));
      const dy0 = Math.max(0, Math.floor((top - pad) * sy));
      const dx1 = Math.min(cv.width, Math.ceil((x0 + widest + pad) * sx));
      const dy1 = Math.min(cv.height, Math.ceil((top + total + pad) * sy));
      if (dx1 > dx0 && dy1 > dy0) {
        let c = null;
        try { c = document.createElement('canvas'); } catch (err) { c = null; }
        if (c) {
          c.width = dx1 - dx0; c.height = dy1 - dy0;
          const g2 = c.getContext('2d');
          if (g2) {
            g2.setTransform(sx, 0, 0, sy, -dx0, -dy0);
            g2.textAlign = align;
            g2.textBaseline = baseline;
            g2.shadowColor = 'rgba(0,0,0,0.6)';
            g2.shadowOffsetX = offX;
            g2.shadowOffsetY = offY;
            let y = top;
            rows.forEach((r) => {
              const size = Math.max(8, r.size);
              g2.font = `${f.weight} ${size}px ${f.family}`;
              g2.shadowBlur = size * 0.3;
              g2.fillStyle = r.color;
              g2.globalAlpha = bakedA;
              g2.fillText(r.text, cx, y + r.lh / 2);
              y += r.lh;
            });
            e = { cv: c, bmp: null, dx: dx0, dy: dy0, widest };
            /* 실기기에서 저장 도중 캔버스가 비는 일을 피하려고 고정 이미지로도 떠 둔다 */
            if (typeof createImageBitmap === 'function') {
              try {
                createImageBitmap(c).then((b) => {
                  if (e.dropped) { try { if (b.close) b.close(); } catch (err) { /* ignore */ } return; }
                  e.bmp = b;
                }).catch(() => { /* 캔버스 그대로 쓴다 */ });
              } catch (err) { /* ignore */ }
            }
            lyLayerSet(key, e);
          }
        }
      }
    }
    if (!e) return null;
    const src = e.bmp || e.cv;
    if (!src) return null;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    /* 구운 한 장은 그 자체로 완성된 그림 — 앞 블록이 남긴 투명도·그림자 설정을 지운다 */
    g.globalAlpha = 1;
    g.shadowBlur = 0;
    g.shadowColor = 'rgba(0,0,0,0)';
    try { g.drawImage(src, e.dx, e.dy); } catch (err) { g.restore(); return null; }
    g.restore();
    return { widest: e.widest };
  }

  /** 그 시간에 걸쳐 있는 가사 줄 번호 (없으면 -1) */
  function cueIndexAtT(t) {
    const cues = st.cues || [];
    for (let i = 0; i < cues.length; i++) {
      if (t >= cues[i].start - 0.001 && t < cues[i].end + 0.001) return i;
    }
    return -1;
  }

  /** 글자를 폭에 맞춰 줄바꿈 (한글은 글자 단위로도 끊는다) */
  function wrapLyric(g, text, size, maxW) {
    const src = String(text == null ? '' : text).replace(/\r/g, '').trim();
    if (!src) return [];
    const out = [];
    src.split('\n').forEach((para) => {
      let line = '';
      for (const ch of para) {
        if (line && g.measureText(line + ch).width > maxW) { out.push(line); line = ch; }
        else line += ch;
      }
      if (line.trim()) out.push(line.trim());
    });
    return out;
  }


  /* ---------- 5종 그리기 ---------- */
  /* 가사 한 마디의 인/아웃 시간 — 길이에 비례하되 짧은 가사에서 너무 급하지 않게.
     (2026-12-10 사용자 요청 "다음 자막 속도가 좀 빠른것같아 천천히 변화되도록 / 페이드도 서서히"
      → 0.12~0.32초이던 것을 0.24~0.65초로 늘려 서서히 피어오르고 서서히 사라지게 했다) */
  function fadeDurs(cue) {
    const dur = Math.max(0.12, cue.end - cue.start);
    const d = Math.max(0.24, Math.min(0.65, dur * 0.45));
    return { inD: d, outD: d };
  }
  /* 페이드 알파 — S자 곡선. 다음 가사와 사이가 좁으면 꺼지는 끝을 새 가사가
     들어온 뒤(CROSS_W)까지 늦춰 두 가사가 겹쳐 부드럽게 교차하게 한다.
     앞 가사는 빠르게 흐려지고 새 가사는 천천히 떠오르므로, 두 글자가 같은 자리에
     진하게 겹쳐 뭉개지지는 않는다(합쳐도 0.7 안팎). */
  function fadeAlpha(cue, next, t) {
    const { inD, outD } = fadeDurs(cue);
    const gap = next ? next.start - cue.end : 99;
    /* 아주 짧은 가사(0.8초 미만)는 교차시키지 않는다 — 둘 다 진한 채로 겹쳐 뭉개진다 */
    const near = !!next && gap >= -0.05 && gap <= CROSS_GAP && (cue.end - cue.start) >= 0.8;
    const cut = near ? next.start + CROSS_W : cue.end;
    /* 나가는 시간도 충분히 길게 — 다만 가사가 아주 짧으면 시작하자마자 흐려지지 않게 */
    const outSpan = Math.min(outD, Math.max(0.2, cut - (cue.start + inD * 0.4)));
    return Math.min(ss((t - cue.start) / inD), ss((cut - t) / outSpan));
  }
  /* 그 시간에 마지막으로 시작한 가사 줄 번호 (가사 사이 빈 자리에서 앞 가사를 찾는다) */
  function lastStartedIdx(t) {
    const cues = st.cues || [];
    let j = -1;
    for (let i = 0; i < cues.length; i++) { if (cues[i].start <= t) j = i; else break; }
    return j;
  }

  /* ---------- 위로 스크롤(롤테이프) ---------- */
  /* 한 큐의 줄 묶음을 기억해 둔다 — 롤은 한 화면에 3~4개를 그리므로 매 프레임 다시 재지 않는다.
     (WeakMap 이라 큐가 사라지면 저절로 정리되고, 임시 저장에도 딸려 가지 않는다) */
  const rowsCache = new WeakMap();
  function lyricRowsCached(g, cue, elScale, maxW) {
    if (!cue) return null;
    const sig = `${st.font}|${lyricPtKo()}|${lyricPtEn()}|${elScale}|${Math.round(maxW)}|`
      + `${isLyricAuto()}|${lyricColor()}|${lyricColor2()}|${cue.start}|${cue.end}|${L.linesOf(cue).join('\u0001')}`;
    const hit = rowsCache.get(cue);
    if (hit && hit.sig === sig) return hit.rows;
    const rows = lyricRows(g, cue, elScale, maxW);
    rowsCache.set(cue, { sig, rows });
    return rows;
  }

  /* 자막 블록 사이 세로 간격 — 2줄·3줄처럼 줄이 많을수록(그리고 글자가 클수록) 넉넉히 띄운다
     (2026-12-10 사용자 요청 "자막이 두줄이면 간격을 조정해") */
  function stackGap(a, b) {
    const rowsA = a || [];
    const rowsB = b || [];
    const lines = Math.max(rowsA.length, rowsB.length, 1);
    let size = 0;
    rowsA.concat(rowsB).forEach((r) => { if (r.size > size) size = r.size; });
    return Math.max(10, Math.max(10, size) * (0.42 + 0.26 * (lines - 1)));
  }

  /* 롤 한 칸 — 새 가사(k)가 아래 칸에서 가운데로 감겨 올라오는 구간.
     가사가 짧으면 비례해 줄이고, 앞 가사가 끝난 자리에서 시작한다. */
  function rollWin(k) {
    const cues = st.cues || [];
    const c = cues[k];
    if (!c) return null;
    const dur = Math.max(0.12, c.end - c.start);
    const trD = Math.max(0.34, Math.min(TR_SCROLL, dur * 0.62));
    let t0 = c.start - trD * 0.3;
    const prev = cues[k - 1];
    if (prev) t0 = Math.max(t0, Math.min(prev.end, c.start) - 0.04);
    return { t0, trD };
  }

  /* 지금 어느 칸이 감기고 있는지 — k: 가운데로 올라올(또는 올라온) 가사, u: 0→1 */
  function rollAt(t) {
    const cues = st.cues || [];
    let k = -1;
    for (let i = 0; i < cues.length; i++) {
      const w = rollWin(i);
      if (w && t >= w.t0) k = i;
      else if (w) break;
    }
    if (k < 0) return null;
    const w = rollWin(k);
    return { k, u: S.clamp((t - w.t0) / w.trD, 0, 1) };
  }

  /* 긴 간주 — 가사가 끝나고 한참 비면 그 자막을 서서히 비운다 (짧은 틈은 다음 가사를 기다린다) */
  function tailFade(i, t) {
    const cues = st.cues || [];
    const c = cues[i];
    if (!c) return 0;
    if (t <= c.end) return 1;
    const n = cues[i + 1];
    const gap = n ? n.start - c.end : 99;
    if (gap <= LONG_GAP) return 1;
    return ss((c.end + 0.5 + 0.55 - t) / 0.55);
  }

  /* 위로 스크롤 = 롤테이프.
     화면에 [이전 가사(작게·흐리게)] · [현재 가사(정크기·선명)] · [다음 가사(작게·흐리게)]
     세 줄이 세로로 서 있고, 새 가사 차례가 되면 세 줄이 한꺼번에 위로 감긴다.
       · 아래 칸의 다음 가사   → 가운데로 감겨 올라오며 정크기·선명으로
       · 가운데의 현재 가사   → 위 칸으로 밀려 올라가며 작게(0.74)·흐리게(0.45)로
       · 그 위의 지은 가사    → 더 위로 올라가며 0.45 → 0 으로 사라짐
       · 아래에 새 다음 가사   → 아래에서 올라오며 0 → 0.45 로 나타남
     위치도 크기도 모두 같은 S자 곡선(ss)으로 움직여 롤테이프가 천천히 감기듯 보인다. */
  function paintScrollRoll(g, t, cx, cy, elScale, maxW) {
    const cues = st.cues || [];
    const now = rollAt(t);
    if (!now) return null;
    const k = now.k;
    const eu = ss(now.u);
    const mix = (a, b, v) => a + (b - a) * v;
    const rowsOf = (i) => (cues[i] ? lyricRowsCached(g, cues[i], elScale, maxW) : null);
    const hOf = (i) => { const r = rowsOf(i); return r && r.length ? rowsHeight(r) : 0; };
    const gapOf = (i, j) => stackGap(rowsOf(i), rowsOf(j));

    /* m 이 가운데일 때 n 번째 가사가 놀 자리 (cy 기준 위아래 거리, 위가 −) */
    const slotY = (m, n) => {
      if (n === m) return 0;
      let y = 0;
      if (n < m) {
        y = -(hOf(m) / 2 + gapOf(m, m - 1) + hOf(m - 1) * ROLL_S / 2);
        for (let i = m - 1; i > n; i--) y -= (hOf(i) * ROLL_S / 2 + gapOf(i, i - 1) + hOf(i - 1) * ROLL_S / 2);
      } else {
        y = hOf(m) / 2 + gapOf(m, m + 1) + hOf(m + 1) * ROLL_S / 2;
        for (let i = m + 1; i < n; i++) y += (hOf(i) * ROLL_S / 2 + gapOf(i, i + 1) + hOf(i + 1) * ROLL_S / 2);
      }
      return y;
    };

    const m = k - 1;                    // 지금 가운데에 있는 가사 (첫 가사면 없음)
    const hasM = m >= 0 && !!cues[m];
    /* 감기기 전(A: 가운데가 k-1) → 감긴 뒤(B: 가운데가 k) */
    const posA = (n) => (hasM ? slotY(m, n) : slotY(k, n) + (n === k ? hOf(k) * 0.55 : 0));
    const yOf = (n) => mix(posA(n), slotY(k, n), eu);

    /* 감기기 직전 아래 칸에 있던 밝기 — 긴 간주 뒤에는 이미 사라져 있어 0 에서 올라온다 */
    const w0 = rollWin(k);
    const prevA0 = hasM ? ROLL_A * tailFade(m, w0 ? w0.t0 : t) : 0;
    /* 지금 가운데 가사가 긴 간주로 흐려지는 중이면 위·아래 칸도 같이 비운다 */
    const dimAll = tailFade(k, t);
    /* 다음 가사가 한참 뒤면 아래 칸에 미리 띄우지 않는다 */
    const nextCue = cues[k + 1];
    const gapNext = nextCue ? nextCue.start - cues[k].end : 99;
    const nextVis = !nextCue ? 0 : (gapNext <= LONG_GAP ? 1 : ss((LONG_GAP + 0.9 - gapNext) / 0.9));
    const plan = [
      /* i, 크기, 투명도 — 뒤에 있는 것부터 그리고 가운데를 맨 마지막에 얹는다 */
      /* 새 다음 가사는 롤이 반쯤 감긴 뒤부터 아래 칸에 나타난다 (감기기 전 빈 자리에
         먼저 나타나 위·아래 칸이 겹쳐 보이지 않게) */
      [k + 1, ROLL_S, ROLL_A * ss((eu - 0.4) / 0.6) * nextVis],
      [k - 2, ROLL_S, ROLL_A * (1 - eu) * dimAll],
      [k - 1, mix(1, ROLL_S, eu), mix(hasM ? 1 : 0, ROLL_A, eu) * dimAll],
      [k, mix(ROLL_S, 1, eu), mix(prevA0, dimAll, eu)]
    ];

    let box = null;
    let best = Infinity;
    plan.forEach(([i, sc, al]) => {
      if (i < 0 || i >= cues.length || al <= 0.004) return;
      const rows = rowsOf(i);
      if (!rows || !rows.length) return;
      const y = yOf(i);
      const b = drawRows(g, rows, cx, cy + y, sc, al);
      /* 선택 틀·손으로 옮기기는 가운데에 가장 가까운 자막을 따른다 */
      if (b && Math.abs(y) < best) { best = Math.abs(y); box = b; }
    });
    return box;
  }

  function paintLyricsOwn(g, t) {
    const anim = lyricAnim();
    const el = st.els && st.els.lyrics;
    const cues = st.cues || [];
    if (!el || !cues.length) return null;
    const idx = cueIndexAtT(t);
    const { W, H } = R().size();
    const maxW = W * 0.9;
    const cx = (el.x == null ? 0.5 : el.x) * W;
    const cy = (el.y == null ? 0.8 : el.y) * H;
    const elScale = el.scale || 1;

    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    /* 위로 스크롤(롤테이프) — 가사 사이 빈 자리에서도 롤이 끊기지 않아야 해서 먼저 그린다 */
    if (anim === 'scrollup') {
      const box = paintScrollRoll(g, t, cx, cy, elScale, maxW);
      g.restore();
      if (!box) return null;
      const pad = Math.max(8, Math.min(W, H) * 0.02);
      return {
        x0: cx - box.widest / 2 - pad,
        x1: cx + box.widest / 2 + pad,
        y0: box.top - pad,
        y1: box.bottom + pad
      };
    }

    /* 간주·전주 — 가사가 없는 자리. 페이드만, 앞 가사가 새 가사와 교차 중이면 이어 그린다 */
    if (idx < 0) {
      if (anim === 'fade') {
        const j = lastStartedIdx(t);
        const a = j >= 0 ? cues[j] : null;
        const b = j >= 0 ? cues[j + 1] : null;
        if (a && b && b.start - a.end <= CROSS_GAP) {
          const aPrev = fadeAlpha(a, b, t);
          if (aPrev > 0.004) {
            const pRows = lyricRowsCached(g, a, elScale, maxW);
            if (pRows.length) drawRows(g, pRows, cx, cy, 1, aPrev);
          }
        }
      }
      g.restore();
      return null;
    }
    const cue = cues[idx];
    const rows = lyricRowsCached(g, cue, elScale, maxW);
    if (!rows.length) { g.restore(); return null; }
    const blockH = rowsHeight(rows);
    const pad = Math.max.apply(null, rows.map((r) => r.size)) * 0.62;
    const span = Math.max(0.2, cue.end - cue.start - 0.06);
    const prog = S.clamp((t - cue.start) / span, 0, 1);
    let box = null;

    if (anim === 'slideup') {
      /* 위로 슬라이드 — 아래에서 천천히 올라오며 나타나고, 나갈 때는 살짝 더 위로
         떠오르며 곡선으로 흐려진다. 짧은 가사는 시간도 짧게 (2026-12-10: 0.12~0.3초 → 0.26~0.62초) */
      const dur = Math.max(0.12, cue.end - cue.start);
      const inD = Math.min(0.62, Math.max(0.26, dur * 0.45));
      const outD = Math.min(0.66, Math.max(0.28, dur * 0.45));
      const rise = (1 - eOut((t - cue.start) / inD)) * blockH * 0.3;
      const outE = ss((cue.end - t) / outD);
      const drift = (1 - outE) * blockH * 0.16;      // 나갈 때 살짝 위로
      box = drawRows(g, rows, cx, cy + rise - drift, 1, Math.min(ss((t - cue.start) / inD), outE));
    } else if (anim === 'karaoke') {
      /* 노래방 — 부르는 대로 픽셀 단위로 색이 차오르고, 끝나면 흰 글씨와
         노란 글씨가 같은 투명도로 함께 흐려진다(노란 잔상 없음).
         2026-12-10 사용자 지시: 노래방을 골랐을 때는 **아직 안 부른 기본 자막을 흐리게**
         (alpha 1 → 0.45) 두고, 채워지는 글자만 진하게(aCur) 그려 대비가 살아나게 한다. */
      const dur = Math.max(0.12, cue.end - cue.start);
      const inD = Math.min(0.4, Math.max(0.2, dur * 0.35));
      const outD = Math.min(0.55, Math.max(0.24, dur * 0.4));
      const aCur = Math.min(ss((t - cue.start) / inD), ss((cue.end - t) / outD));
      /* 기본 글씨는 0.45 로 흐리게 — 다 부른 뒤(흐려지지 않는 구간)에는
         그 0.45 를 그대로 구워 둔 한 장을 붙인다 (노란 채우기만 매 프레임 그린다) */
      const blockTop = cy - blockH / 2;
      const baked = (aCur >= 0.999) ? drawRowsBaked(g, rows, cx, blockTop, KARAOKE_BASE_A) : null;
      if (baked) box = { total: blockH, widest: baked.widest, top: blockTop, bottom: cy + blockH / 2 };
      else box = drawRows(g, rows, cx, cy, 1, aCur * KARAOKE_BASE_A);
      if (box) karaokeFillRows(g, rows, cx, box.top, prog, aCur);
    } else if (anim === 'fade') {
      /* 페이드 — S자 곡선으로 나타나고 사라진다. 앞 가사와 사이가 좁으면
         새 가사가 들어오는 동안 앞 가사도 함께 흐려지며 교차한다. */
      const prev = cues[idx - 1];
      if (prev && cue.start - prev.end <= CROSS_GAP) {
        const aPrev = fadeAlpha(prev, cue, t);
        if (aPrev > 0.004) {
          const pRows = lyricRowsCached(g, prev, elScale, maxW);
          if (pRows.length) drawRows(g, pRows, cx, cy, 1, aPrev);
        }
      }
      box = drawRows(g, rows, cx, cy, 1, fadeAlpha(cue, cues[idx + 1], t));
    } else {
      /* 없음 — 애니메이션 없이 바로 표시 */
      box = drawRows(g, rows, cx, cy, 1, 1);
    }
    g.restore();
    if (!box) return null;
    return {
      x0: cx - box.widest / 2 - pad,
      x1: cx + box.widest / 2 + pad,
      y0: box.top - pad,
      y1: box.bottom + pad
    };
  }

  /* 노래방 채우기 — 줄 폭을 모두 더한 픽셀에 prog 를 곱해, 지금 픽셀까지
     연속으로 채운다 (글자 단위 계단식 끊김 없이 물 흐르듯). alpha 는 기본 가사의
     투명도를 그대로 받아 흰 글씨와 노란 글씨가 함께 흐려진다. */
  function karaokeFillRows(g, rows, cx, top, prog, alpha) {
    const f = lyricFont();
    const wa = S.clamp(alpha == null ? 1 : alpha, 0, 1);
    if (wa <= 0.004) return;
    const widths = rows.map((r) => {
      g.font = `${f.weight} ${Math.max(8, r.size)}px ${f.family}`;
      return g.measureText(r.text).width;
    });
    const totalPx = widths.reduce((a, w) => a + w, 0);
    let left = totalPx * S.clamp(prog, 0, 1);
    if (left <= 0.4) return;
    g.save();
    g.fillStyle = karaokeColor();
    g.globalAlpha = wa;
    let y = top;
    rows.forEach((r, i) => {
      if (left <= 0.4) { y += r.lh; return; }
      const size = Math.max(8, r.size);
      const rw = widths[i];
      const take = Math.min(rw, left);
      g.font = `${f.weight} ${size}px ${f.family}`;
      g.shadowBlur = size * 0.25;
      const yy = y + r.lh / 2;
      g.save();
      g.beginPath();
      g.rect(cx - rw / 2, yy - size * 0.95, Math.max(0.5, take), size * 1.9);
      g.clip();
      g.fillText(r.text, cx, yy);
      g.restore();
      left -= take;
      y += r.lh;
    });
    g.restore();
  }

  /** R().draw 를 감싼다 — 미리보기·저장 모두 같은 그림이 나오도록 */
  function installEqPainter() {
    const baseDraw = R().draw;
    const baseFull = R().setFullRes;
    R().setFullRes = function (on) { reelsFullRes = !!on; return baseFull.call(R(), on); };
    /* pl-render 는 'auto'(기본 색)라는 값을 모른다 — 글자를 고치는 동안처럼
       pl-render 가 가사를 대신 그릴 때는 잠깐 흰색으로 바꿔 그린다 (다른 화면은 그대로) */
    const drawBase = (t) => {
      const lyEl = st.els && st.els.lyrics;
      const autoWas = !!lyEl && lyEl.color === LY_AUTO;
      if (autoWas) lyEl.color = LY_AUTO_REST;
      try { baseDraw.call(R(), t); }
      finally { if (autoWas) lyEl.color = LY_AUTO; }
    };
    R().draw = function (t) {
      syncEqRGB();
      const style = st.eq ? st.eq.style : null;   // null = 아무것도 고르지 않은 처음 상태 (안 그린다)
      const paint = style ? EQ_PAINT[style] : null;
      /* 가사는 5가지 애니메이션 모두 우리가 직접 그린다 (색·두 줄·영어 가사 포함) */
      const ownLyrics = !R().editingId;
      /* 그릴 이퀄이 없거나(처음) 직접 그리는 그림이면 pl-render 쪽 이퀄은 잠깐 꺼 둔다 */
      const hideBaseEq = style == null || !!paint;
      if (!paint && !ownLyrics && !hideBaseEq) {
        drawBase(t);
        drawGuides();
        return;
      }
      const eqWas = st.eq.style;
      const editWas = R().editingId;
      /* pl-render 가 자기 이퀄라이저·가사를 안 그리게 잠깐 꺼 둔다 */
      if (hideBaseEq) st.eq.style = 'off';
      if (ownLyrics) R().editingId = 'lyrics';
      try { drawBase(t); }
      finally { st.eq.style = eqWas; R().editingId = editWas; }
      if (paint) {
        let box = null;
        try { box = withEqCtx((g) => paint(g, t)); }
        catch (e) { console.warn('[plshop] eq', e); }
        if (box) {
          R().rects = R().rects || {};
          R().rects.eq = box;
          if (R().showSel && R().selId === 'eq' && !reelsFullRes) {
            /* 점선 상자·모서리 점이 예전과 같이 뜨도록 선택 틀도 우리가 잡아 준다 */
            const { W, H } = R().size();
            const pad = Math.max(6, Math.min(W, H) * 0.006);
            R().selFrame = { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad };
            drawEqSel(box);
          }
        }
      }
      if (ownLyrics) {
        let lr = null;
        try { lr = withEqCtx((g) => paintLyricsOwn(g, t)); }
        catch (e) { console.warn('[plshop] lyrics', e); }
        if (lr) {
          R().rects = R().rects || {};
          R().rects.lyrics = lr;
          if (R().showSel && R().selId === 'lyrics' && !reelsFullRes) {
            const { W, H } = R().size();
            const pad = Math.max(6, Math.min(W, H) * 0.006);
            R().selFrame = { x0: lr.x0 - pad, y0: lr.y0 - pad, x1: lr.x1 + pad, y1: lr.y1 + pad };
            drawEqSel(lr);
          }
        }
      }
      /* 글자를 끌어 가운데에 맞췄을 때의 가운데 안내선 */
      drawGuides();
    };
  }

  /* ---------- 글자 선택 / 추가 ---------- */
  function setSel(id) {
    selId = id;
    R().selId = id;
    R().showSel = !!id && isStageView(current);
    const t = $('#inputTitle');
    const s = $('#inputSub');
    if (t) t.classList.toggle('is-active', id === 'title');
    if (s) s.classList.toggle('is-active', id === 'sub');
    updateSelHandles();
  }

  /* 선택한 글자의 모서리 점·X 버튼 자리 잡기 (캔버스 좌표 → 화면 비율) */
  let handleKey = '';
  function updateSelHandles() {
    const box = $('#selBox');
    if (!box) return;
    const frame = R().selFrame;
    const show = !!frame && !inlineEdit && isStageView(current) && !!selId && R().showSel;
    if (!show) {
      if (!box.hidden) box.hidden = true;
      handleKey = '';
      return;
    }
    const { W, H } = R().size();
    const key = [selId, frame.x0, frame.y0, frame.x1, frame.y1, W, H].map((v) => (typeof v === 'number' ? v.toFixed(1) : v)).join(',');
    if (key === handleKey) return;
    handleKey = key;
    box.hidden = false;
    const px = (v, s) => (v / s) * 100;
    /* 점이 글자를 가리지 않게 상자 모서리에서 조금 바깥으로 */
    const fb = $('#frameBox');
    const fw = fb ? Math.max(1, fb.getBoundingClientRect().width) : 1;
    const fh = fb ? Math.max(1, fb.getBoundingClientRect().height) : 1;
    const ox = (7 / fw) * 100;
    const oy = (7 / fh) * 100;
    const pos = {
      nw: [px(frame.x0, W) - ox, px(frame.y0, H) - oy],
      ne: [px(frame.x1, W) + ox, px(frame.y0, H) - oy],
      sw: [px(frame.x0, W) - ox, px(frame.y1, H) + oy],
      se: [px(frame.x1, W) + ox, px(frame.y1, H) + oy]
    };
    $$('.sel-h', box).forEach((h) => {
      const p = pos[h.dataset.h];
      if (!p) return;
      h.style.left = p[0].toFixed(2) + '%';
      h.style.top = p[1].toFixed(2) + '%';
    });
    const del = $('#selDel');
    if (del) {
      /* 추가한 글자뿐 아니라 큰 주제·소제목도 모서리의 빨간 × 로 지울 수 있다 */
      const canDel = !!selId && (selId.indexOf('x-') === 0 || selId === 'title' || selId === 'sub');
      del.hidden = !canDel;
      del.style.left = pos.ne[0].toFixed(2) + '%';
      del.style.top = pos.ne[1].toFixed(2) + '%';
    }
  }

  function bindSelBox() {
    const box = $('#selBox');
    if (!box) return;
    const canvasPt = (clientX, clientY) => {
      const fb = $('#frameBox');
      if (!fb) return { x: 0, y: 0 };
      const r = fb.getBoundingClientRect();
      const { W, H } = R().size();
      return {
        x: ((clientX - r.left) / Math.max(1, r.width)) * W,
        y: ((clientY - r.top) / Math.max(1, r.height)) * H
      };
    };

    /* 모서리 점을 당기면 글자 크기만 바뀐다 (위치·사진은 그대로) */
    $$('.sel-h', box).forEach((h) => {
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const el = elFor(selId);
        const rect = R().rects && R().rects[selId];
        if (!el || !rect) return;
        const p = canvasPt(e.clientX, e.clientY);
        const cx = (rect.x0 + rect.x1) / 2;
        const cy = (rect.y0 + rect.y1) / 2;
        selDrag = { el, cx, cy, d0: Math.max(1, Math.hypot(p.x - cx, p.y - cy)), s0: el.scale || 1 };
        dragFreezeT = nowT();
        h.classList.add('is-drag');
        try { h.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      });
      h.addEventListener('pointermove', (e) => {
        if (!selDrag) return;
        e.preventDefault();
        const p = canvasPt(e.clientX, e.clientY);
        const d = Math.hypot(p.x - selDrag.cx, p.y - selDrag.cy);
        selDrag.el.scale = S.clamp(selDrag.s0 * (d / selDrag.d0), 0.2, 5);
        draw();
      });
      const endH = () => {
        if (!selDrag) return;
        selDrag = null;
        dragFreezeT = null;
        h.classList.remove('is-drag');
        savePrefsSoon();
        draw();
      };
      h.addEventListener('pointerup', endH);
      h.addEventListener('pointercancel', endH);
      h.addEventListener('lostpointercapture', endH);
    });

    const del = $('#selDel');
    if (del) {
      del.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
      del.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        delSelected();
      });
    }
  }

  function delSelected() {
    if (!selId) return;
    if (selId.indexOf('x-') === 0) { delExtra(); return; }
    if (selId === 'title' || selId === 'sub') {
      const el = st.els[selId];
      if (!el) return;
      el.text = '';
      if (selId === 'title') titleAuto = false;
      syncTextFields();
      syncHome();
      draw();
      savePrefsSoon();
      toast(selId === 'title' ? '큰 주제를 지웠어요' : '소제목을 지웠어요');
      setSel(null);
      draw();
    }
  }

  /* 추가 글자 기본 크기 배율 — 완성 영상에서도 잘 읽히게 키웠다 (2026-12-17).
     템플릿의 추가 글자는 각자 scale 값을 쓰므로 이 값과 상관없이 그대로다. */
  const EXTRA_DEFAULT_SCALE = 1.4;
  /* 처음 놓일 자리 — 지금 화면의 제목·소제목·가사·이퀄·다른 글자와 겹치지 않는 빈 자리를 고른다.
     실제로 한 프레임 그려 R.rects 로 잰 글자 상자를 견줘 보므로 글꼴·비율·템플릿이 달라도 겹치지 않는다. */
  function placeExtraFree(ex) {
    const Rr = R();
    const self = 'x-' + ex.id;
    const sz = Rr.size();
    const gap = Math.min(sz.W, sz.H) * 0.018;
    const cands = [0.62, 0.56, 0.68, 0.50, 0.72, 0.38, 0.44, 0.30, 0.76, 0.24, 0.84];
    const blocked = (r, rects) => {
      if (!r) return false;
      if (r.x0 < sz.W * 0.02 || r.x1 > sz.W * 0.98 || r.y0 < sz.H * 0.02 || r.y1 > sz.H * 0.98) return true;
      for (const k of Object.keys(rects)) {
        if (k === self) continue;
        const o = rects[k];
        if (!o) continue;
        if (r.x0 < o.x1 + gap && r.x1 > o.x0 - gap && r.y0 < o.y1 + gap && r.y1 > o.y0 - gap) return true;
      }
      return false;
    };
    for (const y of cands) {
      ex.y = y;
      draw();
      const rects = Rr.rects || {};
      if (rects[self] && !blocked(rects[self], rects)) return;
    }
    ex.y = 0.62;   /* 빈 자리를 못 찾으면 가운데 아래쪽에 둔다 */
    draw();
  }

  function addExtra() {
    const ex = { id: S.uid(), text: '글자를 입력하세요', x: 0.5, y: 0.62, scale: EXTRA_DEFAULT_SCALE, color: '#FFFFFF' };
    st.extras.push(ex);
    placeExtraFree(ex);
    setSel('x-' + ex.id);
    syncTextFields();
    syncHome();
    draw();
    savePrefsSoon();
    /* 바로 그 자리에서 고치게 한다 (엔터로 줄바꿈) */
    setTimeout(() => openInlineEdit('x-' + ex.id), 40);
  }

  function delExtra() {
    const ex = st.extras.find((x) => 'x-' + x.id === selId);
    if (!ex) return;
    st.extras = st.extras.filter((x) => x !== ex);
    setSel('title');
    syncHome();
    draw();
    savePrefsSoon();
  }

  function openTextEdit(id) {
    const ex = st.extras.find((x) => 'x-' + x.id === id);
    if (!ex) return;
    editingExtraId = ex.id;
    const ta = $('#textEditArea');
    if (ta) ta.value = ex.text || '';
    openModal('textModal');
    setTimeout(() => { try { if (ta) { ta.focus(); ta.select(); } } catch (e) { /* ignore */ } }, 80);
  }

  function saveTextEdit() {
    const ex = st.extras.find((x) => x.id === editingExtraId);
    editingExtraId = null;
    closeModal('textModal');
    if (!ex) return;
    const ta = $('#textEditArea');
    const v = ta ? String(ta.value || '').trim() : '';
    ex.text = v || '글자를 입력하세요';
    /* 직접 고쳐 쓴 글자는 사용자 글로 본다 — 다음에 템플릿을 눌러도 지우지 않는다 */
    delete ex.fromTpl;
    draw();
    savePrefsSoon();
    preloadFontsSoon();
    toast('글자를 고쳤어요');
  }

  function deleteEditingText() {
    const ex = st.extras.find((x) => x.id === editingExtraId);
    editingExtraId = null;
    closeModal('textModal');
    if (!ex) return;
    st.extras = st.extras.filter((x) => x !== ex);
    if (selId === 'x-' + ex.id) setSel('title');
    syncHome();
    draw();
    savePrefsSoon();
    toast('글자를 지웠어요');
  }

  function syncTextFields() {
    const t = $('#inputTitle');
    const s = $('#inputSub');
    if (t) { t.value = st.els.title.text || ''; growField(t); }
    if (s) { s.value = st.els.sub.text || ''; growField(s); }
  }

  function syncFonts() {
    $$('#fontChips [data-font]').forEach((b) => b.classList.toggle('is-on', b.dataset.font === st.font));
  }
  function syncEq() {
    $$('#eqChips [data-eq]').forEach((b) => b.classList.toggle('is-on', b.dataset.eq === st.eq.style));
    /* 파형 크기 — 이퀄 크기는 미리보기에서 손으로 맞춘다 */
    const amp = Math.round((st.eq.amp == null ? 1 : st.eq.amp) * 100);
    const ar = $('#eqAmpRange');
    const av = $('#eqAmpVal');
    if (ar) ar.value = String(S.clamp(amp, 40, 200));
    if (av) av.textContent = amp + '%';
    /* 색 */
    $$('#eqColorChips [data-eqcolor]').forEach((b) => {
      const on = b.dataset.eqcolor === (st.eq.color || 'white');
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function syncAnim() {
    const cur = lyricAnim();
    $$('#animChips [data-anim]').forEach((b) => {
      const on = animName(b.dataset.anim) === cur;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const ko = $('#lyKoRange');
    const en = $('#lyEnRange');
    if (ko) ko.value = String(lyricPtKo());
    if (en) en.value = String(lyricPtEn());
    const koV = $('#lyKoVal');
    const enV = $('#lyEnVal');
    if (koV) koV.textContent = String(lyricPtKo());
    if (enV) enV.textContent = String(lyricPtEn());
    syncKaraokeColor();
  }

  /* ============================================================
     미리보기 확대·이동 (2026-12-14)
     · 브라우저 확대(user-scalable=no)는 그대로 두고, 오직 미리보기(#frameBox)만
       두 손가락 핀치로 1.0× ~ 4.0× 키우고 확대한 상태에서 한 손가락으로 옮긴다.
     · #frameBox 에 transform 을 주면 box.getBoundingClientRect() 가 확대된 실제 화면
       좌표를 돌려주므로 toCanvas()·hit()·글자 드래그·모서리 점이 그대로 맞는다.
     · 사진 메뉴(gallery)에서는 예전처럼 사진 자체의 확대·이동이 먼저다.
     ============================================================ */
  const stageZoom = { s: 1, x: 0, y: 0 };
  const ZOOM_MAX = 4;        // 가장 크게
  const ZOOM_SNAP = 1.04;    // 이보다 작아지면 손을 뗄 때 곧바로 1배로
  const ZOOM_ON = 1.02;      // 이보다 크면 '확대한 상태'로 본다

  function stageZoomed() { return stageZoom.s > ZOOM_ON; }

  /** 확대 배율·이동값을 #frameBox 에 반영하고 배지를 맞춘다 */
  function applyStageZoom() {
    const box = $('#frameBox');
    if (!box) return;
    const fw = Math.max(1, box.clientWidth);
    const fh = Math.max(1, box.clientHeight);
    /* 확대한 만큼만 움직인다 — 미리보기가 무대 밖으로 완전히 밀려나지 않게 */
    const mx = Math.max(0, (fw * (stageZoom.s - 1)) / 2);
    const my = Math.max(0, (fh * (stageZoom.s - 1)) / 2);
    stageZoom.x = S.clamp(stageZoom.x, -mx, mx);
    stageZoom.y = S.clamp(stageZoom.y, -my, my);
    if (stageZoom.s < 1 || Math.abs(stageZoom.s - 1) < 0.001) {
      stageZoom.s = 1; stageZoom.x = 0; stageZoom.y = 0;
    }
    if (stageZoom.s === 1) {
      box.style.transform = '';
      box.classList.remove('is-zoomed');
    } else {
      box.style.transform = `translate3d(${stageZoom.x.toFixed(2)}px, ${stageZoom.y.toFixed(2)}px, 0) scale(${stageZoom.s.toFixed(4)})`;
      box.classList.add('is-zoomed');
    }
    syncZoomBadge();
  }

  function syncZoomBadge() {
    const b = $('#stageZoomBadge');
    if (!b) return;
    if (!stageZoomed()) { if (!b.hidden) b.hidden = true; return; }
    if (b.hidden) b.hidden = false;
    const txt = stageZoom.s.toFixed(1) + '×';
    const v = $('#stageZoomVal');
    if (v && v.textContent !== txt) v.textContent = txt;
    const al = `미리보기 ${stageZoom.s.toFixed(1)}배 — 눌러서 원래 크기로`;
    if (b.getAttribute('aria-label') !== al) b.setAttribute('aria-label', al);
  }

  /** 1배로 되돌린다 */
  function resetStageZoom() {
    const was = stageZoom.s !== 1 || stageZoom.x !== 0 || stageZoom.y !== 0;
    stageZoom.s = 1; stageZoom.x = 0; stageZoom.y = 0;
    if (was) applyStageZoom();
    else syncZoomBadge();
  }

  function bindStageZoom() {
    const b = $('#stageZoomBadge');
    if (!b) return;
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      resetStageZoom();
    });
  }

  /* ---------- 미리보기 손짓: 한 손가락으로 끌어 옮기기 · 톡 누르면 선택 · 크게보기 · 두 번 톡 → 그 자리에서 글자 고치기
     (글자 크기는 모서리 점으로만 바꾼다. 2026-12-14 — 두 손가락은 미리보기 자체를 키우고 옮긴다) ---------- */
  function bindGestures() {
    const box = $('#frameBox');
    const layer = $('#gestureLayer');
    if (!box || !layer) return;
    const pts = new Map();
    const cpts = new Map();  // 손가락 위치(화면 좌표) — 미리보기 확대·이동에 쓴다
    let drag = null;
    let tap = null;
    let swipe = null;   // 글자를 잡지 않은 손가락의 왼쪽 밀기 (뒷 배경 바꾸기)
    let pinch = null;   // 사진 메뉴에서 두 손가락으로 키우고 줄이는 중
    let stagePinch = null;   // 두 손가락으로 미리보기 자체를 키우고 줄이는 중
    let pan = null;          // 확대한 상태에서 한 손가락으로 미리보기를 옮기는 중

    const toCanvas = (clientX, clientY) => {
      const r = box.getBoundingClientRect();
      const { W, H } = R().size();
      return {
        x: ((clientX - r.left) / Math.max(1, r.width)) * W,
        y: ((clientY - r.top) / Math.max(1, r.height)) * H
      };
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

    layer.addEventListener('pointerdown', (e) => {
      if (!isStageView()) return;
      /* 글자를 고치는 중에 바깥을 누르면 그 자리에서 저장하고 끝낸다 */
      if (inlineEdit) { e.preventDefault(); commitInlineEdit(true); return; }
      e.preventDefault();
      try { layer.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      const p = toCanvas(e.clientX, e.clientY);
      pts.set(e.pointerId, p);
      cpts.set(e.pointerId, { x: e.clientX, y: e.clientY });

      /* 사진 메뉴에서만 — 고른 사진을 한 손가락으로 옮기고 두 손가락으로 키운다 */
      const inGallery = current === 'gallery' && sheetName === 'gallery';
      const photo = inGallery ? galleryView(gallerySelId) : null;

      if (pts.size > 1) {
        /* 두 손가락: 사진 메뉴에서는 사진 키우기·줄이기,
           다른 화면에서는 미리보기 자체를 키우기·줄이기 */
        tap = null;
        drag = null;
        swipe = null;
        pan = null;
        pinch = null;
        stagePinch = null;
        if (photo && pts.size === 2) {
          const [a, b] = Array.from(pts.values());
          pinch = {
            id: photo.id,
            view: photo.view,
            startDist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
            startS: photo.view.s || 1,
            startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            startView: { x: photo.view.x || 0, y: photo.view.y || 0 }
          };
        } else if (!inGallery && pts.size === 2) {
          /* 미리보기 확대 — 두 손가락 가운데 점이 그대로 따라오게 옮기면서 키운다 */
          const [a, b] = Array.from(cpts.values());
          const r = box.getBoundingClientRect();
          stagePinch = {
            startDist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
            startS: stageZoom.s,
            startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
            startView: { x: stageZoom.x, y: stageZoom.y },
            /* 변하지 않는 미리보기 한가운데(화면 좌표) — 지금 옮겨 둔 값은 빼고 잡는다 */
            center: { x: r.left + r.width / 2 - stageZoom.x, y: r.top + r.height / 2 - stageZoom.y }
          };
        }
        return;
      }

      if (pts.size === 1) {
        swipe = { x: e.clientX, y: e.clientY, used: false };
        const id = inGallery ? null : hit(p);
        tap = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, hitId: id };
        selAtDown = selId;
        if (inGallery) {
          /* 사진만 만진다 — 글자 고르기·재생 토글은 건드리지 않는다 */
          drag = photo ? {
            mode: 'photo', id: photo.id, view: photo.view, start: p,
            startView: { s: photo.view.s || 1, x: photo.view.x || 0, y: photo.view.y || 0 }
          } : null;
          return;
        }
        setSel(id || null);
        draw();
        if (!id) {
          /* 빈 곳을 잡았다 — 확대한 상태에서는 끌면 미리보기 자체가 움직인다 */
          drag = null;
          if (stageZoomed()) pan = { last: { x: e.clientX, y: e.clientY } };
          return;
        }
        const el = elFor(id);
        drag = el ? { mode: 'move', id, start: p, startPos: { x: el.x, y: el.y } } : null;
        if (drag) dragFreezeT = nowT();
        return;
      }
    });

    layer.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      if (inlineEdit) return;
      const p = toCanvas(e.clientX, e.clientY);
      pts.set(e.pointerId, p);
      cpts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size > 1) {
        /* 두 손가락 — 사진 메뉴에서 핀치(확대·축소)와 함께 두 손가락 사이를 따라 이동 */
        if (pinch && pinch.view && pts.size === 2) {
          e.preventDefault();
          const [a, b] = Array.from(pts.values());
          const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
          const { W, H } = R().size();
          const s = S.clamp((pinch.startS || 1) * (dist / pinch.startDist), 0.4, 4);
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const lim = pinch.id ? photoPanLimit(pinch.id, s) : null;
          const lx = lim ? lim.x : panLimit(s);
          const ly = lim ? lim.y : panLimit(s);
          pinch.view.s = Math.round(s * 1000) / 1000;
          pinch.view.x = S.clamp(pinch.startView.x + (mid.x - pinch.startMid.x) / W, -lx, lx);
          pinch.view.y = S.clamp(pinch.startView.y + (mid.y - pinch.startMid.y) / H, -ly, ly);
          draw();
        } else if (stagePinch && pts.size === 2) {
          /* 미리보기 자체를 키우기·줄이기 — 두 손가락 가운데 점을 따라 같이 옮긴다 */
          e.preventDefault();
          const [a, b] = Array.from(cpts.values());
          const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const s = Math.round(S.clamp(stagePinch.startS * (dist / stagePinch.startDist), 1, ZOOM_MAX) * 1000) / 1000;
          const k = s / Math.max(0.0001, stagePinch.startS);
          const c = stagePinch.center;
          stageZoom.s = s;
          stageZoom.x = (mid.x - c.x) - (stagePinch.startMid.x - c.x - stagePinch.startView.x) * k;
          stageZoom.y = (mid.y - c.y) - (stagePinch.startMid.y - c.y - stagePinch.startView.y) * k;
          applyStageZoom();
        }
        return;
      }
      if (tap) {
        if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 9) tap.moved = true;
        if (tap.moved) e.preventDefault();
      }
      /* 확대한 상태에서 빈 배경을 끌면 — 미리보기 화면을 옮긴다 */
      if (pan) {
        e.preventDefault();
        stageZoom.x += e.clientX - pan.last.x;
        stageZoom.y += e.clientY - pan.last.y;
        pan.last.x = e.clientX;
        pan.last.y = e.clientY;
        applyStageZoom();
        return;
      }
      /* 글자를 잡지 않은 채 왼쪽으로 밀면 뒷 배경 — 끼우기·가운데일 때만, 1배일 때만 (플릭 한 번에 한 단계) */
      if (!drag && swipe && !swipe.used && current !== 'gallery' && !stageZoomed() && st.bg.fit !== 'cover') {
        const dx = e.clientX - swipe.x;
        const dy = e.clientY - swipe.y;
        if (dx < -40 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          swipe.used = true;
          cycleBg();
        }
      }
      if (!drag) return;
      const { W, H } = R().size();

      if (drag.mode === 'move') {
        const el = elFor(drag.id);
        if (!el) return;
        let nx = S.clamp(drag.startPos.x + (p.x - drag.start.x) / W, 0.04, 0.96);
        let ny = S.clamp(drag.startPos.y + (p.y - drag.start.y) / H, 0.04, 0.96);
        /* 화면 한가운데에 가까워지면 살짝 딱 붙이고, 가운데 선을 보여 준다 */
        const snapX = Math.abs(nx - 0.5) * W <= 12;
        const snapY = Math.abs(ny - 0.5) * H <= 12;
        if (snapX) nx = 0.5;
        if (snapY) ny = 0.5;
        guideOn.x = snapX;
        guideOn.y = snapY;
        el.x = nx;
        el.y = ny;
        draw();
        savePrefsSoon();
      } else if (drag.mode === 'photo' && drag.view && drag.startView) {
        /* 사진만 움직인다 — x·y는 화면 폭에 대한 비율(1:1로 따라온다) */
        const lim = drag.id ? photoPanLimit(drag.id, drag.view.s || 1) : null;
        const lx = lim ? lim.x : panLimit(drag.view.s || 1);
        const ly = lim ? lim.y : panLimit(drag.view.s || 1);
        drag.view.x = S.clamp((drag.startView.x || 0) + (p.x - drag.start.x) / W, -lx, lx);
        drag.view.y = S.clamp((drag.startView.y || 0) + (p.y - drag.start.y) / H, -ly, ly);
        draw();
      }
    });

    const end = (e) => {
      const wasSingle = pts.size === 1;
      const tapped = tap && !tap.moved && wasSingle && (performance.now() - tap.t) < 400;
      const tapId = tap ? tap.hitId : null;
      const alreadySelected = !!tapId && selAtDown === tapId;
      const wasSelectedAtDown = !!selAtDown;
      pts.delete(e.pointerId);
      cpts.delete(e.pointerId);
      if (pts.size < 2) {
        pinch = null;
        if (stagePinch) {
          /* 두 손가락을 떼면 — 올린 값을 그대로 두거나(1배 넘게 키웠을 때) 곧바로 1배로 되돌린다 */
          stagePinch = null;
          if (stageZoom.s <= ZOOM_SNAP) resetStageZoom();
          else applyStageZoom();
        }
      }
      if (pts.size === 0) {
        drag = null;
        pan = null;
        dragFreezeT = null;
        if (guideOn.x || guideOn.y) { guideOn.x = false; guideOn.y = false; }
        if (tapped) {
          if (tapId && alreadySelected) {
            /* 글자를 두 번 톡 → 그 자리에서 바로 고친다 */
            openInlineEdit(tapId);
          } else if (!tapId) {
            /* 빈 곳을 톡 — 글자가 골라져 있으면 그것만 풀고,
               아무것도 안 골라져 있으면 인스타 릴스처럼 재생 ↔ 멈춤 */
            if (wasSelectedAtDown) setSel(null);
            else togglePlayByTap();
          } else {
            /* 글자를 처음 톡 → 고르기만 한다 (재생은 건드리지 않는다) */
          }
        }
        tap = null;
        swipe = null;
        savePrefsSoon();
        draw();
      }
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);

    /* 글자 고치는 칸 — 엔터는 줄바꿈, 완료 버튼이나 바깥을 누르면 저장, Esc면 취소 */
    const inp = $('#inlineText');
    const done = $('#inlineDone');
    if (inp) {
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') { ev.preventDefault(); commitInlineEdit(false); return; }
        if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); commitInlineEdit(true); return; }
        /* Enter 는 그대로 두어 줄바꿈이 들어가게 한다 */
        if (ev.key === 'Enter') setTimeout(growInline, 0);
      });
      inp.addEventListener('input', growInline);
      inp.addEventListener('blur', () => { if (inlineEdit) commitInlineEdit(true); });
      inp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    }
    if (done) {
      /* 누를 때 입력칸이 먼저 blur 되어 두 번 저장되지 않게 */
      done.addEventListener('pointerdown', (ev) => { ev.preventDefault(); ev.stopPropagation(); });
      done.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); commitInlineEdit(true); });
    }
    /* 키보드가 올라오거나 내려가면 고치기 칸·완료 단추를 다시 자리 잡는다 */
    if (window.visualViewport && window.visualViewport.addEventListener) {
      const reflow = () => { if (inlineEdit) placeInlineEditor(); };
      try {
        window.visualViewport.addEventListener('resize', reflow);
        window.visualViewport.addEventListener('scroll', reflow);
      } catch (e) { /* ignore */ }
    }
  }

  /* ---------- 글자 두 번 톡 → 그 자리에서 고치기 (인라인 입력) ---------- */
  let inlineEdit = null;   /* { id, kind, index, orig } */

  function cueIndexAt(t) {
    const cues = st.cues || [];
    for (let i = 0; i < cues.length; i++) {
      if (t >= cues[i].start - 0.001 && t <= cues[i].end + 0.001) return i;
    }
    return -1;
  }

  function openInlineEdit(id) {
    if (!id) return;
    const fb = $('#frameBox');
    const inp = $('#inlineText');
    const done = $('#inlineDone');
    const rect = R().rects && R().rects[id];
    if (!fb || !inp || !rect) return;
    if (current === 'saving' || current === 'complete') return;

    let value = '';
    let kind = 'els';
    let cueIndex = -1;
    if (id.indexOf('x-') === 0) {
      const ex = st.extras.find((x) => 'x-' + x.id === id);
      if (!ex) return;
      kind = 'extra';
      value = ex.text || '';
    } else if (id === 'lyrics') {
      cueIndex = cueIndexAt(nowT());
      if (cueIndex < 0) { toast('지금 이어지는 가사 줄이 없어요', 'err'); return; }
      kind = 'cue';
      value = st.cues[cueIndex].ko || st.cues[cueIndex].en || '';
    } else if (id === 'eq') {
      return;
    } else {
      const el = st.els[id];
      if (!el) return;
      kind = 'els';
      value = el.text || '';
    }

    const { W, H } = R().size();
    const fw = Math.max(1, fb.clientWidth);
    const fh = Math.max(1, fb.clientHeight);
    /* 확대해 둔 상태면 화면에 보이는 크기(배율을 곱한 값)로 자리를 잡는다 */
    const zs = stageZoomed() ? stageZoom.s : 1;
    const fwV = fw * zs;
    const fhV = fh * zs;
    const x0 = (rect.x0 / W) * fw * zs;
    const x1 = (rect.x1 / W) * fw * zs;
    const y0 = (rect.y0 / H) * fh * zs;
    const y1 = (rect.y1 / H) * fh * zs;
    const wPx = Math.min(fwV - 10, Math.max(150, (x1 - x0) + 24));
    const fsPx = Math.round(Math.max(13, Math.min(28, fhV * 0.055 + 12, (y1 - y0) / Math.max(1, value.split('\n').length) * 0.62)));

    /* 캔버스에 보이는 글꼴 그대로 고치도록 */
    const f = R().FONT[st.font] || R().FONT.dandi;
    inp.value = value;
    inp.style.fontFamily = f.family;
    inp.style.fontWeight = String(f.weight);
    inp.style.fontSize = fsPx + 'px';
    inp.style.width = Math.round(wPx) + 'px';
    inlineFsPx = fsPx;
    inlineLeftV = Math.round(Math.max(4, Math.min(fwV - wPx - 4, (x0 + x1) / 2 - wPx / 2)));
    inlineTopV = Math.round(Math.max(26, Math.min(fhV - 60, y0)));
    inlineZoomOn = zs > 1;
    inlineZoomS = zs;
    inlineWV = Math.round(wPx);
    inlineTop = Math.round(inlineTopV / zs);
    if (zs > 1) {
      inp.style.left = Math.round(inlineLeftV / zs) + 'px';
      inp.style.top = inlineTop + 'px';
    } else {
      /* 1배 — 예전과 똑같이 (확대하다 남은 변환이 있으면 지운다) */
      inp.style.transform = '';
      inp.style.transformOrigin = '';
      if (done) { done.style.transform = ''; done.style.transformOrigin = ''; }
      inp.style.left = inlineLeftV + 'px';
      inp.style.top = inlineTopV + 'px';
    }
    /* 먼저 보이게 해야 글 높이(scrollHeight)를 잴 수 있다 —
       숨어 있을 때 재면 늘 0 이라 칸이 한 줄로 쪼그라들었다 */
    inp.hidden = false;
    inp.style.height = 'auto';
    if (done) done.hidden = false;
    placeInlineEditor();
    /* 고치는 동안에는 오른쪽 메뉴를 잠시 숨겨 글자·완료 단추를 가리지 않게 */
    document.body.classList.add('is-inline-editing');

    inlineEdit = { id, kind, index: cueIndex, orig: value };
    R().showSel = false;
    R().editingId = id;
    setSel(null);
    draw();
    setTimeout(() => {
      try {
        inp.focus();
        const n = inp.value.length;
        inp.setSelectionRange(n, n);
        /* 글이 길어 칸 안을 스크롤해야 할 때는 첫 줄부터 보이게 (위 줄이 가려 있지 않게) */
        inp.scrollTop = 0;
      } catch (e) { /* ignore */ }
    }, 40);
  }

  /* 입력칸 크기·자리 — 글자 수나 글씨 크기에 눌리지 않게 최소 네 줄은 보이게 열고,
     글이 길면 칸 안에서 위아래로 스크롤한다. 완료 단추는 칸 밖으로 밀리지 않게 둔다. */
  const INLINE_MIN_LINES = 4;
  let inlineFsPx = 15;
  let inlineTop = 26;
  /* 확대한 상태에서 고칠 때 쓰는 자리(화면 기준 px) */
  let inlineZoomOn = false;
  let inlineZoomS = 1;
  let inlineLeftV = 0;
  let inlineTopV = 0;
  let inlineWV = 150;

  function inlineLineH(fsPx) { return Math.max(15, Math.round(fsPx * 1.28)); }

  function placeInlineEditor() {
    if (inlineZoomOn) { placeInlineEditorZoomed(); return; }
    const inp = $('#inlineText');
    const done = $('#inlineDone');
    const fb = $('#frameBox');
    if (!inp || !fb || inp.hidden) return;
    const fh = Math.max(1, fb.clientHeight);
    const fw = Math.max(1, fb.clientWidth);
    const lineH = inlineLineH(inlineFsPx);
    const btnH = 28;
    const gap = 6;

    /* 화면에 보이는 아래 끝 — 안드로이드 키보드가 올라오면 이 값이 줄어든다 */
    let bottom = fh;
    const vv = window.visualViewport;
    if (vv && vv.height) {
      try {
        const fbTop = fb.getBoundingClientRect().top;
        const vis = vv.height + (vv.offsetTop || 0) - fbTop;
        if (vis >= lineH * 3) bottom = Math.min(fh, vis);
      } catch (e) { /* ignore */ }
    }

    /* 완료 단추까지 들어갈 만큼만 아래를 쓴다 */
    const limit = bottom - btnH - gap - 4;
    const maxH = Math.max(lineH * 2 + 12, Math.min(fh * 0.62, limit - 2));

    /* 지금 글의 전체 높이 (넘치면 최대 높이에서 칸 안 스크롤) */
    let contentH = 0;
    try { contentH = inp.scrollHeight || 0; } catch (e) { contentH = 0; }
    const wantH = Math.max(lineH * INLINE_MIN_LINES + 12, contentH + 4);
    const h0 = Math.round(Math.min(maxH, wantH));

    /* 자리 — 원래 글자 자리에 두되, 칸+완료 단추가 화면 안에 들어오게 위로 올린다 */
    let top = Math.round(Math.max(2, Math.min(Math.max(2, fh - h0 - 2), inlineTop)));
    if (limit - (top + h0) < 0) top = Math.round(Math.max(2, limit - h0));
    let h = h0;
    if (limit - (top + h) < 0) h = Math.round(Math.max(lineH * 2 + 12, limit - top));

    inp.style.top = top + 'px';
    inp.style.height = h + 'px';

    if (done && !done.hidden) {
      let dTop = top + h + gap;
      if (dTop + btnH > bottom - 2) dTop = top - btnH - gap;   // 아래가 좁으면 박스 위로
      dTop = Math.max(2, Math.min(fh - btnH - 2, dTop));
      done.style.top = Math.round(dTop) + 'px';
      const inLeft = parseFloat(inp.style.left || '0') || 0;
      const inW = parseFloat(inp.style.width || '0') || 0;
      done.style.left = Math.round(Math.max(6, Math.min(fw - 62, inLeft + inW - 54))) + 'px';
    }
  }

  /* 확대해 둔 미리보기 위에서 글자를 고칠 때 —
     칸은 화면에서 원래 크기(1배)로 보이게 되돌리고(scale(1/s)), 자리만 확대된 글자에 맞춘다.
     (칸까지 2.5배로 커지면 화면을 다 덮고 완료 단추가 밖으로 나간다) */
  function placeInlineEditorZoomed() {
    const inp = $('#inlineText');
    const done = $('#inlineDone');
    const fb = $('#frameBox');
    if (!inp || !fb || inp.hidden) return;
    const zs = inlineZoomS > 1 ? inlineZoomS : 1;
    const lineH = inlineLineH(inlineFsPx);
    const btnH = 28;
    const gap = 6;
    const br = fb.getBoundingClientRect();
    const fwV = Math.max(1, br.width);
    const fhV = Math.max(1, br.height);

    /* 지금 화면에 실제로 보이는 아래 끝 — 무대(stage-host) 안·키보드 위까지 */
    let bottomV = fhV;
    try {
      const host = fb.closest('.stage-host');
      if (host) {
        const hr = host.getBoundingClientRect();
        bottomV = Math.min(bottomV, hr.bottom - br.top);
      }
      const vv = window.visualViewport;
      if (vv && vv.height) {
        const vis = vv.height + (vv.offsetTop || 0) - br.top;
        if (vis >= lineH * 3) bottomV = Math.min(bottomV, vis);
      }
      bottomV = Math.max(lineH * 3 + btnH + gap + 10, bottomV);
    } catch (e) { /* ignore */ }

    const limit = bottomV - btnH - gap - 4;
    const maxH = Math.max(lineH * 2 + 12, Math.min(fhV * 0.62, limit - 2));
    let contentH = 0;
    try { contentH = inp.scrollHeight || 0; } catch (e) { contentH = 0; }
    const wantH = Math.max(lineH * INLINE_MIN_LINES + 12, contentH + 4);
    const h0 = Math.round(Math.min(maxH, wantH));

    let top = Math.round(Math.max(2, Math.min(Math.max(2, limit - h0), inlineTopV)));
    if (limit - (top + h0) < 0) top = Math.round(Math.max(2, limit - h0));
    let h = h0;
    if (limit - (top + h) < 0) h = Math.round(Math.max(lineH * 2 + 12, limit - top));

    inp.style.left = Math.round(inlineLeftV / zs) + 'px';
    inp.style.top = Math.round(top / zs) + 'px';
    inp.style.width = Math.round(inlineWV) + 'px';
    inp.style.height = h + 'px';
    inp.style.transform = `scale(${(1 / zs).toFixed(5)})`;
    inp.style.transformOrigin = '0 0';

    if (done && !done.hidden) {
      let dTop = top + h + gap;
      if (dTop + btnH > bottomV - 2) dTop = top - btnH - gap;
      dTop = Math.max(2, Math.min(fhV - btnH - 2, dTop));
      const dLeft = Math.max(6, Math.min(fwV - 62, inlineLeftV + inlineWV - 54));
      done.style.left = Math.round(dLeft / zs) + 'px';
      done.style.top = Math.round(dTop / zs) + 'px';
      done.style.transform = `scale(${(1 / zs).toFixed(5)})`;
      done.style.transformOrigin = '0 0';
    }
  }

  /* 입력칸을 글자 길이에 맞춰 늘린다 (여러 줄) */
  function growInline() {
    const inp = $('#inlineText');
    if (!inp || inp.hidden) return;
    placeInlineEditor();
  }

  /* 글자 고치기를 적용하지 않고 닫는다 ('새로 시작'에서 쓴다) */
  function cancelInlineEdit() {
    const wasEditing = !!inlineEdit;
    inlineEdit = null;
    const inp = $('#inlineText');
    if (inp) { inp.value = ''; inp.hidden = true; try { inp.blur(); } catch (e) { /* ignore */ } }
    const done = $('#inlineDone');
    if (done) done.hidden = true;
    document.body.classList.remove('is-inline-editing');
    R().editingId = null;
    if (wasEditing) draw();
  }

  function commitInlineEdit(apply) {
    const cur = inlineEdit;
    inlineEdit = null;
    const inp = $('#inlineText');
    const done = $('#inlineDone');
    const raw = inp ? String(inp.value || '') : '';
    if (inp) { inp.hidden = true; try { inp.blur(); } catch (e) { /* ignore */ } }
    if (done) done.hidden = true;
    document.body.classList.remove('is-inline-editing');
    R().editingId = null;
    if (!cur) { draw(); return; }
    /* 엔터로 넣은 줄바꿈(\n)은 그대로 살린다 */
    const kept = raw.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/^\n+|\n+$/g, '').trim();
    const v = apply ? kept : cur.orig;
    if (cur.kind === 'els' && st.els[cur.id]) {
      st.els[cur.id].text = v;
      titleAuto = false;
      syncTextFields();
      syncHome();
    } else if (cur.kind === 'extra') {
      const ex = st.extras.find((x) => 'x-' + x.id === cur.id);
      if (ex) ex.text = v || '글자를 입력하세요';
      syncHome();
    } else if (cur.kind === 'cue' && st.cues[cur.index]) {
      const c = st.cues[cur.index];
      if (c.en && !c.ko) c.en = v || c.en;
      else c.ko = v;
      syncLyrics();
      syncHome();
    }
    if (apply && v !== cur.orig) toast('글자를 고쳤어요');
    draw();
    savePrefsSoon();
    preloadFontsSoon();
  }

  function elFor(id) {
    if (!id) return null;
    if (id.indexOf('x-') === 0) return st.extras.find((x) => 'x-' + x.id === id) || null;
    if (id === 'eq') return st.els.eq;
    return st.els[id] || null;
  }

  /* 지금 화면에 나와 있는 사진과 그 이동/확대값 */
  function currentPhotoView() {
    const n = st.bg.photos.length;
    if (!n) return null;
    const tt = dragFreezeT != null ? dragFreezeT : (visualTime || st.time || 0);
    const at = R().mediaAt ? R().mediaAt(tt) : null;
    if (!at || !at.rec) return null;
    if (at.rec.kind === 'video') return null;   // 영상은 끌어 옮기거나 키우지 않는다
    const id = at.rec.id;
    const rec = at.rec;
    const view = (st.bg.view[id] = st.bg.view[id] || { s: 1, x: 0, y: 0 });
    return { id, rec, view };
  }

  /* 사진을 움직일 수 있는 한계 — 확대한 만큼만 움직여 배경이 비지 않게 */
  function panLimit(s) {
    return Math.min(0.5, Math.max(0.02, ((s || 1) - 1) * 0.5 + 0.005));
  }

  /* 사진 메뉴용 — 이 사진이 화면 밖으로 나가지 않는 선까지만 움직인다.
     (화면을 꽉 채우는 사진은 잘리고 남는 쪽으로는 넉넉히 움직일 수 있다) */
  function photoPanLimit(id, s) {
    const rec = S.images.get(id);
    if (!rec || !rec.w || !rec.h) {
      const v = panLimit(s);
      return { x: v, y: v };
    }
    const { W, H } = R().size();
    const fit = st.bg.fit || 'cover';
    const base = fit === 'contain' ? Math.min(W / rec.w, H / rec.h)
      : Math.max(W / rec.w, H / rec.h);
    const sc = base * Math.max(0.4, s || 1);
    const iw = rec.w * sc, ih = rec.h * sc;
    return {
      x: Math.max(0, (iw - W) / 2 / Math.max(1, W)),
      y: Math.max(0, (ih - H) / 2 / Math.max(1, H))
    };
  }

  /* ============================================================
     빠른 저장 (WebCodecs + mp4-muxer)
     ============================================================ */
  function bindSave() {
    $('#btnSave').addEventListener('click', startSave);
    $('#btnCancelSave').addEventListener('click', cancelSave);
    $('#btnGoHome').addEventListener('click', () => { revokeBlob(); goHome(); });
    $('#btnShare').addEventListener('click', shareVideo);
    /* 저장 화질 — 720p(빠름) / 1080p(유튜브). 고르면 저장 단추에 크기가 바로 보인다 */
    const qChips = $('#saveQChips');
    if (qChips) qChips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-q]');
      if (!b) return;
      st.saveQ = SAVE_QS[b.dataset.q] ? b.dataset.q : '1080';
      updateSaveUI();
      savePrefs();
    });
  }

  /* 저장 취소 — 상태를 바로 비운다. (비우지 않아 다시 저장이 무반응이던 버그)
     돌고 있던 저장 작업은 cancelled 표시로 곧바로 멈춘다. */
  function cancelSave() {
    const job = exporting;
    exporting = null;
    if (job) {
      job.cancelled = true;
      if (job.timer) { try { clearInterval(job.timer); } catch (e) { /* ignore */ } }
      if (job.guard) { try { clearTimeout(job.guard); } catch (e) { /* ignore */ } job.guard = 0; }
      if (job.rec && job.rec.state && job.rec.state !== 'inactive') {
        try { job.rec.stop(); } catch (e) { /* ignore */ }
      }
    }
    stopAudio();
    setProgress(null);
    showView('preview', false);
    updateSaveUI();
  }

  function updateSaveUI() {
    const tr = activeTrack();
    const n = st.tracks.length;
    const total = n ? (S.tl.total || (tr && tr.duration) || 0) : 0;
    const btn = $('#btnSave');
    if (!btn) return;
    syncSaveQ();
    const d = exportDims();
    const qTxt = `${d.OW}×${d.OH}`;
    if (n) {
      btn.disabled = false;
      $('#saveLabel').textContent = '영상 저장';
      /* 고른 음악 구간이 있으면 저장될 길이를 그대로 보여 준다: '1080×1920 · 1분 (0:45~1:45)' */
      const r = segRange();
      if (r.total > 0 && !r.full) {
        $('#saveSub').textContent = `${qTxt} · ${segKoShort(r.length)} (${clock(r.start)}~${clock(r.end)})`;
      } else {
        $('#saveSub').textContent = n > 1 ? `${qTxt} · ${clock(total)} · ${n}곡 이어서` : `${qTxt} · ${clock(total)} · ${tr.name}`;
      }
    } else {
      btn.disabled = true;
      $('#saveLabel').textContent = '영상 저장';
      $('#saveSub').textContent = '노래를 먼저 골라 주세요';
    }
    syncSaveSegInfo();
  }

  /** 꾸미기·저장 화면의 '저장 구간' 줄 — 전곡인지 잘라 저장하는지 한눈에 */
  function syncSaveSegInfo() {
    const box = $('#saveSeg');
    if (!box) return;
    const main = $('#saveSegMain'), sub = $('#saveSegSub');
    const n = st.tracks.length;
    const total = n ? (S.tl.total || 0) : 0;
    const r = segRange();
    if (!n || !(total > 0.05) || !(r.total > 0)) {
      box.classList.remove('is-cut');
      if (main) main.textContent = '전곡 0:00';
      if (sub) sub.textContent = '노래를 먼저 골라 주세요';
      return;
    }
    const cut = !r.full;
    box.classList.toggle('is-cut', cut);
    if (cut) {
      if (main) main.textContent = `${segKoShort(r.length)} (${clock(r.start)}~${clock(r.end)})`;
      if (sub) sub.textContent = `전곡 ${clock(r.total)}`;
    } else {
      if (main) main.textContent = `전곡 ${clock(r.total)}`;
      if (sub) sub.textContent = `${clock(r.start)} ~ ${clock(r.end)}`;
    }
  }

  function startSave() {
    if (exporting) return;
    if (!activeTrack()) { toast('2. 음악에서 노래를 먼저 골라 주세요', 'err'); showView('music'); return; }
    S.recalc();
    if (S.tl.total < 1) { toast('노래가 너무 짧아요', 'err'); return; }
    pauseAudio();
    /* 고른 음악 구간이 있으면 그 시작 자리부터 저장한다 */
    st.time = segRange().start;
    const job = { cancelled: false, rec: null, timer: null, guard: 0 };
    exporting = job;
    showView('saving', false);
    setProgress({ pct: 1, note: '시작하는 중…' });
    exportVideo(job)
      .then((out) => {
        if (exporting !== job) return;   // 취소됐거나 다른 저장이 시작됨
        if (job.cancelled) return;
        exporting = null;
        if (!out || !out.blob) {
          showView('preview', false);
          setProgress(null);
          toast((out && out.error) || '영상을 만들지 못했어요. 다시 한 번 눌러 주세요.', 'err');
          return;
        }
        lastOut = out;
        showComplete(out);
      })
      .catch((e) => {
        if (exporting !== job) return;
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
    /* 영상 칸을 **저장한 비율 그대로 처음부터** 잡아 둔다 —
       영상 정보(metadata)가 늦게 도착해 칸이 150px→388px 로 커지며
       완성 카드가 한 번 크게 변하던 것을 막는다 */
    const cvBox = v && v.parentElement;
    if (cvBox) {
      const A = ASPECTS[st.aspect] || ASPECTS['9:16'];
      cvBox.style.aspectRatio = A.w + ' / ' + A.h;
    }
    v.src = savedBlobUrl;
    /* 완성 영상은 저절로 틀지 않는다 — 저장하자마자 노래가 흘러나와 앱 소리와
       겹쳐 들리지 않게(사용자 지시: "노래 저장하고 자동재생이 되거든 안 되게 해줘").
       보고 싶으면 영상의 ▶ 를 직접 누른다.
       다만 칸이 까맣게 비어 보이지 않도록 첫 프레임만 살짝 그려 둔다(소리 없음). */
    v.preload = 'auto';
    const paintFirst = () => {
      try { if (v.paused && v.currentTime < 0.01) v.currentTime = 0.05; } catch (e) { /* ignore */ }
    };
    v.addEventListener('loadeddata', paintFirst, { once: true });
    try { v.pause(); } catch (e) { /* ignore */ }
    try { v.load(); } catch (e) { /* ignore */ }
    /* 프레임공방처럼 바로 내려받아 준다 */
    try { S.download(out.blob, out.filename || '플리.mp4'); } catch (e) { /* ignore */ }
    showView('complete', false);
  }

  function revokeBlob() {
    if (savedBlobUrl) { try { URL.revokeObjectURL(savedBlobUrl); } catch (e) { /* ignore */ } }
    savedBlobUrl = null;
  }

  /* 공유하기 — 폰의 공유 창을 연다 (거기서 카톡을 고른다).
     저장이 끝날 때 이미 기기에 저장됐으므로, 공유 창을 못 열거나 사용자가 닫았을 때
     **다시 내려받지 않는다** (예전에는 그랬고, 사용자가 "공유하기 하면 카톡공유로해 / 지금은
     다시다운로드떠"라고 했다). 2026-12-11 */
  async function shareVideo() {
    if (!lastOut || !lastOut.blob) return;
    const name = lastOut.filename || '플리.mp4';
    const type = lastOut.blob.type || 'video/mp4';
    const file = new File([lastOut.blob], name, { type });
    const guide = () => toast('이미 기기에 저장됐어요! 카톡에서 동영상을 골라 보내 주세요 (크롬에서 열면 공유 창이 바로 떠요)');

    /* 공유 창 자체가 없는 브라우저(인앱 브라우저·웹뷰) — 안내만 한다 */
    if (typeof navigator.share !== 'function') { guide(); return; }
    /* canShare 가 있는 브라우저는 파일 공유가 된다고 할 때만 공유 창을 연다.
       (canShare 가 없으면 그냥 시도한다 — 옛 사파리처럼 share 만 있는 경우) */
    if (typeof navigator.canShare === 'function') {
      let ok = false;
      try { ok = !!navigator.canShare({ files: [file] }); } catch (e) { ok = false; }
      if (!ok) { guide(); return; }
    }
    try {
      await navigator.share({ files: [file], title: name });
    } catch (e) {
      /* 사용자가 공유 창을 그냥 닫은 경우 — 아무 일도 없이 조용히 끝낸다 */
      if (e && e.name === 'AbortError') return;
      /* 파일 공유가 막힌 환경 — 다시 내려받지 않고 안내만 */
      guide();
    }
  }

  async function exportVideo(job) {
    if (!hasFastCodecs()) {
      return await startRecExport(job);
    }
    try {
      const blob = await runFastExport();
      if (!blob) return null;
      return { blob, filename: exportFileName() };
    } catch (e) {
      console.warn('[plshop] fast export failed', e);
      if (!exporting || (job && job.cancelled)) return null;
      toast('빠른 저장이 안 돼서 녹화로 저장해요', 'err');
      return await startRecExport(job);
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
    /* 폰의 하드웨어 인코더를 먼저 쓴다 — 없을 때만 기본(no-preference)으로 물러난다 */
    const accels = ['prefer-hardware', 'no-preference'];
    for (const hardwareAcceleration of accels) {
      for (const codec of codecs) {
        try {
          const sup = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate, framerate: FPS, avc: { format: 'avc' }, hardwareAcceleration });
          if (sup && sup.supported) return { codec, hardwareAcceleration };
        } catch (e) { /* next */ }
      }
    }
    return null;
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

  /** 곡 길이를 먼저 확실히 알아 둔다 — 영상 길이·곡 순서가 여기서 정해진다 */
  async function ensureTrackDurations() {
    for (const tr of st.tracks) {
      if (!tr.url) continue;
      if (tr.duration && isFinite(tr.duration) && tr.duration > 0) continue;
      try {
        const d = await S.engine.load(tr.url);
        if (d) tr.duration = d;
      } catch (e) { /* ignore */ }
    }
    S.recalc();
  }

  /* ---------- 저장 화질 (720p · 빠름 / 1080p · 유튜브) ----------
     1080p 는 그리는 판 크기 그대로(9:16 1080×1920 · 4:5 1080×1350 · 16:9 1920×1080
     · 1:1 1080×1080) 로 저장한다. 720p 는 예전처럼 짧은 변 720/1280 에 맞춤다. */
  const SAVE_QS = { '720': 1, '1080': 1 };
  function saveQ() { return SAVE_QS[st.saveQ] ? st.saveQ : '1080'; }
  function exportDims() {
    const A = ASPECTS[st.aspect] || ASPECTS['16:9'];
    const W = A.w, H = A.h;
    if (saveQ() === '1080') return { W, H, OW: W, OH: H };
    const s = A.outW ? A.outW / W : Math.min(1, 1280 / Math.max(W, H));
    return {
      W, H,
      OW: Math.max(2, Math.round((W * s) / 2) * 2),
      OH: Math.max(2, Math.round((H * s) / 2) * 2)
    };
  }
  function syncSaveQ() {
    const q = saveQ();
    $$('#saveQChips [data-q]').forEach((b) => {
      const on = b.dataset.q === q;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* 저장 시간 계측 — window.PL_EXPORT_PROFILE = true 로 켜면 콘솔에 구간별 표를 남긴다
     (시중 사용자에게는 켜지지 않으므로 저장 화면·속도에 영향이 없다) */
  function exportProf() {
    try {
      if (!window.PL_EXPORT_PROFILE) return null;
      return { t: {}, n: 0, startedAt: performance.now(), total: 0 };
    } catch (e) { return null; }
  }
  function exportProfTable(p) {
    const per = (v) => +(v / Math.max(1, p.n)).toFixed(2);
    const rows = Object.keys(p.t).map((k) => ({ 구간: k, 초: +(p.t[k] / 1000).toFixed(3), '프레임당 ms': per(p.t[k]) }));
    rows.push({ 구간: '(전체)', 초: +(p.total / 1000).toFixed(3), '프레임당 ms': per(p.total) });
    rows.push({ 구간: '(초당 프레임)', 초: +(p.n / Math.max(0.001, p.total / 1000)).toFixed(2), '프레임당 ms': 0 });
    try { window.__profRows = rows; } catch (e) { /* ignore */ }
    return rows;
  }

  /* ---------- 저장할 때 영상 프레임을 정확히 맞추기 (2026-12-28) ----------
     WebCodecs 저장은 한 프레임씩 그리면서 바로 인코더로 넣기 때문에,
     그리기 전에 그 시각의 영상 프레임으로 정확히 옮겨(seek) 두어야 한다 —
     seeked(타임아웃 안전장치)를 기다린 뒤에야 캔버스에 그린다. */
  function waitSeekEvent(v, ms) {
    return new Promise((resolve) => {
      let done = false;
      const fin = (ok) => { if (done) return; done = true; v.removeEventListener('seeked', h); clearTimeout(tm); resolve(ok); };
      const h = () => fin(true);
      const tm = setTimeout(() => fin(false), ms || 2500);
      v.addEventListener('seeked', h);
    });
  }
  async function seekVideoExact(v, want) {
    if (!v) return false;
    if (v.readyState < 1) await onceEvent(v, 'loadedmetadata', 4000);
    if (v.readyState < 2) await onceEvent(v, 'loadeddata', 4000);
    try { v.pause(); } catch (e) { /* ignore */ }
    for (let attempt = 0; attempt < 3; attempt++) {
      if (Math.abs((v.currentTime || 0) - want) < 0.002 && v.readyState >= 2) break;
      const p = waitSeekEvent(v, 2500);
      try { v.currentTime = want; } catch (e) { /* ignore */ }
      const ok = await p;
      if (ok && v.readyState >= 2) break;
    }
    /* seeked 뒤에도 디코더가 그 프레임을 올릴 한 박자를 기다린다 */
    await new Promise((r) => { try { requestAnimationFrame(() => r()); } catch (e) { setTimeout(r, 16); } });
    return v.readyState >= 2 && Math.abs((v.currentTime || 0) - want) < 0.12;
  }
  async function prepareVideoAt(t) {
    const at = R().mediaAt ? R().mediaAt(t) : null;
    if (!at || !at.rec || at.rec.kind !== 'video') return true;
    const rec = at.rec;
    const v = rec.video;
    if (!v) return false;
    const tr = recTrim(rec);
    const dmax = Math.max(0, (Number(rec.duration) || tr.end) - 0.002);
    let want = tr.start + at.local;
    want = Math.max(0, Math.min(want, dmax, Math.max(tr.start, tr.end - 0.002)));
    want = Math.round(want * 1000) / 1000;
    return await seekVideoExact(v, want);
  }

  async function runFastExport() {
    const dims = exportDims();
    const Q = saveQ();
    const qLabel = Q + 'p';
    const W = dims.W, H = dims.H;
    const OW = dims.OW, OH = dims.OH;
    /* 1080p는 유튜브 권장 화질에 맞춰 비트레이트를 넉넉히, 720p는 예전과 같은 값 */
    const bitrate = Q === '1080'
      ? Math.min(9000000, Math.max(6000000, Math.round(OW * OH * 3.2)))
      : Math.min(4000000, Math.max(2200000, Math.round(OW * OH * 3.2)));
    /* 이퀄라이저를 골라 두었을 때만 소리 분석(FFT)을 돌린다 */
    const eqOn = !!(eqChosen && st.eq && st.eq.style && st.eq.style !== 'off');

    const PROF = exportProf();
    const mark = () => (PROF ? performance.now() : 0);
    const addT = (k, ms) => { if (PROF && ms > 0) PROF.t[k] = (PROF.t[k] || 0) + ms; };

    setProgress({ pct: 3, note: `${qLabel} · ${OW}×${OH} 준비 중…` });
    await ensureTrackDurations();
    if (!exporting || exporting.cancelled) return null;
    /* 고른 음악 구간 [clipStart, clipEnd) 만 저장한다 — 전곡이면 0 ~ 전체 길이(예전과 똑같다).
       영상은 전체 음악 시각 clipStart ~ clipEnd 의 그림(자막·사진·이퀄 포함)을 담고,
       저장 타임스탬프는 0 부터 다시 세며, 길이는 정확히 clipEnd - clipStart 초(프레임 수)다. */
    const rgX = segRange();
    const clipStart = rgX.start;
    const clipEnd = rgX.end;
    const fStart = Math.round(clipStart * FPS);
    const fEnd = Math.max(fStart + 1, Math.round(clipEnd * FPS));
    const totalFrames = fEnd - fStart;

    /* 음원은 한 곡씩만 풀어서 쓰고 바로 버린다 — 5곡을 한꺼번에 메모리에 올리지 않는다 */
    const SR = 48000;
    let decCtx = null;
    try {
      const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (OC) decCtx = new OC(2, SR, SR);
    } catch (e) { decCtx = null; }

    const vpick = await pickVideoCodec(OW, OH, bitrate);
    if (!vpick) throw new Error('영상 인코더를 쓸 수 없어요');
    const codec = vpick.codec, hardwareAcceleration = vpick.hardwareAcceleration;
    if (!exporting || exporting.cancelled) return null;

    let acodec = null;
    if (st.tracks.some((t) => t.url)) acodec = await pickAudioCodec(SR, 2);
    if (st.tracks.some((t) => t.url) && !acodec) throw new Error('오디오 인코더를 쓸 수 없어요');

    const muxerOptions = {
      target: new window.Mp4Muxer.ArrayBufferTarget(),
      video: { codec: 'avc', width: OW, height: OH },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    };
    if (acodec) muxerOptions.audio = { codec: acodec.mux, sampleRate: SR, numberOfChannels: 2 };
    const muxer = new window.Mp4Muxer.Muxer(muxerOptions);

    let encErr = null;
    /* 영상 인코더는 **첫 프레임을 넣기 직전에** 만든다.
       (음원 풀기·소리 분석을 먼저 하느라 몇 초가 걸리는데, 그 사이 놀고 있던 인코더가
        기기에 따라 앞부분을 빈 그림으로 내보내는 일이 있었다) */
    let videoEncoder = null;
    const ensureVideoEncoder = () => {
      if (videoEncoder) return videoEncoder;
      videoEncoder = new VideoEncoder({
        output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta); } catch (e) { encErr = encErr || e; } },
        error: (e) => { encErr = e; }
      });
      videoEncoder.configure({ codec, width: OW, height: OH, bitrate, framerate: FPS, avc: { format: 'avc' }, hardwareAcceleration });
      return videoEncoder;
    };

    let aErr = null;
    let audioEncoder = null;
    if (acodec) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => { try { muxer.addAudioChunk(chunk, meta); } catch (e) { aErr = aErr || e; } },
        error: (e) => { aErr = e; }
      });
      audioEncoder.configure({ codec: acodec.enc, sampleRate: SR, numberOfChannels: 2, bitrate: acodec.bitrate });
    }

    R().showSel = false;
    R().setFullRes(true);
    /* 저장용 캔버스를 처음부터 OW×OH로 그린다 — 큰 캔버스를 줄여 복사하던 단계가 없어진다 */
    if (R().setExportSize) R().setExportSize(OW, OH);
    /* 미리보기에서 구워 둔 가사 한 장은 저장에서는 크기가 달라 쓸 수 없다 — 메모리를 비운다 */
    lyLayerClear();
    resetCenterSmooth();
    const cv = R().getCanvas();

    /* 저장 전용 캔버스 — 화면에 보이는 캔버스를 그대로 인코더에 넘기지 않고 여기에 한 번 옮겨 그린다.
       (기기·GPU 에 따라 보이는 캔버스를 그대로 넘기면 첫 프레임들이 빈(검정) 그림으로
        잡히는 일이 있었다. 여기서 옮겨 그린 그림은 언제나 방금 그린 그대로다) */
    const outCv = document.createElement('canvas');
    outCv.width = OW; outCv.height = OH;
    /* 그리는 대상을 저장 전용 캔버스로 바꿔 끼운다 —
       화면 캔버스를 거치지 않고 바로 여기에 그려서 인코더에 넘긴다
       (화면 캔버스를 거칠 때 기기에 따라 앞부분이 빈 그림으로 잡히는 일이 있었다) */
    try { R().init(outCv); } catch (e) { /* init 이 없으면 화면 캔버스에 그대로 그린다 */ }
    const outCtx = outCv.getContext('2d');
    /* 영상 미디어가 하나라도 있으면 프레임마다 정확히 seek 한 뒤 그린다 */
    const hasVideo = (st.bg.photos || []).some((id) => { const r = S.images.get(id); return !!(r && r.kind === 'video'); });
    const prepVideo = async (t) => {
      if (!hasVideo) return true;
      let ok = await prepareVideoAt(t);
      if (!ok) ok = await prepareVideoAt(t);
      if (!ok) throw new Error('영상 프레임을 정확히 읽지 못했어요');
      return true;
    };
    /* 방금 그린 그림이 비어 있지 않은지 가볍게 확인한다 (첫 프레임이 검게 새는 것 방지) */
    const outLooksBlank = () => {
      try {
        const pts = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.35], [0.5, 0.75]];
        let best = 0;
        for (const [fx, fy] of pts) {
          const d = outCtx.getImageData(Math.round(OW * fx), Math.round(OH * fy), 1, 1).data;
          best = Math.max(best, d[0] + d[1] + d[2]);
        }
        return best <= 12;
      } catch (e) { return false; }
    };
    /* 저장 캔버스에 한 프레임 그린다 (이 캔버스가 곧 인코더에 들어간다) */
    const paintOut = (t) => { R().draw(t); };

    /* 첫 그림을 먼저 그려 두고, 비어 있으면 한 박자 기다렸다 다시 그린다
       (사진·글꼴이 화면에 올라오기 전에 그려지는 경우) */
    await prepVideo(clipStart);
    if (!exporting || exporting.cancelled) return null;
    paintOut(clipStart);
    if (outLooksBlank()) {
      await new Promise((r) => { try { requestAnimationFrame(() => r()); } catch (e) { setTimeout(r, 16); } });
      await prepVideo(clipStart);
      paintOut(clipStart);
    }
    /* 예열 — 페이지를 새로 연 뒤 **첫 저장에서만** 앞부분이 검게 나오는 기기가 있었다.
       (같은 페이지에서 두 번째 저장부터는 정상) 그래서 같은 설정으로 몇 프레임 미리 돌려 보고 버린다. */
    try {
      const warm = new VideoEncoder({ output: () => {}, error: () => {} });
      warm.configure({ codec, width: OW, height: OH, bitrate, framerate: FPS, avc: { format: 'avc' }, hardwareAcceleration });
      for (let k = 0; k < 4; k++) {
        if (!exporting || exporting.cancelled) break;
        await prepVideo(clipStart + k / FPS);
        paintOut(clipStart + k / FPS);
        const wf = new VideoFrame(outCv, { timestamp: k * Math.round(1000000 / FPS), duration: Math.round(1000000 / FPS) });
        try { warm.encode(wf, { keyFrame: k === 0 }); } finally { wf.close(); }
      }
      await warm.flush();
      try { warm.close(); } catch (e) { /* ignore */ }
    } catch (e) { /* 예열이 안 되면 그냥 진행한다 */ }
    await prepVideo(clipStart);
    paintOut(clipStart);
    let doneFrames = 0;
    const CH = 4096;
    const segTotal = Math.max(1, st.tracks.length);

    const decodeInto = async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error('음원을 읽지 못했어요');
      const ab = await res.arrayBuffer();
      if (!decCtx) return S.engine.decodeArray(ab);
      return await new Promise((resolve, reject) => {
        try {
          const p = decCtx.decodeAudioData(ab, resolve, reject);
          if (p && p.then) p.then(resolve, reject);
        } catch (e) { reject(e); }
      });
    };

    try {
      for (let ti = 0; ti < st.tracks.length; ti++) {
        if (!exporting || exporting.cancelled || encErr || aErr) break;
        const tr = st.tracks[ti];
        const starts = S.tl.starts || [];
        const trackStart = Math.max(0, starts[ti] || 0);
        const trackEnd = ti + 1 < st.tracks.length
          ? Math.min(rgX.total, starts[ti + 1] || trackStart)
          : rgX.total;
        /* 고른 음악 구간 [clipStart, clipEnd) 과 이 곡이 겹치는 부분만 담는다 */
        const segStart = Math.max(trackStart, clipStart);
        const segEnd = Math.min(trackEnd, clipEnd);
        if (segEnd - segStart < 0.001) continue;

        let buf = null;
        if (tr.url) {
          setProgress({ pct: 4 + (ti / segTotal) * 2, note: `${tr.name} 준비 중…` });
          try { buf = await decodeInto(tr.url); }
          catch (e) { console.warn('[plshop] decode', tr.name, e); buf = null; }
        }
        if (!exporting || exporting.cancelled) { buf = null; break; }

        /* 이 곡의 소리로 이퀄라이저를 움직인다 — 이퀄라이저를 꺼 두었으면 분석(FFT)은 건너뛴다 */
        const spec = (buf && eqOn) ? buildSpectrum(buf, buf.sampleRate) : null;
        let localT = 0;
        S.engine.levelOverride = spec ? (() => spec.at(localT)) : null;

        /* 전체 음악 시각의 프레임 번호(i)는 그대로 쓰고(사진·가사·이퀄 시각),
           저장 타임스탬프와 키프레임만 clipStart 에서 0부터 다시 센다 */
        const firstFrame = Math.max(fStart, Math.round(trackStart * FPS));
        let lastFrame = Math.min(fEnd, Math.round(trackEnd * FPS));
        /* 구간 끝이 이 곡 안에 있으면(마지막으로 담을 곡) 남은 프레임을 끝까지 채운다 */
        if (clipEnd <= trackEnd + 0.001 || ti === st.tracks.length - 1) lastFrame = fEnd;
        if (lastFrame <= firstFrame) { buf = null; continue; }
        const venc = ensureVideoEncoder();
        if (!venc) throw new Error('영상 인코더를 쓸 수 없어요');
        for (let i = firstFrame; i < lastFrame; i++) {
          if (!exporting || exporting.cancelled || encErr) break;
          let guard = 0;
          while (venc.encodeQueueSize >= 8 && !exporting.cancelled && !encErr && guard < 4000) {
            await nextTask(); guard++;
          }
          if (!exporting || exporting.cancelled || encErr) break;

          const gtime = i / FPS;
          const outIdx = i - fStart;
          localT = Math.max(0, gtime - trackStart);
          const tD0 = PROF ? performance.now() : 0;
          await prepVideo(gtime);
          if (!exporting || exporting.cancelled || encErr) break;
          paintOut(gtime);
          const tD1 = PROF ? performance.now() : 0;
          const frame = new VideoFrame(outCv, { timestamp: Math.round((outIdx * 1000000) / FPS), duration: Math.round(1000000 / FPS) });
          const tF0 = PROF ? performance.now() : 0;
          try { venc.encode(frame, { keyFrame: outIdx % (FPS * 5) === 0 }); }
          finally { frame.close(); }
          if (PROF) {
            addT('draw', tD1 - tD0);
            addT('frame', tF0 - tD1);
            addT('encode', performance.now() - tF0);
            PROF.n++;
          }

          doneFrames++;
          if (outIdx % 15 === 0 || outIdx === totalFrames - 1) {
            const pct = 6 + (doneFrames / totalFrames) * 76;
            setProgress({ pct, note: `${qLabel}로 만드는 중 · ${Math.round(pct)}%` });
            await nextTask();
          }
        }

        /* 이 곡의 소리 중 고른 구간에 들어가는 부분만 잘라 차례로 담는다 (여러 곡이면 그대로 이어 붙는다) */
        if (buf && audioEncoder) {
          const rate = buf.sampleRate;
          const n = buf.length;
          const c0 = buf.getChannelData(0);
          const c1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : c0;
          const at0 = Math.max(0, Math.min(n, Math.round((segStart - trackStart) * rate)));
          const at1 = Math.max(at0, Math.min(n, Math.round((segEnd - trackStart) * rate)));
          for (let at = at0; at < at1; at += CH) {
            if (!exporting || exporting.cancelled || aErr) break;
            const cnt = Math.min(CH, at1 - at);
            if (cnt < 128) break;
            const planar = new Float32Array(cnt * 2);
            planar.set(c0.subarray(at, at + cnt), 0);
            planar.set(c1.subarray(at, at + cnt), cnt);
            const ad = new AudioData({
              format: 'f32-planar', sampleRate: buf.sampleRate,
              numberOfFrames: cnt, numberOfChannels: 2,
              timestamp: Math.max(0, Math.round((trackStart + at / rate - clipStart) * 1000000)), data: planar
            });
            try { audioEncoder.encode(ad); } finally { ad.close(); }
            if ((at - at0) % (CH * 40) === 0) {
              setProgress({ pct: 84 + (ti / segTotal) * 12, note: '음악을 담는 중…' });
              await nextTask();
            }
          }
        }
        buf = null;
      }
      if (!exporting || exporting.cancelled) return null;
      if (encErr) throw encErr;
      if (aErr) throw aErr;
      const tFl0 = PROF ? performance.now() : 0;
      if (videoEncoder) await videoEncoder.flush();
      if (audioEncoder) await audioEncoder.flush();
      addT('flush', (PROF ? performance.now() : 0) - tFl0);
      if (PROF) {
        PROF.total = performance.now() - PROF.startedAt;
        try { console.table(exportProfTable(PROF)); } catch (e) { console.log('[prof]', PROF); }
      }
    } finally {
      try { if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close(); } catch (e) { /* ignore */ }
      try { if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close(); } catch (e) { /* ignore */ }
      S.engine.levelOverride = null;
      R().setFullRes(false);
      if (R().setExportSize) R().setExportSize(null, null);
      /* 그리는 대상을 화면 캔버스로 되돌린다 */
      try { R().init(cv); } catch (e) { /* ignore */ }
      R().showSel = !!selId && isStageView(current);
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

  function startRecExport(job) {
    return new Promise(async (resolve) => {
      const chosen = pickMime();
      if (!chosen) { resolve(null); return; }
      const cv = R().getCanvas();
      try { await S.engine.resume(); } catch (e) { /* ignore */ }
      if (job && job.cancelled) { resolve(null); return; }
      R().showSel = false;
      R().setFullRes(true);
      /* 고른 음악 구간만 녹화한다 — 첫 그림·재생 시작·녹화 시간 모두 그 구간 기준 */
      const rgRec = segRange();
      const clipFrom = rgRec.total > 0 ? rgRec.start : 0;
      const clipLen = Math.max(0.1, rgRec.total > 0 ? (rgRec.end - rgRec.start) : (S.tl.total || 0));
      syncPreviewVideo(clipFrom);
      R().draw(clipFrom);
      let stream;
      try { stream = cv.captureStream(30); }
      catch (e) {
        R().setFullRes(false);
        R().showSel = !!selId && isStageView(current);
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
      let stalled = false;      // 영상 길이 + 15초가 지나도 녹화가 안 끝나 강제로 멈춘 경우
      let settled = false;      // onstop 이 와서 정리됐는지
      let guard = 0;
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        settled = true;
        if (guard) { clearTimeout(guard); guard = 0; }
        try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
        stopAudio();
        R().setFullRes(false);
        R().showSel = !!selId && isStageView(current);
        fitStage(); draw();
        const cancelled = !job || job.cancelled || exporting !== job;
        if (job) {
          if (job.timer) { try { clearInterval(job.timer); } catch (e) { /* ignore */ } job.timer = null; }
          job.rec = null;
        }
        /* 여기서 exporting 을 비우면 startSave 의 .then 이 결과를 버린다(98%에서 화면이 멈춤).
           비우는 일은 저장을 시작한 startSave 가 한다 — 취소로 끝났을 때만 여기서 비운다 */
        if (cancelled) {
          if (exporting === job) exporting = null;
          resolve(null);
          return;
        }
        /* 강제로 멈춘 저장 — 잘린 영상을 완성본으로 보여 주지 않고 실패를 알린다 */
        if (stalled) { resolve({ error: '녹화 저장이 끝나지 않아 멈췄어요 — 다시 한 번 눌러 주세요' }); return; }
        const blob = new Blob(chunks, { type: chosen.mime || 'video/webm' });
        resolve(blob.size > 800 ? { blob, filename: exportFileName().replace(/\.mp4$/, '.' + chosen.ext) } : null);
      };

      startPlayback(clipFrom);
      if (!rafId) startLoop();
      const startedAt = performance.now();
      const total = clipLen;
      const timer = setInterval(() => {
        const t = Math.min(total, (performance.now() - startedAt) / 1000);
        setProgress({ pct: (t / total) * 98, note: '영상 녹화하는 중… 이 화면을 닫지 마세요' });
        if (t >= total) {
          /* 영상 길이에 닿았다 — 타이머만 멈추면 녹화는 계속 돌아 onstop 이 오지 않고
             98%에서 영원히 멈춘다. 여기서 녹화를 끝내야 onstop → resolve 로 저장이 마무리된다 */
          clearInterval(timer);
          try { if (rec.state !== 'inactive') rec.stop(); } catch (e) { /* ignore */ }
        }
      }, 250);
      /* 안전장치 — 영상 길이 + 15초가 지나도 녹화가 돌고 있으면 강제로 끝내고 실패를 알린다 */
      guard = setTimeout(() => {
        guard = 0;
        if (rec.state !== 'recording') return;
        stalled = true;
        try { rec.stop(); } catch (e) { /* ignore */ }
        /* stop() 조차 먹히지 않는 기기까지 — 잠시 뒤에도 안 끝났으면 실패로 정리한다 */
        setTimeout(() => {
          if (settled) return;
          settled = true;
          try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
          stopAudio();
          R().setFullRes(false);
          R().showSel = !!selId && isStageView(current);
          fitStage(); draw();
          if (job) { if (job.timer) { try { clearInterval(job.timer); } catch (e) { /* ignore */ } job.timer = null; } job.rec = null; }
          resolve({ error: '녹화 저장이 끝나지 않아 멈췄어요 — 다시 한 번 눌러 주세요' });
        }, 1500);
      }, Math.round(total * 1000) + 15000);
      if (job) { job.rec = rec; job.timer = timer; job.guard = guard; }
      rec.start(1000);
    });
  }

  /* ============================================================
     임시 저장 (IndexedDB) — 앱을 나갔다가 10분 안에 돌아오면 작업이 그대로 있다
     · 사진·음악 파일처럼 큰 것은 IndexedDB 에, 글자·가사·효과는 localStorage 에도 같이 남긴다
     · 칸은 하나만 쓴다(덮어쓰기) · 10분이 지나면 지우고 새로 시작
     ============================================================ */
  const DRAFT_DB = 'plreels-draft';
  const DRAFT_STORE = 'draft';
  const DRAFT_KEY = 'current';
  const DRAFT_TTL_MS = 10 * 60 * 1000;          // 10분
  const DRAFT_DEBOUNCE_MS = 600;
  const DRAFT_AUDIO_MAX = 25 * 1024 * 1024;     // 내 음악은 25MB까지 보관
  const draftPhotoBlobs = new Map();
  let draftDbPromise = null;
  let draftTimer = 0;
  let draftSaving = false;
  let draftAgain = false;
  let draftRestoring = false;
  let draftEpoch = 0;        // '새로 시작'으로 지울 때마다 올린다 — 늦게 끝난 저장이 지운 것을 되살리지 않게

  function openDraftDb() {
    if (draftDbPromise) return draftDbPromise;
    draftDbPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined' || !indexedDB) { resolve(null); return; }
      let req = null;
      try { req = indexedDB.open(DRAFT_DB, 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(DRAFT_STORE)) db.createObjectStore(DRAFT_STORE);
        } catch (e) { /* ignore */ }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
      /* 사생활 보호 모드처럼 열리지 않는 환경에서는 임시 저장 없이 그냥 동작한다 */
      setTimeout(() => resolve(null), 4000);
    });
    return draftDbPromise;
  }

  async function draftPut(value) {
    const db = await openDraftDb();
    if (!db) return false;
    return new Promise((resolve) => {
      let tx = null;
      try { tx = db.transaction(DRAFT_STORE, 'readwrite'); } catch (e) { resolve(false); return; }
      try { tx.objectStore(DRAFT_STORE).put(value, DRAFT_KEY); } catch (e) { resolve(false); return; }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  }

  async function draftGet() {
    const db = await openDraftDb();
    if (!db) return null;
    return new Promise((resolve) => {
      let tx = null;
      try { tx = db.transaction(DRAFT_STORE, 'readonly'); } catch (e) { resolve(null); return; }
      let out = null;
      try {
        const req = tx.objectStore(DRAFT_STORE).get(DRAFT_KEY);
        req.onsuccess = () => { out = req.result || null; };
        req.onerror = () => { out = null; };
      } catch (e) { resolve(null); return; }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
  }

  async function draftDelete() {
    draftPhotoBlobs.clear();
    const db = await openDraftDb();
    if (!db) return;
    try {
      const tx = db.transaction(DRAFT_STORE, 'readwrite');
      tx.objectStore(DRAFT_STORE).delete(DRAFT_KEY);
    } catch (e) { /* ignore */ }
  }

  /** 사진 한 장을 가벼운 JPEG 로 (긴 변 1280px) — 저장할 때마다 다시 만들지 않게 한 번만 */
  function photoToBlob(rec) {
    return new Promise((resolve) => {
      try {
        const img = rec && rec.img;
        if (!img || !img.naturalWidth) { resolve(null); return; }
        const max = 1280;
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s));
        c.height = Math.max(1, Math.round(img.naturalHeight * s));
        const g = c.getContext('2d');
        if (!g) { resolve(null); return; }
        g.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((b) => resolve(b || null), 'image/jpeg', 0.82);
      } catch (e) { resolve(null); }
    });
  }

  async function buildDraft() {
    const photos = [];
    let videoBytes = 0;
    for (const id of st.bg.photos) {
      const rec = S.images.get(id);
      if (!rec) continue;
      if (rec.kind === 'video') {
        /* 영상은 원본 파일을 그대로 담는다 — 너무 큰 영상은 임시저장에서 건너뛴다 (에러 없이) */
        const blob = draftPhotoBlobs.get(id) || rec.file;
        const size = blob ? (blob.size || 0) : 0;
        if (!blob || size > DRAFT_VIDEO_MAX || videoBytes + size > DRAFT_VIDEO_TOTAL) continue;
        videoBytes += size;
        draftPhotoBlobs.set(id, blob);
        const tr = recTrim(rec);
        photos.push({
          id, name: rec.name || '', kind: 'video', blob,
          duration: Number(rec.duration) || 0, trim: { start: tr.start, end: tr.end }
        });
        continue;
      }
      let blob = draftPhotoBlobs.get(id);
      if (!blob) {
        blob = await photoToBlob(rec);
        if (blob) draftPhotoBlobs.set(id, blob);
      }
      if (blob) photos.push({ id, name: rec.name || '', blob });
    }
    const tracks = [];
    for (const tr of st.tracks) {
      if (tr.builtin) {
        tracks.push({ name: tr.name, builtin: tr.builtin, duration: tr.duration || 0 });
      } else if (tr.file && tr.file.size <= DRAFT_AUDIO_MAX) {
        tracks.push({ name: tr.name, blob: tr.file, duration: tr.duration || 0 });
      }
    }
    return {
      v: 2,
      savedAt: Date.now(),
      aspect: st.aspect,
      photos,
      photoDur: st.bg.photoDur,
      tracks,
      /* 고른 음악 구간 — 예전에 저장해 둔 작업(seg 없음)은 전곡(0,0)으로 읽는다 */
      seg: { start: Number(st.seg && st.seg.start) || 0, end: Number(st.seg && st.seg.end) || 0 },
      cues: st.cues || [],
      cueName: st.cueName || '',
      bg: { fit: st.bg.fit, bgKind: st.bg.bgKind, opacity: st.bg.opacity, view: st.bg.view || {} },
      eq: st.eq.style,
      eqChosen: !!eqChosen,
      eqAmp: st.eq.amp,
      eqColor: st.eq.color,
      panMode: st.bg.panMode,
      eqEl: st.els.eq,
      els: { title: st.els.title, sub: st.els.sub, lyrics: st.els.lyrics },
      extras: st.extras || [],
      fx: { kinds: fxKindsNow(), kind: st.fx.kind, amount: st.fx.amount, speed: st.fx.speed, size: st.fx.size },
      font: st.font,
      anim: st.anim,
      saveQ: saveQ(),
      lyricPtKo: lyricPtKo(),
      lyricPtEn: lyricPtEn(),
      template: st.template || null,
      muted: muted
    };
  }

  function draftHasContent(d) {
    if (!d) return false;
    if (d.photos && d.photos.length) return true;
    if (d.tracks && d.tracks.length) return true;
    if (d.cues && d.cues.length) return true;
    if (d.extras && d.extras.length) return true;
    const t = (d.els && d.els.title && String(d.els.title.text || '').trim()) || '';
    if (t && t !== '나의 플레이리스트') return true;
    return false;
  }

  function scheduleDraftSave() {
    if (draftRestoring) return;
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { draftTimer = 0; saveDraftNow(); }, DRAFT_DEBOUNCE_MS);
  }

  async function saveDraftNow() {
    if (draftRestoring) return;
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = 0; }
    if (draftSaving) { draftAgain = true; return; }
    const epoch = draftEpoch;
    draftSaving = true;
    try {
      const snap = await buildDraft();
      /* 만드는 사이에 '새로 시작'을 눌렀으면 이 스냅샷(예전 작업)은 버린다 */
      if (epoch !== draftEpoch) return;
      if (!draftHasContent(snap)) { await draftDelete(); return; }
      const ok = await draftPut(snap);
      if (!ok) console.warn('[plshop] 임시 저장 공간이 부족해 남기지 못했어요');
    } catch (e) {
      console.warn('[plshop] 임시 저장 실패', e);
    } finally {
      draftSaving = false;
      if (draftAgain) { draftAgain = false; if (epoch === draftEpoch) scheduleDraftSave(); }
    }
  }

  /** 10분 안에 남긴 작업을 그대로 되살린다 */
  async function restoreDraftOnStart() {
    let d = null;
    try { d = await draftGet(); } catch (e) { d = null; }
    if (!d || !d.savedAt) return false;
    const age = Date.now() - d.savedAt;
    if (age < 0 || age > DRAFT_TTL_MS) { await draftDelete(); return false; }
    draftRestoring = true;
    try {
      await applyDraft(d);
    } catch (e) {
      console.warn('[plshop] 임시 저장 불러오기 실패', e);
    } finally {
      draftRestoring = false;
    }
    return true;
  }

  async function applyDraft(d) {
    /* 1) 화면 비율 */
    if (d.aspect && ASPECTS[d.aspect] && st.aspect !== d.aspect) {
      st.aspect = d.aspect;
      R().resize();
    }
    /* 2) 사진·영상 (순서 그대로) */
    const photos = Array.isArray(d.photos) ? d.photos : [];
    if (photos.length) {
      st.bg.photos = [];
      for (const p of photos) {
        if (!p || !p.blob) continue;
        try {
          if (p.kind === 'video') {
            const file = new File([p.blob], p.name || 'video.mp4', { type: p.blob.type || 'video/mp4' });
            const rec = await loadVideo(file, p.id || null);
            /* 잘라 둔 구간도 그대로 돌려살린다 */
            const d0 = Math.max(0.1, Number(p.duration) || rec.duration || 0);
            if (p.trim && typeof p.trim === 'object') {
              const s = S.clamp(Number(p.trim.start) || 0, 0, d0);
              const e = Number(p.trim.end) > s ? Math.min(Number(p.trim.end), d0) : d0;
              rec.trim = { start: s, end: Math.max(s + 0.05, e) };
            }
            st.bg.photos.push(rec.id);
            draftPhotoBlobs.set(rec.id, p.blob);
            continue;
          }
          const file = new File([p.blob], p.name || 'photo.jpg', { type: p.blob.type || 'image/jpeg' });
          /* 사진마다 id를 그대로 살려야 st.bg.view[사진id]의 위치·배율도 그대로 돌아온다 */
          const rec = await loadImage(file, p.id || null);
          st.bg.photos.push(rec.id);
          draftPhotoBlobs.set(rec.id, p.blob);
        } catch (e) { /* skip */ }
      }
    }
    /* 3) 배경 설정 */
    if (d.bg) {
      if (d.bg.fit && FITS.indexOf(d.bg.fit) >= 0) st.bg.fit = d.bg.fit;
      if (d.bg.bgKind) st.bg.bgKind = d.bg.bgKind;
      if (typeof d.bg.opacity === 'number') st.bg.opacity = S.clamp(d.bg.opacity, 0.2, 1);
      if (d.bg.view && typeof d.bg.view === 'object') st.bg.view = d.bg.view;
    }
    if (d.photoDur) st.bg.photoDur = Number(d.photoDur) || 4;
    /* 4) 음악 */
    const tracks = Array.isArray(d.tracks) ? d.tracks : [];
    if (tracks.length) {
      st.tracks = [];
      customTrack = null;
      for (const t of tracks) {
        if (!t) continue;
        if (t.builtin) {
          const def = DEFAULT_TRACKS.find((x) => x.key === t.builtin);
          if (!def) continue;
          const tr = { id: 'd-' + def.key, name: def.name, builtin: def.key, url: trackSrc[def.key] || def.src, duration: Number(t.duration) || 0 };
          builtinCache.set(def.key, tr);
          st.tracks.push(tr);
        } else if (t.blob) {
          try {
            const name = t.name || '내 음악';
            const file = new File([t.blob], name + '.mp3', { type: t.blob.type || 'audio/mpeg' });
            const tr = { id: 'c-' + S.uid(), name, builtin: null, url: fileUrlOf(file), objectUrl: true, duration: Number(t.duration) || 0, file };
            customTrack = tr;
            st.tracks.push(tr);
          } catch (e) { /* skip */ }
        }
      }
      st.activeId = st.tracks.length ? st.tracks[0].id : null;
      st.tracks.forEach((tr) => { if (!(tr.duration > 0)) ensureDuration(tr); });
    }
    /* 4-1) 음악 구간 — 예전 임시 저장에는 이 값이 없으니 그때는 전곡으로 */
    if (d.seg && typeof d.seg === 'object') {
      st.seg = { start: Number(d.seg.start) || 0, end: Number(d.seg.end) || 0 };
    } else {
      st.seg = { start: 0, end: 0 };
    }
    /* 5) 가사 */
    if (Array.isArray(d.cues)) { st.cues = d.cues; st.cueName = d.cueName || ''; }
    /* 6) 글자·효과·글꼴·이퀄·애니 */
    if (d.els) {
      ['title', 'sub', 'lyrics'].forEach((k) => {
        if (d.els[k]) Object.assign(st.els[k], d.els[k]);
      });
    }
    if (d.eqEl) Object.assign(st.els.eq, d.eqEl);
    if (Array.isArray(d.extras)) st.extras = d.extras.filter((x) => x && x.id);
    if (d.fx) {
      if (Array.isArray(d.fx.kinds)) st.fx.kinds = d.fx.kinds.filter((k) => FX_KEYS.indexOf(k) >= 0);
      else if (d.fx.kind && d.fx.kind !== 'none') st.fx.kinds = [d.fx.kind];
      else st.fx.kinds = [];
      st.fx.kind = d.fx.kind || st.fx.kinds[0] || 'none';
      if (typeof d.fx.amount === 'number') st.fx.amount = S.clamp(d.fx.amount, 0, 1);
      if (typeof d.fx.speed === 'number') st.fx.speed = S.clamp(d.fx.speed, 0.3, 2.5);
      if (typeof d.fx.size === 'number') st.fx.size = S.clamp(d.fx.size, 0.4, 2.2);
    }
    if (d.font && R().FONT[d.font]) st.font = d.font;
    if (d.anim) st.anim = animName(d.anim);
    if (SAVE_QS[d.saveQ]) st.saveQ = d.saveQ;
    if (d.lyricPtKo != null) st.lyricPtKo = lyricPtOf(d.lyricPtKo);
    if (d.lyricPtEn != null) st.lyricPtEn = lyricPtOf(d.lyricPtEn);
    if (d.lyricPtKo != null) st.lyricPt = lyricPtOf(d.lyricPtKo);
    if (d.eqChosen && d.eq) { st.eq.style = normEq(d.eq); eqChosen = true; }
    if (typeof d.eqAmp === 'number') st.eq.amp = S.clamp(d.eqAmp, 0.4, 2);
    if (d.eqColor && EQ_COLORS[d.eqColor]) st.eq.color = d.eqColor;
    if (d.template && TEMPLATES.some((x) => x.key === d.template)) st.template = d.template;
    if (PZ_MODES.indexOf(d.panMode) >= 0) { st.bg.panMode = d.panMode; panZoom = d.panMode !== 'off'; }
    if (d.muted) {
      muted = true;
      try { if (S.engine && S.engine.setMuted) S.engine.setMuted(true); } catch (e) { /* ignore */ }
    }
    titleAuto = false;

    S.recalc();
    syncAspect();
    syncFit();
    syncGallery();
    syncHome();
    syncMusic();
    syncLyrics();
    syncEffect();
    syncFonts();
    syncEq();
    syncAnim();
    syncTemplates();
    syncTextFields();
    syncSoundBtn();
    syncOpacity();
    syncPanZoom();
    updateSaveUI();
    updateTimer();
    fitStage();
    draw();
  }

  /* ============================================================
     되돌리기 (↶) — 방금 한 편집을 한 걸음씩 되돌린다
     ------------------------------------------------------------
     · 편집이 끝난 뒤(손을 뗀 뒤 · 입력이 멈춘 뒤) 그때의 상태를 떠서
       '바뀌기 전 상태'를 최대 30단계 쌓아 둔다 (UNDO_MAX).
     · 담는 값은 저장되는 편집값뿐이다 — 글자·가사·음악·효과·이퀄·비율·
       배치·팬줌·투명도·템플릿. '재생 중인지'·'재생 위치'는 담지 않는다.
       그래서 되돌리기가 든던 소리를 끄거나 재생 시간을 흔들지 않는다.
     ============================================================ */
  const UNDO_MAX = 30;
  const undo = { stack: [], base: null, sig: '', timer: 0, pending: false, ready: false, busy: false, down: false };
  /* 지운 사진 — 돌리기 기록이 들고 있는 동안 blob 주소를 살려 둔다 (아래 photoGraveSweep) */
  const photoGrave = new Set();

  function undoPlain(v) {
    try { return JSON.parse(JSON.stringify(v == null ? null : v)); } catch (e) { return null; }
  }

  /** 지운 사진의 blob 주소를 회수할 때가 됐는지 본다 —
      돌리기 기록(스택·현재 상태)이 그 사진을 더 이상 들고 있지 않으면 주소와 임시저장 blob 을 놓아준다.
      되살릴 수 있는 동안에는 주소를 살려 두므로 ↶ 가 사진을 실제로 되살리고, 그 기간이 지나면 누수 없이 회수된다 */
  function photoGraveSweep() {
    if (!photoGrave.size) return;
    const held = new Set();
    const mark = (s) => {
      if (!s) return;
      const recs = s.recs || {};
      (s.photos || []).forEach((id) => { const r = recs[id]; if (r) held.add(r); });
    };
    mark(undo.base);
    undo.stack.forEach(mark);
    photoGrave.forEach((rec) => {
      if (held.has(rec)) return;
      if (S.images.get(rec.id) === rec) { rec.removed = false; photoGrave.delete(rec); return; }
      disposeMediaRec(rec);
      draftPhotoBlobs.delete(rec.id);
      photoGrave.delete(rec);
    });
  }

  /** 지금 화면의 편집 상태 — 저장되는 값만 골라 담는다 (사진 그림은 '참조'만) */
  function undoSnap() {
    const photos = [];
    const recs = {};
    const trims = {};
    (st.bg.photos || []).forEach((id) => {
      photos.push(id);
      const rec = S.images.get(id);
      if (rec) {
        recs[id] = rec;
        if (rec.kind === 'video') { const tr = recTrim(rec); trims[id] = { start: tr.start, end: tr.end }; }
      }
    });
    return {
      aspect: st.aspect,
      font: st.font,
      anim: st.anim,
      ko: st.lyricPtKo,
      en: st.lyricPtEn,
      template: st.template || null,
      eq: { style: st.eq.style == null ? null : st.eq.style, amp: st.eq.amp, color: st.eq.color },
      eqChosen: !!eqChosen,
      fx: { kinds: (st.fx.kinds || []).slice(), kind: st.fx.kind, amount: st.fx.amount, speed: st.fx.speed, size: st.fx.size },
      fit: st.bg.fit,
      bgKind: st.bg.bgKind,
      opacity: st.bg.opacity,
      photoDur: st.bg.photoDur,
      panMode: st.bg.panMode,
      view: undoPlain(st.bg.view || {}),
      photos: photos,
      recs: recs,
      trims: trims,
      els: undoPlain(st.els),
      extras: undoPlain(st.extras || []),
      cues: undoPlain(st.cues || []),
      cueName: st.cueName || '',
      tracks: (st.tracks || []).map((t) => ({
        id: t.id, name: t.name, builtin: t.builtin || null, url: t.url,
        objectUrl: !!t.objectUrl, file: t.file || null, duration: Number(t.duration) || 0
      })),
      seg: { start: Number(st.seg && st.seg.start) || 0, end: Number(st.seg && st.seg.end) || 0 },
      activeId: st.activeId || null
    };
  }

  /* 두 상태가 '같은지' 가리는 지문 — 곡 길이(duration)와 파일 주소는 뺀다
     (길이는 나중에 채워지므로 그것만으로 한 단계가 생기면 안 된다) */
  function undoSig(s) {
    return JSON.stringify({
      a: s.aspect, f: s.font, an: s.anim, ko: s.ko, en: s.en, tp: s.template,
      eq: s.eq, eqc: s.eqChosen, fx: s.fx, fit: s.fit, bk: s.bgKind, op: s.opacity,
      pd: s.photoDur, pz: s.panMode, vw: s.view, ph: s.photos, tm: s.trims, el: s.els,
      ex: s.extras, cu: s.cues, cn: s.cueName,
      tr: s.tracks.map((t) => (t.builtin ? 'b:' + t.builtin : t.id)),
      sg: s.seg
    });
  }

  function undoBtn() {
    const b = $('#btnUndo');
    if (!b) return;
    const can = undo.stack.length > 0 || undo.pending;
    b.disabled = !can;
    b.classList.toggle('is-ready', undo.stack.length > 0);
    b.setAttribute('aria-disabled', can ? 'false' : 'true');
  }

  /** 바뀜을 한 걸음으로 남긴다. 바뀐 게 없으면 아무것도 쌓지 않는다 */
  function undoCommit() {
    if (!undo.ready || undo.busy) return false;
    const s = undoSnap();
    const sig = undoSig(s);
    undo.pending = false;
    if (sig === undo.sig) { undo.base = s; undoBtn(); return false; }
    if (undo.base) {
      undo.stack.push(undo.base);
      if (undo.stack.length > UNDO_MAX) undo.stack.shift();
      photoGraveSweep();
    }
    undo.base = s;
    undo.sig = sig;
    undoBtn();
    return true;
  }

  /* 조금 뒤에 한 걸음 남긴다 (드래그·연속 입력이 끝난 뒤 한 번만) */
  function undoLater(delay) {
    if (!undo.ready || undo.busy) return;
    if (undo.timer) clearTimeout(undo.timer);
    undo.timer = setTimeout(() => { undo.timer = 0; undoCommit(); }, delay);
  }

  /* 글자를 치는 중 — 당장 바뀌고 있으니 단추는 바로 켜 두고, 입력이 멈추면 한 걸음 */
  function undoSoon(delay) {
    if (!undo.ready || undo.busy) return;
    if (!undo.pending) { undo.pending = true; undoBtn(); }
    undoLater(delay);
  }

  function undoFlush() {
    if (undo.timer) { clearTimeout(undo.timer); undo.timer = 0; }
    return undoCommit();
  }

  /** 처음 화면·임시 저장 복원이 끝난 자리 — 여기서부터 세기 시작한다 */
  function undoReset() {
    undo.stack = [];
    undo.pending = false;
    undo.busy = false;
    undo.ready = true;
    undo.base = undoSnap();
    undo.sig = undoSig(undo.base);
    photoGraveSweep();
    undoBtn();
  }

  /** 사용자가 하는 편집을 놓치지 않게 — 손을 뗀 뒤·입력이 멈춘 뒤 한 걸음 남긴다
      (드래그·슬라이더처럼 여러 번 바뀌는 동안은 쌓지 않고, 끝난 뒤 한 번만.
       그래서 슬라이더를 끌어도 30단계가 한 번에 차지 않는다) */
  function bindUndoWatch() {
    const btn = $('#btnUndo');
    if (btn) btn.addEventListener('click', undoNow);

    const isTyping = (el) => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA'
      || (el.tagName === 'INPUT' && /^(text|search|number|email|url|tel)?$/i.test(el.type || '')));

    /* 손을 뗀 순간 — 드래그·슬라이더의 결과를 바로 한 걸음으로 남긴다.
       이어서 일어나는 click 핸들러(칩·단추)가 바꾼 값은 조금 뒤 한 번 더 남긴다. */
    document.addEventListener('pointerdown', () => { undo.down = true; }, true);
    document.addEventListener('pointerup', () => {
      undo.down = false;
      if (!undo.ready || undo.busy) return;
      undoCommit();
      undoLater(160);
    }, true);
    document.addEventListener('pointercancel', () => { undo.down = false; }, true);
    document.addEventListener('change', () => { if (undo.ready && !undo.busy) undoCommit(); }, true);
    document.addEventListener('input', (e) => { if (isTyping(e.target)) undoSoon(900); }, true);
    document.addEventListener('keyup', (e) => { if (isTyping(e.target)) undoSoon(900); }, true);
    /* 음원·사진처럼 시간이 걸려 끝나는 일도 있다 — 가만히 있어도 놓친 바뀜을 한 번씩 줍는다
       (손으로 끌고 있는 동안에는 줍지 않는다 — 중간 상태가 한 걸음으로 쌓이지 않게) */
    setInterval(() => { if (!undo.down) undoCommit(); }, 1500);
  }

  /** 되돌리기 실행 — 바로 앞 상태로 돌아간다 */
  function undoNow() {
    if (!undo.ready || undo.busy) return;
    undoFlush();
    if (!undo.stack.length) { toast('되돌릴 작업이 없어요'); undoBtn(); return; }
    const target = undo.stack.pop();
    undo.busy = true;
    let ok = true;
    try {
      undoApply(target);
    } catch (e) {
      ok = false;
      console.warn('[plshop] 되돌리기 실패', e);
      toast('되돌리지 못했어요', 'err');
    }
    undo.busy = false;
    if (ok) {
      undo.pending = false;
      undo.base = undoSnap();
      undo.sig = undoSig(undo.base);
      savePrefs();
      photoGraveSweep();
      toast('방금 작업을 되돌렸어요');
    }
    undoBtn();
  }

  /** 스냅숏 하나를 화면에 되살린다 */
  function undoApply(s) {
    if (!s) return;
    /* 재생 중이던 곡 — 곡 목록이 바뀌어도 같은 곡을 계속 듣게 자리를 다시 잡는다 */
    const playingId = playing && st.tracks[playIdx] ? st.tracks[playIdx].id : null;

    if (ASPECTS[s.aspect]) st.aspect = s.aspect;
    if (s.font && R().FONT[s.font]) st.font = s.font;
    st.anim = animName(s.anim);
    st.lyricPtKo = lyricPtOf(s.ko);
    st.lyricPtEn = lyricPtOf(s.en);
    st.lyricPt = st.lyricPtKo;
    st.template = s.template || null;

    st.eq.style = normEq(s.eq && s.eq.style);
    eqChosen = !!s.eqChosen;
    if (s.eq) {
      st.eq.amp = S.clamp(Number(s.eq.amp) || 1, 0.4, 2);
      if (EQ_COLORS[s.eq.color]) st.eq.color = s.eq.color;
    }

    if (s.fx) {
      const kinds = Array.isArray(s.fx.kinds) ? s.fx.kinds.filter((k) => FX_KEYS.indexOf(k) >= 0) : [];
      st.fx.kinds = kinds;
      st.fx.kind = (s.fx.kind && kinds.indexOf(s.fx.kind) >= 0) ? s.fx.kind : (kinds[0] || 'none');
      st.fx.amount = S.clamp(Number(s.fx.amount) || 0, 0, 1);
      st.fx.speed = S.clamp(Number(s.fx.speed) || 1, 0.3, 2.5);
      st.fx.size = S.clamp(Number(s.fx.size) || 1, 0.4, 2.2);
    }

    /* 사진 — 지운 사진의 주소가 아직 살아 있으면(돌리기 기록이 들고 있는 동안) 실제로 되살린다.
       이미 회수된 주소(rec.revoked)만 되살리지 못한다 */
    if (Array.isArray(s.photos)) {
      st.bg.photos = s.photos.filter((id) => {
        const live = S.images.get(id);
        if (live) return !live.revoked;
        const rec = s.recs && s.recs[id];
        if (!rec || rec.revoked) return false;
        rec.removed = false;
        photoGrave.delete(rec);
        S.images.set(id, rec);
        return true;
      });
    }
    st.bg.view = undoPlain(s.view) || {};
    /* 영상 잘라 둔 구간을 그대로 돌려놓는다 */
    if (s.trims) {
      Object.keys(s.trims).forEach((id) => {
        const rec = S.images.get(id);
        const t = s.trims[id];
        if (rec && rec.kind === 'video' && t) {
          const d0 = Math.max(0.05, Number(rec.duration) || 0.05);
          rec.trim = { start: S.clamp(Number(t.start) || 0, 0, d0), end: S.clamp(Number(t.end) || d0, 0, d0) };
        }
      });
    }
    if (FITS.indexOf(s.fit) >= 0) st.bg.fit = s.fit;
    if (BGS.indexOf(s.bgKind) >= 0) st.bg.bgKind = s.bgKind;
    st.bg.opacity = S.clamp(Number(s.opacity) || 1, 0.2, 1);
    st.bg.photoDur = Number(s.photoDur) || 4;
    if (PZ_MODES.indexOf(s.panMode) >= 0) { st.bg.panMode = s.panMode; panZoom = s.panMode !== 'off'; }

    if (s.els) {
      ['title', 'sub', 'lyrics', 'eq'].forEach((k) => {
        const src = s.els[k];
        if (!src || !st.els[k]) return;
        Object.keys(src).forEach((key) => { st.els[k][key] = src[key]; });
      });
    }
    st.extras = (undoPlain(s.extras) || []).filter((x) => x && x.id);
    st.cues = undoPlain(s.cues) || [];
    st.cueName = s.cueName || '';
    /* 음악 구간 — 되돌리기 전에 고르고 있던 구간으로 (기록이 없으면 전곡) */
    st.seg = s.seg ? { start: Number(s.seg.start) || 0, end: Number(s.seg.end) || 0 } : { start: 0, end: 0 };

    /* 음악 — 담아 둔 곡 목록을 그대로 돌려놓는다 */
    st.tracks = (s.tracks || []).map((t) => {
      const tr = { id: t.id, name: t.name, builtin: t.builtin || null, duration: Number(t.duration) || 0 };
      if (t.builtin) {
        tr.url = trackSrc[t.builtin] || t.url;
        builtinCache.set(t.builtin, tr);
      } else if (t.objectUrl && t.file) {
        /* 뺄 때 회수했던 주소는 파일에서 다시 만든다 */
        try { tr.url = fileUrlOf(t.file) || t.url; } catch (e) { tr.url = t.url; }
        tr.objectUrl = true;
        tr.file = t.file;
      } else {
        tr.url = t.url;
      }
      return tr;
    });
    customTrack = st.tracks.filter((t) => !t.builtin).pop() || null;
    st.activeId = (s.activeId && st.tracks.some((t) => t.id === s.activeId)) ? s.activeId : (st.tracks[0] ? st.tracks[0].id : null);

    if (playingId) {
      const ni = st.tracks.findIndex((t) => t.id === playingId);
      if (ni >= 0) playIdx = ni;
      else stopAudio();
    } else if (playIdx > st.tracks.length - 1) {
      playIdx = Math.max(0, st.tracks.length - 1);
    }

    S.recalc();
    st.tracks.forEach((tr) => { if (!(tr.duration > 0)) ensureDuration(tr); });
    R().resize();
    setSel(null);
    syncAspect(); syncFit(); syncGallery(); syncHome(); syncMusic(); syncLyrics();
    syncEffect(); syncFonts(); syncEq(); syncAnim(); syncTemplates(); syncTextFields();
    syncSoundBtn(); syncOpacity(); syncPanZoom(); updateSaveUI(); updateTimer(); fitStage(); draw();
    photoGraveSweep();
  }

  /* ============================================================
     저장한 설정 (새로 열어도 글꼴·글자 위치 유지)
     ============================================================ */
  let prefsTimer = 0;
  function savePrefsSoon() {
    clearTimeout(prefsTimer);
    prefsTimer = setTimeout(savePrefs, 350);
    scheduleDraftSave();
  }
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        savedAt: Date.now(),
        aspect: st.aspect, font: st.font, eq: st.eq.style, eqChosen: !!eqChosen,
        eqAmp: st.eq.amp, eqColor: st.eq.color, panMode: st.bg.panMode,
        fx: st.fx.kind, fxAmount: st.fx.amount, fxKinds: fxKindsNow(), fxSpeed: st.fx.speed, fxSize: st.fx.size,
        anim: st.anim, lyricPtKo: lyricPtKo(), lyricPtEn: lyricPtEn(), saveQ: saveQ(),
        fit: st.bg.fit, bgKind: st.bg.bgKind, opacity: st.bg.opacity, muted: muted,
        seg: { start: Number(st.seg && st.seg.start) || 0, end: Number(st.seg && st.seg.end) || 0 },
        els: st.els, extras: st.extras, photoDur: st.bg.photoDur, template: st.template || null
      }));
    } catch (e) { /* ignore */ }
    scheduleDraftSave();
  }
  function restorePrefs() {
    try {
      /* 지난 버전(v1)이 남아 있으면 지운다 — 10분이 지난 옛 설정이 되살아나지 않게 */
      try { localStorage.removeItem(PREFS_KEY_OLD); } catch (e) { /* ignore */ }
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      /* 남긴 때가 없거나 10분이 지났으면 되살리지 않고 처음 화면에서 시작한다
         (임시 저장도 10분이므로 둘이 같은 시계를 쓴다) */
      const savedAt = Number(d && d.savedAt);
      if (!savedAt || !isFinite(savedAt) || Date.now() - savedAt > PREFS_TTL_MS || Date.now() < savedAt - 60000) {
        try { localStorage.removeItem(PREFS_KEY); } catch (e) { /* ignore */ }
        return;
      }
      if (ASPECTS[d.aspect]) st.aspect = d.aspect;
      if (d.font && R().FONT[d.font]) st.font = d.font;
      if (d.eqChosen && d.eq) { st.eq.style = normEq(d.eq); eqChosen = true; }
      if (typeof d.eqAmp === 'number') st.eq.amp = S.clamp(d.eqAmp, 0.4, 2);
      if (d.eqColor && EQ_COLORS[d.eqColor]) st.eq.color = d.eqColor;
      if (PZ_MODES.indexOf(d.panMode) >= 0) { st.bg.panMode = d.panMode; panZoom = d.panMode !== 'off'; }
      if (d.fx) st.fx.kind = d.fx;
      if (Array.isArray(d.fxKinds)) st.fx.kinds = d.fxKinds.filter((k) => FX_KEYS.indexOf(k) >= 0);
      else if (d.fx && d.fx !== 'none') st.fx.kinds = [d.fx];
      if (typeof d.fxAmount === 'number') st.fx.amount = S.clamp(d.fxAmount, 0, 1);
      if (typeof d.fxSpeed === 'number') st.fx.speed = S.clamp(d.fxSpeed, 0.3, 2.5);
      if (typeof d.fxSize === 'number') st.fx.size = S.clamp(d.fxSize, 0.4, 2.2);
      if (d.anim) st.anim = animName(d.anim);
      if (SAVE_QS[d.saveQ]) st.saveQ = d.saveQ;
      if (d.lyricPtKo != null) { st.lyricPtKo = lyricPtOf(d.lyricPtKo); st.lyricPt = st.lyricPtKo; }
      if (d.lyricPtEn != null) st.lyricPtEn = lyricPtOf(d.lyricPtEn);
      if (d.fit && FITS.indexOf(d.fit) >= 0) st.bg.fit = d.fit;
      if (d.bgKind) st.bg.bgKind = d.bgKind;
      if (typeof d.opacity === 'number') st.bg.opacity = S.clamp(d.opacity, 0.2, 1);
      if (d.muted) {
        muted = true;
        try { if (S.engine && S.engine.setMuted) S.engine.setMuted(true); } catch (e) { /* ignore */ }
      }
      if (d.photoDur) st.bg.photoDur = d.photoDur;
      if (d.seg && typeof d.seg === 'object') st.seg = { start: Number(d.seg.start) || 0, end: Number(d.seg.end) || 0 };
      if (d.template && TEMPLATES.some((x) => x.key === d.template)) st.template = d.template;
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
