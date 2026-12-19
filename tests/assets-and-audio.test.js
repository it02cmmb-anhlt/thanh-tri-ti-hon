import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ACTIVE_LOAD_KEYS, MODEL_MANIFEST } from '../src/assets/ModelManifest.js';
import { ASSET_MANIFEST, AssetManager, CozySoundEngine as BundledSoundEngine } from '../src/assets/AssetBundle.js';
import { CozySoundEngine as BaseSoundEngine } from '../src/fx/CozySoundEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

function createFakeAudioParam(initial = 0) {
  return {
    value: initial,
    targets: [],
    ramps: [],
    setValueAtTime(v, t) {
      this.value = v;
      this.ramps.push({ op: 'set', v, t });
    },
    linearRampToValueAtTime(v, t) {
      this.value = v;
      this.ramps.push({ op: 'linear', v, t });
    },
    exponentialRampToValueAtTime(v, t) {
      this.value = v;
      this.ramps.push({ op: 'exp', v, t });
    },
    setTargetAtTime(v, t, tc) {
      this.value = v;
      this.targets.push({ v, t, tc });
    }
  };
}

function createFakeAudioContext({ resumeDelayMs = 0, initialState = 'suspended' } = {}) {
  const created = {
    oscillators: [],
    bufferSources: [],
    filters: [],
    gains: [],
    resumeCalls: 0,
    decodeCalls: 0
  };

  class FakeAudioContext {
    constructor() {
      this.sampleRate = 48000;
      this.currentTime = 1.0;
      this.state = initialState;
      this.destination = { kind: 'destination' };
    }

    async resume() {
      created.resumeCalls += 1;
      if (resumeDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, resumeDelayMs));
      }
      this.state = 'running';
    }

    createGain() {
      const node = {
        kind: 'gain',
        gain: createFakeAudioParam(1),
        connections: [],
        connect(target) {
          this.connections.push(target);
        }
      };
      created.gains.push(node);
      return node;
    }

    createBiquadFilter() {
      const node = {
        kind: 'filter',
        type: 'lowpass',
        frequency: createFakeAudioParam(350),
        Q: createFakeAudioParam(1),
        connections: [],
        connect(target) {
          this.connections.push(target);
        }
      };
      created.filters.push(node);
      return node;
    }

    createOscillator() {
      const node = {
        kind: 'oscillator',
        type: 'sine',
        frequency: createFakeAudioParam(440),
        connections: [],
        started: false,
        stopped: false,
        connect(target) {
          this.connections.push(target);
        },
        start() {
          this.started = true;
        },
        stop() {
          this.stopped = true;
        }
      };
      created.oscillators.push(node);
      return node;
    }

    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        channels,
        length,
        sampleRate,
        getChannelData(idx) {
          return data[idx];
        }
      };
    }

    createBufferSource() {
      const node = {
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        playbackRate: createFakeAudioParam(1),
        connections: [],
        started: false,
        stopped: false,
        connect(target) {
          this.connections.push(target);
        },
        start() {
          this.started = true;
        },
        stop() {
          this.stopped = true;
        }
      };
      created.bufferSources.push(node);
      return node;
    }

    async decodeAudioData(arr) {
      created.decodeCalls += 1;
      return { decoded: true, byteLength: arr.byteLength };
    }
  }

  return { FakeAudioContext, created };
}

function withFakeWindow(AudioContextClass, fn) {
  const prevWindow = globalThis.window;
  globalThis.window = { AudioContext: AudioContextClass };
  const restore = () => {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  };
  return Promise.resolve()
    .then(fn)
    .finally(restore);
}

test('ASSET_MANIFEST keeps expected keys and every non-null asset exists under public/', () => {
  assert.deepEqual(Object.keys(ASSET_MANIFEST.textures), [
    'stoneWall',
    'roofShingle',
    'meadowGrass',
    'foliageAtlas',
    'matcapClay'
  ]);
  assert.deepEqual(Object.keys(ASSET_MANIFEST.hdri), ['goldenHour']);
  assert.deepEqual(Object.keys(ASSET_MANIFEST.sounds), [
    'stoneTap',
    'woodTap',
    'demolish',
    'uiClick',
    'flagRustle',
    'birdsLoop'
  ]);

  const modelKeys = Object.keys(ASSET_MANIFEST.models);
  assert.equal(modelKeys.length, 28);
  assert.equal(ASSET_MANIFEST.models, MODEL_MANIFEST);

  for (const sectionName of ['textures', 'hdri', 'models', 'sounds']) {
    for (const [key, relPath] of Object.entries(ASSET_MANIFEST[sectionName])) {
      if (relPath === null) continue;
      assert.equal(typeof relPath, 'string', `${sectionName}.${key} must be string or null`);
      const fullPath = path.join(PUBLIC_DIR, relPath);
      assert.equal(fs.existsSync(fullPath), true, `Missing public file for ${sectionName}.${key}: ${relPath}`);
    }
  }
});

