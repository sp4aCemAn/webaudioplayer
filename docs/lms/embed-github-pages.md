# GitHub Pages hosting + iframe embed compatibility (living spec)

| Field | Value |
|---|---|
| Status | Living spec — branch `feat/embed-gh-pages` (based on `main` @ `413dd63`); Pages workflow fixed on `feat/pages-fix` (based on `main` @ `a90fdff`) |
| Scope | Static-export hosting on GitHub Pages (project site / custom domain), cross-origin iframe embedding under the personal site's opaque-origin sandbox, `.github/workflows/nextjs.yml`, `README.md` |
| Related docs | [`audio-player.md`](audio-player.md), [`julia-visualizer.md`](julia-visualizer.md), [`visualizer-overlay-dev.md`](visualizer-overlay-dev.md) |

This page records the hosting decision, the required iframe contract, browser-verified behavior
(including what works and what does not), and site-side follow-ups. The personal site
(`~/vsc/site`) is **not** edited by this workstream.

## 1. Decision: stay in this repo, host on GitHub Pages as its own origin

The app is deployed as a **static export** from `sp4aCemAn/webaudioplayer` to GitHub Pages,
separate from the personal site (`sp4aceman.com`). The personal site embeds the Pages URL
in a cross-origin iframe on `/coolstuff` (Option B: separate origin). No server runtime is
required: `next.config.ts` uses `output: "export"`, `trailingSlash: true`, and optional `basePath`
from `NEXT_PUBLIC_BASE_PATH`.

Pages target (project site, no custom domain):

- Public URL: `https://sp4aCemAn.github.io/webaudioplayer/`
- `base_path` output / built asset prefix: `/webaudioplayer`
- Remote: `git@github:sp4aCemAn/webaudioplayer.git` (app repo; the personal site repo
  `git@github:sp4aCemAn/site.git` is separate and must not receive this workflow).

### Root cause of the first failed deploy (run #1 on `main` @ `a90fdff`)

The run failed at **Setup Pages** (`actions/configure-pages@v5`) with:
`Get Pages site failed. Please verify that the repository has Pages enabled and configured to
build using GitHub Actions, or consider exploring the enablement parameter for this action.
Error: Not Found`. The repo had no Pages site (`GET /repos/sp4aCemAn/webaudioplayer/pages` →
404; `https://sp4aCemAn.github.io/webaudioplayer/` → 404), and the workflow did not pass
`enablement: true`. Even with `enablement: true`, `GITHUB_TOKEN` cannot create a Pages site;
`configure-pages` requires a non-`GITHUB_TOKEN` token (PAT with `repo` or `pages: write`, or a
GitHub App with `administration: write` + `pages: write`). This was a repository-setting/token
gap, not a YAML syntax or Next build problem. Deploy step was skipped.

## 2. GitHub Pages base path and workflow

`next.config.ts` strips trailing slashes from `NEXT_PUBLIC_BASE_PATH` and passes it to Next's
`basePath`. `src/lib/wgpu/loader.ts` reads the same literal `process.env.NEXT_PUBLIC_BASE_PATH`
at build time and loads:

- `<basePath>/wasm/wgpu_game.js` (classic script)
- `<basePath>/wasm/wgpu_game_bg.wasm` (fetched by wasm-bindgen)

`.github/workflows/nextjs.yml` uses `actions/configure-pages@v6` and feeds its **`base_path`
output** into `NEXT_PUBLIC_BASE_PATH` for `npm run build`. `configure-pages` derives that output
from the repository's actual Pages site URL (`siteUrl.pathname`, trailing slash removed):

| Pages setup | `base_path` output | Built asset URLs | Public URL |
| --- | --- | --- | --- |
| Project site (no custom domain) | `/<repo>` (`/webaudioplayer`) | `/<repo>/_next/...`, `/<repo>/wasm/...` | `https://<owner>.github.io/<repo>/` |
| Custom domain configured in **Settings → Pages** | `""` | `/_next/...`, `/wasm/...` | `https://<custom-domain>/` |

Workflow state on `feat/pages-fix`:

