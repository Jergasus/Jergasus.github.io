# Real-device checklist (escaparate v1)

Emulation cannot show heat, frame rate on a real GPU, autoplay rules, sticky
hover or the iOS tap path. Run this on a mid-range Android and on an iPhone
before the PR is merged.

## Serve the production build on the LAN

On the Mac, with the phone on the same Wi-Fi:

```bash
npm run build && npm run serve
echo "http://$(ipconfig getifaddr en0):4173/"
```

Open the printed URL on the phone. Stop the server (Ctrl-C) when done.
Debug from the Mac: Android with `chrome://inspect`, iPhone with Safari >
Develop > the phone.

## Android (mid-range, Chrome)

- [ ] **Scroll at 30 fps or more**, top to bottom and back, sustained. Check
      with the DevTools frame meter (Rendering > Frame rendering stats) over
      `chrome://inspect`.
- [ ] **No heat after 2 minutes** of scrolling and pausing. The back of the
      phone stays cool to the touch.
- [ ] **The clips play** in the shop window on Le Tigre and Los 3 Toboganes.
- [ ] **The battery idles when settled**: stop on the hero for 10 s. The
      Performance panel shows no frames once the light has eased in (the loop
      sleeps until the next scroll).
- [ ] **Landscape** (turn the phone on the hero and on Le Tigre): the copy
      keeps the left half, the shop stands on the right, the index is gone,
      and "Escríbeme por WhatsApp" and "Visitar la web" are tappable.

## iPhone (Safari)

- [ ] **The clips play** in the shop window (muted inline autoplay).
- [ ] **A tap on the window opens inspect** on Le Tigre and on Los 3
      Toboganes; Volver, Esc and the backdrop close it, and the page does not
      jump behind the dialog.
- [ ] **The battery idles when settled**: in Safari's Timelines, no frames
      while the page rests on a section.
- [ ] **Landscape**: same as Android.
- [ ] **Reduced motion** (Settings > Accessibility > Motion): the page shows
      the baked stills, no canvas.

Write down the phone models, the results and anything that felt off.
