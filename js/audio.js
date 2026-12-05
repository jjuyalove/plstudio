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
    const ctx = (this.ctx = new AC());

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
  AudioEngine.prototype.load = function (url) {
    const ctx = this.ensure();
    if (!this._el) {
      const a = new Audio();
      a.preload = 'auto';
      a.playsInline = true;
      a.crossOrigin = 'anonymous';
      this._el = a;
      try {
        this._srcNode = ctx.createMediaElementSource(a);
        this._srcNode.connect(this.master);
      } catch (e) { console.warn('[audio] media source', e); }
      a.addEventListener('ended', () => {
        this.playing = false;
        if (typeof this.onEnded === 'function') this.onEnded();
      });
    }
    const a = this._el;
    if (this._url !== url) {
      this._url = url;
      a.src = url;
      try { a.load(); } catch (e) { /* ignore */ }
    }
    return new Promise((resolve) => {
      let done = false;
      const fin = () => {
        if (done) return;
        done = true;
        resolve(isFinite(a.duration) && a.duration > 0 ? a.duration : 0);
      };
      if (a.readyState >= 1 && isFinite(a.duration) && a.duration > 0) { fin(); return; }
      a.addEventListener('loadedmetadata', fin, { once: true });
      a.addEventListener('durationchange', fin, { once: true });
      a.addEventListener('error', fin, { once: true });
      setTimeout(fin, 4000);
    });
  };

  AudioEngine.prototype.hasSource = function () { return !!this._el; };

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
    const tl = S.tl;
    this.offset = S.clamp(from == null ? this.offset : from, 0, tl.total || 0);
    if (!st_hasSource(this) || !S.state.tracks.length) { this.playing = false; return; }
    const a = this._el;
    try { a.currentTime = this.offset; } catch (e) { /* ignore */ }
    this.playing = true;
    const pr = a.play();
    if (pr && pr.catch) pr.catch((e) => { console.warn('[audio] play', e); });
  };

  function st_hasSource(eng) { return !!eng._el && !!eng._el.src; }

  AudioEngine.prototype.currentTime = function () {
    const total = S.tl.total || 0;
    if (this._el && this.playing) {
      const t = this._el.currentTime || 0;
      return S.clamp(t, 0, total || t);
    }
    return S.clamp(this.offset || 0, 0, total || (this._el ? this._el.currentTime || 0 : 0));
  };

  AudioEngine.prototype.pause = function () {
    if (this._el) {
      this.offset = this._el.currentTime || this.offset;
      try { this._el.pause(); } catch (e) { /* ignore */ }
    }
    this.playing = false;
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
    if (this._el) {
      try { this._el.pause(); this._el.currentTime = 0; } catch (e) { /* ignore */ }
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
