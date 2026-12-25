# Lumen design language

A quiet night stage. The interface is near-black, silver, and almost still. Color belongs to the work on stage, not to the chrome.

Use this when you want the same feeling in another product: editorial, dark, unobtrusive, and precise.

## Principles

1. **Chrome is neutral.** Panels, type, and controls stay in a five-step gray. No brand purple, no gold, no neon on buttons.
2. **Color is the content.** Palettes show up in the visualization (or whatever the product is about), as small swatches, never as button fills.
3. **One selected state.** The active control is a flat near-white pill with near-black text. Everything else is muted type on a dark recess.
4. **The middle stays empty.** Title sits in a corner. Tools sit on an edge. The center is the product.
5. **Controls earn their place, then get out of the way.** They fade after a few seconds of stillness and return on pointer or tap.
6. **Radii nest.** An outer corner equals the inner corner plus the padding between them.
7. **Motion is short and one-way.** Opacity only on the chrome. No bounce, no glow, no layout animation.

## Voice

Short, plain, specific. No emoji, no exclamation, no marketing fluff.

- Hint: “Drop a track, or press play for the demo.”
- Status: “Glacier · Bars”
- Shortcut line: “Space plays · F fills the screen”
- Errors state the fact and the next step: “Microphone blocked. Allow access, then try again.”

Buttons are verbs or nouns of one or two words: Mic, Track, Demo, Play, Pause.

## Color

Chrome uses these roles and nothing else. Do not invent a sixth gray.

| Role | Token | Hex | Use |
| --- | --- | --- | --- |
| Background | `--color-bg` | `#09090b` | Page, canvas clear, recessed control tracks |
| Elevated | `--color-elevated` | `#141416` | Dock, cards, any panel that sits on the stage |
| Foreground | `--color-fg` | `#f4f4f5` | Titles, icons, slider thumbs, focus ring |
| Muted | `--color-muted` | `#a1a1aa` | Secondary labels, inactive text that should still be read |
| Subtle | `--color-subtle` | `#71717a` | Hints, timestamps, metadata |
| Border | `--color-border` | `#2c2c31` | 1px hairline on panels and slider tracks |
| Accent | `--color-accent` | `#e7e9ee` | Selected control fill only |
| Accent text | `--color-accent-fg` | `#09090b` | Label on a selected control |

Selection highlight: foreground at 18% over the background (`color-mix(in oklab, var(--color-fg) 18%, transparent)`).

### Content palettes

These are not UI colors. Each palette is a three-stop ramp, dark to light, used only inside the canvas. The swatch is the mid stop, shown as a 14px dot.

| Name | Low | Mid (swatch) | High |
| --- | --- | --- | --- |
| Glacier | `#567a9c` | `#9ec4ff` | `#f4f8ff` |
| Ember | `#7a3428` | `#e8704a` | `#ffdcc6` |
| Moss | `#205c40` | `#5ec48a` | `#e2ffec` |
| Tide | `#125c62` | `#2dc4be` | `#e0fffa` |
| Mono | `#5c5c62` | `#c6c6ce` | `#ffffff` |

A selected swatch gets a 2px foreground ring with a 2px offset in the elevated color. Unselected swatches are the dot alone.

Canvas atmosphere, separate from the ramp:

- Stage clear is the same `#09090b` as the page, so the canvas and the page are one field.
- A radial wash of the mid color sits behind the drawing, about 4% opacity at rest and up to about 24% on bass. It never becomes a visible gradient in the chrome.
- A vignette darkens the edges (transparent center, black at 42% at the rim) so the drawing stays in the middle.
- Trails: each frame is painted over with `#09090b` at 48% (bars), 40% (wave), or 26% (halo and orbit). Reduced motion uses 78% so trails do not smear.

## Type

Two families. No third.

| Role | Family | Weight | Size | Notes |
| --- | --- | --- | --- | --- |
| Wordmark | Instrument Serif | 400 italic | `text-4xl` (2.25rem) | `leading-none`, `tracking-tight`. One word. Never used for UI. |
| UI | Outfit | 400 body, 500 controls, 600 only if a label must carry more weight | `text-sm` (0.875rem) | Buttons, status, hints |
| Meta | Outfit | 500 | `text-xs` (0.75rem) | Slider names, shortcut line, timestamps. Color is subtle or muted. |

Fallback stacks:

- Sans: `"Outfit", ui-sans-serif, system-ui, sans-serif`
- Display: `"Instrument Serif", ui-serif, Georgia, serif`

Three sizes on one screen is the ceiling: display, sm, xs. Numbers that change (time) use `tabular-nums`.

Do not set UI in the serif. Do not italicize anything except the wordmark.

## Shape

Concentric radii. If a control sits inside padding, its radius is the parent’s radius minus that padding.

