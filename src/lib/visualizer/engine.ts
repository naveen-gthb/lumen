import { themeById, type ModeId, type Theme, type ThemeId } from "@/lib/visualizer/catalog";

const BINS = 96;
const WAVE_POINTS = 180;
const BG = "#09090b";
const SCALE = [220, 246.94, 261.63, 293.66, 329.63, 392];
const MELODY = [0, 2, 4, -1, 3, 2, 4, -1, 5, 4, 2, -1, 3, 4, 0, -1];

export type SourceId = "idle" | "mic" | "track" | "demo";

export type EngineStatus = {
  source: SourceId;
  playing: boolean;
  activated: boolean;
  fileName: string | null;
  current: number;
  duration: number;
  error: string | null;
};

export const IDLE_STATUS: EngineStatus = {
  source: "idle",
  playing: false,
  activated: false,
  fileName: null,
  current: 0,
  duration: 0,
  error: null,
};

function micMessage(err: unknown) {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "SecurityError") {
      return "Microphone blocked. Allow access, then try again.";
    }
    if (err.name === "NotFoundError") return "No microphone was found.";
    if (err.name === "NotReadableError") return "That microphone is busy in another app.";
  }
  if (err instanceof Error && err.message) return err.message;
  return "Could not open the microphone.";
}

export class VisualizerEngine {
  private readonly ctx2d: CanvasRenderingContext2D;
  private readonly levels = new Float32Array(BINS);
  private readonly peaks = new Float32Array(BINS);
  private readonly wave = new Float32Array(WAVE_POINTS);
  private readonly onStatus: (status: EngineStatus) => void;
  private readonly removeReduced: () => void;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freq: Uint8Array<ArrayBuffer> | null = null;
  private timeDomain: Uint8Array<ArrayBuffer> | null = null;
  private outputConnected = false;

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micOn = false;

  private audio: HTMLAudioElement | null = null;
  private fileGain: GainNode | null = null;
  private fileUrl: string | null = null;
  private fileName: string | null = null;

  private demoBus: GainNode | null = null;
  private demoOn = false;
  private demoTimer = 0;
  private pads: OscillatorNode[] = [];
  private padReady = false;
  private noiseBuf: AudioBuffer | null = null;
  private step = 0;
  private nextNoteTime = 0;

  private mode: ModeId = "bars";
  private theme: Theme = themeById("glacier");
  private sensitivity = 1.45;
  private volume = 0.8;
  private source: SourceId = "idle";
  private activated = false;
  private error: string | null = null;
  private bass = 0;
  private reduced = false;
  private primed = false;
  private dead = false;
  private op = 0;
  private raf = 0;
  private lastEmit = 0;
  private w = 0;
  private h = 0;

