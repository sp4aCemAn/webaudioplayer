# Visualizer status box + `Ctrl+D` developer settings (living spec)

| Field | Value |
|---|---|
| Status | Living spec — landing on `feat/overlay-docs` alongside the UI overlay update |
| Scope | Visualizer overlay in `src/components/WgpuCanvas.tsx`, `src/app/globals.css`, new `src/components/wgpu/**` |
| Related docs | [`audio-player.md`](audio-player.md) (plan + §4.9 post-plan note), [`julia-visualizer.md`](julia-visualizer.md) |

This is the agreed behavior for the visualizer overlay: a small sharp-edged translucent status box
replacing the old `header.hud` pill, and a dev-gated developer settings button + popover toggled by
`Ctrl+D` (`Cmd+D` on macOS). Exact component internals may vary slightly; this page records the
intended behavior.

## 1. Visualizer status box (replaces the HUD pill)

**Removed:** the old rounded/blurred `header.hud` pill (`WGPU <MODE> ● Ready` — mode title plus
Ready status) that sat over the visualizer.

**Replacement:** a small sharp-edged translucent status box over the visualizer. Styling: no
`border-radius`, no `backdrop-filter` blur, no soft glow or shadow — flat sharp edges with a
translucent background.

### States

| WebGPU state | Box content |
|---|---|
| `loading` | Short text `Loading…` in the sharp translucent box |
| `ready` | Only a tiny flat square status indicator, plus screen-reader text (`role="status"`, "Visualizer ready") |
| `error` / unavailable | Short text `Unavailable` in the same sharp translucent box; the existing `.error-panel` (with message, hint and **Try again** retry) remains for WebGPU failures |

The box can be shown/hidden from the developer settings panel (see §3); the choice is persisted.

## 2. Developer settings gating and enable conditions

Developer settings are **enabled** when any of the following holds:

- `NODE_ENV !== "production"` by default — dev server (`npm run dev`) and the Docker dev stack
  (`make run`).
- The page URL includes `?dev=1`.
- `localStorage` key `player:dev` equals `"1"` (persisted).

When `Ctrl+D` (`Cmd+D` on macOS) is pressed while dev settings are off, the shortcut **enables**
dev settings and persists `player:dev` = `"1"`, then opens the panel.

### Shortcut behavior

| Key | Behavior |
|---|---|
| `Ctrl+D` / `Cmd+D` | Toggle the developer settings popover; enables and persists dev settings if currently off. Ignored while typing in an `input`, `textarea`, `select`, or `contenteditable` element. Calls `preventDefault()` when handled. |
| `Escape` | Closes the developer settings popover |
| Click dev button | Toggles the developer settings popover |

## 3. Dev button and popover

When developer settings are enabled, a small camera-controller-style sharp translucent square
button (~24–28px, inline SVG icon) appears **bottom-right inside the visualizer**. Clicking it or
pressing `Ctrl+D` toggles a small sharp-edged developer settings popover anchored near the button.

### Panel contents

- Current visualizer mode (from `VISUALIZER_MODES`: Mandelbulb, Bars & Waves, Neon Plasma, Julia).
- Canvas size / drawing-buffer pixels / DPR.
- WebGPU status (`loading` / `ready` / `error`).
- FPS estimate.
- **Status box** show/hide toggle (persisted).
- Hint: `Ctrl+D to toggle`.

### Placement and responsive hiding

- Dev button: bottom-right, inside the visualizer bounds.
- Popover: anchored near the button, sharp-edged, translucent.
- **Hidden in compact/embed layouts** — both the button and the panel are hidden at
  `max-width: 520px` or `max-height: 520px` (the existing compact-layout media query in
  `src/app/globals.css`). Keyboard `Ctrl+D` should not surface hidden UI in those layouts.

## 4. Accessibility

- Status box exposes `role="status"` text for screen readers ("Visualizer ready" when ready).
- The dev button has an accessible label/name (icon is `aria-hidden`), and the popover stays
  keyboard-operable; `Escape` closes it.
- `Ctrl+D` does not steal the browser bookmark shortcut or hijack typing: it ignores events while
  typing in `input` / `textarea` / `select` / `contenteditable`, and calls `preventDefault()` only
  when it actually handles the shortcut.
- Existing canvas `role="img"` + per-mode `aria-label` and the WebGPU error panel (`role="alert"`)
  are unchanged.

## 5. Persistence keys

| Key | Values | Purpose |
|---|---|---|
| `player:dev` | `"1"` = enabled | Persist dev-settings enablement (plays with `?dev=1` and default non-production gating) |
| `player:prefs` (existing) | JSON | Volume, mute, shuffle, repeat — unrelated, unchanged |
| Status-box visibility key (panel toggle) | persisted | Remember the "Status box" show/hide choice (coordinator to reconcile exact key name with implementation) |

## 6. Files

- `src/components/WgpuCanvas.tsx` — status box replaces the old `header.hud` markup/status; error
  panel retained.
- `src/app/globals.css` — sharp translucent status box styles (no radius/blur/shadow), dev button
  and popover styles, compact/embed hiding at `max-width: 520px` / `max-height: 520px`.
- New `src/components/wgpu/**` — status box, developer settings button/popover and related
  helpers.
- Docs (this workstream): `README.md`, `docs/lms/audio-player.md` (§4.9), this file.

## 7. Verification checklist

- [ ] Old blurred/rounded `header.hud` pill is gone from over the visualizer.
- [ ] Status box is sharp-edged and translucent (no `border-radius`, no `backdrop-filter` blur, no
      soft glow/shadow).
- [ ] In a WebGPU browser: ready shows only a tiny flat square indicator with screen-reader
      "Visualizer ready"; loading shows `Loading…`; WebGPU-disabled/error shows `Unavailable` plus
      the error panel with retry.
- [ ] `NODE_ENV !== "production"` (dev server / Docker dev) enables dev settings by default.
- [ ] Production build: dev button hidden by default; `?dev=1` or persisted `player:dev` = `"1"`
      enables it.
- [ ] `Ctrl+D` / `Cmd+D` toggles the popover, enables+persists dev settings when off, ignores typing
      in input/textarea/select/contenteditable, and calls `preventDefault()` when handled.
- [ ] `Escape` closes the popover.
- [ ] Dev button sits bottom-right inside the visualizer and is ~24–28px square with an inline SVG
      icon and sharp translucent styling.
- [ ] Popover shows mode, canvas size / drawing-buffer pixels / DPR, WebGPU status, FPS estimate,
      Status box show/hide toggle, and "Ctrl+D to toggle".
- [ ] Status box toggle persists across reload.
- [ ] At `max-width: 520px` or `max-height: 520px`, both the dev button and panel are hidden.
- [ ] `git status` docs workstream touches only `README.md` and `docs/lms/**`; `npm run check` run by
      UI workstream/coordinator after merge.
