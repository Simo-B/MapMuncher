export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private chompToggle = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.08,
    delay = 0,
  ): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public chomp(): void {
    this.chompToggle = !this.chompToggle;
    if (this.chompToggle) {
      this.playTone(430, 620, 0.065, 'triangle', 0.06);
    } else {
      this.playTone(360, 520, 0.065, 'triangle', 0.06);
    }
  }

  public megaPellet(): void {
    this.playTone(320, 740, 0.14, 'sine', 0.09);
    this.playTone(540, 1080, 0.16, 'triangle', 0.07, 0.06);
  }

  public poiPowerUp(): void {
    this.playTone(392, 523, 0.11, 'triangle', 0.09, 0);
    this.playTone(523, 659, 0.11, 'triangle', 0.09, 0.08);
    this.playTone(659, 987, 0.22, 'sine', 0.09, 0.16);
  }

  public sponsoredBoost(): void {
    this.playTone(523, 784, 0.12, 'sawtooth', 0.05, 0);
    this.playTone(659, 1046, 0.14, 'triangle', 0.09, 0.07);
    this.playTone(784, 1318, 0.24, 'sine', 0.1, 0.14);
  }

  public eatGhost(): void {
    this.playTone(220, 880, 0.14, 'square', 0.05, 0);
    this.playTone(440, 1200, 0.18, 'triangle', 0.07, 0.06);
  }

  public portalWarp(): void {
    this.playTone(260, 1180, 0.15, 'sine', 0.08, 0);
    this.playTone(1080, 320, 0.18, 'triangle', 0.06, 0.09);
  }

  public hit(): void {
    this.playTone(360, 110, 0.28, 'sawtooth', 0.08, 0);
    this.playTone(220, 65, 0.35, 'square', 0.05, 0.14);
  }

  public revive(): void {
    this.playTone(330, 440, 0.12, 'triangle', 0.08, 0);
    this.playTone(440, 660, 0.14, 'triangle', 0.09, 0.1);
    this.playTone(660, 990, 0.22, 'sine', 0.1, 0.2);
  }

  public victory(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, idx) => {
      this.playTone(n, n * 1.03, 0.2, 'triangle', 0.09, idx * 0.11);
    });
  }
}