  constructor(private readonly canvas: HTMLCanvasElement, onStatus: (status: EngineStatus) => void) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas unavailable");
    this.ctx2d = ctx;
    this.onStatus = onStatus;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => {
      this.reduced = media.matches;
    };
    media.addEventListener("change", onChange);
    this.removeReduced = () => media.removeEventListener("change", onChange);
  }

  start() {
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.removeReduced();
    this.stopDemo();
    this.stopMic();
    this.pads.forEach((osc) => {
      try {
        osc.stop();
      } catch {
        /* already stopped */
      }
    });
    if (this.audio) {
      this.audio.pause();
      this.audio.src = "";
      this.audio.remove();
    }
    if (this.fileUrl) URL.revokeObjectURL(this.fileUrl);
    void this.audioCtx?.close();
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w < 2 || h < 2) return;
    const bw = Math.floor(w * dpr);
    const bh = Math.floor(h * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
      this.primed = false;
    }
    this.ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
  }

  setMode(mode: ModeId) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.primed = false;
  }

  setTheme(id: ThemeId) {
    this.theme = themeById(id);
  }

  setSensitivity(value: number) {
    this.sensitivity = value;
  }

  setVolume(value: number) {
    this.volume = value;
    const now = this.audioCtx?.currentTime ?? 0;
    if (this.fileGain) this.fileGain.gain.setTargetAtTime(Math.max(0.0001, value), now, 0.03);
    if (this.demoBus && this.demoOn) {
      this.demoBus.gain.setTargetAtTime(Math.max(0.0001, value * 0.85), now, 0.03);
    }
  }

  async startDemo() {
    this.error = null;
    this.stopMic();
    this.pauseFile(false);
    const ctx = this.ensure();
    await ctx.resume();
    if (!this.demoBus || !this.analyser) return;
    this.ensurePad();
    const now = ctx.currentTime;
    this.demoBus.gain.cancelScheduledValues(now);
    this.demoBus.gain.setValueAtTime(Math.max(0.0001, this.volume * 0.85), now);
    this.routeOutput(true);
    this.demoOn = true;
    this.source = "demo";
    this.activated = true;
    this.step = 0;
    this.nextNoteTime = now + 0.06;
    this.pump();
    this.emit();
  }

  async startMic() {
    this.error = null;
    this.stopDemo();
    this.pauseFile(false);
    const ctx = this.ensure();
    try {
      await ctx.resume();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("This browser has no microphone access.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      });
      this.stopMic();
      this.micStream = stream;
      this.micSource = ctx.createMediaStreamSource(stream);
      this.micSource.connect(this.analyser!);
      this.routeOutput(false);
      this.micOn = true;
      this.source = "mic";
      this.activated = true;
      this.emit();
    } catch (err) {
      this.micOn = false;
      this.error = micMessage(err);
      this.emit();
    }
  }

  armTrack() {
    if (!this.audio) return false;
    this.stopDemo();
    this.stopMic();
    this.routeOutput(true);
    this.source = "track";
    this.activated = true;
    this.error = null;
    this.emit();
    return true;
  }

  async loadFile(file: File) {
    const op = ++this.op;
    this.error = null;
    this.stopDemo();
    this.stopMic();
    const ctx = this.ensure();
    try {
      await ctx.resume();
      if (op !== this.op) return;
      this.ensureFileGraph(ctx);
      if (this.fileUrl) URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = URL.createObjectURL(file);
      this.fileName = file.name.replace(/\.[^./\\]+$/, "");
      const audio = this.audio!;
      audio.src = this.fileUrl;
      this.fileGain?.gain.setValueAtTime(Math.max(0.0001, this.volume), ctx.currentTime);
      this.routeOutput(true);
      this.source = "track";
      this.activated = true;
      this.emit();
      await audio.play();
      if (op !== this.op) return;
      this.emit();
    } catch {
      if (op !== this.op) return;
      this.error = "That file could not be played. Try MP3, WAV, or OGG.";
      this.emit();
    }
  }

  toggle() {
    if (this.source === "mic") {
      if (this.micOn) {
        this.stopMic();
        this.emit();
      } else {
        void this.startMic();
      }
      return;
    }
    if (this.source === "demo" || this.source === "idle") {
      if (this.demoOn) {
        this.stopDemo();
        this.routeOutput(false);
        this.emit();
      } else {
        void this.startDemo();
      }
      return;
    }
    if (!this.audio) return;
    if (this.audio.paused) {
      this.stopDemo();
      this.stopMic();
      this.routeOutput(true);
      void this.audio.play().catch(() => {
        this.error = "Playback was blocked. Press play again.";
        this.emit();
      });
    } else {
      this.audio.pause();
    }
  }

  seek(seconds: number) {
    if (!this.audio || !Number.isFinite(this.audio.duration)) return;
    this.audio.currentTime = Math.min(this.audio.duration, Math.max(0, seconds));
    this.emit();
  }

  private frame = (t: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    if (this.w < 2 || this.h < 2) return;
    const time = t / 1000;
    this.updateLevels(time);
    this.backdrop();
    if (this.mode === "bars") this.drawBars();
    else if (this.mode === "halo") this.drawHalo(time);
    else if (this.mode === "orbit") this.drawOrbit(time);
    else this.drawWave(time);
    this.ctx2d.globalCompositeOperation = "source-over";
    this.ctx2d.globalAlpha = 1;
    this.maybeEmitTime(t);
  };

  private updateLevels(time: number) {
    if (this.isLive()) this.sample();
    else if (!this.activated) this.ambient(time);
    else this.decay();

    let low = 0;
    for (let i = 0; i < 6; i++) low += this.levels[i] ?? 0;
    this.bass += (low / 6 - this.bass) * 0.28;
    for (let i = 0; i < BINS; i++) {
      const value = this.levels[i] ?? 0;
      const peak = this.peaks[i] ?? 0;
      this.peaks[i] = Math.max(value, peak * 0.965);
    }
  }

  private sample() {
    const analyser = this.analyser;
    const freq = this.freq;
    if (!analyser || !freq) return;
    analyser.getByteFrequencyData(freq);
    const usable = Math.floor(freq.length * 0.9);
    const gate = this.source === "mic" ? 0.012 : 0.028;
    for (let i = 0; i < BINS; i++) {
      const startRatio = (i / BINS) ** 1.85;
      const endRatio = ((i + 1) / BINS) ** 1.85;
      let start = Math.floor(startRatio * usable);
      let end = Math.floor(endRatio * usable);
      if (start < 1) start = 1;
      if (end <= start) end = start + 1;
      let sum = 0;
      for (let j = start; j < end && j < freq.length; j++) sum += freq[j] ?? 0;
      const avg = sum / (end - start) / 255;
      const tilted = avg * (1.25 - (i / BINS) * 0.5);
      const gated = Math.max(0, (tilted - gate) / (1 - gate));
      const target = Math.min(1, gated ** 0.78 * this.sensitivity);
      const prev = this.levels[i] ?? 0;
      const k = target > prev ? 0.68 : 0.12;
      this.levels[i] = prev + (target - prev) * k;
    }
  }

  private ambient(time: number) {
    for (let i = 0; i < BINS; i++) {
      const t = i / (BINS - 1);
      const envelope = Math.sin(Math.PI * t);
      const a = 0.5 + 0.5 * Math.sin(time * 1.15 - t * 7.2);
      const b = 0.5 + 0.5 * Math.sin(time * 0.42 + t * 3.1);
      const target = envelope * (0.08 + 0.26 * a * b);
      const prev = this.levels[i] ?? 0;
      this.levels[i] = prev + (target - prev) * 0.055;
    }
  }

  private decay() {
    for (let i = 0; i < BINS; i++) {
      const prev = this.levels[i] ?? 0;
      this.levels[i] = prev + (0.012 - prev) * 0.08;
    }
  }

  private backdrop() {
    const ctx = this.ctx2d;
    const { w, h } = this;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    if (!this.primed) {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, w, h);
      this.primed = true;
    }
    const fade = this.reduced ? 0.78 : this.mode === "bars" ? 0.48 : this.mode === "wave" ? 0.4 : 0.26;
    ctx.fillStyle = `rgba(9,9,11,${fade})`;
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h * (this.mode === "bars" ? 0.58 : 0.48);
    const radius = Math.max(w, h) * 0.55;
    const glow = ctx.createRadialGradient(cx, cy, radius * 0.02, cx, cy, radius);
    const [r, g, b] = this.theme.mid;
    glow.addColorStop(0, `rgba(${r},${g},${b},${0.045 + this.bass * 0.2})`);
    glow.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const vignette = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.28,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72,
    );
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,0.42)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  private drawBars() {
    const ctx = this.ctx2d;
    const { w, h } = this;
    const count = Math.max(28, Math.min(84, Math.floor(w / 14)));
    const slot = w / count;
    const barW = Math.max(2, slot * 0.58);
    const floor = h * 0.72;
    const maxH = h * 0.46;
    ctx.globalCompositeOperation = "source-over";
    for (let i = 0; i < count; i++) {
      const idx = Math.min(BINS - 1, Math.floor((i / count) * BINS));
      const value = this.levels[idx] ?? 0;
      const peak = this.peaks[idx] ?? 0;
      const bh = Math.max(2, value * maxH);
      const x = i * slot + (slot - barW) / 2;
      const radius = Math.min(barW / 2, bh / 2);
      const t = count === 1 ? 0 : i / (count - 1);
      ctx.fillStyle = this.colorAt(t, 0.4 + value * 0.6);
      ctx.beginPath();
      ctx.roundRect(x, floor - bh, barW, bh, radius);
      ctx.fill();
      const refH = Math.max(1, bh * 0.36);
      ctx.fillStyle = this.colorAt(t, 0.08 + value * 0.16);
      ctx.beginPath();
      ctx.roundRect(x, floor + 3, barW, refH, Math.min(radius, refH / 2));
      ctx.fill();
      ctx.fillStyle = this.colorAt(Math.min(1, t + 0.12), 0.9);
      ctx.fillRect(x, floor - Math.max(bh, peak * maxH) - 3, barW, 2);
    }
    ctx.fillStyle = this.colorAt(0.5, 0.28);
    ctx.fillRect(0, floor, w, 1);
  }

  private drawHalo(time: number) {
    const ctx = this.ctx2d;
    const { w, h } = this;
    const cx = w / 2;
    const cy = h / 2;
    const min = Math.min(w, h);
    const radius = min * 0.2;
    const maxLen = min * 0.28;
    const count = Math.max(64, Math.min(128, Math.floor(min / 5.5)));
    const spin = this.reduced ? 0 : time * (0.07 + this.bass * 0.18);
    ctx.globalCompositeOperation = "lighter";
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spin);
    ctx.lineCap = "round";
    const width = Math.max(1.4, radius * 0.02);
    for (let i = 0; i < count; i++) {
      const idx = Math.min(BINS - 1, Math.floor((i / count) * BINS));
      const value = this.levels[idx] ?? 0;
      const angle = (i / count) * Math.PI * 2;
      const len = width + value * maxLen;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      ctx.strokeStyle = this.colorAt(i / count, 0.28 + value * 0.72);
      ctx.lineWidth = width + value * width * 1.6;
      ctx.beginPath();
      ctx.moveTo(c * radius, s * radius);
      ctx.lineTo(c * (radius + len), s * (radius + len));
      ctx.stroke();
    }
    ctx.rotate(-spin * 2.5);
    const inner = radius * 0.7;
    for (let i = 0; i < count; i++) {
      const idx = Math.min(BINS - 1, Math.floor(((count - i) / count) * (BINS - 1)));
      const value = this.levels[idx] ?? 0;
      const angle = (i / count) * Math.PI * 2;
      const len = 2 + value * inner * 0.55;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      ctx.strokeStyle = this.colorAt(1 - i / count, 0.18 + value * 0.5);
      ctx.lineWidth = Math.max(1, width * 0.65);
      ctx.beginPath();
      ctx.moveTo(c * inner, s * inner);
      ctx.lineTo(c * (inner - len), s * (inner - len));
      ctx.stroke();
    }
    ctx.restore();

    ctx.globalCompositeOperation = "source-over";
    const pulse = radius * (0.24 + this.bass * 0.32);
    const [r, g, b] = this.theme.hi;
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, pulse * 1.8);
    core.addColorStop(0, `rgba(${r},${g},${b},${0.28 + this.bass * 0.45})`);
    core.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(cx, cy, pulse * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawOrbit(time: number) {
    const ctx = this.ctx2d;
    const { w, h } = this;
    const cx = w / 2;
    const cy = h / 2;
    const min = Math.min(w, h);
    const bands = 7;
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    const motion = this.reduced ? 0 : 1;
    for (let b = 0; b < bands; b++) {
      const sliceStart = Math.floor((b / bands) * BINS);
      const sliceEnd = Math.max(sliceStart + 1, Math.floor(((b + 1) / bands) * BINS));
      let energy = 0;
      for (let i = sliceStart; i < sliceEnd; i++) energy += this.levels[i] ?? 0;
      energy /= sliceEnd - sliceStart;
      const rad = min * (0.1 + b * 0.05) + energy * min * 0.035;
      const dir = b % 2 === 0 ? 1 : -1;
      const start = motion * time * (0.16 + b * 0.045) * dir;
      const sweep = Math.PI * (0.9 + energy * 1.1);
      ctx.strokeStyle = this.colorAt(b / (bands - 1), 0.3 + energy * 0.7);
      ctx.lineWidth = 1.2 + energy * (3.2 + b * 0.35);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, start, start + sweep);
      ctx.stroke();
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, start + Math.PI, start + Math.PI + sweep * 0.62);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  private drawWave(time: number) {
    const ctx = this.ctx2d;
    const { w, h } = this;
    const live = this.isLive();
    if (live && this.analyser && this.timeDomain) {
      this.analyser.getByteTimeDomainData(this.timeDomain);
      for (let i = 0; i < WAVE_POINTS; i++) {
        const idx = Math.floor((i / (WAVE_POINTS - 1)) * (this.timeDomain.length - 1));
        const target = ((this.timeDomain[idx] ?? 128) - 128) / 128;
        this.wave[i] = (this.wave[i] ?? 0) + (target - (this.wave[i] ?? 0)) * 0.55;
      }
    } else if (!this.activated) {
      for (let i = 0; i < WAVE_POINTS; i++) {
        const target =
          Math.sin(i * 0.065 + time * 1.25) * 0.1 + Math.sin(i * 0.02 + time * 0.5) * 0.045;
        this.wave[i] = (this.wave[i] ?? 0) + (target - (this.wave[i] ?? 0)) * 0.08;
      }
    } else {
      for (let i = 0; i < WAVE_POINTS; i++) this.wave[i] = (this.wave[i] ?? 0) * 0.9;
    }

    const mid = h * 0.5;
    const amp = h * 0.3;
    const step = w / (WAVE_POINTS - 1);
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    let px = 0;
    let py = mid + (this.wave[0] ?? 0) * amp;
    ctx.moveTo(px, py);
    for (let i = 1; i < WAVE_POINTS; i++) {
      const x = i * step;
      const y = mid + (this.wave[i] ?? 0) * amp;
      ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
      px = x;
      py = y;
    }
    ctx.lineTo(w, py);
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.colorAt(0.78, 0.95);
    ctx.stroke();
    ctx.lineTo(w, mid);
    ctx.lineTo(0, mid);
    ctx.closePath();
    ctx.fillStyle = this.colorAt(0.45, 0.16);
    ctx.fill();
  }

  private colorAt(t: number, alpha: number) {
    const u = Math.min(1, Math.max(0, t));
    const from = u < 0.5 ? this.theme.low : this.theme.mid;
    const to = u < 0.5 ? this.theme.mid : this.theme.hi;
    const k = u < 0.5 ? u * 2 : (u - 0.5) * 2;
    const r = from[0] + (to[0] - from[0]) * k;
    const g = from[1] + (to[1] - from[1]) * k;
    const b = from[2] + (to[2] - from[2]) * k;
    return `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;
  }

  private isLive() {
    if (this.source === "mic") return this.micOn;
    if (this.source === "demo") return this.demoOn;
    if (this.source === "track") return !!this.audio && !this.audio.paused;
    return false;
  }

  private ensure() {
    if (this.audioCtx && this.analyser) return this.audioCtx;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.42;
    analyser.minDecibels = -88;
    analyser.maxDecibels = -18;
    this.audioCtx = ctx;
    this.analyser = analyser;
    this.freq = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.timeDomain = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    this.demoBus = ctx.createGain();
    this.demoBus.gain.value = 0.0001;
    this.demoBus.connect(analyser);
    return ctx;
  }

  private routeOutput(hear: boolean) {
    if (!this.audioCtx || !this.analyser) return;
    if (hear && !this.outputConnected) {
      this.analyser.connect(this.audioCtx.destination);
      this.outputConnected = true;
    } else if (!hear && this.outputConnected) {
      try {
        this.analyser.disconnect(this.audioCtx.destination);
      } catch {
        /* already disconnected */
      }
      this.outputConnected = false;
    }
  }

  private ensureFileGraph(ctx: AudioContext) {
    if (this.audio || !this.analyser) return;
    const audio = document.createElement("audio");
    audio.preload = "auto";
    audio.setAttribute("playsinline", "true");
    audio.crossOrigin = "anonymous";
    audio.className = "hidden";
    document.body.appendChild(audio);
    const emit = () => this.emit();
    audio.addEventListener("ended", emit);
    audio.addEventListener("pause", emit);
    audio.addEventListener("play", emit);
    audio.addEventListener("loadedmetadata", emit);
    audio.addEventListener("error", () => {
      this.error = "That file could not be played. Try MP3, WAV, or OGG.";
      this.emit();
    });
    const source = ctx.createMediaElementSource(audio);
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0.0001, this.volume);
    source.connect(gain);
    gain.connect(this.analyser);
    this.audio = audio;
    this.fileGain = gain;
  }

  private ensurePad() {
    if (this.padReady || !this.audioCtx || !this.demoBus) return;
    const ctx = this.audioCtx;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 720;
    const gain = ctx.createGain();
    gain.gain.value = 0.03;
    filter.connect(gain);
    gain.connect(this.demoBus);
    const add = (freq: number, detune: number) => {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start();
      this.pads.push(osc);
    };
    add(110, -7);
    add(110, 7);
    add(164.81, 0);
    this.padReady = true;
  }

  private noise() {
    if (this.noiseBuf || !this.audioCtx) return this.noiseBuf;
    const ctx = this.audioCtx;
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buffer;
    return buffer;
  }

  private pump = () => {
    if (!this.demoOn || !this.audioCtx) return;
    const horizon = this.audioCtx.currentTime + 0.22;
    const stepDur = 60 / 104 / 4;
    while (this.nextNoteTime < horizon) {
      this.trigger(this.step % 16, this.nextNoteTime);
      this.step += 1;
      this.nextNoteTime += stepDur;
    }
    this.demoTimer = window.setTimeout(this.pump, 25);
  };

  private trigger(step: number, time: number) {
    if (step === 0) this.tone(time, 55, 0.3, 0.24, 140, 520);
    if (step === 8) this.tone(time, 73.42, 0.24, 0.18, 140, 480);
    if (step === 4 || step === 12) this.tone(time, 82.41, 0.16, 0.1, 120, 360);
    const degree = MELODY[step] ?? -1;
    if (degree >= 0) this.tone(time, SCALE[degree] ?? 220, 0.2, 0.11, 480, 2600);
    if (step % 2 === 1) this.hat(time, step % 4 === 3 ? 0.07 : 0.034);
    if (step === 0) {
      this.tone(time, 220, 0.28, 0.045, 360, 1500);
      this.tone(time, 261.63, 0.28, 0.038, 360, 1500);
      this.tone(time, 329.63, 0.28, 0.034, 360, 1500);
    }
  }

  private tone(time: number, freq: number, dur: number, amp: number, fromHz: number, toHz: number) {
    const ctx = this.audioCtx;
    const bus = this.demoBus;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, time);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.setValueAtTime(0.7, time);
    filter.frequency.setValueAtTime(Math.max(40, fromHz), time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, toHz), time + 0.03);
    filter.frequency.exponentialRampToValueAtTime(Math.max(50, fromHz * 0.75), time + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(amp, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    osc.start(time);
    osc.stop(time + dur + 0.02);
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  private hat(time: number, amp: number) {
    const ctx = this.audioCtx;
    const bus = this.demoBus;
    const buffer = this.noise();
    if (!ctx || !bus || !buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(6800, time);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(amp, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(time);
    src.stop(time + 0.05);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  private stopDemo() {
    this.demoOn = false;
    if (this.demoTimer) {
      window.clearTimeout(this.demoTimer);
      this.demoTimer = 0;
    }
    if (this.demoBus && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      this.demoBus.gain.cancelScheduledValues(now);
      this.demoBus.gain.setValueAtTime(0.0001, now);
    }
  }

  private stopMic() {
    this.micOn = false;
    this.micStream?.getTracks().forEach((track) => track.stop());
    this.micStream = null;
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        /* already disconnected */
      }
      this.micSource = null;
    }
  }

  private pauseFile(emit: boolean) {
    if (this.audio && !this.audio.paused) this.audio.pause();
    if (emit) this.emit();
  }

  private maybeEmitTime(now: number) {
    if (this.source !== "track" || !this.audio || this.audio.paused) return;
    if (now - this.lastEmit < 200) return;
    this.lastEmit = now;
    this.emit();
  }

  private emit() {
    this.lastEmit = performance.now();
    const audio = this.audio;
    const playing =
      (this.source === "mic" && this.micOn) ||
      (this.source === "demo" && this.demoOn) ||
      (this.source === "track" && !!audio && !audio.paused);
    this.onStatus({
      source: this.source,
      playing,
      activated: this.activated,
      fileName: this.fileName,
      current: audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      duration: audio && Number.isFinite(audio.duration) ? audio.duration : 0,
      error: this.error,
    });
  }
}