test('AssetManager.loadAll skips missing textures/HDRI and fetches only active GLBs', async () => {
  const prevFetch = globalThis.fetch;
  try {
    for (const tier of ['HIGH', 'LOW']) {
      const requested = [];
      globalThis.fetch = async (url) => {
        requested.push(String(url));
        return {
          ok: false,
          headers: { get: () => '' }
        };
      };

      const manager = new AssetManager(null);
      const fallbackKeys = [];
      manager._createFallbackTexture = (key) => {
        fallbackKeys.push(key);
        manager.textures[key] = { fallback: true, key };
      };

      const progress = [];
      await manager.loadAll(tier, (ratio) => progress.push(ratio));

      assert.equal(manager.envMap, null);
      assert.deepEqual(fallbackKeys.sort(), Object.keys(ASSET_MANIFEST.textures).sort());
      assert.equal(progress.at(-1), 1);

      const expectedGlbs = ACTIVE_LOAD_KEYS[tier].map((k) => `./${MODEL_MANIFEST[k]}`).sort();
      assert.deepEqual([...requested].sort(), expectedGlbs);
      for (const url of requested) {
        assert.doesNotMatch(url, /assets\/(textures|hdri|sounds)\//);
      }
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('Bundled CozySoundEngine makes zero fetch calls on unlockAndPreload()', async () => {
  const prevFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return { ok: false, headers: { get: () => '' } };
  };

  const { FakeAudioContext } = createFakeAudioContext({ initialState: 'suspended' });
  let sound;
  try {
    await withFakeWindow(FakeAudioContext, async () => {
      sound = new BundledSoundEngine();
      await sound.unlockAndPreload();
      assert.equal(fetchCount, 0);
      assert.equal(sound.ambientStarted, true);
    });
  } finally {
    sound?.dispose();
    globalThis.fetch = prevFetch;
  }
});

test('CozySoundEngine uses filtered brown noise (no 523.25 Hz sine) and syncs day/dusk/night levels', async () => {
  const { FakeAudioContext, created } = createFakeAudioContext({ initialState: 'running' });
  let sound;
  try {
    await withFakeWindow(FakeAudioContext, async () => {
      sound = new BaseSoundEngine({});
      await sound.unlockAndPreload();

      // Ambience should create only the 0.12 Hz wind LFO oscillator connected to windFilter.frequency
      assert.equal(created.oscillators.length, 1);
      const lfo = created.oscillators[0];
      assert.equal(lfo.frequency.value, 0.12);
      assert.notEqual(lfo.frequency.value, 523.25);

      const windFilter = created.filters.find((f) => f.frequency.value === 380);
      const nightFilter = created.filters.find((f) => f.frequency.value === 190);
      assert.ok(windFilter, 'expected wind bandpass filter at 380 Hz');
      assert.ok(nightFilter, 'expected night bandpass filter at 190 Hz');
      assert.equal(lfo.connections[0].connections[0], windFilter.frequency);
      assert.equal(created.bufferSources.length, 2);

      // Day (t = 0)
      sound.updateTimeOfDayAmbience(0.0);
      assert.equal(sound.nightGain.gain.targets.at(-1).v, 0);
      assert.ok(Math.abs(sound.windGain.gain.targets.at(-1).v - 0.036) < 1e-9);
      assert.equal(sound._chirpTimer, null);

      // Default dusk (t = 0.5)
      sound.updateTimeOfDayAmbience(0.5);
      assert.equal(sound.nightGain.gain.targets.at(-1).v, 0);
      assert.ok(Math.abs(sound.windGain.gain.targets.at(-1).v - 0.036) < 1e-9);
      assert.equal(sound._chirpTimer, null);

      // Full night (t = 1.0)
      sound.updateTimeOfDayAmbience(1.0);
      assert.ok(Math.abs(sound.nightGain.gain.targets.at(-1).v - 0.022) < 1e-9);
      assert.ok(Math.abs(sound.windGain.gain.targets.at(-1).v - 0.018) < 1e-9);
      assert.notEqual(sound._chirpTimer, null);

      // Out-of-bounds / NaN inputs are clamped safely
      for (const bad of [-1, 2, Number.NaN]) {
        sound.updateTimeOfDayAmbience(bad);
        const w = sound.windGain.gain.targets.at(-1).v;
        const n = sound.nightGain.gain.targets.at(-1).v;
        assert.equal(Number.isFinite(w), true);
        assert.equal(Number.isFinite(n), true);
        assert.ok(w >= 0 && n >= 0);
      }
    });
  } finally {
    sound?.dispose();
  }
});

test('CozySoundEngine guards concurrent unlockAndPreload() and cleans up on dispose()', async () => {
  const { FakeAudioContext, created } = createFakeAudioContext({ resumeDelayMs: 15, initialState: 'suspended' });
  let sound;
  try {
    await withFakeWindow(FakeAudioContext, async () => {
      sound = new BaseSoundEngine({});
      await Promise.all([sound.unlockAndPreload(), sound.unlockAndPreload()]);
      assert.equal(created.bufferSources.length, 2, 'ambience must start exactly once');
      assert.equal(created.oscillators.length, 1, 'wind LFO must start exactly once');

      sound.updateTimeOfDayAmbience(1.0);
      assert.notEqual(sound._chirpTimer, null);
      sound.dispose();
      assert.equal(sound._chirpTimer, null);
      assert.equal(sound.ambientStarted, false);
      assert.equal(created.bufferSources.every((s) => s.stopped), true);
      assert.equal(created.oscillators.every((o) => o.stopped), true);
    });
  } finally {
    sound?.dispose();
  }
});

test('CozySoundEngine handles mute, SFX synthesis, suspended resume, and external URL preload', async () => {
  const prevFetch = globalThis.fetch;
  const fetchedUrls = [];
  globalThis.fetch = async (url) => {
    fetchedUrls.push(String(url));
    return {
      ok: true,
      headers: { get: () => 'audio/ogg' },
      async arrayBuffer() {
        return new Uint8Array([1, 2, 3, 4]).buffer;
      }
    };
  };

  const { FakeAudioContext, created } = createFakeAudioContext({ initialState: 'running' });
  let sound;
  try {
    await withFakeWindow(FakeAudioContext, async () => {
      sound = new BaseSoundEngine({ stoneTap: '/mock.ogg', empty: '   ', missing: null });
      await sound.unlockAndPreload();
      assert.deepEqual(fetchedUrls, ['/mock.ogg']);
      assert.equal(created.decodeCalls, 1);
      assert.ok(sound.buffers.stoneTap);

      // Night chirp gets cancelled immediately on mute and master gain goes to 0
      sound.updateTimeOfDayAmbience(1.0);
      assert.notEqual(sound._chirpTimer, null);
      assert.equal(sound.toggleMute(), true);
      assert.equal(sound.isMuted(), true);
      assert.equal(sound.masterGain.gain.targets.at(-1).v, 0);
      assert.equal(sound._chirpTimer, null);

      const oscBeforeMutedSfx = created.oscillators.length;
      sound.playBuild(3, 'stone');
      sound.playDemolish();
      sound.playUiClick();
      assert.equal(created.oscillators.length, oscBeforeMutedSfx);

      // Unmute restores master gain to 0.75 and SFX synthesize normally
      sound.setMuted(false);
      assert.equal(sound.masterGain.gain.targets.at(-1).v, 0.75);
      sound.ctx.state = 'suspended';
      const resumeBefore = created.resumeCalls;
      sound.playBuild(3, 'stone');
      sound.playBuild(2, 'wood');
      sound.playDemolish();
      sound.playUiClick();
      assert.ok(created.resumeCalls > resumeBefore);
      assert.ok(created.oscillators.length > oscBeforeMutedSfx);
      assert.ok(created.bufferSources.some((s) => s.buffer === sound.buffers.stoneTap));
    });
  } finally {
    sound?.dispose();
    globalThis.fetch = prevFetch;
  }
});