- Node-24 action majors: `actions/checkout@v7`, `actions/setup-node@v7`,
  `actions/cache@v6`, `actions/configure-pages@v6`, `actions/upload-pages-artifact@v5`,
  `actions/deploy-pages@v5` (the earlier `configure-pages@v5` / `checkout@v4` /
  `setup-node@v4` were forced onto Node 24 with a deprecation warning). `upload-pages-artifact@v5`
  excludes hidden files by default; the export has none that matter (Actions artifact deployments
  are not Jekyll-processed, so no `.nojekyll` is required).
- `configure-pages` now passes `enablement: true` and
  `token: ${{ secrets.PAGES_TOKEN || github.token }}`. Without a `PAGES_TOKEN` secret, enable
  **Settings → Pages → Build and deployment → Source: GitHub Actions** manually once; with the
  secret, the workflow creates the Pages site (`build_type: workflow`) on its first run.
- Did not pass `with: base_path: ""` or `static_site_generator: next`: `base_path` is an output,
  and the `next` generator only understands `next.config.js`/`.cjs`/`.mjs`, so it would create a
  conflicting `next.config.js` beside `next.config.ts`.
- Kept `npm run build:wasm` before `npm run build` and `upload-pages-artifact@v5` uploading `./out`
  (static export root: `index.html`, `404.html`, `_next/static/...`, `wasm/...`).

Deployment prerequisites: enable **Settings → Pages → Build and deployment → Source: GitHub
Actions** in the repository (or provide a `PAGES_TOKEN` repository secret as above). For a custom
domain later, configure it in **Settings → Pages** (and DNS); no workflow edit is needed because
the `base_path` output becomes `""`.

## 3. Embed contract for the personal site

The personal site's `/coolstuff` page renders unknown https frames through
`src/components/text/gridEmbed.tsx` (`kind="frame"`), with `resolveEmbed`
(`src/components/text/embedUrl.ts`) accepting only `https://` URLs with no explicit port. The
current frame markup (read-only inspection) is:

```html
<iframe
  src="https://<owner>.github.io/<repo>/"
  title="..."
  style="position: absolute; ...; border: 0"
  loading="lazy"
  referrerPolicy="strict-origin-when-cross-origin"
  sandbox="allow-scripts allow-popups"
/>
```

There is **no `allow` attribute** and **no `allow-same-origin`**; the frame runs in an opaque
origin (`Origin: null`).

### Exact attributes required (verified in Chrome 158)

| Attribute | Required? | Notes |
| --- | --- | --- |
| `sandbox="allow-scripts allow-popups"` | **Yes, current site value works as-is** | `allow-scripts` is required for Next hydration and wasm. `allow-popups` is not used by the app but the site already includes it. Keep the frame opaque (no `allow-same-origin`). |
| `sandbox="allow-same-origin"` | **No — do not add** | Not needed on GitHub Pages. Adding it weakens the site's intentional opaque-origin sandbox (the cross-origin frame would keep its own origin and gain storage/same-origin fetch privileges). The only app benefit is persistent `localStorage` prefs/dev flag. |
| `allow="webgpu"` | **No** | Tested without any `allow` attribute: WebGPU initialized and the visualizer reached ready in the cross-origin, opaque-sandboxed iframe. `allow="webgpu"` made no observable difference in Chrome 158. |
| `allow="autoplay"` | **No** | Clicking a track inside the frame (user gesture) played audio and started a running `AudioContext` under strict autoplay policy (`--autoplay-policy=document-user-activation-required`) with no `allow` attr. Auto-advance to the next track after the initial click also worked without `allow="autoplay"`. |
| `allow="webgpu; autoplay"` | Optional, harmless | Tested with identical passing results. Can be added as defensive future-proofing if browser Permissions-Policy behavior for WebGPU changes, but it is **not required** and is not a blocker for the site. |
| `allow-same-origin` + no sandbox | Not recommended | Both work (localStorage accessible), but remove the site's isolation. No need for them with GitHub Pages hosting. |

### Hard hosting requirement for the opaque sandbox: CORS on wasm

Because the iframe is opaque-origin, wasm-bindgen's `fetch('<base>/wasm/wgpu_game_bg.wasm')`
sends `Origin: null` and must pass CORS. **GitHub Pages sends
`Access-Control-Allow-Origin: *` on content responses** (verified against live Pages sites,
including `.wasm`-capable static content and a custom-domain Pages site), so the fetch succeeds
there. The classic `<script>` tag for `wgpu_game.js` loads regardless; only the `.wasm` fetch
needs the header.

