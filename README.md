# La caída

Portfolio of Jesús García ([@Jergasus](https://github.com/Jergasus)): the title screen of a world of its own. A colossal tree of red and white petals, and seven stops: title, about, four websites and contact. One gesture is one stop. Spanish at `/`, Catalan at `/ca/`, English at `/en/`.

## How it is made

A static page and one script. Next.js 16 renders the HTML in the three languages (`output: 'export'`); everything that moves is an engine of its own in WebGL2, about 30 kB compressed, with no 3D or animation library. The pages carry none of Next's runtime.

| Path | What lives there |
|---|---|
| `src/content` | What there is to edit: `about.ts` (who he is, three languages), `webs.ts` (the list of websites), `contact.ts`, `old-links.ts`, `indexing.ts`. |
| `messages/` | The rest of the words, in `es`, `ca` and `en`. The three keep the same keys (a unit test checks). |
| `src/features/caida/Caida.tsx` | The page's HTML. `caida.css` is its design; `llana.css`, the language links and the plain page. |
| `src/features/caida/*.ts` | The sums, tested apart: the stops, the gestures, the journeys, the wind, the explosion, the gust of wind on his coat. |
| `src/features/caida/motor` | The engine: `pagina.ts` (clock, gestures, address), `mundo.ts` (what is drawn), `shaders.ts`. |
| `public/caida` | Pictures, videos and fonts (Italiana and Jost, SIL OFL, licences beside them). |
| `public/google19791a97193aa14c.html` | Proof for Google Search Console that the site is his. It stays, as it is. |
| `e2e/` | The browser tests. `archivo/` is kept to be read, not run. |

It works for everybody: with less motion the stops fade into each other and nothing plays; when saving data no video is asked for; without WebGL the same picture stays still; without JavaScript, or if the engine fails, all of it is a plain page that scrolls.

## Scripts

```bash
npm run dev          # development server
npm run build        # static export → out/ (needs the contact data, below)
npm test             # unit tests
npm run test:e2e     # browser tests, on a production build: Chromium, WebKit, Firefox and an iPhone
npm run test:visual  # reference screenshots of the seven stops (-- --update-snapshots after a change made on purpose)
npm run lint         # eslint and types
npm run serve        # out/ on :4173
npm run og           # the pictures of a shared link, photographed from out/
npm run icons        # the site's icon, from the painted petal
```

To add or change a website: `src/content/webs.ts`, its line in the three `messages/*.json`, and its six files in `public/caida/webs/`: `<id>-ancho`, `<id>-movil` (an upright tablet) and `<id>-telefono`, each in `.avif` and `.mp4`. `permission: 'withdrawn'` takes one out.

## Contact data

The phone and the email are not in this repo. The build reads them from `CONTACT_PHONE` and `CONTACT_EMAIL`: in a `.env.local` file on a computer (git ignores it), and in the repository's Actions secrets on GitHub. The pages carry them scrambled and put them together when a contact button is pressed. A build without them stops, and so does one that would publish either in the clear (`scripts/check-contact.ts`). The tests build the site with made-up data.

## Search engines

Kept out unless `SITE_NOINDEX` is exactly `false` where the site is built (`src/content/indexing.ts`; for GitHub Pages, in `.github/workflows/deploy.yml`).

## Deploy

`.github/workflows/deploy.yml` runs on every push to `main`, and on demand from the Actions tab. It installs, runs the unit tests, builds and deploys `out/` to GitHub Pages.

## License

[MIT](LICENSE)
