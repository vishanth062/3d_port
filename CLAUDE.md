# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Space-themed, single-page portfolio: React 18, strict TypeScript, Vite 5, Three.js via React Three Fiber/Drei, GSAP. The whole app lives in `vite-project/`; there is no `package.json` at the repo root.

## Commands

Run from `vite-project/` (Node 20+):

```bash
npm install
npm run dev
npm run build         # tsc -b && vite build
npm run preview
npm run lint
npm run typecheck
npm run format        # rewrites every file; see below
npx eslint src/path/File.tsx && npx prettier --check src/path/File.tsx   # single file
```

There is no test framework. Verification is typecheck, lint, build and looking at the page.

The Husky pre-commit hook (`vite-project/.husky/pre-commit`, installed by `npm install`) runs lint-staged, then a full typecheck.

- Many existing files are not Prettier-clean, so `npm run format`, or committing one of them, produces unrelated reformatting.
- lint-staged uses `--max-warnings=0`. Any lint warning in a staged file therefore fails the hook.

## Architecture

**DOM over canvas.** `src/app/App.tsx` renders normal HTML sections on top of a fixed background WebGL canvas. The canvas is `aria-hidden` and content must stay readable without WebGL. It takes pointer events (clickable project planets) only at widths of 900px and up. The UI paints first and `ThreeScene` mounts on idle; it lazy-loads `UniverseScene`, which keeps three.js out of the initial bundle. Don't import from `src/three/` objects or scenes in DOM components. The loading screen runs on a fixed timer, not on scene readiness.

**Scroll drives everything.** `ScrollJourneyProvider` (`src/context/ScrollJourneyContext.tsx`) turns page scroll into `progress` (0–1) and derives two independent segmentations from it:

- `station`: which page section (hero, about, … contact)
- `beat`: which narrative act (intro, flyby, rising, climax, resolution), from `src/three/story/storyBeats.ts`

The camera, lights, 3D objects and `JourneyHUD` read these through `useScrollJourney()`. The thresholds are hand-tuned fractions of total page height, not measured from section positions, and several objects also hardcode their own `progress` windows. Adding, removing or substantially resizing a section, or changing content length, therefore shifts the 3D scene out of sync. Retune these together:

- `stationFromProgress` in the context
- `beatFromProgress` / `FLYBY_RANGE` in `storyBeats.ts`
- `WAYPOINTS` / `LOOK_AT` in `src/three/camera/ScrollCameraRig.tsx` (the camera travels down −z, and object positions are placed along that path)
- `progress` comparisons inside `src/three/objects/*`

The music section is the exception: `progress` holds still while it scrolls past (`measureProgress` in the context finds it by its `music` id), so its height does not affect the tuning.

The navbar highlight is separate: `useActiveSection` uses an IntersectionObserver over the ids in `src/data/navigation.ts`, which must match section element ids.

**Content is data.** Copy lives in typed files in `src/data/` (models in `src/types/portfolio.ts`); edit those rather than section components. `projects.ts` feeds both the project cards and the 3D `ProjectPlanet`s, linked by `selectedProjectId` and the `project-<id>` DOM id. Planet layout, sizes and styles are designed for four projects: they cycle by index and orbit spacing divides by 4. The résumé is `public/resume/Vishanth_Resume.pdf`. Page title, description and URL are duplicated in `index.html` and `src/app/config/site.ts`; only `index.html` takes effect.

**Music player** (`src/sections/Music/`). `song.notes` in `src/data/music.ts` drives audio, fretboard, tab strip and chord card; every chord used there needs an entry in `chordShapes`. `guitarEngine.ts` (Web Audio) owns the only clock, and `drawFretboard.ts` draws a 2D-canvas frame purely from `getPosition()`. Never advance it by frame count.

**3D conventions.**

- Animated scene objects take a `reducedMotion` prop from `UniverseScene` and should stop or reduce their motion when it is set.
- Scale cost by device through the `*ForTier` helpers in `src/three/utils/performance.ts`.
- Planet, galaxy and nebula textures are generated procedurally in `src/three/utils/create*.ts`. GLTF models are intentionally left out for performance.

**Section reveals.** `AnimatedSection` fades in descendants marked `data-animate` with GSAP ScrollTrigger, and skips this under reduced motion.

**Styling** is CSS Modules plus design tokens in `src/styles/variables.css`. Import with the `@/` alias for `src/`.

## Legacy files

Images at the top of `vite-project/` and `sony_fx_300_-_jackal/` are left over from the earlier vanilla site and unused by the app. Served static assets go in `public/`.

## Deployment

Render serves the static build using `vite-project/render.yaml`. The live URL, https://protfolio-zs97.onrender.com, has a historical misspelling that cannot be renamed, so don't "fix" it. `npm run deploy` publishes `dist` to GitHub Pages. `.github/workflows/jekyll-gh-pages.yml` is a stock Jekyll workflow that runs on pushes to `main` and does not build the Vite app.
