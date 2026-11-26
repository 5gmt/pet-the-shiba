/**
 * Procedural Web Audio tactile Shiba Inu soundscape.
 *
 * Synthesizes 100% original, organic cozy audio without external media dependencies:
 *  1. Plush double-coat fur stroking whisper synced to hand velocity & contact pressure
 *  2. Soft peaceful sleeping Shiba breath (inhale/exhale synced to ribcage animation)
 *  3. Contented Shiba sigh ("ふぅ…") triggered after continuous gentle petting
 *  4. Muffled linen cushion thump when the curled tail wags happily
 */

export class ShibaAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.masterGain = null;
    this.furGain = null;
    this.furLowFilter = null;
    this.furHighFilter = null;
    this.breathGain = null;
    this.breathFilter = null;
    this.noiseBuffer = null;
    this.lastWagSign = 0;
    this.lastThumpTime = 0;
    this.lastSighTime = 0;
    this.lastEarSquishTime = 0;
    this.lastEarBounceTime = 0;
    this.lastEarFoldTime = 0;
  }

  _initContext() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master output bus with gentle warmth
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Create 4-second seamless pink-tinted noise buffer for organic fur & breath textures
    const length = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      ch[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.065;
      b6 = white * 0.115926;
    }
    this.noiseBuffer = buf;

    // 1. Fur-stroking continuous source (dual-band: plush undercoat + silky guard hair)
    const furSrc = ctx.createBufferSource();
    furSrc.buffer = buf;
    furSrc.loop = true;

    const furLow = ctx.createBiquadFilter();
    furLow.type = "bandpass";
    furLow.frequency.value = 380;
    furLow.Q.value = 0.9;

    const furHigh = ctx.createBiquadFilter();
    furHigh.type = "bandpass";
    furHigh.frequency.value = 1480;
    furHigh.Q.value = 1.25;

    const furHighMix = ctx.createGain();
    furHighMix.gain.value = 0.42;

    const furGain = ctx.createGain();
    furGain.gain.value = 0;

    furSrc.connect(furLow);
    furSrc.connect(furHigh);
    furLow.connect(furGain);
    furHigh.connect(furHighMix);
    furHighMix.connect(furGain);
    furGain.connect(master);
    furSrc.start();

    this.furGain = furGain;
    this.furLowFilter = furLow;
    this.furHighFilter = furHigh;

    // 2. Gentle sleeping breath source
    const breathSrc = ctx.createBufferSource();
    breathSrc.buffer = buf;
    breathSrc.loop = true;

    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = "bandpass";
    breathFilter.frequency.value = 320;
    breathFilter.Q.value = 2.4;

    const breathGain = ctx.createGain();
    breathGain.gain.value = 0;

    breathSrc.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(master);
    breathSrc.start();

    this.breathGain = breathGain;
    this.breathFilter = breathFilter;
  }

  async setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.enabled) {
      this._initContext();
      if (this.ctx && this.ctx.state === "suspended") {
        await this.ctx.resume().catch(() => {});
      }
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.85 : 0.0, now, 0.08);
    }
  }

  /**
   * Called each animation frame with live petting physics state.
   */
  update({
    strokeSpeed,     // normalized px/sec across Shiba fur (0..1+)
    contactPressure, // 0..1 palm contact on Shiba fur
    breathPhase,     // 0..2*PI
    comfort,         // 0..1 relaxed happiness level
    tailWagPos,      // oscillating -1..1
    tailWagAmp,      // 0..1 wag intensity
    softness = 1.0,  // coat fluffiness (long coat is slightly softer/hushed)
  }) {
    if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;

    // 1. Fur-brushing texture responsive to hand speed & fur contact
    const clampedSpeed = Math.min(1.3, strokeSpeed);
    const furLevel = Math.min(0.42, contactPressure * Math.pow(clampedSpeed, 0.72) * 0.34);
    const lowFreq = (300 + clampedSpeed * 280) / Math.sqrt(softness);
    const highFreq = (1150 + clampedSpeed * 1100) / Math.sqrt(softness);

    this.furGain.gain.setTargetAtTime(furLevel, now, 0.035);
    this.furLowFilter.frequency.setTargetAtTime(lowFreq, now, 0.05);
    this.furHighFilter.frequency.setTargetAtTime(highFreq, now, 0.05);

    // 2. Soft peaceful sleeping breath (gentle rise on inhale, warmer softer hush on exhale)
    const inhale = Math.max(0, Math.sin(breathPhase));
    const exhale = Math.max(0, -Math.sin(breathPhase));
    const breathAmp = (inhale * 0.018 + Math.pow(exhale, 1.35) * 0.034) * (0.75 + comfort * 0.55);
    const breathFreq = 260 + inhale * 140 + exhale * 70;
    this.breathGain.gain.setTargetAtTime(breathAmp, now, 0.09);
    this.breathFilter.frequency.setTargetAtTime(breathFreq, now, 0.12);

    // 3. Soft muffled cushion thump when tail crosses peak swing with strong wag amplitude
    const sign = tailWagPos >= 0 ? 1 : -1;
    if (
      this.lastWagSign !== 0 &&
      sign !== this.lastWagSign &&
      tailWagAmp > 0.32 &&
      now - this.lastThumpTime > 0.16
    ) {
      this._triggerTailThump(Math.min(1, tailWagAmp));
      this.lastThumpTime = now;
    }
    this.lastWagSign = sign;
  }

  /**
   * Contented warm Shiba sigh ("ふぅ…") after relaxing petting.
   */
  triggerSigh() {
    if (!this.enabled || !this.ctx || !this.noiseBuffer || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (now - this.lastSighTime < 8) return;
    this.lastSighTime = now;

    // Gentle airy nasal exhale
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(235, now + 1.15);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.11, now + 0.18);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 1.25);

    // Subtle warm vocalized contentment hum underneath
    const hum = this.ctx.createOscillator();
    hum.type = "sine";
    hum.frequency.setValueAtTime(168, now);
    hum.frequency.exponentialRampToValueAtTime(118, now + 0.95);

    const humGain = this.ctx.createGain();
    humGain.gain.setValueAtTime(0.0001, now);
    humGain.gain.linearRampToValueAtTime(0.018, now + 0.14);
    humGain.gain.exponentialRampToValueAtTime(0.0004, now + 0.95);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    hum.connect(humGain);
    humGain.connect(this.masterGain);

    src.start(now);
    src.stop(now + 1.32);
    hum.start(now);
    hum.stop(now + 1.02);
  }

  _triggerTailThump(strength) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(86 + strength * 14, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.085);

    const gain = ctx.createGain();
    const peak = 0.032 * strength;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.095);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /**
   * Plush, cushioned velvety squish rustle when pressing down an upright Shiba ear.
   */
  triggerEarSquish(strength = 0.7) {
    if (!this.enabled || !this.ctx || !this.noiseBuffer || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (now - this.lastEarSquishTime < 0.22) return;
    this.lastEarSquishTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(560, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + 0.16);

    const env = this.ctx.createGain();
    const peak = 0.11 * Math.min(1, Math.max(0.25, strength));
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.035);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.19);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now, Math.random() * 2.5);
    src.stop(now + 0.21);
  }

  /**
   * Subtle silky elastic "pop/flick" brush sound as a squished Shiba ear springs back upright.
   */
  triggerEarBounce(strength = 0.7) {
    if (!this.enabled || !this.ctx || !this.noiseBuffer || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (now - this.lastEarBounceTime < 0.18) return;
    this.lastEarBounceTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 2.1;
    filter.frequency.setValueAtTime(360, now);
    filter.frequency.exponentialRampToValueAtTime(1180, now + 0.085);

    const env = this.ctx.createGain();
    const peak = 0.085 * Math.min(1, Math.max(0.25, strength));
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);

    // Tiny soft cartilage thump harmonic
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(195, now + 0.07);
    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(0.018 * strength, now + 0.012);
    oscGain.gain.exponentialRampToValueAtTime(0.0004, now + 0.085);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);

    src.start(now, Math.random() * 2.5);
    src.stop(now + 0.13);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /**
   * Soft anticipatory fur brush when the Shiba drops its ears back into airplane ears.
   */
  triggerEarFold() {
    if (!this.enabled || !this.ctx || !this.noiseBuffer || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (now - this.lastEarFoldTime < 1.2) return;
    this.lastEarFoldTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.24);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.045, now + 0.06);
    env.gain.exponentialRampToValueAtTime(0.0004, now + 0.26);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(now, Math.random() * 2.5);
    src.stop(now + 0.28);
  }
}
