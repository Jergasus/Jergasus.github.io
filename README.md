# El escaparate

Portfolio of Jesús García ([@Jergasus](https://github.com/Jergasus)). The page is plain HTML, and a fixed transparent 3D canvas sits behind it. Its one protagonist is a clay shopfront that changes as you scroll: the sign, the window, the awning. Each case study is shown in that shop window. Spanish at `/`, Catalan at `/ca/`, English at `/en/`.

## Stack

Next.js 16 static export, React 19, Tailwind CSS v4, next-intl, three.js with React Three Fiber. Unit tests with Vitest, end-to-end tests with Playwright (axe for accessibility).

## Structure

| Path | What lives there |
|---|---|
| `src/features/stage` | The 3D stage. The gate (`Stage.tsx`) decides whether to mount the canvas. `director.ts` maps scroll to the shot (camera, sign, lights). `tier.ts` picks the tier. `scene/` is the shop itself: baked clay material, rig, sign, glow, screens. |
| `src/features/home` | The home page sections (hero, cases, products, process, contact), all server-rendered HTML. |
| `src/features/case` | The case page, shared by the five case studies. |
| `src/features/contact` | The contact form and the brief it writes. |
| `src/content` | Typed content: projects, contact channels, dressings (per-case colours) and showcase. |
| `messages/` | Copy in `es`, `ca` and `en`. The three keep the same keys (a unit test checks). |
| `art/blender` | The shop model and its bake (`build_shop.py`); the kit contract is `SHOP_CONTRACT.md`. |

## The 3 tiers

- **full**: 3D with antialiasing, DPR up to 1.5, clips playing in the window and a light fake bloom.
- **lite** (`deviceMemory < 4`): the same baked scene at DPR 1, poster images in the window, simpler glow.
- **static**: reduced motion or no WebGL. No canvas: the HTML page uses pre-rendered stills.

## Scripts

```bash
npm run dev        # development server
npm run build      # static export → out/
npm run test       # unit tests (vitest)
npm run test:e2e   # end-to-end tests (playwright, on a production build)
npm run serve      # serve out/ on :4173
npm run shop       # optimise the Blender kit into public/shop/
npm run stills     # render the static tier's stills (Blender)
npm run og         # generate the share cards in public/og/
npx tsx scripts/record-screens.ts   # record the case clips (needs ffmpeg)
```

Blender (`/Applications/Blender.app`, run headless) is needed only for the art scripts (`shop`, `stills` and `art/blender/build_shop.py`). Building, testing and developing the site never needs it.

## Deploy

`.github/workflows/deploy.yml` runs on every push to `main`, and on demand from the Actions tab. It installs, runs the unit tests, builds and deploys `out/` to GitHub Pages.

## License

[MIT](LICENSE)