If the same export is later self-hosted behind the Docker nginx image (which does not currently
send `Access-Control-Allow-Origin`) and embedded in the site's opaque sandbox, the wasm fetch fails
with a CORS error (tested; app displays `Unable to start WebGPU / Failed to fetch`). In that case
either add `Access-Control-Allow-Origin: *` to the static host's responses (and do not add
`X-Frame-Options`/CSP `frame-ancestors` blocking the site) or relax the iframe sandbox with
`allow-same-origin`. Neither is needed for GitHub Pages.

### GitHub Pages framing/CORS headers (observed live)

`curl -I` checks (with `Origin: null` and normal requests) against `https://pages.github.com/`,
`https://octocat.github.io/` (+ its CSS asset), and the custom-domain Pages site
`https://sp4aceman.com/` showed:

- `access-control-allow-origin: *` on content responses (`text/html`, `text/css`, etc.).
- **No** `X-Frame-Options` header.
- **No** `Content-Security-Policy` header on content responses (GitHub's generic 404 response has
  `content-security-policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'`,
  with no `frame-ancestors`, so it does not block framing).
- `content-type` for `.wasm` is expected to be `application/wasm` (GitHub Pages serves static
  files by extension); verify live after the first deploy.

These are GitHub Pages platform behaviors, not properties this repo controls; re-check with
`curl -I` after deploying (see checklist).

## 4. Browser test results

Environment: macOS, headless Google Chrome **158.0.8127.108**, local origins A (app build) and B
(parent page, different port = different origin) served by throwaway Node HTTP servers in a temp
directory (no repo deps changed). The app build was production (`npm run build` output). Headless
flags for the minimal run: `--no-sandbox --mute-audio
--autoplay-policy=document-user-activation-required --use-angle=metal`. A second run added
`--enable-unsafe-webgpu --enable-features=WebGPU` with identical outcomes. Audio checks used a
generated 4-second WAV (and a 3-second WAV for auto-advance).

### Root build, parent origin B, `access-control-allow-origin: *` (GitHub Pages emulation)

All rows passed hydration (switching to the Julia mode button updated `aria-checked` and the
canvas `aria-label`), file intake via `<input type=file>` (1 track added), playback via real click
on `.playlist-row` (button switched to Pause, elapsed advanced `0:01` → `0:02`,
`HTMLAudioElement.paused === false`, `readyState === 4`, `play()` resolved), running
`AudioContext`, no console errors/warnings, no page errors, no failed requests/404s.

| Case | `sandbox` | `allow` | Next JS/chunks | wasm fetch | WebGPU | Audio (click) | `localStorage` | Dev settings | Console errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Site current (opaque) | `allow-scripts allow-popups` | omitted | ✅ 9 JS/chunk resources hydrated | ✅ `/wasm/wgpu_game.js` + `.wasm` | ✅ ready | ✅ | blocked (`SecurityError`, caught) | hidden (prod) | none |
| Site + `allow="webgpu; autoplay"` | `allow-scripts allow-popups` | `webgpu; autoplay` | ✅ | ✅ | ✅ ready | ✅ | blocked (caught) | hidden | none |
| Site + `allow="autoplay"` | `allow-scripts allow-popups` | `autoplay` | ✅ | ✅ | ✅ ready | ✅ | blocked (caught) | hidden | none |
| Site + `allow="webgpu"` | `allow-scripts allow-popups` | `webgpu` | ✅ | ✅ | ✅ ready | ✅ | blocked (caught) | hidden | none |
| Sandbox + same-origin | `allow-scripts allow-popups allow-same-origin` | omitted | ✅ | ✅ | ✅ ready | ✅ | accessible | hidden | none |
| No sandbox (cross-origin baseline) | omitted | omitted | ✅ | ✅ | ✅ ready | ✅ | accessible | hidden | none |
| Site current, compact 480×270 | `allow-scripts allow-popups` | omitted | ✅ | ✅ | ✅ ready | ✅ | blocked (caught) | hidden | none |
| Site + `allow="webgpu; autoplay"`, compact 480×270 | `allow-scripts allow-popups` | `webgpu; autoplay` | ✅ | ✅ | ✅ ready | ✅ | blocked (caught) | hidden | none |
| No sandbox, compact 480×270 | omitted | omitted | ✅ | ✅ | ✅ ready | ✅ | accessible | hidden | none |

