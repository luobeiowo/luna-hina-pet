/**
 * Lightweight zero-asset Web Audio API synthesizer for Hina & Luna feeding mini-game.
 * Gracefully degrades to silent no-op if audio output is unavailable or blocked.
 */

class GameAudioEngine {
  private ctx: AudioContext | null = null;
  private volume = 0.7;
  private muted = false;

  setVolume(volumePct: number) {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(volumePct) ? volumePct : 70));
    this.volume = clamped / 100;
  }

  setMuted(muted: boolean) {
    this.muted = Boolean(muted);
  }

  private getContext(): AudioContext | null {
    if (this.muted || this.volume <= 0.001) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(opts: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    duration?: number;
    delay?: number;
    gain?: number;
  }) {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + (opts.delay ?? 0);
    const dur = opts.duration ?? 0.12;
    const peakGain = Math.max(0.0001, (opts.gain ?? 0.22) * this.volume);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = opts.type ?? 'triangle';
    osc.frequency.setValueAtTime(opts.freq, now);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), now + dur);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + Math.min(0.014, dur * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(env);
    env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playClick() {
    this.playTone({ freq: 620, endFreq: 760, type: 'sine', duration: 0.055, gain: 0.14 });
  }

  playCountdown(step: 3 | 2 | 1 | 'go') {
    if (step === 'go') {
      this.playTone({ freq: 587.33, type: 'triangle', duration: 0.11, gain: 0.22 });
      this.playTone({ freq: 880, type: 'triangle', duration: 0.2, delay: 0.08, gain: 0.26 });
      return;
    }
    const base = step === 3 ? 440 : step === 2 ? 493.88 : 554.37;
    this.playTone({ freq: base, type: 'sine', duration: 0.13, gain: 0.2 });
  }

  playFeed(isSpecial: boolean, combo: number) {
    const pitchBoost = Math.min(1.45, 1 + Math.max(0, combo - 1) * 0.032);
    const root = (isSpecial ? 659.25 : 523.25) * pitchBoost;
    this.playTone({ freq: root, endFreq: root * 1.15, type: 'triangle', duration: 0.1, gain: 0.24 });
    if (isSpecial) {
      this.playTone({
        freq: root * 1.25,
        endFreq: root * 1.5,
        type: 'sine',
        duration: 0.13,
        delay: 0.055,
        gain: 0.22,
      });
    }
  }

  playSwat(combo: number) {
    const pitchBoost = Math.min(1.3, 1 + Math.max(0, combo - 1) * 0.02);
    this.playTone({
      freq: 520 * pitchBoost,
      endFreq: 220,
      type: 'sawtooth',
      duration: 0.085,
      gain: 0.14,
    });
    this.playTone({
      freq: 780 * pitchBoost,
      endFreq: 960 * pitchBoost,
      type: 'triangle',
      duration: 0.07,
      delay: 0.03,
      gain: 0.16,
    });
  }

  playWrong() {
    this.playTone({ freq: 230, endFreq: 135, type: 'sawtooth', duration: 0.16, gain: 0.22 });
    this.playTone({
      freq: 170,
      endFreq: 110,
      type: 'square',
      duration: 0.14,
      delay: 0.07,
      gain: 0.14,
    });
  }

  playShield() {
    this.playTone({ freq: 480, endFreq: 680, type: 'sine', duration: 0.1, gain: 0.15 });
  }

  playFullSatiety() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone({
        freq,
        type: 'triangle',
        duration: 0.16,
        delay: idx * 0.065,
        gain: 0.2,
      });
    });
  }

  playPause() {
    this.playTone({ freq: 440, endFreq: 330, type: 'sine', duration: 0.09, gain: 0.16 });
  }

  playResume() {
    this.playTone({ freq: 392, endFreq: 523.25, type: 'sine', duration: 0.09, gain: 0.16 });
  }

  playResult(won: boolean) {
    if (won) {
      const chord = [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((freq, idx) => {
        this.playTone({
          freq,
          type: 'triangle',
          duration: 0.24,
          delay: idx * 0.09,
          gain: 0.22,
        });
      });
    } else {
      const sad = [392, 349.23, 293.66, 220];
      sad.forEach((freq, idx) => {
        this.playTone({
          freq,
          type: 'triangle',
          duration: 0.22,
          delay: idx * 0.1,
          gain: 0.19,
        });
      });
    }
  }
}

export const gameAudio = new GameAudioEngine();
