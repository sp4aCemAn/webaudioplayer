# Audio player — local-only WMP-style player with audio-reactive WebGPU visualizers

> **Post-plan update (2026-12-16):** the shared uniform buffer is now **448 bytes**
> (16-byte aligned): `mode_params` stays at offset 320 and `extra_params` was
> appended at offset 384 for dev sliders 4..7 (`set_dev_param(mode, index, value)`
> accepts index 0..7). Mode 1 Warp Tunnel adds Size and Sharpness sliders; see
> [`warp-tunnel.md`](warp-tunnel.md). References to a 320-byte uniform below are
> preserved as historical plan context.


| Field | Value |
|---|---|
| Status | Implemented — Phase 0 contracts, workstreams A–D, and coordinator integration merged on `main` |
| Architecture author | GLM-5.4 (`opencode-go/glm-5.4`) |
| Implementation delegates | DeepSeek V4.1 Flash 1214 (`opencode-go/deepseek-v4.1-flash`) |
| Date | 2026-12-16 |

**Coordinator note:** worktrees and branches are left in place after merge — do not delete or recreate them without owner go-ahead. Run `npm ci` per worktree before starting work.

Inspected repo: Next 16.4.5 static export, `WgpuCanvas` + `loader.ts`, wgpu 27 `lib.rs`, `shader.wgsl`, build script, gates.

Verified facts the plan depends on:
- Node here is v22.20 → `node --test "src/lib/**/*.test.ts"` runs TypeScript tests natively (type stripping), no test framework or new dependency needed.
- `wasm-bindgen` is pinned to 0.2.106; `&[f32]` arguments are supported by generated glue (copy-based) → `set_spectrum(bins: &[f32])` is safe.
- Device is created with `Limits::downlevel_webgl2_defaults()`, which has `max_storage_buffers_per_shader_stage: 0` → visualizer must use uniform buffers only (no storage buffers).
- wgpu 27 `PipelineLayoutDescriptor` has fields `label`, `bind_group_layouts`, `push_constant_ranges`.
- `wasm-pack`, cargo and the `wasm32-unknown-unknown` target are installed locally, so the wasm workstream can build.
- Next App Router allows global CSS imports from any component, so each component can own its own CSS file (keeps `globals.css` cold).

## Table of contents

