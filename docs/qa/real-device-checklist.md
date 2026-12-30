# Real-device checklist

What no emulator shows: heat, a real phone's frame rate, Safari's bars, low power mode and how a gesture feels.

## Serve the build on the local network

```bash
npm run build && npx serve out -l 8128 --no-clipboard
echo "http://$(ipconfig getifaddr en0):8128/"
```

(Not on ports such as 4190: Safari refuses them.)

## iPhone (Safari)

- [ ] The entrance is smooth, and he is on his balcony, still.
- [ ] One swipe, slow or fast, is one stop. Nothing scrolls underneath.
- [ ] Bars shown and hidden: the picture reaches the edges, and no button is under a bar.
- [ ] Two minutes at one stop: no stutter, and the phone does not get hot.
- [ ] «Quién soy»: about a second after arriving a gust moves his coat and his hair, and another one comes every 2 to 4 s; he is still on the title and at the end.
- [ ] Low power mode: he stays still; everything else works.
- [ ] Settings > Accessibility > Reduce Motion: the stops fade, nothing plays.
- [ ] VoiceOver: the stops are read in order and each one says where it is.
- [ ] WhatsApp and the email open with the message written.

## Android (mid-range, Chrome)

- [ ] The same, and Data Saver on: no video is asked for.

Write down the phone, the system version and anything that felt off.