Additional checks with the site's opaque sandbox (with ACAO) on the root build:

- **Real file chooser:** clicking the visible Add files button opened the browser file chooser
  (`isMultiple === true`), accepting two WAVs added both rows; no console errors.
- **Opaque `localStorage`:** direct `localStorage.setItem` throws `SecurityError`, but the app's
  `useDevSettings`/engine pref reads/writes are wrapped in `try/catch`; no uncaught errors surfaced
  and playback/preferences work in-memory for the session (not persisted).
- **Auto-advance:** playing the 4s track through its end advanced to the 3s track and kept playing
  without a new gesture, both with no `allow` and with `allow="autoplay"`.
- **Dev settings in production:** `.dev-toggle` is not rendered (hidden by default and in compact).
  With `?dev=1` inside the opaque sandbox, the 26×26 dev toggle renders and opens the dev panel
  (persisting `player:dev` fails silently due to storage block).
- **WebGPU/allow observations:** WebGPU worked in the opaque sandbox without any `allow`
  attribute; `document.featurePolicy.allowsFeature('webgpu')` reported `false` even in working
  contexts, and a direct-page response with `Permissions-Policy: webgpu=()` still reached
  WebGPU ready in Chrome 158. Treat Permissions-Policy behavior as empirical for this browser
  build; keep the optional `allow="webgpu; autoplay"` recommendation if defense-in-depth for
  future Chrome policy changes is desired.

### Root build, no ACAO header (plain local static server, NOT GitHub Pages)

With the same site sandbox (`sandbox="allow-scripts allow-popups"`, no `allow`) and **no**
`Access-Control-Allow-Origin` header on the local app server:

- Next JS chunks/CSS loaded and hydrated; file intake and audio playback still worked; no uncaught
  page errors.
- **WebGPU failed**: console errors `Access to fetch at '.../wasm/wgpu_game_bg.wasm' from origin
  'null' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header...` and
  `Failed to load resource: net::ERR_FAILED`; canvas showed `Unavailable` plus the error panel
  `Unable to start WebGPU / Failed to fetch`.
- Adding `allow="webgpu; autoplay"`, `allow="autoplay"`, or `allow="webgpu"` did **not** fix it
  (the failure is CORS, not Permissions-Policy).
- `allow-same-origin` or no sandbox fixed it because the wasm fetch became same-origin (available
  in our server harness), but that is not needed on GitHub Pages because of ACAO `*`.

### Subpath build (`NEXT_PUBLIC_BASE_PATH=/webaudioplayer`; earlier browser matrix used `/wgpu-game`)

Built with `npm run build:wasm` then `NEXT_PUBLIC_BASE_PATH=/webaudioplayer npm run build`, served
from `out/` only under `/webaudioplayer/` (any request outside `/webaudioplayer/` returned 404).
Verified on `feat/pages-fix`: `out/index.html` asset `href`/`src` are prefixed
`/webaudioplayer/_next/...`, every referenced chunk resolves under `/webaudioplayer/`, wasm loader
chunk contains the inlined `"/webaudioplayer"` prefix and `/wasm/wgpu_game.js` +
`/wasm/wgpu_game_bg.wasm` resolve (200, `application/wasm`), and `out/404.html` resolves. (The
same export layout and relative paths were used in the browser matrix below, which was run with
`/wgpu-game` before the repo was named `webaudioplayer`.)

Exact same cross-origin sandbox harness with ACAO `*` and minimal GPU flags:

| Case at `/wgpu-game/` | Result |
| --- | --- |
| Site current opaque sandbox, 960×640 | ✅ All JS/CSS loaded from `/wgpu-game/_next/...`, wasm script + binary from `/wgpu-game/wasm/...`, WebGPU ready, file intake, audio playback `0:01`→`0:02`, `SecurityError` localStorage caught, no 404s/console errors |
| Site + `allow="webgpu; autoplay"`, 960×640 | ✅ same |
| No sandbox cross-origin baseline, 960×640 | ✅ same; localStorage accessible |
| Site current opaque sandbox, compact 480×270 | ✅ same; canvas 480×182, compact drawer/row click playback works, no errors |
| No sandbox compact 480×270 | ✅ same |

No resource request escaped the subpath; no 404s or failed requests.

