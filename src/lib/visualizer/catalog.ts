export const MODES = [
  { id: "bars", label: "Bars" },
  { id: "halo", label: "Halo" },
  { id: "orbit", label: "Orbit" },
  { id: "wave", label: "Wave" },
] as const;

export type ModeId = (typeof MODES)[number]["id"];

export const THEMES = [
  {
    id: "glacier",
    label: "Glacier",
    low: [86, 122, 156],
    mid: [158, 196, 255],
    hi: [244, 248, 255],
    swatch: "#9ec4ff",
  },
  {
    id: "ember",
    label: "Ember",
    low: [122, 52, 40],
    mid: [232, 112, 74],
    hi: [255, 220, 198],
    swatch: "#e8704a",
  },
  {
    id: "moss",
    label: "Moss",
    low: [32, 92, 64],
    mid: [94, 196, 138],
    hi: [226, 255, 236],
    swatch: "#5ec48a",
  },
  {
    id: "tide",
    label: "Tide",
    low: [18, 92, 98],
    mid: [45, 196, 190],
    hi: [224, 255, 250],
    swatch: "#2dc4be",
  },
  {
    id: "mono",
    label: "Mono",
    low: [92, 92, 98],
    mid: [198, 198, 206],
    hi: [255, 255, 255],
    swatch: "#d6d6dc",
  },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type Theme = (typeof THEMES)[number];

export type Prefs = {
  mode: ModeId;
  theme: ThemeId;
  sensitivity: number;
  volume: number;
};

export const DEFAULT_PREFS: Prefs = {
  mode: "bars",
  theme: "glacier",
  sensitivity: 1.45,
  volume: 0.8,
};

const MODE_IDS = new Set<string>(MODES.map((mode) => mode.id));
const THEME_IDS = new Set<string>(THEMES.map((theme) => theme.id));
const STORAGE_KEY = "lumen-prefs";

function clamp(value: unknown, min: number, max: number, fallback: number) {
  if (typeof value !== "number" || Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function themeById(id: ThemeId): Theme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export function loadPrefs(): Prefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<Prefs> | null;
    if (!raw || typeof raw !== "object") return DEFAULT_PREFS;
    return {
      mode: typeof raw.mode === "string" && MODE_IDS.has(raw.mode) ? (raw.mode as ModeId) : DEFAULT_PREFS.mode,
      theme:
        typeof raw.theme === "string" && THEME_IDS.has(raw.theme) ? (raw.theme as ThemeId) : DEFAULT_PREFS.theme,
      sensitivity: clamp(raw.sensitivity, 0.4, 3, DEFAULT_PREFS.sensitivity),
      volume: clamp(raw.volume, 0, 1, DEFAULT_PREFS.volume),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: Prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode / quota */
  }
}
