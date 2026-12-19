import { StrokeToolType } from '@drawsomething/shared';
import { configureIOSAudioSession, unlockAudioContext } from './iosAudio';

const MUTE_KEY = 'drawsomething_muted';

interface ActiveStrokeSound {
  source: AudioBufferSourceNode;
  bandpass: BiquadFilterNode;
  gain: GainNode;
  baseFreq: number;
  maxVolume: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
}

class SoundEffects {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeStroke: ActiveStrokeSound | null = null;
  private muted: boolean;
  private lastPlayedAt = 0;

  constructor() {
    this.muted = localStorage.getItem(MUTE_KEY) === '1';
    if (typeof window !== 'undefined') {
      const resumeOnReturn = () => {
        if (document.visibilityState === 'visible' && !this.muted) {
          this.unlock();
        }
      };
      document.addEventListener('visibilitychange', resumeOnReturn);
      window.addEventListener('pageshow', resumeOnReturn);
      window.addEventListener('focus', resumeOnReturn);
    }
  }

  /**
   * Unlocks Web Audio on iOS Safari. Call from a user gesture (click/touch/key)
   * so later socket-driven sounds can play even if the tab was backgrounded.
   */
  public unlock(): void {
    if (typeof window === 'undefined' || this.muted) return;
    configureIOSAudioSession();
    const ctx = this.getContext();
    if (!ctx) return;
    void unlockAudioContext(ctx);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(value: boolean): void {
    this.muted = value;
    localStorage.setItem(MUTE_KEY, value ? '1' : '0');
    if (value) {
      this.stopDrawStroke();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (typeof window !== 'undefined') {
      this.unlock();
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Slightly textured noise to mimic paper grain under graphite
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      const grain = 0.72 * white + 0.28 * prev;
      prev = grain;
      // Subtle micro-envelope ripple for paper tooth
      const tooth = 0.8 + 0.2 * Math.sin(i * 0.015);
      data[i] = grain * tooth;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  public startDrawStroke(tool: StrokeToolType): void {
    this.stopDrawStroke();
    const ctx = this.getContext();
    if (!ctx) return;

    const profile =
      tool === 'eraser'
        ? { freq: 950, q: 1.2, vol: 0.08 }
        : tool === 'marker'
          ? { freq: 1400, q: 1.1, vol: 0.075 }
          : tool === 'spray'
            ? { freq: 4200, q: 0.75, vol: 0.065 }
            : { freq: 2500, q: 1.45, vol: 0.095 };

    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);
    source.loop = true;

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(650, ctx.currentTime);

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(profile.freq, ctx.currentTime);
    bandpass.Q.setValueAtTime(profile.q, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);

    source.connect(highpass);
    highpass.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(ctx.destination);

    source.start(ctx.currentTime, Math.random() * 1.5);

    this.activeStroke = {
      source,
      bandpass,
      gain,
      baseFreq: profile.freq,
      maxVolume: profile.vol,
      idleTimer: null,
    };
  }

  /**
   * Modulates pencil-on-paper friction sound based on pointer movement distance.
   * @param distance Logical canvas pixels moved since the previous point.
   */
  public updateDrawStroke(distance: number): void {
    const active = this.activeStroke;
    const ctx = this.ctx;
    if (!active || !ctx || this.muted) return;

    const speed = Math.max(0, Math.min(1, distance / 28));
    const targetGain = 0.012 + speed * active.maxVolume;
    const targetFreq = active.baseFreq * (0.88 + speed * 0.48);
    const now = ctx.currentTime;

    active.gain.gain.setTargetAtTime(targetGain, now, 0.02);
    active.bandpass.frequency.setTargetAtTime(targetFreq, now, 0.025);

    if (active.idleTimer) clearTimeout(active.idleTimer);
    active.idleTimer = setTimeout(() => {
      if (this.activeStroke === active && this.ctx) {
        active.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.03);
      }
    }, 65);
  }

  public stopDrawStroke(): void {
    const active = this.activeStroke;
    if (!active) return;
    this.activeStroke = null;

    if (active.idleTimer) {
      clearTimeout(active.idleTimer);
      active.idleTimer = null;
    }

    const ctx = this.ctx;
    if (ctx) {
      const now = ctx.currentTime;
      try {
        active.gain.gain.cancelScheduledValues(now);
        active.gain.gain.setTargetAtTime(0.0001, now, 0.015);
        active.source.stop(now + 0.07);
      } catch {
        // Ignore already-stopped source
      }
    } else {
      try {
        active.source.stop();
      } catch {
        // Ignore
      }
    }
  }

  public playFill(): void {
    this.tone(320, 0.08, 'sine', 0.1, 0, 560);
    this.tone(540, 0.07, 'triangle', 0.06, 0.03, 720);
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      configureIOSAudioSession();
      const ctx = this.ctx;
      const handleStateChange = () => {
        if (
          ctx.state === 'suspended' ||
          (ctx.state as string) === 'interrupted'
        ) {
          void ctx.resume().catch(() => undefined);
        }
      };
      ctx.addEventListener?.('statechange', handleStateChange);
    }
    if (
      this.ctx.state === 'suspended' ||
      (this.ctx.state as string) === 'interrupted'
    ) {
      void unlockAudioContext(this.ctx);
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.14,
    delay = 0,
    endFreq?: number
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    this.lastPlayedAt = Date.now();

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFreq),
        now + duration
      );
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playButtonClick(): void {
    this.tone(520, 0.045, 'triangle', 0.09, 0, 680);
  }

  public playFallbackClick(): void {
    if (Date.now() - this.lastPlayedAt <= 80) return;
    this.playButtonClick();
  }

  public playOptionSelect(): void {
    this.tone(480, 0.055, 'sine', 0.09, 0, 640);
    this.tone(960, 0.045, 'sine', 0.035, 0.005, 1180);
  }

  public playReaction(): void {
    this.tone(660, 0.07, 'sine', 0.08, 0, 920);
    this.tone(990, 0.06, 'triangle', 0.04, 0.035, 1240);
  }

  public playConfirm(): void {
    this.tone(587.33, 0.07, 'triangle', 0.11, 0);
    this.tone(880, 0.11, 'triangle', 0.12, 0.055);
  }

  public playBack(): void {
    this.tone(420, 0.055, 'triangle', 0.09, 0, 300);
  }

  public playCopy(): void {
    this.tone(783.99, 0.06, 'sine', 0.09, 0);
    this.tone(1046.5, 0.09, 'sine', 0.1, 0.05);
  }

  public playToggle(on: boolean): void {
    if (on) {
      this.tone(440, 0.06, 'triangle', 0.09, 0, 660);
    } else {
      this.tone(560, 0.06, 'triangle', 0.08, 0, 340);
    }
  }

  public playUndo(): void {
    this.tone(520, 0.065, 'triangle', 0.09, 0, 340);
  }

  public playRedo(): void {
    this.tone(360, 0.065, 'triangle', 0.09, 0, 560);
  }

  public playClear(): void {
    this.tone(620, 0.05, 'triangle', 0.09, 0, 460);
    this.tone(460, 0.05, 'triangle', 0.09, 0.04, 320);
    this.tone(320, 0.08, 'triangle', 0.08, 0.08, 190);
  }

  public playReroll(): void {
    this.tone(440, 0.06, 'triangle', 0.1, 0);
    this.tone(554.37, 0.06, 'triangle', 0.1, 0.05);
    this.tone(659.25, 0.09, 'triangle', 0.11, 0.1);
  }

  public playGiveUp(): void {
    this.tone(340, 0.12, 'triangle', 0.1, 0, 260);
    this.tone(240, 0.18, 'triangle', 0.1, 0.1, 165);
  }

  public playError(): void {
    this.tone(220, 0.09, 'triangle', 0.1, 0, 165);
  }

  public playTileClick(): void {
    this.tone(560, 0.06, 'triangle', 0.12, 0, 740);
  }

  public playTileRemove(): void {
    this.tone(420, 0.06, 'triangle', 0.1, 0, 290);
  }

  public playShuffle(): void {
    // Crisp cascade of wooden tile clacks like shaking Scrabble letters
    const freqs = [390, 520, 440, 610, 490, 680];
    freqs.forEach((f, i) => {
      this.tone(f, 0.038, 'triangle', 0.085, i * 0.028, f * 1.18);
    });
  }

  public playWrongGuess(): void {
    this.tone(210, 0.14, 'sawtooth', 0.1, 0, 145);
    this.tone(160, 0.18, 'sawtooth', 0.1, 0.11, 110);
  }

  public playCorrectGuess(): void {
    this.tone(523.25, 0.11, 'triangle', 0.16, 0);
    this.tone(659.25, 0.11, 'triangle', 0.16, 0.08);
    this.tone(783.99, 0.13, 'triangle', 0.16, 0.16);
    this.tone(1046.5, 0.28, 'triangle', 0.18, 0.25);
  }

  public playBomb(): void {
    this.tone(240, 0.28, 'sawtooth', 0.18, 0, 52);
    this.tone(120, 0.34, 'square', 0.11, 0.04, 38);
  }

  public playTick(): void {
    this.tone(880, 0.04, 'sine', 0.06);
  }

  public playTurnStart(): void {
    this.tone(440, 0.09, 'sine', 0.12, 0);
    this.tone(587.33, 0.14, 'sine', 0.14, 0.09);
  }

  public playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    notes.forEach((n, i) => {
      this.tone(
        n,
        i === notes.length - 1 ? 0.36 : 0.12,
        'triangle',
        0.16,
        i * 0.1
      );
    });
  }
}

export const soundFX = new SoundEffects();
