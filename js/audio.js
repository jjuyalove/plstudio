/* ============================================================
   audio.js — Web Audio engine: decode, schedule, crossfade,
   analyser, recording stream
   ============================================================ */
(function (global) {
  'use strict';
  const S = global.SPS;

  function AudioEngine() {
    this.ctx = null;
    this.master = null;
    this.analyser = null;
    this.speaker = null;
    this.recorderOut = null;
    this.streamDest = null;
    this.sources = [];
    this._els = new Set();       // 이 엔진이 만든 <audio> 전부 — 겹쳐 나는 소리를 한 번에 끄려고 모아 둔다
    this.playing = false;
    this.offset = 0;
    this.startedAt = 0;
    this.freq = null;
    this.wave = null;
    this._vol = 0.9;
    this._muted = false;
    this.levelOverride = null;   // set by the offline MP4 export
  }

  AudioEngine.prototype.ensure = function () {
    if (this.ctx) return this.ctx;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) throw new Error('이 브라우저는 Web Audio를 지원하지 않아요.');
    /* 안드로이드 크롬 기본값(interactive)은 버퍼가 짧아, 캔버스를 그리느라 바쁘면
       소리가 끊기고 지지직거린다. 듣기용은 버퍼가 넉넉한 playback으로 연다. */
    let ctx = null;
    try { ctx = new AC({ latencyHint: 'playback' }); } catch (e) { ctx = null; }
    if (!ctx) ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 1;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    this.analyser.minDecibels = -88;
    this.analyser.maxDecibels = -12;

    this.speaker = ctx.createGain();
    this.speaker.gain.value = this._vol;

    this.recorderOut = ctx.createGain();
    this.recorderOut.gain.value = 1;
    this.streamDest = ctx.createMediaStreamDestination();

    this.master.connect(this.analyser);
    this.analyser.connect(this.speaker);
    this.speaker.connect(ctx.destination);
    this.analyser.connect(this.recorderOut);
    this.recorderOut.connect(this.streamDest);

    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.wave = new Uint8Array(this.analyser.fftSize);
    return ctx;
  };

  AudioEngine.prototype.resume = async function () {
    const ctx = this.ensure();
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch (e) { /* ignore */ }
    }
    return ctx;
  };

  AudioEngine.prototype.decode = async function (file) {
    const ctx = this.ensure();
    const ab = await file.arrayBuffer();
    return this.decodeArray(ab);
  };

  /** decode an ArrayBuffer that was already fetched (keeps the first tap fast) */
  AudioEngine.prototype.decodeArray = async function (ab) {
    const ctx = this.ensure();
    const data = ab && ab.byteLength ? ab : null;
    if (!data) throw new Error('빈 파일');
    const buf = await new Promise((resolve, reject) => {
      let done = false;
      try {
        const p = ctx.decodeAudioData(data, (b) => { done = true; resolve(b); }, (e) => { done = true; reject(e || new Error('decode')); });
        if (p && typeof p.then === 'function') p.then((b) => { if (!done) { done = true; resolve(b); } }, (e) => { if (!done) { done = true; reject(e); } });
      } catch (e) { reject(e); }
    });
    return buf;
  };

  AudioEngine.prototype.setVolume = function (v) {
    this._vol = S.clamp(v, 0, 1);
    if (this.speaker) {
      const now = this.ctx.currentTime;
      this.speaker.gain.cancelScheduledValues(now);
      this.speaker.gain.setTargetAtTime(this._muted ? 0 : this._vol, now, 0.02);
    }
  };

  AudioEngine.prototype.setMuted = function (on) {
    this._muted = !!on;
    const ctx = this.ensure();
    if (this.speaker) {
      const now = ctx.currentTime;
      this.speaker.gain.cancelScheduledValues(now);
      this.speaker.gain.setTargetAtTime(this._muted ? 0 : this._vol, now, 0.015);
    }
  };

  /* ---------- 듣기용 재생: <audio>로 바로 흘려보낸다 (디코딩 기다림 없음) ---------- */
  /* 듣는 중인 <audio>는 하나뿐이다. 곡을 바꾸면 그 <audio>의 src를 갈아 끼운다. */
  AudioEngine.prototype.ensureEl = function () {
    const ctx = this.ensure();
    if (!this._el) {
      const a = new Audio();
      a.preload = 'auto';
      a.playsInline = true;
      a.setAttribute('playsinline', '');
      a.crossOrigin = 'anonymous';
      this._el = a;
      this._els.add(a);
      try {
        this._srcNode = ctx.createMediaElementSource(a);
        this._srcNode.connect(this.master);
      } catch (e) { console.warn('[audio] media source', e); }
      a.addEventListener('ended', () => {
        this.playing = false;
        if (typeof this.onEnded === 'function') this.onEnded();
      });
    }
    return this._el;
  };

  /** 곡 길이만 알아본다 — 듣는 중인 소리(audio)는 절대 건드리지 않는다.
      (곡을 여러 개 담을 때 load()가 재생 중인 곡의 src를 바꿔 버려 소리가 끊기던 문제) */
  AudioEngine.prototype.peekDuration = function (url) {
    return new Promise((resolve) => {
      if (!url) { resolve(0); return; }
      let done = false;
      let a = null;
      const fin = () => {
        if (done) return;
        done = true;
        const d = (a && isFinite(a.duration) && a.duration > 0.05) ? a.duration : 0;
        try { if (a) { a.removeAttribute('src'); a.load(); } } catch (e) { /* ignore */ }
        a = null;
        resolve(d);
      };
      try {
        a = new Audio();
        a.preload = 'metadata';
        a.muted = true;
        a.setAttribute('playsinline', '');
        a.addEventListener('loadedmetadata', fin, { once: true });
        a.addEventListener('durationchange', fin, { once: true });
        a.addEventListener('error', fin, { once: true });
        a.src = url;
        try { a.load(); } catch (e) { /* ignore */ }
        if (a.readyState >= 1) fin();
      } catch (e) { fin(); return; }
      setTimeout(fin, 5000);
    });
  };

  /** 곡 길이 알아보기 (한 번 알아낸 길이는 기억한다) */
  AudioEngine.prototype.load = function (url) {
    if (!url) return Promise.resolve(0);
    if (!this._durCache) this._durCache = new Map();
    if (this._durCache.has(url)) return Promise.resolve(this._durCache.get(url));
    return this.peekDuration(url).then((d) => {
      if (d) this._durCache.set(url, d);
      return d;
    });
  };

  /** 그 곡을 offset(곡 안 위치)부터 튼다. 메타데이터가 준비된 뒤에 위치를 옮겨야 씹히지 않는다. */
  AudioEngine.prototype.startAt = function (url, offset) {
    this.ensure();
    const a = this.ensureEl();
    /* 새로 틀기 전에 앞 소리를 확실히 멈춘다 — 같은 <audio>·남은 버퍼 노드가 겹쳐 나지 않게 */
    this.silence();
    const token = (this._playToken = (this._playToken || 0) + 1);
    const want = Math.max(0, offset || 0);
    const seek = () => {
      if (token !== this._playToken) return;
      try {
        if (want > 0.04) {
          if (Math.abs((a.currentTime || 0) - want) > 0.12) a.currentTime = want;
        } else if ((a.currentTime || 0) > 0.04) {
          a.currentTime = 0;
        }
      } catch (e) { /* ignore */ }
      this.offset = want;
      this._pending = false;
      /* 브라우저가 오디오를 잠가 둔 경우를 대비해 여기서도 한 번 깨운다 */
      try { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { /* ignore */ }
      this.fadeIn(0.03);
      this.playing = true;
      const pr = a.play();
      if (pr && pr.catch) pr.catch((e) => {
        console.warn('[audio] play', e);
        /* 실제로는 소리가 안 나는데 화면만 ❚❚ 로 남지 않게 알린다 */
        if (token === this._playToken) {
          this.playing = false;
          if (typeof this.onBlocked === 'function') { try { this.onBlocked(e); } catch (er) { /* ignore */ } }
        }
      });
    };

    if (!url) { this.playing = false; this._pending = false; return; }
    this.offset = want;
    if (this._url !== url) {
      /* 새 곡을 여는 동안에는 <audio>의 currentTime이 아직 앞 곡 값이라 믿으면 안 된다
         (그 값을 곡 끝으로 착각해 다음 곡으로 줄줄이 넘어가던 버그) */
      this._pending = true;
      this._url = url;
      a.src = url;
      try { a.load(); } catch (e) { /* ignore */ }
      if (a.readyState >= 1) { seek(); return; }
      const onReady = () => {
        a.removeEventListener('loadedmetadata', onReady);
        a.removeEventListener('canplay', onReady);
        seek();
      };
      a.addEventListener('loadedmetadata', onReady);
      a.addEventListener('canplay', onReady);
      /* 메타데이터가 끝내 안 오는 경우를 대비한 예비 — 이미 튼 뒤에는 다시 되감지 않는다 */
      setTimeout(() => {
        if (token === this._playToken && this._pending && a.readyState >= 1) seek();
      }, 3500);
      return;
    }
    seek();
  };

  /** 다음 곡을 미리 받아 둔다 (곡이 바뀔 때 멈칫하지 않게) */
  AudioEngine.prototype.prefetch = function (url) {
    if (!url) return;
    if (!this._warm) this._warm = new Map();
    if (this._warm.has(url) || this._url === url) return;
    try {
      const a = new Audio();
      a.preload = 'auto';
      a.muted = true;
      a.src = url;
      a.load();
      this._warm.set(url, a);
      if (this._warm.size > 3) {
        const first = this._warm.keys().next().value;
        const old = this._warm.get(first);
        try { if (old) { old.removeAttribute('src'); old.load(); } } catch (e) { /* ignore */ }
        this._warm.delete(first);
      }
    } catch (e) { /* ignore */ }
  };

  AudioEngine.prototype.hasSource = function () { return !!this._el; };

  /** 지금 소리 나는 것을 즉시 멈춘다 — 위치(this.offset)는 그대로 둔다.
      새 재생을 시작하기 전에 반드시 거쳐서, 앞 소리와 새 소리가 겹치지 않게 한다.
      (백그라운드에서 살아 돌아온 <audio>·예약된 일시정지·남은 버퍼 노드까지 함께 정리)
      곡을 여는 중이던 예전 요청(비동기 콜백)도 여기서 무효로 만든다 —
      멈춘 뒤에 뒤늦게 도착한 콜백이 혼자 소리를 켜지 못하게(재생 세대 토큰). */
  AudioEngine.prototype.silence = function () {
    this._pauseToken = (this._pauseToken || 0) + 1;   // 예약해 둔 일시정지가 뒤늦게 끼어들지 않게
    this._playToken = (this._playToken || 0) + 1;     // 대기 중이던 재생 시작도 무효
    this.stopNodes();
    const el = this._el;
    if (el) { try { el.pause(); } catch (e) { /* ignore */ } }
    if (this._els) {
      this._els.forEach((a) => {
        if (!a || a === el) return;
        try { if (!a.paused) a.pause(); } catch (e) { /* ignore */ }
      });
    }
    /* 이 화면의 다른 소리(완성 영상 등)도 함께 끈다 — 앱 전체에서 소리는 언제나 하나 */
    try { if (typeof S.pauseOtherMedia === 'function') S.pauseOtherMedia(el); } catch (e) { /* ignore */ }
  };

  /** 화면에 보이는 소리(<audio>)가 아직 살아 있는지 — 화면 상태와 어긋났는지 볼 때 쓴다 */
  AudioEngine.prototype.isElementPlaying = function () {
    const el = this._el;
    if (!el || !el.src) return false;
    try { return !el.paused && !el.ended; } catch (e) { return false; }
  };

  AudioEngine.prototype.stopNodes = function () {
    this.sources.forEach((node) => {
      try { node.src.stop(); } catch (e) { /* already stopped */ }
      try { node.src.disconnect(); } catch (e) { /* ignore */ }
      try { if (node.gain) node.gain.disconnect(); } catch (e) { /* ignore */ }
    });
    this.sources = [];
  };

  AudioEngine.prototype.play = function (from) {
    this.ensure();
    /* 앞서 예약된 일시정지·남은 버퍼 노드를 먼저 정리한다 (소리 겹침 방지) */
    this._playToken = (this._playToken || 0) + 1;
    this.stopNodes();
    const tl = S.tl;
    this.offset = S.clamp(from == null ? this.offset : from, 0, tl.total || 0);
    if (!st_hasSource(this) || !S.state.tracks.length) { this.playing = false; return; }
    const a = this._el;
    /* 처음부터 들을 때는 굳이 되감지 않는다 — 되감기에서 나는 '툭' 소리를 막는다 */
    if (this.offset > 0.03 && Math.abs((a.currentTime || 0) - this.offset) > 0.06) {
      try { a.currentTime = this.offset; } catch (e) { /* ignore */ }
    } else if (this.offset <= 0.03 && (a.currentTime || 0) > 0.05) {
      try { a.currentTime = 0; } catch (e) { /* ignore */ }
    }
    this._pauseToken = (this._pauseToken || 0) + 1;
    /* 아주 짧게 소리를 키우며 시작한다 — 첫머리의 툭툭 튀는 소리 제거 */
    this.fadeIn(0.03);
    this.playing = true;
    const pr = a.play();
    if (pr && pr.catch) pr.catch((e) => { console.warn('[audio] play', e); });
  };

  /** 15~30ms 페이드 인 (재생 시작 잡음 방지) */
  AudioEngine.prototype.fadeIn = function (sec) {
    if (!this.master || !this.ctx) return;
    const now = this.ctx.currentTime;
    const g = this.master.gain;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(0.0001, now);
      g.linearRampToValueAtTime(1, now + Math.max(0.015, sec || 0.03));
    } catch (e) { /* ignore */ }
  };

  /** 아주 짧게 줄이고 나서 멈춘다 (멈출 때 나는 잡음 방지) */
  AudioEngine.prototype.fadeOut = function (sec) {
    if (!this.master || !this.ctx) return;
    const now = this.ctx.currentTime;
    const g = this.master.gain;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value), now);
      g.linearRampToValueAtTime(0.0001, now + Math.max(0.012, sec || 0.02));
    } catch (e) { /* ignore */ }
  };

  function st_hasSource(eng) { return !!eng._el && !!eng._el.src; }

  AudioEngine.prototype.currentTime = function () {
    const total = S.tl.total || 0;
    if (this._pending) return S.clamp(this.offset || 0, 0, total || (this.offset || 0));
    if (this._el && this.playing) {
      const t = this._el.currentTime || 0;
      return S.clamp(t, 0, total || t);
    }
    return S.clamp(this.offset || 0, 0, total || (this._el ? this._el.currentTime || 0 : 0));
  };

  /** 멈춤 — **바로** 멈춘다. (예전에는 26ms 뒤로 미뤘는데, 화면이 백그라운드로 가면
      타이머가 한참 늦게 돌아 <audio> 가 혼자 계속 흐르고, 돌아왔을 때 화면은 ▶ 인데
      소리만 나는 상태가 됐다. 그 상태에서 ▶ 를 누르면 겹쳐 들렸다.)
      멈추는 순간의 '툭' 소리는 master 를 0 으로 내려 막고, 다음 재생의 fadeIn 이 되살린다. */
  AudioEngine.prototype.pause = function () {
    const el = this._el;
    if (el && !this._pending) this.offset = el.currentTime || this.offset;
    if (el && this.playing) this.fadeOut(0.012);
    this.playing = false;
    this._pending = false;
    this.silence();
    if (this.master && this.ctx) {
      try { this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setValueAtTime(0.0001, this.ctx.currentTime); } catch (e) { /* ignore */ }
    }
    return this.offset;
  };

  AudioEngine.prototype.isPlaying = function () { return this.playing; };

  AudioEngine.prototype.seek = function (t) {
    const total = S.tl.total || 0;
    t = S.clamp(t, 0, total || t);
    this.offset = t;
    if (this._el) {
      try { this._el.currentTime = t; } catch (e) { /* ignore */ }
    }
    return t;
  };

  AudioEngine.prototype.stop = function () {
    this.playing = false;
    this.offset = 0;
    this._pending = false;
    this._pauseToken = (this._pauseToken || 0) + 1;
    this._playToken = (this._playToken || 0) + 1;
    /* 엔진이 만든 <audio> 는 하나도 소리 나지 않게 전부 멈춘다 */
    this.silence();
    if (this._el) {
      try { this._el.currentTime = 0; } catch (e) { /* ignore */ }
    }
    if (this.master) {
      try {
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setValueAtTime(1, now);
      } catch (e) { /* ignore */ }
    }
    this.stopNodes();
  };

  AudioEngine.prototype.idle = function (t) {
    // deterministic idle playback when paused (keeps the preview alive)
    if (this.playing) return;
    this.offset = S.clamp(t, 0, S.tl.total || 0);
  };

  /** returns { freq, wave, live } — live=false means synthesized idle data */
  AudioEngine.prototype.levels = function () {
    // offline export feeds an exact spectrum computed from the mixed audio
    if (this.levelOverride) {
      const v = this.levelOverride();
      if (v) return v;
    }
    if (this.playing && this.analyser && this._el && !this._el.paused) {
      this.analyser.getByteFrequencyData(this.freq);
      this.analyser.getByteTimeDomainData(this.wave);
      return { freq: this.freq, wave: this.wave, live: true };
    }
    return null;
  };

  AudioEngine.prototype.getRecordStream = function () {
    this.ensure();
    return this.streamDest.stream;
  };

  /** full teardown (page hide / unload): stop everything the graph holds */
  AudioEngine.prototype.suspend = function () {
    if (!this.ctx) return;
    try { if (this.ctx.state === 'running') this.ctx.suspend(); } catch (e) { /* ignore */ }
  };

  AudioEngine.prototype.resumeIfNeeded = function () {
    if (!this.ctx) return;
    try { if (this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) { /* ignore */ }
  };

  S.AudioEngine = AudioEngine;
})(window);
