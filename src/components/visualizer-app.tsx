import { useEffect, useRef, useState } from "react";
import { clsx, type ClassValue } from "clsx";
import {
  Activity,
  AudioLines,
  Disc3,
  Maximize,
  Mic,
  Minimize,
  Music2,
  Orbit,
  Pause,
  Play,
  Upload,
} from "lucide-react";
import { twMerge } from "tailwind-merge";
import {
  MODES,
  THEMES,
  loadPrefs,
  savePrefs,
  type ModeId,
  type ThemeId,
} from "@/lib/visualizer/catalog";
import { IDLE_STATUS, VisualizerEngine, type EngineStatus } from "@/lib/visualizer/engine";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${(whole % 60).toString().padStart(2, "0")}`;
}

const MODE_ICONS = {
  bars: AudioLines,
  halo: Disc3,
  orbit: Orbit,
  wave: Activity,
} as const;

function sameStatus(a: EngineStatus, b: EngineStatus) {
  return (
    a.source === b.source &&
    a.playing === b.playing &&
    a.activated === b.activated &&
    a.fileName === b.fileName &&
    a.error === b.error &&
    a.duration === b.duration &&
    Math.abs(a.current - b.current) < 0.12
  );
}

export function VisualizerApp() {
  const stageRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<VisualizerEngine | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const overChrome = useRef(false);
  const hideTimer = useRef(0);
  const userTouched = useRef(false);
  const dragDepth = useRef(0);

  const [status, setStatus] = useState<EngineStatus>(IDLE_STATUS);
  const [mode, setMode] = useState<ModeId>("bars");
  const [theme, setTheme] = useState<ThemeId>("glacier");
  const [sensitivity, setSensitivity] = useState(1.45);
  const [volume, setVolume] = useState(0.8);
  const [hot, setHot] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);

  const showChrome = dragging || !status.activated || hot;
  const themeMeta = THEMES.find((item) => item.id === theme) ?? THEMES[0];
  const modeMeta = MODES.find((item) => item.id === mode) ?? MODES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new VisualizerEngine(canvas, (next) => {
      setStatus((prev) => (sameStatus(prev, next) ? prev : next));
    });
    engineRef.current = engine;
    const stored = loadPrefs();
    engine.setMode(stored.mode);
    engine.setTheme(stored.theme);
    engine.setSensitivity(stored.sensitivity);
    engine.setVolume(stored.volume);
    setMode(stored.mode);
    setTheme(stored.theme);
    setSensitivity(stored.sensitivity);
    setVolume(stored.volume);
    const observer = new ResizeObserver(() => engine.resize());
    observer.observe(canvas);
    engine.start();
    return () => {
      observer.disconnect();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!userTouched.current) return;
    const engine = engineRef.current;
    if (!engine) return;
    engine.setMode(mode);
    engine.setTheme(theme);
    engine.setSensitivity(sensitivity);
    engine.setVolume(volume);
    savePrefs({ mode, theme, sensitivity, volume });
  }, [mode, theme, sensitivity, volume]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if (event.code === "Space" && !typing && target?.tagName !== "BUTTON") {
        event.preventDefault();
        engineRef.current?.toggle();
      } else if ((event.key === "f" || event.key === "F") && !typing) {
        event.preventDefault();
        void toggleFullscreen();
      } else if (!typing && event.key >= "1" && event.key <= "4") {
        const next = MODES[Number(event.key) - 1];
        if (next) chooseMode(next.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!status.activated) return;
    setHot(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!overChrome.current) setHot(false);
    }, 3200);
  }, [status.activated]);

  function scheduleHide() {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!overChrome.current) setHot(false);
    }, 2800);
  }

  function poke() {
    setHot(true);
    if (status.activated || engineRef.current) scheduleHide();
  }

  function holdChrome(held: boolean) {
    overChrome.current = held;
    if (held) window.clearTimeout(hideTimer.current);
    else scheduleHide();
  }

  function chooseMode(next: ModeId) {
    userTouched.current = true;
    setMode(next);
  }

  function chooseTheme(next: ThemeId) {
    userTouched.current = true;
    setTheme(next);
  }

  function onSensitivity(value: number) {
    userTouched.current = true;
    setSensitivity(value);
  }

  function onVolume(value: number) {
    userTouched.current = true;
    setVolume(value);
  }

  function openFilePicker() {
    fileRef.current?.click();
  }

  function takeFile(file: File | undefined) {
    if (!file) return;
    void engineRef.current?.loadFile(file);
  }

  async function toggleFullscreen() {
    const node = stageRef.current;
    if (!node) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await node.requestFullscreen();
    } catch {
      setStatus((prev) => ({ ...prev, error: "Fullscreen is not available in this view." }));
    }
  }

  const nowPlaying =
    status.source === "track" && status.fileName
      ? status.fileName
      : status.source === "demo"
        ? "Demo"
        : status.source === "mic"
          ? "Microphone"
          : null;

  const playLabel = status.playing
    ? status.source === "mic"
      ? "Stop microphone"
      : "Pause"
    : status.source === "track"
      ? "Play"
      : status.source === "mic"
        ? "Listen"
        : "Play";

  return (
    <main
      ref={stageRef}
      className="relative h-dvh w-full overflow-hidden bg-bg font-sans text-fg select-none"
      onPointerMove={poke}
      onPointerDown={poke}
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        takeFile(event.dataTransfer.files[0]);
      }}
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />

      {dragging && (
        <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-3xl border border-border">
          <p className="rounded-xl bg-elevated px-4 py-3 text-sm text-fg">Drop a track</p>
        </div>
      )}

      <div
        className={cn(
          "chrome-fade pointer-events-none absolute inset-0 flex flex-col",
          showChrome ? "opacity-100" : "opacity-0",
        )}
      >
        <header
          className={cn(
            "safe-top flex shrink-0 items-start justify-between gap-4 px-5",
            showChrome ? "pointer-events-auto" : "pointer-events-none",
          )}
          onPointerEnter={() => holdChrome(true)}
          onPointerLeave={() => holdChrome(false)}
        >
          <div>
            <h1 className="font-display text-4xl leading-none tracking-tight italic">Lumen</h1>
            <p className="mt-1 text-sm text-muted">
              {themeMeta.label} · {modeMeta.label}
            </p>
          </div>
          {nowPlaying ? (
            <p className="max-w-[46%] truncate pt-2 text-right text-sm text-muted">{nowPlaying}</p>
          ) : (
            <p className="hidden pt-2 text-right text-xs text-subtle sm:block">Space plays · F fills the screen</p>
          )}
        </header>

        <div className="min-h-0 flex-1" />

        <div
          className={cn(
            "dock-scroll safe-bottom mx-auto w-full max-w-3xl shrink-0 px-3",
            showChrome ? "pointer-events-auto" : "pointer-events-none",
          )}
          onPointerEnter={() => holdChrome(true)}
          onPointerLeave={() => holdChrome(false)}
        >
          <div className="rounded-3xl border border-border bg-elevated p-3">
            {status.source === "track" && status.duration > 0 && (
              <div className="mb-2 px-1">
                <input
                  className="viz-range w-full"
                  type="range"
                  min={0}
                  max={status.duration}
                  step={0.01}
                  value={scrub ?? status.current}
                  aria-label="Seek"
                  onChange={(event) => {
                    const value = Number(event.currentTarget.value);
                    setScrub(value);
                    engineRef.current?.seek(value);
                  }}
                  onPointerUp={() => setScrub(null)}
                  onPointerCancel={() => setScrub(null)}
                  onBlur={() => setScrub(null)}
                  onKeyUp={() => setScrub(null)}
                />
                <div className="flex items-center justify-between gap-3 text-xs text-subtle tabular-nums">
                  <span>{formatTime(scrub ?? status.current)}</span>
                  <span className="truncate text-muted">{status.fileName}</span>
                  <span>{formatTime(status.duration)}</span>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2">
              {!status.activated && (
                <p className="px-1 text-sm text-muted">Drop a track, or press play for the demo.</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-xl bg-bg p-1" role="group" aria-label="Source">
                <button
                  type="button"
                  className={cn(
                    "h-11 rounded-lg px-3 text-sm font-medium",
                    status.source === "mic" ? "bg-accent text-accent-fg" : "text-muted hover:text-fg",
                  )}
                  aria-pressed={status.source === "mic"}
                  onClick={() => void engineRef.current?.startMic()}
                >
                  <span className="inline-flex items-center gap-2">
                    <Mic className="size-4" strokeWidth={1.75} aria-hidden />
                    Mic
                  </span>
                </button>
                <button
                  type="button"
                  className={cn(
                    "h-11 rounded-lg px-3 text-sm font-medium",
                    status.source === "track" ? "bg-accent text-accent-fg" : "text-muted hover:text-fg",
                  )}
                  aria-pressed={status.source === "track"}
                  onClick={() => {
                    if (!engineRef.current?.armTrack()) openFilePicker();
                  }}
                >
                  <span className="inline-flex items-center gap-2">
                    <Music2 className="size-4" strokeWidth={1.75} aria-hidden />
                    Track
                  </span>
                </button>
                <button
                  type="button"
                  className={cn(
                    "h-11 rounded-lg px-3 text-sm font-medium",
                    status.source === "demo" ? "bg-accent text-accent-fg" : "text-muted hover:text-fg",
                  )}
                  aria-pressed={status.source === "demo"}
                  onClick={() => void engineRef.current?.startDemo()}
                >
                  Demo
                </button>
              </div>

              <button
                type="button"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-fg hover:bg-bg"
                aria-label={playLabel}
                onClick={() => engineRef.current?.toggle()}
              >
                {status.playing ? (
                  <Pause className="size-5" strokeWidth={1.75} />
                ) : (
                  <Play className="size-5" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-fg hover:bg-bg"
                aria-label="Open audio file"
                onClick={openFilePicker}
              >
                <Upload className="size-5" strokeWidth={1.75} />
              </button>

                <div className="ml-auto flex items-center gap-2">
                  <div className="flex rounded-xl bg-bg p-1" role="group" aria-label="Visual mode">
                {MODES.map((item) => {
                  const Icon = MODE_ICONS[item.id];
                  const selected = item.id === mode;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={cn(
                        "flex h-11 w-11 items-center justify-center rounded-lg",
                        selected ? "bg-accent text-accent-fg" : "text-muted hover:text-fg",
                      )}
                      aria-label={item.label}
                      aria-pressed={selected}
                      onClick={() => chooseMode(item.id)}
                    >
                      <Icon className="size-4" strokeWidth={1.75} />
                    </button>
                  );
                })}
              </div>
                  <button
                    type="button"
                    className="flex h-11 w-11 items-center justify-center rounded-xl text-fg hover:bg-bg"
                    aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                    onClick={() => void toggleFullscreen()}
                  >
                    {fullscreen ? (
                      <Minimize className="size-5" strokeWidth={1.75} />
                    ) : (
                      <Maximize className="size-5" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex" role="group" aria-label="Color theme">
                {THEMES.map((item) => {
                  const selected = item.id === theme;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="flex h-11 w-11 items-center justify-center rounded-lg"
                      aria-label={item.label}
                      aria-pressed={selected}
                      onClick={() => chooseTheme(item.id)}
                    >
                      <span
                        className={cn(
                          "block h-3.5 w-3.5 rounded-full",
                          selected && "ring-2 ring-fg ring-offset-2 ring-offset-elevated",
                        )}
                        style={{ background: item.swatch }}
                      />
                    </button>
                  );
                })}
              </div>

              <label className="flex h-11 min-w-40 flex-1 items-center gap-2 px-1">
                <span className="shrink-0 text-xs font-medium text-muted">Sensitivity</span>
                <input
                  className="viz-range min-w-16 flex-1"
                  type="range"
                  min={0.4}
                  max={3}
                  step={0.01}
                  value={sensitivity}
                  aria-label="Sensitivity"
                  onChange={(event) => onSensitivity(Number(event.currentTarget.value))}
                />
              </label>
              <label className="flex h-11 min-w-36 flex-1 items-center gap-2 px-1">
                <span className="shrink-0 text-xs font-medium text-muted">Volume</span>
                <input
                  className="viz-range min-w-16 flex-1"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  aria-label="Volume"
                  onChange={(event) => onVolume(Number(event.currentTarget.value))}
                />
              </label>
              </div>
            </div>

            {status.error && (
              <p role="status" className="px-1 pt-2 text-sm text-fg">
                {status.error}
              </p>
            )}
          </div>
        </div>
      </div>

      <input
        ref={fileRef}
        className="hidden"
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.weba"
        onChange={(event) => {
          takeFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
    </main>
  );
}
