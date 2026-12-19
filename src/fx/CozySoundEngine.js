/**
 * Hybrid sound engine combining optional CC0 Foley .ogg samples with procedural
 * pentatonic Web Audio synthesis and soft day-wind / night meadow ambience.
 */
export class CozySoundEngine {
  constructor(soundManifest = {}) {
    this.soundManifest = soundManifest;
    this.ctx = null;
    this.buffers = {};
    this.muted = false;
    this.masterGain = null;
    this.windGain = null;
    this.nightGain = null;
    this.ambientStarted = false;
    this._lastTimeOfDay = 0.5;
    this._nightFactor = 0;
    this._ambientSources = [];
    this._chirpTimer = null;
    this._preloaded = false;
    this.pentatonicHz = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
  }

  /** Unlocks Web Audio on the first user gesture and preloads valid .ogg samples. */
  async unlockAndPreload() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.75;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx && !this.ambientStarted) {
      this.ambientStarted = true;
      this._startProceduralAmbience();
      this.updateTimeOfDayAmbience(this._lastTimeOfDay);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this._preloaded) {
      this._preloaded = true;
      await this._preloadExternalSounds();
    }
  }

  _ensureContextRunning() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  async _preloadExternalSounds() {
    const validEntries = Object.entries(this.soundManifest || {}).filter(
      ([, url]) => typeof url === 'string' && url.trim().length > 0
    );
    if (validEntries.length === 0) return;
    await Promise.all(
      validEntries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) return;
          const arr = await res.arrayBuffer();
          if (this.ctx) this.buffers[key] = await this.ctx.decodeAudioData(arr);
        } catch {
          // Fallback to procedural Web Audio synthesis silently
        }
      })
    );
  }

  isMuted() { return this.muted; }

  setMuted(isMuted) {
    this.muted = Boolean(isMuted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.75, this.ctx.currentTime, 0.08);
    }
    this._syncNightChirpSchedule();
  }

  toggleMute() { this.setMuted(!this.muted); return this.muted; }

  updateTimeOfDayAmbience(t) {
    const clamped = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0.5;
    this._lastTimeOfDay = clamped;
    const nightFactor = Math.max(0, Math.min(1, (clamped - 0.58) / 0.42));
    this._nightFactor = nightFactor;
    if (!this.ctx || !this.ambientStarted) return;
    const now = this.ctx.currentTime;
    if (this.windGain) this.windGain.gain.setTargetAtTime(0.036 * (1 - nightFactor * 0.5), now, 0.2);
    if (this.nightGain) this.nightGain.gain.setTargetAtTime(0.022 * nightFactor, now, 0.2);
    this._syncNightChirpSchedule();
  }

  playBuild(levelY = 0, kind = 'stone') {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10);
    if (this.muted || !this.ctx) return;
    this._ensureContextRunning();
    const now = this.ctx.currentTime;
    const sampleKey = kind === 'wood' || kind === 'prop' ? 'woodTap' : 'stoneTap';
    if (this.buffers[sampleKey]) this._playBuffer(this.buffers[sampleKey], 0.35, 0.94 + Math.random() * 0.12);

    const idx = Math.min(Math.max(0, Math.round(levelY)), this.pentatonicHz.length - 1);
    const freq = this.pentatonicHz[idx] * (0.995 + Math.random() * 0.01);
    const osc = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = kind === 'stone' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq * 0.86, now);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.035);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, now);
    sub.frequency.exponentialRampToValueAtTime(58, now + 0.09);
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
    osc.connect(env); sub.connect(env); env.connect(this.masterGain);
    osc.start(now); sub.start(now);
    osc.stop(now + 0.28); sub.stop(now + 0.12);
  }

  playDemolish() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(18);
    if (this.muted || !this.ctx) return;
    this._ensureContextRunning();
    const now = this.ctx.currentTime;
    if (this.buffers.demolish) this._playBuffer(this.buffers.demolish, 0.4, 0.92 + Math.random() * 0.1);
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.16);
    env.gain.setValueAtTime(0.2, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(env); env.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.19);
  }

  playUiClick() {
    if (this.muted || !this.ctx) return;
    this._ensureContextRunning();
    if (this.buffers.uiClick) {
      this._playBuffer(this.buffers.uiClick, 0.25, 1.0);
      return;
    }
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.03);
    env.gain.setValueAtTime(0.1, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(env); env.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.05);
  }

  _playBuffer(buffer, volume = 0.3, playbackRate = 1.0) {
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    src.buffer = buffer;
    src.playbackRate.value = playbackRate;
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }

  _startProceduralAmbience() {
    const len = this.ctx.sampleRate * 3;
    const noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      lastOut = (lastOut + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = lastOut * 2.8;
    }

    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 380;
    windFilter.Q.value = 0.7;

    const windLfo = this.ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.12;
    const windLfoGain = this.ctx.createGain();
    windLfoGain.gain.value = 75;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.036;
    windSrc.connect(windFilter); windFilter.connect(this.windGain); this.windGain.connect(this.masterGain);
    windSrc.start(); windLfo.start();

    const nightSrc = this.ctx.createBufferSource();
    nightSrc.buffer = noiseBuf;
    nightSrc.loop = true;
    const nightFilter = this.ctx.createBiquadFilter();
    nightFilter.type = 'bandpass'; nightFilter.frequency.value = 190; nightFilter.Q.value = 1.1;

    this.nightGain = this.ctx.createGain();
    this.nightGain.gain.value = 0.0;
    nightSrc.connect(nightFilter); nightFilter.connect(this.nightGain); this.nightGain.connect(this.masterGain);
    nightSrc.start();

    this._ambientSources.push(windSrc, windLfo, nightSrc);
  }

  _clearChirpTimer() {
    if (this._chirpTimer !== null) {
      clearTimeout(this._chirpTimer);
      this._chirpTimer = null;
    }
  }

  _syncNightChirpSchedule() {
    const active = this.ambientStarted && !this.muted && this._nightFactor > 0.15;
    if (!active) {
      this._clearChirpTimer();
      return;
    }
    if (this._chirpTimer === null) this._scheduleNightChirp();
  }

  _scheduleNightChirp() {
    this._clearChirpTimer();
    const delayMs = 2600 + Math.random() * 2800;
    this._chirpTimer = setTimeout(() => {
      this._chirpTimer = null;
      if (!this.ambientStarted || this.muted || this._nightFactor <= 0.15) return;
      const isHidden = typeof document !== 'undefined' && document.hidden;
      if (this.ctx?.state === 'running' && !isHidden) this._playCricketChirp();
      this._syncNightChirpSchedule();
    }, delayMs);
  }

  _playCricketChirp() {
    const now = this.ctx.currentTime;
    const pulses = Math.random() < 0.5 ? 2 : 3;
    const amp = 0.008 * this._nightFactor;
    const baseFreq = 3850 + Math.random() * 140;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = baseFreq;
    filter.Q.value = 4;
    filter.connect(this.masterGain);

    for (let i = 0; i < pulses; i++) {
      const start = now + i * 0.09;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = baseFreq;
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(amp, start + 0.01);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.045);
      osc.connect(env);
      env.connect(filter);
      osc.start(start);
      osc.stop(start + 0.05);
    }
  }

  dispose() {
    this._clearChirpTimer();
    for (const src of this._ambientSources) {
      try { src.stop(); } catch { /* ignore already-stopped nodes */ }
    }
    this._ambientSources = [];
    this.ambientStarted = false;
    this._preloaded = false;
    this.windGain = null;
    this.nightGain = null;
    this.buffers = {};
  }
}