Inspection of `out/` contents (both builds): `index.html`, `404.html`, `_next/static/chunks/*`
(JS + CSS), `wasm/wgpu_game.js`, `wasm/wgpu_game_bg.wasm` (plus `.d.ts` files). Generated
`out/`, `.next/`, `public/wasm/`, `wasm/target/` stay gitignored/uncommitted.

## 5. Compact / embed behavior notes

- Compact layout triggers at `max-width: 520px` or `max-height: 520px` (the site's 16:9
  `GridEmbed` frame at ~54 columns typically lands in this range). Layout works down to 240×180
  (existing coverage); browser tests above verified 480×270 embedded cross-origin in opaque
  sandbox: playlist toggle opens the drawer, file upload and row click playback work, dev
  settings stay hidden in production.
- The visualizer status box is hidden when ready (ready exposes screen-reader text
  "Visualizer ready" only); failures show `Unavailable` + the error panel; no reliance on
  `localStorage` for the visualizer or playback to function.
- Audio uses in-memory object URLs (`blob:null/...` in opaque sandbox) and does not upload files;
  nothing in the app needs network access beyond its own origin's static assets.

## 6. Site-side follow-ups (NOT applied — personal site is read-only here)

1. **Update the `coolProjects` entry** in `~/vsc/site/src/data/siteConfig.ts` (currently a
   placeholder with `url: "https://example.com/"`) to the real GitHub Pages project-site URL once
   the app repo/Pages site exists, e.g. `https://<owner>.github.io/<repo>/` (for example
   `https://sp4aCemAn.github.io/webaudioplayer/`). Requirements: `https://`, no explicit port, and the
   trailing slash is fine — `resolveEmbed(..., 'frame')` accepts this URL as-is.
2. **No iframe attribute change is required** for GitHub Pages: the current `GridEmbed` frame
   (`sandbox="allow-scripts allow-popups"`, `loading="lazy"`,
   `referrerPolicy="strict-origin-when-cross-origin"`, no `allow`, no `allow-same-origin`) works in
   tested Chrome. Optionally add `allow="autoplay; webgpu"` for future-proofing, but do **not** add
   `allow-same-origin`.
3. If the personal site later adds a Content-Security-Policy to its pages, ensure `frame-src`
   permits the GitHub Pages origin; currently no site change needed for framing.
4. Re-run the live embed check on `/coolstuff` after the app is deployed (real GitHub Pages URL,
   not local emulation) to confirm headers/CORS, WebGPU, file picker, and audio there.

## 7. Verification checklist

- [ ] App repository has its own remote (`git@github:sp4aCemAn/webaudioplayer.git`, not
      `git@github:sp4aCemAn/site.git`) and Pages Source is set to **GitHub Actions** in
      **Settings → Pages** (or repository secret `PAGES_TOKEN` with `repo`/`pages: write` is set
      so `configure-pages` `enablement: true` can create the site).
- [ ] Push to `main` deploys; Actions logs show `configure-pages` `base_path` output matching the
      Pages URL (`/webaudioplayer` for the project site, `""` for custom domain root).
- [ ] `https://<owner>.github.io/<repo>/` loads directly with no 404s; DevTools Network shows
      `/<repo>/_next/...` and `/<repo>/wasm/wgpu_game_bg.wasm` (content-type `application/wasm`).
- [ ] `curl -I -H 'Origin: null' https://<owner>.github.io/<repo>/wasm/wgpu_game_bg.wasm` shows
      `access-control-allow-origin: *`, and content responses show no `X-Frame-Options` or
      blocking `frame-ancestors`.
- [ ] Personal site `/coolstuff` embeds the URL; in a WebGPU browser the iframe shows the visualizer
      ready, Add files / file picker works, clicking a track plays audio with elapsed time
      advancing, compact layout fits the grid frame, no console errors.
- [ ] Personal site placeholder `coolProjects` entry replaced with the real URL.
- [ ] Local gates: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass; subpath
      smoke build `npm run build:wasm && NEXT_PUBLIC_BASE_PATH=/webaudioplayer npm run build`
      passes and serves under `/webaudioplayer/`; workflow YAML parses.
- [ ] No `out/`, `.next/`, `public/wasm/`, `wasm/target/` staged; no site repo edits; no pushes by
      the workstream.
