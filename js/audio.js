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
    const buf = await new Promise((resolve, reject) => {
      let done = false;
      try {
        const p = ctx.decodeAudioData(ab, (b) => { done = true; resolve(b); }, (e) => { done = true; reject(e || new Error('decode')); });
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
      this.speaker.gain.setTargetAtTime(this._vol, now, 0.02);
    }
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
    const ctx = this.ensure();
    const tl = S.tl;
    this.stopNodes();
    if (!S.state.tracks.length || !tl.total) { this.playing = false; return; }

    const now = ctx.currentTime + 0.07;
    this.offset = S.clamp(from == null ? this.offset : from, 0, tl.total);
    this.startedAt = now;
    this.playing = true;

    const cf = tl.cf || 0;
    const list = S.state.tracks;
    list.forEach((tr, i) => {
      if (!tr.buffer) return;
      const ts = tl.starts[i], dur = tr.duration || tr.buffer.duration;
      if (ts + dur <= this.offset + 0.02) return;      // already finished
      const skip = Math.max(0, this.offset - ts);
      const src = ctx.createBufferSource();
      src.buffer = tr.buffer;
      const g = ctx.createGain();
      src.connect(g);
      g.connect(this.master);

      const playAt = now + Math.max(0, ts - this.offset);
      const fi = i > 0 ? cf : 0;
      const fo = i < list.length - 1 ? cf : 0;

      g.gain.cancelScheduledValues(now);
      if (fi > 0 && skip < fi) {
        g.gain.setValueAtTime(0, ctx.currentTime);
        g.gain.linearRampToValueAtTime(1, playAt + (fi - skip));
      } else {
        g.gain.setValueAtTime(1, ctx.currentTime);
      }
      const endAt = playAt + (dur - skip);
      if (fo > 0) {
        g.gain.setValueAtTime(1, Math.max(ctx.currentTime, endAt - fo));
        g.gain.linearRampToValueAtTime(0.0001, endAt);
      }
      try { src.start(playAt, Math.min(skip, dur)); } catch (e) { /* ignore */ }
      this.sources.push({ src, gain: g });
    });
    this.lastGains = true;
  };

  AudioEngine.prototype.currentTime = function () {
    const total = S.tl.total || 0;
    if (!this.playing || !this.ctx) return S.clamp(this.offset, 0, total);
    return S.clamp(this.offset + (this.ctx.currentTime - this.startedAt), 0, total);
  };

  AudioEngine.prototype.pause = function () {
    if (this.playing) {
      this.offset = this.currentTime();
      this.playing = false;
      this.stopNodes();
    }
    return this.offset;
  };

  AudioEngine.prototype.isPlaying = function () { return this.playing; };

  AudioEngine.prototype.seek = function (t) {
    const total = S.tl.total || 0;
    t = S.clamp(t, 0, total);
    if (this.playing) this.play(t);
    else this.offset = t;
    return t;
  };

  AudioEngine.prototype.stop = function () {
    this.playing = false;
    this.offset = 0;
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
    if (this.playing && this.analyser) {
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
