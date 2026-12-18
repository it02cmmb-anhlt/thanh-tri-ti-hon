/**
 * Hybrid sound engine combining optional CC0 Foley .ogg samples with procedural
 * pentatonic Web Audio synthesis and continuous day-wind / night ambience.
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
    this.pentatonicHz = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
  }

  /**
   * Unlocks Web Audio on the first user gesture (required on iOS/Android) and preloads .ogg samples.
   */
  async unlockAndPreload() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.75;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.ambientStarted) {
      this._startProceduralAmbience();
      this.ambientStarted = true;
      this.updateTimeOfDayAmbience(this._lastTimeOfDay);
      this._preloadExternalSounds();
    }
  }

  async _preloadExternalSounds() {
    await Promise.all(
      Object.entries(this.soundManifest).map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('text/html')) return;
          const arr = await res.arrayBuffer();
          this.buffers[key] = await this.ctx.decodeAudioData(arr);
        } catch {
          // Fallback to procedural Web Audio synthesis silently
        }
      })
    );
  }

  isMuted() {
    return this.muted;
  }

  setMuted(isMuted) {
    this.muted = Boolean(isMuted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.75, this.ctx.currentTime, 0.08);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  updateTimeOfDayAmbience(t) {
    this._lastTimeOfDay = t;
    if (!this.ctx || !this.ambientStarted) return;
    const now = this.ctx.currentTime;
    const isNight = Math.max(0, (t - 0.45) / 0.55);
    if (this.windGain) this.windGain.gain.setTargetAtTime(0.035 * (1 - isNight * 0.45), now, 0.2);
    if (this.nightGain) this.nightGain.gain.setTargetAtTime(0.024 * isNight, now, 0.2);
  }

  playBuild(levelY = 0, kind = 'stone') {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10);
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;

    const sampleKey = kind === 'wood' || kind === 'prop' ? 'woodTap' : 'stoneTap';
    if (this.buffers[sampleKey]) {
      this._playBuffer(this.buffers[sampleKey], 0.35, 0.94 + Math.random() * 0.12);
    }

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

    osc.connect(env);
    sub.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.28);
    sub.stop(now + 0.12);
  }

  playDemolish() {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(18);
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.buffers.demolish) {
      this._playBuffer(this.buffers.demolish, 0.4, 0.92 + Math.random() * 0.1);
    }
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.16);
    env.gain.setValueAtTime(0.2, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playUiClick() {
    if (this.muted || !this.ctx) return;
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
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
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

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 380;
    filter.Q.value = 0.7;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.03;

    windSrc.connect(filter);
    filter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    const nightOsc = this.ctx.createOscillator();
    nightOsc.type = 'sine';
    nightOsc.frequency.value = 523.25;
    this.nightGain = this.ctx.createGain();
    this.nightGain.gain.value = 0.0;
    nightOsc.connect(this.nightGain);
    this.nightGain.connect(this.masterGain);
    nightOsc.start();
  }
}