- [0. Decisions at a glance](#0-decisions-at-a-glance)
- [1. Phase 0 — contract commit (coordinator, on `main`, before spawning)](#1-phase-0--contract-commit-coordinator-on-main-before-spawning)
  - [1.1 `src/lib/audio/types.ts` (final — nobody edits later)](#11-srclibaudiotypests-final--nobody-edits-later)
  - [1.2 `src/lib/audio/engine.ts` (stub — replaced wholesale by A)](#12-srclibaudioenginets-stub--replaced-wholesale-by-a)
  - [1.3 `src/lib/audio/usePlayer.ts` (final)](#13-srclibaiouseplayerts-final)
  - [1.4 `src/lib/visualizer/modes.ts` (final)](#14-srclibvisualizermodests-final)
  - [1.5 `src/lib/wgpu/types.ts` — extend `WgpuHandle` (final)](#15-srclibwgputypests--extend-wgpuhandle-final)
  - [1.6 `src/components/WgpuCanvas.tsx` — minimal edit only (C owns it afterwards)](#16-srccomponentswgpucanvastss--minimal-edit-only-c-owns-it-afterwards)
  - [1.7 `src/app/page.tsx` (final)](#17-srcapppagetsx-final)
  - [1.8 `src/components/player/PlayerShell.tsx` (final — nobody edits later)](#18-srccomponentsplayerplayershelltsx-final--nobody-edits-later)
  - [1.9 Stub files (Phase 0 placeholders; owner replaces the whole file)](#19-stub-files-phase-0-placeholders-owner-replaces-the-whole-file)
  - [1.10 Config edits (final)](#110-config-edits-final)
  - [1.11 Worktree preparation (coordinator)](#111-worktree-preparation-coordinator)
- [2. UX/UI concept](#2-uxui-concept)
  - [2.1 Layout](#21-layout)
  - [2.2 Design tokens (Phase 0 adds to `:root` in `globals.css`)](#22-design-tokens-phase-0-adds-to-root-in-globalscss)
  - [2.3 Grid (Phase 0)](#23-grid-phase-0)
  - [2.4 Component visual specs](#24-component-visual-specs)
  - [2.5 Interaction flows](#25-interaction-flows)
  - [2.6 Accessibility & keyboard](#26-accessibility--keyboard)
- [3. Audio engine design (workstream A)](#3-audio-engine-design-workstream-a)
  - [3.1 Files](#31-files)
  - [3.2 Pure helpers (exact behaviour)](#32-pure-helpers-exact-behaviour)
  - [3.3 Engine (`engine.ts`)](#33-engine-enginets)
  - [3.4 Tests (A)](#34-tests-a)
- [4. Visualizer / wgpu design (workstream C)](#4-visualizer--wgpu-design-workstream-c)
  - [4.1 Files](#41-files)
  - [4.2 JS ↔ wasm API (final)](#42-js--wasm-api-final)
  - [4.3 Uniform layout (single buffer, 320 bytes, 16-byte aligned; no storage buffers)](#43-uniform-layout-single-buffer-320-bytes-16-byte-aligned-no-storage-buffers)
  - [4.4 Pipelines & mode switching (no restart)](#44-pipelines--mode-switching-no-restart)
  - [4.5 Modes](#45-modes)
  - [4.6 JS integration (WgpuCanvas.tsx)](#46-js-integration-wgpucanvastssx)
  - [4.7 Performance notes](#47-performance-notes)
  - [4.8 Post-plan update: Julia (mode 3)](#48-post-plan-update-julia-mode-3)
  - [4.9 Post-plan update: visualizer status box and developer settings](#49-post-plan-update-visualizer-status-box-and-developer-settings)
- [5. Workstreams, ownership and briefs](#5-workstreams-ownership-and-briefs)
  - [Per-agent briefs](#per-agent-briefs)
- [6. Merge order, commits, acceptance, gates](#6-merge-order-commits-acceptance-gates)
  - [Commit breakdown](#commit-breakdown)
  - [Acceptance criteria](#acceptance-criteria)
- [7. Risks / edge cases / decisions](#7-risks--edge-cases--decisions)

## 0. Decisions at a glance

| Topic | Decision |
|---|---|
| Audio | Native `HTMLAudioElement` (single element owned by a module-scoped engine singleton, never recreated) + Web Audio `MediaElementSource → AnalyserNode → GainNode → destination`. No dependencies. |
| Loudness | GainNode (after the analyser) when Web Audio is active so visuals stay full-scale at any volume and volume works on iOS; falls back to `audio.volume/muted` if Web Audio is unavailable. |
| Files | Object URLs from `File`; validated by MIME or extension allow-list; revoked on remove/clear. Filename → `Artist - Title` parsing; no ID3. |
| Visualizer | One WGSL module, four pipelines (Mandelbulb, Warp Tunnel, Neon Plasma, and Julia added post-plan — see §4.8), one explicit bind group layout, one 320-byte uniform buffer. `set_mode` swaps a pipeline — no restart. |
| Audio → GPU | Engine emits ~60 fps `AudioAnalysisFrame`s; `WgpuCanvas` forwards them via `set_audio(...)`/`set_spectrum(...)`. React state is never updated per frame. |
| Tests | `node --test` for the pure audio helpers only. Audio/GPU/drag-drop behaviour = coordinator browser check (explicitly no automated browser test). |
| Split | Phase 0 contract commit by the coordinator, then 4 parallel workstreams with disjoint files: A audio engine, B chrome + transport UI, C wasm visualizer + `WgpuCanvas`, D playlist + file intake + drag/drop + toasts. |

**Post-plan update (Julia, mode 3):** a fourth visualizer mode, **3 · Julia**, is added after the original plan — see [§4.8](#48-post-plan-update-julia-mode-3) and the living spec [`julia-visualizer.md`](julia-visualizer.md). Sections below are kept as the original plan unless marked otherwise.

**Post-plan update (visualizer overlay / developer settings):** the old rounded/blurred `header.hud` status pill (`WGPU <MODE> ● Ready`) is replaced by a small sharp-edged translucent status box, and a dev-gated `Ctrl+D` developer settings button + popover is added over the visualizer — see [§4.9](#49-post-plan-update-visualizer-status-box-and-developer-settings) and the living spec [`visualizer-overlay-dev.md`](visualizer-overlay-dev.md).

## 1. Phase 0 — contract commit (coordinator, on `main`, before spawning)

Reason: the four agents must typecheck in isolation. Phase 0 ships every cross-workstream contract final plus tiny stubs for files other agents will fill. After Phase 0, every file has exactly one owner.

Commit: `chore(player): add shared audio/visualizer contracts, player shell skeleton and test runner`

### 1.1 `src/lib/audio/types.ts` (final — nobody edits later)

```ts
/** Shared contracts for the local-only audio player. Types/constants only. */

export const SPECTRUM_BIN_COUNT = 64;

export type PlayerStatus = "idle" | "playing" | "paused";
export type RepeatMode = "off" | "all" | "one";

export interface Track {
  id: string;
  file: File;
  /** Object URL for `file`; revoked by the engine on remove/clear. */
  url: string;
  title: string;
  artist: string | null;
  /** Seconds, or null until probed. */
  duration: number | null;
  /** MIME type reported by the browser ("" when unknown). */
  mimeType: string;
}

export interface PlayerError {
  /** Increases by one per error so the UI can react to repeated messages. */
  seq: number;
  trackId: string | null;
  message: string;
}

export interface PlayerSnapshot {
  tracks: readonly Track[];
  currentId: string | null;
  status: PlayerStatus;
  /** Seconds, updated on `timeupdate` (~4 Hz). Poll `engine.position` for per-frame UI. */
  currentTime: number;
  /** Duration of the current track in seconds (0 when unknown). */
  duration: number;
  /** 0..1 */
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  error: PlayerError | null;
  /** True once the Web Audio analyser graph is running. */
  webAudio: boolean;
}

export interface SkippedFile {
  name: string;
  reason: string;
}

export interface AddFilesResult {
  added: Track[];
  skipped: SkippedFile[];
}

export interface AudioAnalysisFrame {
  /** All 0..1. */
  level: number;
  bass: number;
  mid: number;
  treble: number;
  beat: number;
  /** SPECTRUM_BIN_COUNT log-spaced values (0..1). Reused buffer: copy before retaining. */
  spectrum: Float32Array;
}

export interface AudioEngine {
  readonly snapshot: PlayerSnapshot;
  /** Live playback position in seconds (safe to poll every frame). */
  readonly position: number;
  /** Stable identity (class property arrow function) so useSyncExternalStore works. */
  subscribe(listener: () => void): () => void;
  subscribeAnalysis(listener: (frame: AudioAnalysisFrame) => void): () => void;
  addFiles(files: FileList | readonly File[]): AddFilesResult;
  removeTrack(id: string): void;
  clearPlaylist(): void;
  playTrack(id: string): void;
  play(): void;
  pause(): void;
  togglePlay(): void;
  stop(): void;
  next(): void;
  prev(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  toggleMute(): void;
  setShuffle(on: boolean): void;
  toggleShuffle(): void;
  setRepeat(mode: RepeatMode): void;
  /** off → all → one → off */
  cycleRepeat(): void;
}
```

### 1.2 `src/lib/audio/engine.ts` (stub — replaced wholesale by A)

```ts
import type { AudioEngine, PlayerSnapshot } from "./types";

// STUB: replaced wholesale by the audio-engine workstream. Lets the UI
// workstreams type-check before the real engine lands.
const INITIAL: PlayerSnapshot = {
  tracks: [], currentId: null, status: "idle", currentTime: 0, duration: 0,
  volume: 1, muted: false, shuffle: false, repeat: "off", error: null, webAudio: false,
};

let instance: AudioEngine | null = null;

export function getAudioEngine(): AudioEngine {
  if (!instance) {
    const noop = () => {};
    instance = {
      snapshot: INITIAL, position: 0,
      subscribe: () => noop, subscribeAnalysis: () => noop,
      addFiles: () => ({ added: [], skipped: [] }),
      removeTrack: noop, clearPlaylist: noop, playTrack: noop, play: noop, pause: noop,
      togglePlay: noop, stop: noop, next: noop, prev: noop, seek: noop, setVolume: noop,
      setMuted: noop, toggleMute: noop, setShuffle: noop, toggleShuffle: noop,
      setRepeat: noop, cycleRepeat: noop,
    };
  }
  return instance;
}
```

### 1.3 `src/lib/audio/usePlayer.ts` (final)

```ts
"use client";

import { useSyncExternalStore } from "react";

import { getAudioEngine } from "./engine";
import type { PlayerSnapshot } from "./types";

/** Re-renders only when the engine publishes a new snapshot object. */
export function usePlayer(): PlayerSnapshot {
  const engine = getAudioEngine();
  return useSyncExternalStore(
    engine.subscribe,
    () => engine.snapshot,
    () => engine.snapshot,
  );
}
```

### 1.4 `src/lib/visualizer/modes.ts` (final)

```ts
/** Visualizer ids must match the wasm render pipelines (set_mode). */
export const VISUALIZER_MODES = [
  { id: 0, key: "mandelbulb", label: "Mandelbulb" },
  { id: 1, key: "tunnel", label: "Warp Tunnel" },
  { id: 2, key: "plasma", label: "Neon Plasma" },
] as const;

export type VisualizerModeId = (typeof VISUALIZER_MODES)[number]["id"];
```

### 1.5 `src/lib/wgpu/types.ts` — extend `WgpuHandle` (final)

```ts
export interface WgpuHandle {
  free(): void;
  [Symbol.dispose](): void;
  is_stopped(): boolean;
  stop(): void;
  destroy(): void;
  /** 0 = Mandelbulb, 1 = Warp Tunnel, 2 = Neon Plasma. No-op once stopped. */
  set_mode(mode: number): void;
  /** Smoothed 0..1 values. No-op once stopped. */
  set_audio(level: number, bass: number, mid: number, treble: number, beat: number): void;
  /** Up to 64 log-spaced bins (0..1); missing bins are zeroed, extras ignored. */
  set_spectrum(bins: Float32Array | readonly number[]): void;
  /** Drives idle animations. No-op once stopped. */
  set_playing(playing: boolean): void;
}
```

### 1.6 `src/components/WgpuCanvas.tsx` — minimal edit only (C owns it afterwards)

- Add props `{ mode?: VisualizerModeId; className?: string }` (props accepted, unused for now).
- Rename root/canvas classes: `stage` → `wgpu`, `stage__canvas` → `wgpu__canvas`; root gets `className={"wgpu " + (className ?? "")}`. Keep `.hud*` and `.error-panel*` class names and markup exactly as they are.

### 1.7 `src/app/page.tsx` (final)

```tsx
import PlayerShell from "@/components/player/PlayerShell";

export default function Home() {
  return <PlayerShell />;
}
```

### 1.8 `src/components/player/PlayerShell.tsx` (final — nobody edits later)

```tsx
"use client";

import { useCallback, useState } from "react";

import { getAudioEngine } from "@/lib/audio/engine";
import { VISUALIZER_MODES, type VisualizerModeId } from "@/lib/visualizer/modes";

import { addFilesWithFeedback } from "./addFiles";
import { DropOverlay } from "./DropOverlay";
import { PlaylistPanel } from "./PlaylistPanel";
import { TitleBar } from "./TitleBar";
import { Toasts } from "./Toasts";
import { Toolbar } from "./Toolbar";
import { TransportBar } from "./TransportBar";
import { VisualizerPanel } from "./VisualizerPanel";
import { useDragAndDrop } from "./useDragAndDrop";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";

export default function PlayerShell() {
  const engine = getAudioEngine();
  const [mode, setMode] = useState<VisualizerModeId>(0);

  const handleFiles = useCallback(
    (files: FileList | readonly File[]) => addFilesWithFeedback(engine, files),
    [engine],
  );
  const dragging = useDragAndDrop(handleFiles);

  const cycleMode = useCallback(
    () => setMode((current) => ((current + 1) % VISUALIZER_MODES.length) as VisualizerModeId),
    [],
  );
  useKeyboardShortcuts(engine, { onCycleMode: cycleMode });

  return (
    <main className="player" data-dragging={dragging ? "true" : "false"}>
      <TitleBar className="player__title" />
      <Toolbar className="player__toolbar" mode={mode} onModeChange={setMode} />
      <VisualizerPanel className="player__visualizer" mode={mode} />
      <TransportBar className="player__transport" />
      <PlaylistPanel className="player__playlist" />
      <DropOverlay visible={dragging} />
      <Toasts />
    </main>
  );
}
```

### 1.9 Stub files (Phase 0 placeholders; owner replaces the whole file)

| File | Export / props (final signatures) | Owner |
|---|---|---|
| `player/TitleBar.tsx` | `TitleBar({ className? }: { className?: string })` — use named exports everywhere | B |
| `player/Toolbar.tsx` | `Toolbar({ className?, mode, onModeChange }: { className?: string; mode: VisualizerModeId; onModeChange(m: VisualizerModeId): void })` | B |
| `player/VisualizerPanel.tsx` | `VisualizerPanel({ className?, mode }: { className?: string; mode: VisualizerModeId })` | B |
| `player/TransportBar.tsx` | `TransportBar({ className? }: { className?: string })` | B |
| `player/useKeyboardShortcuts.ts` | `useKeyboardShortcuts(engine: AudioEngine, opts: { onCycleMode(): void }): void` | B |
| `player/PlaylistPanel.tsx` | `PlaylistPanel({ className? }: { className?: string })` | D |
| `player/AddFilesButton.tsx` | `AddFilesButton({ className?, label?, variant? }: { className?: string; label?: string; variant?: "default" \| "primary" })` — default label `"Add files"` | D |
| `player/DropOverlay.tsx` | `DropOverlay({ visible }: { visible: boolean })` | D |
| `player/Toasts.tsx` | `Toasts()` | D |
| `player/toastStore.ts` | `pushToast(text: string, kind?: "info" \| "error"): void` | D |
| `player/useDragAndDrop.ts` | `useDragAndDrop(onFiles: (files: FileList) => void): boolean` (returns `dragging`) | D |
| `player/addFiles.ts` | `addFilesWithFeedback(engine: AudioEngine, files: FileList \| readonly File[]): void` | D |
| `player/icons.tsx` | `<Icon name={...} />` inline SVG, `viewBox="0 0 16 16"`, `aria-hidden`, `currentColor`. Names: `play pause stop prev next shuffle repeat repeatOne volume volumeMute add clear remove warning music` | final (coordinator writes; nobody edits) |

Stub body rule: a component stub renders `<div className="<kebab-name> {className}" />`; a hook stub is a no-op (`useDragAndDrop` returns false); `addFilesWithFeedback` stub calls `engine.addFiles(files)`; `pushToast` stub is noop.

### 1.10 Config edits (final)

- `tsconfig.json`: add `"allowImportingTsExtensions": true` (valid because `noEmit: true`).
- `package.json` scripts: add `"test": "node --test \"src/lib/**/*.test.ts\""`.
- `src/app/globals.css`: add the design tokens + grid + utilities from §2.2/§2.3 (B may append afterwards; D never edits this file).

### 1.11 Worktree preparation (coordinator)

Per workstream: `git worktree add ../typescript1-wt-<name> -b feat/<name> <phase0-sha>` (matches existing `typescript1-wt-*` / `feat/*` convention), then `npm ci` inside it. Only C needs `bash scripts/build-wasm.sh`.

## 2. UX/UI concept

### 2.1 Layout

Desktop (>= 880 px):

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ▣ Media Player │ Song Title — Artist                           12 tracks     │ title 34px
├───────────────────────────────────────────────────────┬──────────────────────┤
│ Visualizer  [ Mandelbulb | Warp Tunnel | Neon Plasma ]│ Playlist   [+ Add]   │ toolbar 38px
├───────────────────────────────────────────────────────┤                      ├
│ ● Ready (WebGPU status pill, top-left)                 │ ▶ 1. Artist – Title  │
│                                                       │    3:21           ✕ │
│                WebGPU visualization canvas            │   2. Artist – Title  │
│        (empty state until tracks are added:           │    4:02           ✕ │
│         "Drop audio files anywhere" [Add files])      │   …                  │
│                                                       │                      │
├───────────────────────────────────────────────────────┴──────────────────────┤
│ 0:42 ━━━━━━━━●────────────────────────────────────────────────────── 3:21    │ transport
│  🔀 ⏮  ( ▶ )  ⏹  ⏭   🔁                               🔊 ━━━━━●━━━━  80%      │ 76px
└──────────────────────────────────────────────────────────────────────────────┘
```

Mobile/narrow (< 880 px) — single column, no drawer needed (keeps body `overflow: hidden`):

```
│ title 34px │
│ toolbar 38px (segmented control shrinks to labels) │
│ visualizer min 220px, flex 1 │
│ transport wraps to 2 rows (seek / buttons+volume) │
│ playlist min 160px, max 34vh, internal scroll │
```

Drag-over: fixed full-viewport overlay (`DropOverlay`, pointer-events none) with dashed accent border, blurred blue glass, "Drop audio files to add to the playlist". Shows for any file drag anywhere in the window.

### 2.2 Design tokens (Phase 0 adds to `:root` in `globals.css`)

WMP 11/12 "Now Playing" vibe with a hint of WMP 9/10 chrome: deep navy-black glass frame, blue-steel title/toolbar gradient, silver-blue transport bar, one saturated blue accent.

```css
:root {
  color-scheme: dark;
  --font-ui: "Segoe UI", "Segoe UI Variable Text", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --c-bg: #05070d;
  --c-frame: #0b1424;
  --c-frame-2: #111d33;
  --c-chrome-1: #1d2f52; --c-chrome-2: #2f4a7a; --c-chrome-3: #5377b3;
  --c-silver-1: #dfe6ef; --c-silver-2: #b7c3d3; --c-silver-3: #8595ab;
  --c-accent: #2f7fd6; --c-accent-hi: #6fb6ff; --c-accent-lo: #1b4f8f;
  --c-text: #e8eef7; --c-text-dim: #9fb0c7; --c-text-invert: #0b1424;
  --c-row-hover: rgba(111, 182, 255, 0.12);
  --c-row-selected: #214a86; --c-row-selected-hi: #2e63ad;
  --c-border: rgba(120, 150, 200, 0.28); --c-border-hi: rgba(255, 255, 255, 0.10);
  --c-danger: #ff7b72; --c-warning: #f0c674; --c-ok: #8bd49c;
  --r-sm: 3px; --r-md: 5px; --r-lg: 8px;
  --gap-1: 4px; --gap-2: 8px; --gap-3: 12px; --gap-4: 16px;
  --h-title: 34px; --h-toolbar: 38px; --h-transport: 76px; --w-playlist: 320px;
  --shadow-out: inset 0 1px 0 rgba(255, 255, 255, 0.08), inset 0 -1px 0 rgba(0, 0, 0, 0.45), 0 2px 6px rgba(0, 0, 0, 0.35);
  --shadow-press: inset 0 2px 5px rgba(0, 0, 0, 0.5);
}
html, body { margin: 0; height: 100%; background: var(--c-bg); color: var(--c-text); font-family: var(--font-ui); font-size: 13px; }
body { overflow: hidden; }
* { box-sizing: border-box; }
```

Shared utilities (Phase 0; used by B and D):
- `.wmp-btn` — chrome button: `linear-gradient(#5b78a8, #31496f)`, 1px `#0d1626` border, `--shadow-out`, radius `--r-sm`, 12px bold text, padding `4px 10px`; `:hover` brighter, `:active` `--shadow-press`, `:disabled` 45% opacity, `:focus-visible` 2px `--c-accent-hi` outline offset 2.
- `.wmp-btn--primary` — `linear-gradient(var(--c-accent-hi), var(--c-accent))`.
- `.wmp-panel` — `var(--c-frame)` + 1px `--c-border` border + inner top highlight.
- `.wmp-scroll` — thin scrollbar (8px, `--c-chrome-2` thumb).
- `.sr-only`.

### 2.3 Grid (Phase 0)

```css
.player {
  display: grid; height: 100dvh; overflow: hidden;
  grid-template-columns: minmax(0, 1fr) var(--w-playlist);
  grid-template-rows: var(--h-title) var(--h-toolbar) minmax(0, 1fr) var(--h-transport);
  grid-template-areas: "title title" "toolbar playlist" "visualizer playlist" "transport transport";
}
.player__title { grid-area: title } .player__toolbar { grid-area: toolbar }
.player__visualizer { grid-area: visualizer } .player__playlist { grid-area: playlist }
.player__transport { grid-area: transport }
@media (max-width: 879px) {
  .player {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: var(--h-title) var(--h-toolbar) minmax(220px, 1fr) auto minmax(160px, 34vh);
    grid-template-areas: "title" "toolbar" "visualizer" "transport" "playlist";
  }
}
```

### 2.4 Component visual specs

- TitleBar — `linear-gradient(180deg, var(--c-chrome-3), var(--c-chrome-1))`, bottom border `#0a1222`, 12px text. Left: 16px accent glyph (`music` icon) + "Media Player" (600). Separator `│` dim. Current "Title — Artist" (dim, ellipsis) or "Ready" when empty. Right: "N tracks".
- Toolbar — `linear-gradient(#2a3f6b, #17264a)`, contains a segmented control (`role="radiogroup"`, buttons `role="radio"` + `aria-checked`) with label "Visualizer".
- VisualizerPanel — `position: relative; background: var(--c-frame)`; canvas fills it. Empty state (no tracks): centred `.wmp-panel` glass card with `music` icon, "Drop audio files anywhere", `<AddFilesButton variant="primary" />`, hint "MP3, M4A, AAC, OGG, Opus, WAV, FLAC · files never leave this device".
- TransportBar — `linear-gradient(180deg, var(--c-silver-2), var(--c-silver-3))` with 1px accent line on top; text `--c-text-invert` on silver, buttons dark chrome. Row 1: elapsed (mono, tabular) · seek bar · total. Row 2: left shuffle, repeat; centre prev, play/pause (40px round, accent gradient, 2px white-ish highlight), stop, next; right mute + volume slider + 80%.
- Seek/volume sliders — 6px track `#0a1424` with 1px `#2a3b5c` border; fill `linear-gradient(90deg, var(--c-accent-hi), var(--c-accent))` via `--progress` custom property; 11px silver thumb.
- PlaylistPanel — header "Playlist" + count + `AddFilesButton` + "Clear"; rows 28px, 12px, columns: 22px state icon (▶ or animated equalizer when playing), title (600 when current) + artist (dim), duration (mono), remove button visible on hover/focus. Row states: hover `--c-row-hover`; selected `linear-gradient(var(--c-row-selected-hi), var(--c-row-selected))` + 3px left accent bar. Empty state: icon + "Drop audio files anywhere" + `AddFilesButton`.
- DropOverlay — `position: fixed; inset: 0; z-index: 100; pointer-events: none;` background `rgba(10, 30, 70, 0.55)` + `backdrop-filter: blur(4px)`; inner dashed 3px `--c-accent-hi` border inset 12px; 20px headline. Fade/scale 150 ms on `--visible`.
- Toasts — fixed, bottom `calc(var(--h-transport) + 12px)`, centred, z-index 90; `.toast` dark glass with left colour bar (info accent, error danger); auto-dismiss 4 s; close button; `role="status" aria-live="polite"`.

### 2.5 Interaction flows

| Flow | Behaviour |
|---|---|
| Drag files over window | `dragenter/over` (files only) → overlay visible; `drop` → `addFilesWithFeedback` → tracks appended, overlay hides; `dragleave` to counter 0 hides |
| Add files button | Hidden `<input type="file" multiple accept="audio/*,.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.webm,.flac">`; on change → same add path; input value reset |
| Skipped files | Toast: "Added 3 tracks" and "Skipped 2 files: notes.txt (not an audio file), x.flac (not supported by this browser)" |
| First play | Row click / Enter / Play button → `playTrack`/`play` inside gesture → engine creates AudioContext + graph → sound + visuals react |
| Playlist click | Single click plays the track |
| Track ends | repeat one → replay; repeat all → wrap; shuffle → next unplayed; off → stop at end (status idle, same track selected, position 0) |
| Unplayable track | Toast "Can't play <name>: <reason>", auto-skip to next playable; if none remain, stop |
| Seek | Pointer drag (rAF-throttled `engine.seek`), arrows ±5 s, Home/End; scrubbing shows scrub position |
| Volume/mute | Slider 0–100, mute button, ↑/↓ ±5; persisted in localStorage |
| Mode switch | Segmented control / `V` key → `setMode` → canvas `set_mode`, no reload; 0.5 s fade-in on switch |
| No WebGPU | Existing error panel with retry (restyled); audio keeps working (bridge no-ops) |
| No tracks / paused | Visualizers keep idle animation (Mandelbulb rotates as today; warp tunnel drifts slowly; plasma drifts) |

### 2.6 Accessibility & keyboard

- Transport buttons: `aria-label` ("Play", "Pause", "Stop", "Previous", "Next", "Shuffle", "Repeat: off/all/one", "Mute"/"Unmute"), `aria-pressed` for shuffle/repeat toggles, disabled states when not applicable.
- Seek & volume: `role="slider"`, `aria-valuemin/max/now/text`, focusable, arrow keys.
- Playlist: `role="listbox"` (`id="playlist-list"`, focusable), rows `role="option" aria-selected`; ↑/↓ roving focus, Enter plays, Delete removes.
- Current track changes announced via visually hidden `aria-live="polite"` region (in TitleBar).
- Canvas keeps `role="img"` + descriptive `aria-label` (C updates label per mode).
- Global shortcuts (ignored while focus is in `input, textarea, select, button, a, [contenteditable], [role=slider], [role=listbox], [role=option]`, or with modifier keys): `Space` play/pause · `←/→` seek ∓5 s · `↑/↓` volume ∓5 % · `M` mute · `N`/`P` next/prev · `S` shuffle · `R` repeat cycle · `V` cycle visualizer · `L` focus playlist.

## 3. Audio engine design (workstream A)

### 3.1 Files

`src/lib/audio/engine.ts`, `analysis.ts`, `files.ts`, `format.ts`, `sequencer.ts`, `probe.ts`, and tests `format.test.ts`, `files.test.ts`, `analysis.test.ts`, `sequencer.test.ts`.

Rules: no React imports in `lib/`; no new dependencies; tested modules (`format/files/analysis/sequencer`) use only `import type` (no runtime imports) and erasable-only TS syntax so Node can run them; tests import `./module.ts` with explicit `.ts` extension.

### 3.2 Pure helpers (exact behaviour)

`format.ts`:
- `formatTime(seconds: number): string` → `m:ss` (or `h:mm:ss` above 1 h); non-finite/negative → `"0:00"`.

`files.ts`:
- `AUDIO_EXTENSIONS = new Set(["mp3","m4a","aac","ogg","oga","opus","wav","webm","flac"])`.
- `classifyAudioFile(file: File, canPlay: (mime: string) => string): { ok: true } | { ok: false; reason: string }` — accept when `file.type` starts with `audio/` and `canPlay(type) !== ""`, or when type is empty/unknown and extension is allow-listed; otherwise reason "not an audio file" (no audio type and no audio extension) or "not supported by this browser" (audio type with `canPlay === ""`).
- `parseTrackName(filename: string): { title: string; artist: string | null }` — strip extension; split on first `" - "` into artist/title; strip leading track numbers `^\d{1,2}[\s._-]+`; trim.
- `fileKey(file: File): string` — `${name}|${size}|${lastModified}` for de-duplication (reason "already in the playlist").

`sequencer.ts` — pure decision functions over ids:
- `pickNext(ids, currentId, shuffleBag, repeat, wrap)` → `string | null`. Linear: next index; wraps only when `wrap` (manual next or repeat `all`). Shuffle: next id from bag of unplayed ids; when bag empties: repeat `all` → reshuffle and continue; otherwise `null`. Never repeats until every other id has played.
- `pickPrev(ids, currentId, history, positionSeconds)` → `{ kind: "restart" } | { kind: "id"; id: string }` — position > 3 s → restart; otherwise previous entry in play history (previous index when no history).

`analysis.ts`:
- `createAnalysisState()` holds reusable buffers/envelopes.
- `computeFrame(state, freq: Uint8Array, sampleRate: number, fftSize: number, now: number): AudioAnalysisFrame` (writes into `state.frame`):
  - `binHz = sampleRate / fftSize`; bands bass 20–250 Hz, mid 250–2000 Hz, treble 2000–12000 Hz; each = mean of byte bins / 255 × gain (bass ×1.0, mid ×1.5, treble ×2.5), clamped 0–1.
  - Envelope per band: attack instant, release 2.0/s (`v = max(raw, prev - dt * 2)`); `level = 0.5·bass + 0.3·mid + 0.2·treble`.
  - Beat: slow average `avg += (bass - avg) * dt * 1.5`; trigger when `bass > avg * 1.3 + 0.08 && bass > 0.25 && now - last > 0.18 s` → `beat = 1`, else decays 4/s.
  - Spectrum: 64 log bands from 35 Hz to 16 kHz (`f_i = 35 * (16000/35)^(i/64)`), mean of bins / 255, tilt ×`(0.7 + 1.1 * i/63)`, clamp, `pow(v, 0.8)`. Cache band ranges per `binHz`.
- `decayFrame(state, dt)` — multiplies all values by `exp(-6·dt)` (used while paused until < 0.001).

`probe.ts`:
- `probeDurations(tracks, onDuration(id, seconds))` — queue of temporary `new Audio()` with `preload="metadata"`, max 2 concurrent, resolves on `loadedmetadata` (finite duration only) or `error`; then `src=""; load()`.

### 3.3 Engine (`engine.ts`)

- `class AudioEngineImpl implements AudioEngine`; `getAudioEngine()` memoizes one instance. Constructor touches no DOM (static export prerenders on server); `audio = new Audio()` (`preload = "metadata"`) created lazily on first use on client.
- State in private fields; `snapshot` immutable object replaced only in `emit()` when tracked field changed (required by `useSyncExternalStore`). `subscribe`/`subscribeAnalysis` are stable arrow-function properties backed by Sets.
- Web Audio graph — created exactly once, synchronously inside user gesture (from `play()`/`playTrack()`/`togglePlay()`):
  1. `ctx = new AudioContext()`; if `ctx.state !== "running"` call `ctx.resume()`.
  2. `source = ctx.createMediaElementSource(audio)` — element may only ever be attached to one source node (second throws InvalidStateError), hence singleton.
  3. `analyser = ctx.createAnalyser()` fftSize 2048, smoothingTimeConstant 0.75, minDecibels -85, maxDecibels -20.
  4. `gain = ctx.createGain()`; route source → analyser → gain → ctx.destination. Nothing else connected.
  5. `applyVolume()`: with graph → `gain.gain.value = muted ? 0 : volume` and keep `audio.volume = 1`, `audio.muted = false`; without graph → element volume/muted.
  6. If any step throws → `webAudio = false`, fall back to element volume; playback still works.
- Analysis loop — requestAnimationFrame while playing (and until decayFrame reaches zero after pause/stop). Each tick: getByteFrequencyData → computeFrame → notify analysis listeners. No React state updates.
- Element events: play → status playing + start loop; pause → paused; timeupdate → currentTime; durationchange/loadedmetadata → duration + track duration; ended → sequence; error → map MediaError codes (3 "can't be decoded", 4 "format not supported", 2/1 generic) → error {seq: ++seq, trackId, message}, mark failed, auto-advance to next non-failed track (manual next may retry failed track).
- `play()` → ensureGraph() sync then `audio.play().catch`: NotAllowedError → status idle + error "Playback was blocked — click Play"; AbortError ignore.
- `playTrack(id)` → set src, load(), play() synchronously in gesture; push to play history.
- `stop()` → pause + seek 0 → status idle. `prev()` uses pickPrev with live position.
- `addFiles(files)` → classify + de-dup → Track { id: crypto.randomUUID() ?? fallback, url: URL.createObjectURL(file), … parseTrackName } → append → probeDurations → returns {added, skipped}. If nothing selected yet, select first added track (paused).
- `removeTrack(id)` / `clearPlaylist()`: if current track, detach first (`audio.removeAttribute("src"); audio.load()`), switch to next track (keep playing if it was playing) or idle; then URL.revokeObjectURL. Clear revokes every URL.
- Preferences in localStorage (`player:prefs`): volume, mute, shuffle, repeat (try/catch).

### 3.4 Tests (A)

`npm test` covers: formatTime (0, 201, 3725, negative, NaN), classifyAudioFile (audio MIME, empty MIME + allow-listed extension, .txt, unsupported MIME), parseTrackName ("Artist - Title.mp3", "01 Song.mp3", "Artist - 01 - Title", no artist), computeFrame (band ranges hit right bins, gains/clamps, beat triggers on bass spike with refractory, spectrum length 64 in 0–1), pickNext/pickPrev (linear wrap, end without repeat → null, repeat all wraps, shuffle bag never repeats until exhausted, restart when position > 3 s).

## 4. Visualizer / wgpu design (workstream C)

### 4.1 Files

`wasm/src/lib.rs`, `wasm/src/common.wgsl` (new), `wasm/src/mandelbulb.wgsl` (moved from `shader.wgsl`), `wasm/src/tunnel.wgsl` (new), `wasm/src/plasma.wgsl` (new), `src/components/WgpuCanvas.tsx`, `src/lib/wgpu/loader.ts` (only if needed), `wasm/Cargo.toml` (optional description). `src/lib/wgpu/types.ts` final from Phase 0 — C must make generated `public/wasm/wgpu_game.d.ts` agree.

### 4.2 JS ↔ wasm API (final)

```rust
#[wasm_bindgen]
impl WgpuHandle {
    pub fn set_mode(&mut self, mode: u32);                 // >2 → 0
    pub fn set_audio(&mut self, level: f32, bass: f32, mid: f32, treble: f32, beat: f32);
    pub fn set_spectrum(&mut self, bins: &[f32]);           // copies up to 64, rest zeroed, values clamped
    pub fn set_playing(&mut self, playing: bool);
}
```

All no-ops once stopped (`id` is `None`); clone Rc<RefCell<App>> out of APPS and mutate. Existing start/stop/destroy/is_stopped/free semantics unchanged.

### 4.3 Uniform layout (single buffer, 320 bytes, 16-byte aligned; no storage buffers)

```wgsl
struct Uniforms {                       // offset  size
    resolution: vec2<f32>,              // 0       8   canvas pixels (w, h)
    time: f32,                          // 8       4   seconds since start (never reset by mode switches)
    dt: f32,                            // 12      4   seconds since previous frame, clamped 0..0.1
    audio: vec4<f32>,                   // 16      16  level, bass, mid, treble
    params: vec4<f32>,                  // 32      16  mode, beat, playing(0|1), mode_fade(0..1 over 0.5 s after switch)
    misc: vec4<f32>,                    // 48      16  x = audio-integrated rotation (+= dt*level); y = ∫mid dt (post-plan Julia, §4.8)
    spectrum: array<vec4<f32>, 16>,     // 64      256 64 log bins (bin i = spectrum[i/4][i%4])
};                                      // total 320
@group(0) @binding(0) var<uniform> u: Uniforms;
```

Rust packs `[u8; 320]` little-endian per frame with `put_f32(bytes, offset, v)` helper (no bytemuck), then one queue.write_buffer. Buffer size 320, usage UNIFORM | COPY_DST. Mandelbulb keeps look: aspect = resolution.x / max(resolution.y, 1.0); zero audio reduces to current formulas.

### 4.4 Pipelines & mode switching (no restart)

- One shader module: `const SHADER_SRC: &str = concat!(include_str!("common.wgsl"), include_str!("mandelbulb.wgsl"), include_str!("tunnel.wgsl"), include_str!("plasma.wgsl"));` (post-plan: `julia.wgsl` appended — see §4.8).
- Explicit BindGroupLayout (binding 0, FRAGMENT, Buffer { ty: Uniform, has_dynamic_offset: false, min_binding_size: None }) → PipelineLayoutDescriptor { label, bind_group_layouts: &[&bgl], push_constant_ranges: &[] } → four RenderPipelines (Julia added post-plan, §4.8) sharing vertex entry vs_main with fragment entry points fs_mandelbulb, fs_tunnel, fs_plasma, fs_julia.
- App gains pipelines: Vec<RenderPipeline>, mode: usize, mode_time: f32, audio: [f32; 4], beat: f32, playing: bool, spectrum: [f32; 64], beat_energy: f32, last_ts_ms: Option<f64>; render() uses &self.pipelines[self.mode]. set_mode sets mode and mode_time = 0 (→ params.w fade-in).
- Keep everything else: sync_size DPR/resize (clamp DPR <= 2 perf guard), surface error handling, device-loss callback, RAF closure via Weak, stop_app.
- Naming rule for concatenated module: common.wgsl owns Uniforms, u, VsOut, vs_main, tonemap, backdrop(uv, aspect, glow), hash21, value_noise, fbm, palette. Mode files prefix private helpers/constants: bulb_*/BULB_, tunnel_*/TUNNEL_, plasma_*/PLASMA_, julia_*/JULIA_. Remove Mandelbulb's own tonemap/background (use common's, rename background → bulb_background if kept).

### 4.5 Modes

0 · Mandelbulb (existing, now reactive; identical when audio = 0):
- Rotation: rotate_y(p, u.time * OBJECT_SPIN_SPEED + u.misc.x * 0.6).
- Scale pulse: divide domain point by 1.0 + 0.06 * u.audio.y (bass).
- Camera push-in on beat: fit_distance * (1.0 - 0.03 * u.params.y).
- Rim intensity × (1 + 1.5 * u.audio.w), background glow × (1 + 2.0 * beat), body colour shifted toward vec3(0.3, 0.6, 1.0) by 0.35 * u.audio.z.

1 · Warp Tunnel (fs_tunnel):
- Polar tunnel flow: depth z = depth_scale / r + advance, where advance = time * idle_speed + misc.x * level_speed + misc.y * mid_speed (∫level / ∫mid), and depth_scale grows with bass + beat (zoom rush). Idle drifts slowly.
- Perspective ring gates (primary + dimmer mid-cell rings) and 24 radial wall struts, anti-aliased with analytic pixel footprints and faded before the vanishing point to avoid moiré. Beat/bass pulse ring & wall brightness; the 32-sample smooth angular spectrum lights wall panels and tints ring colours (cyan/blue/magenta/gold).
- Star streaks (two polar layers) twinkle and stretch with treble/level; glowing vanishing-point core (white centre + tinted halo + horizontal flare) flashes on beat/bass; camera sways and banks slightly.

2 · Neon Plasma (fs_plasma):
- Domain-warped fbm: q = fbm(p + t), r = fbm(p + 2q …), f = fbm(p + 1.6r); warp strength × (1 + 1.2 * bass), time offset + 0.25 * level, hue offset + 0.3 * mid, brightness × (1 + 0.8 * beat). Cosine palette palette(f). Idle → slow drift.

3 · Julia (post-plan, `fs_julia`) — transposed from `audiovisualizer`; see §4.8 and [`julia-visualizer.md`](julia-visualizer.md).

All modes: vignette → tonemap → multiply by smoothstep(0, 1, u.params.w) → vec4(col, 1). (Post-plan exception: Julia does sRGB→linear palette decode then mode fade only, with no tonemap or vignette — see §4.8.)

### 4.6 JS integration (WgpuCanvas.tsx)

- Props { mode?: VisualizerModeId; className?: string }; keep existing queue/StrictMode lifecycle, store live handle in handleRef in addition to cleanup closure.
- Effect [mode, status]: when status.kind === "ready" and handle not stopped → handle.set_mode(mode).
- Effect [status] (ready only): engine = getAudioEngine(); handle.set_playing(engine.snapshot.status === "playing"); subscribe engine.subscribeAnalysis(frame => handle.set_audio(...); handle.set_spectrum(frame.spectrum)) (guarded by is_stopped); subscribe engine.subscribe to push set_playing on status changes; unsubscribe both on cleanup.
- Update canvas aria-label per mode; HUD/error markup unchanged. Visualizer keeps rendering when idle/paused.

### 4.7 Performance notes

Mandelbulb cost unchanged (96 steps, AO, shadows); warp tunnel/plasma cheap. DPR clamp <= 2; rAF pauses in hidden tabs automatically; one 320-byte write per frame; two JS→wasm calls per audio frame. Julia (post-plan) adds a per-pixel escape-time loop capped at 96 iterations; see §4.8.

### 4.8 Post-plan update: Julia (mode 3)

After the original three visualizers were planned, a fourth mode is added: **3 · Julia**, an audio-reactive escape-time Julia set fractal transposed from `~/vsc/audiovisualizer` (`audiovis/fractal_gpu.py` compute shader + `fractal.py` dynamics, defaults from `fractal_settings.json`). The full living spec (math, palette, audio-reactive dynamics, tunables, source→player differences) is [`julia-visualizer.md`](julia-visualizer.md).

- **Shader:** `wasm/src/julia.wgsl` defines `fs_julia`, appended to `SHADER_SRC` and `MODE_ENTRY_POINTS` as mode id **3**. It is a fragment shader on the shared full-screen triangle (no compute pass, storage buffer or readback) using the shared 320-byte uniform; no storage buffers or limit changes.
- **Tunables:** source defaults (`max_iter` 96, `color_spread` 0.6, `orbit_speed` 3.0, `bass_zoom` 0.8, `radius_scale` 1.1) become `JULIA_*` constants at the top of `julia.wgsl`; no CPU auto-quality/resolution scaling or settings panel is ported. Source `impact` maps to the engine's `beat` (`u.params.y`). Zoom and hue use the engine-smoothed bands directly (no extra lag accumulator).
- **Uniforms:** Rust packs a second integrator, `misc.y = ∫mid dt` (`mid_rot`, offset 52 in the existing 320-byte uniform; `misc.x = ∫level dt` remains for Mandelbulb), so Julia's orbit phase reproduces the source's exact integral; no uniform size or layout change.
- **Output/colour:** Julia does an exact piecewise sRGB→linear decode of the display-referred HSV palette/interior colour, applies only the 0.5 s mode fade (`* smoothstep(0, 1, u.params.w)`), and skips the shared tonemap/vignette tail of modes 0–2 to preserve the source look; the sRGB target re-encodes on write.
- **Mode wiring/UI:** `src/lib/visualizer/modes.ts` adds `{ id: 3, key: "julia", label: "Julia" }` to `VISUALIZER_MODES`; `set_mode` accepts 3 (out-of-range still falls back to 0); HUD title and canvas ARIA label gain a Julia entry; the toolbar segmented control and responsive layout accommodate the fourth option; `V` cycles all four modes. Modes 0–2 are unchanged.
- **Verification:** build with `npm run build:wasm`, then `npm run check`; visual parity and audio reactivity are a manual browser check in a WebGPU-capable browser.

### 4.9 Post-plan update: visualizer status box and developer settings

Agreed follow-up to the UX/UI concept in §2.4/§2.6. The full living spec (states, gating, shortcut table, placement, responsive hiding, accessibility, persistence keys, verification) is [`visualizer-overlay-dev.md`](visualizer-overlay-dev.md); the plan above is kept intact.

- **Status box replaces the HUD pill.** Remove the old rounded/blurred `header.hud` pill (mode title + `Ready` status) from over the visualizer. In its place render a small sharp-edged translucent status box — no `border-radius`, no `backdrop-filter` blur, no soft glow or shadow. When the WebGPU renderer is ready, the box shows only a tiny flat square status indicator plus a screen-reader `role="status"` announcement ("Visualizer ready"). While loading or unavailable it shows short text (`Loading…` / `Unavailable`) in the same sharp translucent box. The existing `.error-panel` with retry remains unchanged for WebGPU failures.
- **Developer settings gating.** Developer settings are enabled when `NODE_ENV !== "production"` (dev server / Docker dev) by default, or when the URL has `?dev=1`, or when `localStorage` key `player:dev` is `"1"`. `Ctrl+D` (or `Cmd+D` on macOS) toggles the developer settings panel and, if dev settings are currently off, enables them and persists `player:dev`; it is ignored while typing in an input/textarea/select/contenteditable, calls `preventDefault()` when handled, and `Escape` closes the panel. The "Status box" show/hide toggle inside the panel is persisted.
- **Dev button + popover.** When enabled, a small camera-controller-style sharp translucent square button (~24–28px, inline SVG icon) sits bottom-right inside the visualizer. Clicking it or pressing `Ctrl+D` toggles a small sharp-edged dev-settings popover anchored near the button. Contents: current visualizer mode, canvas size / drawing-buffer pixels / DPR, WebGPU status, FPS estimate, a persisted "Status box" show/hide toggle, and the hint "Ctrl+D to toggle".
- **Responsive hiding.** Both the dev button and popover are hidden in compact/embed layouts (`max-width: 520px` or `max-height: 520px`), along with the compact-layout rules in `globals.css`.
- **Files.** `src/components/WgpuCanvas.tsx`, `src/app/globals.css` (`.hud*` styling replaced with the sharp status box), and new `src/components/wgpu/**` components. Docs: `README.md` and this `docs/lms/` spec set.

## 5. Workstreams, ownership and briefs

| Workstream (branch) | Owns (may create/edit) | Must not edit |
|---|---|---|
| A · audio engine (feat/audio-engine) | src/lib/audio/{engine,analysis,files,format,sequencer,probe}.ts, src/lib/audio/*.test.ts | everything else (types.ts/usePlayer.ts final) |
| B · chrome & transport (feat/player-chrome) | player/{TitleBar,Toolbar,VisualizerPanel,TransportBar}.tsx + matching .css, player/useKeyboardShortcuts.ts, src/app/globals.css (append-only after Phase 0, restyle .wgpu*/.hud*/.error-panel*), src/app/layout.tsx (metadata) | WgpuCanvas.tsx, lib/**, D's files, PlayerShell.tsx, icons.tsx |
| C · visualizer (feat/visualizer-modes) | wasm/**, src/components/WgpuCanvas.tsx, src/lib/wgpu/loader.ts | lib/wgpu/types.ts (final), lib/audio/**, all UI components, CSS |
| D · playlist & intake (feat/playlist-intake) | player/{PlaylistPanel,AddFilesButton,DropOverlay,Toasts}.tsx + .css, player/{useDragAndDrop,addFiles,toastStore}.ts | globals.css, B's files, lib/**, PlayerShell.tsx, icons.tsx |

Common rules for every subagent: work only in your worktree/branch; no `npm install`, no dependency changes, no edits to package.json/lockfiles; commit in order listed with one concern per commit; run npm run lint, npm run typecheck, npm run build before finishing (C also bash scripts/build-wasm.sh; A also npm test); ESLint warnings zero; no any; existing code style (named exports for player components, BEM-ish class names, plain CSS, no images/fonts).

Per-agent briefs:
- A: implement §3 exactly against AudioEngine interface; keep getAudioEngine() signature; SSR-safe constructor; StrictMode-safe singleton; write tests listed in §3.4; verify npm test passes.
- B: implement §2 for TitleBar, Toolbar (segmented VisualizerModeId control bound to VISUALIZER_MODES), VisualizerPanel (wraps `<WgpuCanvas className="visualizer__canvas" mode={mode} />` + empty state with AddFilesButton), TransportBar (seek/volume sliders per §2.4/§2.6, progress via rAF loop reading engine.position writing --progress directly to DOM, time labels via state at <= 4 Hz), useKeyboardShortcuts (table in §2.6); restyle .hud/.error-panel to WMP theme in globals.css; update layout.tsx metadata ("Media Player — local audio player with WebGPU visualizers").
- C: implement §4; keep start/stop lifecycle byte-for-byte in spirit; build wasm and diff public/wasm/wgpu_game.d.ts against src/lib/wgpu/types.ts.
- D: implement PlaylistPanel/AddFilesButton/DropOverlay/Toasts/useDragAndDrop/addFilesWithFeedback (window-level capture listeners for dragenter/dragover/dragleave/drop with enter/leave counter, only for dataTransfer.types containing "Files", preventDefault() on dragover and drop, reset on drop/dragend/relatedTarget === null); toasts for skipped files and every new snapshot.error.seq; addFilesWithFeedback = engine.addFiles + toasts.

## 6. Merge order, commits, acceptance, gates

Merge order: A → C → B → D (file lists disjoint, any order works; A first gives real audio for manual checks, C second so B/D land on final canvas). After each merge on main: `npm run lint && npm run typecheck && npm test && npm run build` (after C also `bash scripts/build-wasm.sh` first). Coordinator note: do NOT delete worktrees/branches without owner go-ahead — leave them in place after merge.

Commit breakdown:
- A: `feat(audio): add pure helpers for file intake, formatting, sequencing and analysis` (with tests) → `feat(audio): implement AudioEngine playback, object-URL lifecycle and sequencing` → `feat(audio): add Web Audio analyser graph and audio-reactive frames`
- B: `feat(ui): add WMP design tokens, layout grid and chrome utilities` (if Phase 0 left anything) → `feat(ui): add title bar, visualizer toolbar and panel` → `feat(ui): add transport bar with seek and volume` → `feat(ui): add player keyboard shortcuts` → `chore(ui): update page metadata`
- C: `feat(wasm): extend uniforms with time/dt/audio/params/spectrum and explicit bind group layout` → `feat(wasm): add Warp Tunnel and Neon Plasma modes with set_mode/set_audio/set_spectrum` → `feat(ui): wire mode switching and audio frames into WgpuCanvas`
- D: `feat(ui): add toast store and Toasts component` → `feat(ui): add playlist panel with add, clear and remove` → `feat(ui): add window drag-and-drop with drop overlay`
- Coordinator final: `docs: document the audio player and visualizers` (README: usage, formats, shortcuts, npm test).

Acceptance criteria:
- A: npm test green; typecheck/lint/build green; adding files creates tracks, first selected; play/pause/stop/next/prev/seek/volume/mute/shuffle/repeat per §2.5; unplayable file → error + auto-skip; remove/clear revokes URLs (no blob leaks); no double audio (one MediaElementSource); works when Web Audio unavailable.
- B: layout matches §2.1 at 1280 px and 390 px; all controls keyboard-operable with ARIA; seek bar smooth (60 fps) without re-rendering whole tree; shortcuts per table ignored while typing/focused on controls; metadata updated; .hud/.error-panel restyled and functional.
- C: build-wasm + next build green; all four modes (including post-plan Julia, §4.8) switch instantly without reload/restart; Mandelbulb looks unchanged when idle and reacts when playing; Warp Tunnel and Neon Plasma render at 60 fps on laptop GPU; device-loss/resize/basePath preserved; generated d.ts matches types.ts.
- D: drag over any part of window shows overlay; drop adds tracks and hides it; dropping non-audio only shows toast (never navigates away); Add files opens picker multi-select; playlist click plays; remove/clear work; toasts auto-dismiss and announce errors.

Gates: `npm run lint`, `npm run typecheck`, `npm run build`, `bash scripts/build-wasm.sh` (C), `npm test` (A). No automated browser test: real audio, WebGPU, drag-and-drop and layout verified by coordinator/user in a WebGPU browser against checklist (Docker dev stack on port 3001 or `npm run dev`): page shows Ready; add 2 MP3s + 1 TXT (toast); click row → plays, visuals react; Space/←/→/↑/↓/M/N/P/S/R/V/L; seek/volume/mute; all four modes (including Julia, §4.8); shuffle/repeat; remove/clear; resize to 390 px; WebGPU-disabled run still plays audio; console clean.

## 7. Risks / edge cases / decisions

- Second createMediaElementSource throws (StrictMode, remounts) → singleton engine + single lazily created element; graph created once. Decided.
- Autoplay policy / silent audio after routing through suspended context → create/resume context synchronously inside play gesture; handle NotAllowedError with toast. Decided.
- Element volume affecting analyser (browser-dependent) → analyser before GainNode; element volume stays 1 when graph exists. Decided.
- iOS: element volume read-only → GainNode path gives working volume; play() must be called synchronously from gesture (no await before it). Keep.
- Storage buffers unavailable under current device limits → uniform-only design; do not raise limits. Decided.
- Mandelbulb perf on hi-DPI → DPR clamp <= 2 (small behavior change, recommended).
- Worktrees lack node_modules/wasm cache → coordinator runs npm ci per worktree; only C builds wasm (cargo check for fast loops).
- Fake window controls (minimize/maximize/close) → omit; they would be non-functional.
- ID3 metadata / Media Session / folder drops → out of scope (filename parsing agreed fallback).
- Open defaults chosen: playlist single-click plays; 4 visualizer modes (Julia added post-plan, §4.8); V cycles modes; preferences persisted in localStorage.