| Surface | Radius | Padding | What sits inside |
| --- | --- | --- | --- |
| Dock / card | 24px (`rounded-3xl`) | 12px (`p-3`) | Groups at 12px |
| Segmented group | 12px (`rounded-xl`) | 4px (`p-1`) | Buttons at 8px |
| Button inside a group | 8px (`rounded-lg`) | — | Label or 16px icon |
| Icon button on the dock | 12px (`rounded-xl`) | — | 20px icon |
| Swatch dot | full circle | — | 14px (`h-3.5 w-3.5`) |
| Slider thumb | full circle | — | 16px |

Panels are flat. No drop shadow, no backdrop blur, no gradient fill. Depth comes from one step of elevation (`#141416` on `#09090b`) and a 1px border.

## Space and layout

- Base unit is 4px. Gaps between controls are 8px (`gap-2`).
- Header inset: 20px horizontal (`px-5`). Top padding is `max(1.25rem, safe-area-inset-top)`.
- Dock inset: 12px from the screen sides (`px-3`), centered, `max-w-3xl`.
- Dock bottom padding leaves room for a floating chip and the home indicator: `max(4.25rem, safe-area + 3.5rem)`.
- Touch targets are 44px (`h-11`). Icon buttons are 44×44. Theme dots are inside a 44×44 hit area even though the dot is 14px.
- The stage is `100dvh`, overflow hidden, no page scroll. If the dock is taller than the screen, only the dock scrolls (`max-height: min(70svh, 100%)`).

Layout of a full-bleed tool:

```
[ Wordmark                    status ]
[                                    ]
[            the work                ]
[                                    ]
[  recessed groups · icon buttons    ]
[  swatches · sliders                 ]
```

The header and the dock fade together. The work does not move.

## Controls

**Segmented group.** A `bg` track inside an elevated panel. One option is accent fill plus accent text. The others are muted, and turn foreground on hover. No underline, no colored icon.

**Icon button.** No fill. Foreground icon, 1.75 stroke. Hover fills with `bg` (one step darker than the panel). 20px icon in a 44px button.

**Slider.** The hit area is 44px tall. The visible track is 2px, border color, fully rounded. The thumb is 16px, foreground, no border. Do not tint the track with the accent.

**Focus.** `outline: 2px solid var(--color-fg); outline-offset: 2px` on buttons and inputs. Never remove it.

**Hover and press.** Color and opacity only. No scale, no shadow, no translate.

**Disabled.** Do not fade the whole dock. If a control cannot run, leave it and let the action explain itself (open a file, show the error line).

## Motion

| What | Duration | Easing | Notes |
| --- | --- | --- | --- |
| Chrome show / hide | 250ms | `cubic-bezier(0.22, 1, 0.36, 1)` | Opacity only |
| Idle before hide | ~3s | — | Timer resets on pointer move. Hovering the chrome cancels the hide. |
| Reduced motion | 0 | — | Chrome snaps. Canvas trails clear faster and orbits do not spin. |

Do not animate the panel’s position. Fading in place keeps the work stable.

Canvas motion is separate and allowed to be continuous: bars attack fast (~0.68) and release slow (~0.12), rings use `lighter` blending, bars and the wave use `source-over`. Rotation stops when the user prefers reduced motion. Level reaction does not.

## What this language refuses

- Purple, violet, magenta, gold, or orange as a UI color. Orange may exist inside a content palette (Ember) and nowhere else.
- Gradient buttons, glass panels, glow borders, and more than one shadow.
- Emoji in labels, empty states, or headings.
- A second display font, or Outfit used as the wordmark.
- Filling the center with a card when the product itself is the view.
- Instructions longer than one sentence on the stage.

## Starter tokens

```css
@import "tailwindcss";

@theme {
  --color-bg: #09090b;
  --color-elevated: #141416;
  --color-fg: #f4f4f5;
  --color-muted: #a1a1aa;
  --color-subtle: #71717a;
  --color-border: #2c2c31;
  --color-accent: #e7e9ee;
  --color-accent-fg: #09090b;
  --font-sans: "Outfit", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Instrument Serif", ui-serif, Georgia, serif;
  --radius-lg: 0.5rem;
  --radius-xl: 0.75rem;
  --radius-2xl: 1rem;
  --radius-3xl: 1.5rem;
}

@layer base {
  html {
    background: var(--color-bg);
    color: var(--color-fg);
    font-family: var(--font-sans);
  }
  button:not(:disabled),
  [role="button"]:not(:disabled) {
    cursor: pointer;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--color-fg);
    outline-offset: 2px;
  }
}
```

Fonts, if you load them the same way: Outfit latin 400, 500, and 600, and Instrument Serif latin 400 italic.

## Checklist before shipping another screen in this language

- The page background and the foreground text are the tokens above, not `bg-black` / `text-white`.
- Selected controls are accent-on-accent-fg. Nothing else is filled with accent.
- A panel’s radius is 8px larger than its padded children’s radius, or you can explain the padding math.
- There is one serif moment, and it is a title.
- Hints are one line, `text-sm` and muted, or `text-xs` and subtle.
- Focus is visible, targets are at least 44px, and chrome motion is opacity for 250ms with the reduced-motion guard.
