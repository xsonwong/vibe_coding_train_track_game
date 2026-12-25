import { CLASSICAL_SCORES, noteToFreq } from './classicalScores.js';

/**
 * Self-contained Web Audio API classical music box / warm piano synthesizer
 * plus tactile wooden track clicks and country-specific train whistles.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.delayNode = null;

    this.muted = false;
    this.musicEnabled = true;
    this.autoShuffle = true;
    this.trackIndex = 0;
    this.isPlayingMusic = false;
    this.onTrackChange = null;
    this.shuffleBag = [];

    this.schedulerTimer = null;
    this.nextCycleStart = 0;
    this.scheduledUpToBeat = -0.001;
    this.lastChugTime = 0;
  }

  setOnTrackChange(cb) {
    this.onTrackChange = typeof cb === 'function' ? cb : null;
  }

  setAutoShuffle(enabled) {
    this.autoShuffle = Boolean(enabled);
  }

  _refillShuffleBag(excludeIdx) {
    const bag = [];
    for (let i = 0; i < CLASSICAL_SCORES.length; i += 1) {
      if (i !== excludeIdx) bag.push(i);
    }
    for (let i = bag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    this.shuffleBag = bag;
  }

  _pickNextRandomTrackIndex() {
    if (CLASSICAL_SCORES.length <= 1) return 0;
    if (this.shuffleBag.length === 0) {
      this._refillShuffleBag(this.trackIndex);
    }
    let next = this.shuffleBag.pop();
    if (next === this.trackIndex) {
      this._refillShuffleBag(this.trackIndex);
      next = this.shuffleBag.pop();
    }
    return next ?? ((this.trackIndex + 1) % CLASSICAL_SCORES.length);
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return true;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.85;

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicEnabled ? 0.58 : 0;

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.72;

    // Warm room echo for music
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2600;

    this.delayNode = this.ctx.createDelay(0.5);
    this.delayNode.delayTime.value = 0.19;
    const delayFeedback = this.ctx.createGain();
    delayFeedback.gain.value = 0.22;
    const delayWet = this.ctx.createGain();
    delayWet.gain.value = 0.22;

    this.musicGain.connect(filter);
    filter.connect(compressor);

    filter.connect(this.delayNode);
    this.delayNode.connect(delayFeedback);
    delayFeedback.connect(this.delayNode);
    this.delayNode.connect(delayWet);
    delayWet.connect(compressor);

    this.sfxGain.connect(compressor);
    compressor.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  unlockAndStartMusic() {
    const ok = this.init();
    if (!ok) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.isPlayingMusic && this.musicEnabled) {
      this.startMusic();
    }
  }

  getCurrentScore() {
    return CLASSICAL_SCORES[this.trackIndex % CLASSICAL_SCORES.length];
  }

  startMusic() {
    if (!this.init()) return;
    this.stopMusic();
    this.isPlayingMusic = true;
    this.nextCycleStart = this.ctx.currentTime + 0.08;
    this.scheduledUpToBeat = -0.001;

    this.schedulerTimer = window.setInterval(() => {
      this._scheduleMusicLookahead();
    }, 55);
    this._scheduleMusicLookahead();
  }

  stopMusic() {
    this.isPlayingMusic = false;
    if (this.schedulerTimer) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  setTrack(index) {
    this.trackIndex = ((index % CLASSICAL_SCORES.length) + CLASSICAL_SCORES.length) % CLASSICAL_SCORES.length;
    this.shuffleBag = this.shuffleBag.filter((idx) => idx !== this.trackIndex);
    if (this.isPlayingMusic) {
      this.startMusic();
    }
    return this.getCurrentScore();
  }

  nextTrack() {
    return this.setTrack(this.trackIndex + 1);
  }

  nextRandomTrack() {
    return this.setTrack(this._pickNextRandomTrackIndex());
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  _scheduleMusicLookahead() {
    if (!this.isPlayingMusic || !this.ctx || this.ctx.state !== 'running') return;
    const lookaheadTime = this.ctx.currentTime + 0.24;

    while (this.nextCycleStart < lookaheadTime) {
      const score = this.getCurrentScore();
      const secPerBeat = 60 / score.bpm;
      const cycleSec = score.totalBeats * secPerBeat;
      const cycleBeatsWindowEnd = Math.min(
        score.totalBeats,
        (lookaheadTime - this.nextCycleStart) / secPerBeat
      );

      this._scheduleEvents(score.melody, this.scheduledUpToBeat, cycleBeatsWindowEnd, secPerBeat, false);
      this._scheduleEvents(score.bass, this.scheduledUpToBeat, cycleBeatsWindowEnd, secPerBeat, true);

      this.scheduledUpToBeat = cycleBeatsWindowEnd;

      if (cycleBeatsWindowEnd >= score.totalBeats - 0.0001) {
        if (this.autoShuffle && CLASSICAL_SCORES.length > 1) {
          this.nextCycleStart += cycleSec + 1.0;
          this.scheduledUpToBeat = -0.001;
          this.trackIndex = this._pickNextRandomTrackIndex();
          this.onTrackChange?.(this.getCurrentScore(), this.trackIndex);
        } else {
          this.nextCycleStart += cycleSec;
          this.scheduledUpToBeat = -0.001;
        }
      } else {
        break;
      }
    }
  }

  _scheduleEvents(events, afterBeat, upToBeat, secPerBeat, isBass) {
    for (const [note, beat, durBeats, vel] of events) {
      if (beat > afterBeat && beat <= upToBeat) {
        const freq = noteToFreq(note);
        if (!freq) continue;
        const startTime = this.nextCycleStart + beat * secPerBeat;
        const duration = Math.max(0.08, durBeats * secPerBeat);
        this._playPianoNote(freq, startTime, duration, vel, isBass);
      }
    }
  }

  _playPianoNote(freq, startTime, duration, velocity, isBass) {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;

    const oscMain = ctx.createOscillator();
    const oscWarm = ctx.createOscillator();
    const gain = ctx.createGain();

    // Soft felt piano / celesta blend
    oscMain.type = isBass ? 'sine' : 'triangle';
    oscMain.frequency.setValueAtTime(freq, startTime);

    oscWarm.type = 'sine';
    oscWarm.frequency.setValueAtTime(isBass ? freq * 2 : freq, startTime);

    const warmGain = ctx.createGain();
    warmGain.gain.value = isBass ? 0.22 : 0.45;

    const peak = (isBass ? 0.22 : 0.26) * velocity;
    const attack = 0.015;
    const decayTime = Math.min(duration * 0.9, 1.35);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0008, peak * 0.22), startTime + decayTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + 0.08);

    oscMain.connect(gain);
    oscWarm.connect(warmGain);
    warmGain.connect(gain);
    gain.connect(this.musicGain);

    oscMain.start(startTime);
    oscWarm.start(startTime);
    oscMain.stop(startTime + duration + 0.12);
    oscWarm.stop(startTime + duration + 0.12);
  }

  playRotateClick(connectedCount = 1) {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Gentle wooden toy click + ascending pitch with track connection length
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
    const baseFreq = scale[Math.min(scale.length - 1, Math.max(0, connectedCount - 1))];

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq * 1.4, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq, now + 0.055);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playHintChime() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  playRouteConnected() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const arp = [523.25, 659.25, 783.99, 1046.5];
    arp.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.15, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  playTrainWhistle(trainType = 'steam') {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (trainType === 'shinkansen' || trainType === 'harbour') {
      // Modern melodic chime horn
      const tones = trainType === 'shinkansen' ? [659.25, 830.61, 987.77] : [523.25, 659.25, 783.99];
      tones.forEach((freq, i) => {
        const t = now + i * 0.09;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.45);
      });
      return;
    }

    if (trainType === 'glacier' || trainType === 'tgv') {
      // European two-tone post-horn
      const pair = trainType === 'glacier' ? [659.25, 830.61] : [587.33, 739.99];
      pair.forEach((freq, i) => {
        const t = now + i * 0.16;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.17, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.4);
      });
      return;
    }

    // Classic steam or diesel warm chord whistle ("Woo-woooo!")
    const freqs = trainType === 'diesel' ? [261.63, 311.13, 392.0] : [440.0, 554.37, 659.25];
    const bursts = [
      { offset: 0, dur: 0.18 },
      { offset: 0.24, dur: 0.48 },
    ];
    for (const burst of bursts) {
      const t = now + burst.offset;
      for (const freq of freqs) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq * 0.96, t);
        osc.frequency.linearRampToValueAtTime(freq, t + 0.05);

        filter.type = 'lowpass';
        filter.frequency.value = trainType === 'diesel' ? 900 : 1400;

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.065, t + 0.03);
        gain.gain.setValueAtTime(0.06, t + burst.dur * 0.72);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + burst.dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + burst.dur + 0.04);
      }
    }
  }

  playChugTick(trainType = 'steam') {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - this.lastChugTime < 0.22) return;
    this.lastChugTime = now;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const f = trainType === 'steam' ? 110 : 165;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.6, now + 0.06);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playArrivalCelebration() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.78);
    });
  }

  playGiftPickup() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [783.99, 987.77, 1174.66, 1567.98]; // G5 -> B5 -> D6 -> G6
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.19, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  playTunnelWhoosh() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.24);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.42);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.38);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  playSheepBaa() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.linearRampToValueAtTime(395, now + 0.08);
    osc.frequency.linearRampToValueAtTime(355, now + 0.16);
    osc.frequency.linearRampToValueAtTime(385, now + 0.24);
    osc.frequency.linearRampToValueAtTime(325, now + 0.36);

    filter.type = 'lowpass';
    filter.frequency.value = 1150;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.03);
    gain.gain.setValueAtTime(0.11, now + 0.28);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.43);
  }

  playBellChime() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const tones = [659.25, 987.77, 1318.51];
    tones.forEach((freq, idx) => {
      const t = now + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.09, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.78);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.82);
    });
  }

  playBoatHorn() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    for (const freq of [146.83, 185.0]) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 0.96, now);
      osc.frequency.linearRampToValueAtTime(freq, now + 0.08);
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.06);
      gain.gain.setValueAtTime(0.09, now + 0.36);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.6);
    }
  }

  playWindmillWhoosh() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(460, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.36);
    filter.type = 'lowpass';
    filter.frequency.value = 950;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  playLeafRustle() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const sparkles = [1046.5, 1318.51, 1567.98];
    sparkles.forEach((freq, idx) => {
      const t = now + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  playToyPop() {
    if (!this.init() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(330, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }
}
