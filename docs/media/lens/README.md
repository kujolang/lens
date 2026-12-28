# Lens · Does the checkout fit on mobile?

[Watch the film](Lens.mp4) · [Transcript](transcript.txt) · [English captions](captions.srt) · [Try Lens](../../../README.md)

The desktop checkout looks fine. On a 390-pixel phone viewport, only the left edge of the order button is visible. Lens reports the offending selector and widths. An agent can use that evidence to edit the CSS and run the same check again.

## Try it on a local site

From the Lens repository, with your own local server on port 3000, run the command shown in the film.

```sh
./lens check http://localhost:3000 \
  --viewport 1440x900 --viewport 390x844
```

Inspect the Agent Repair Brief, the findings in lens-report.json, the DOM dimensions in dom-summary.json and the screenshots. Use the same viewports for the next run.

## Replay the film's measurement

We used Lens 1.2.0 at cee7434, Kujo 1.11.0 and the Playwright Chromium headless shell. Install the browser bridge from the repository root with `npm ci --prefix bridge` and `npm run install-browser --prefix bridge`. Run `node measure.mjs` here and compare the output with [proof.json](proof.json). Add `--capture` to refresh the four browser screenshots.

The demo serves [a synthetic checkout](checkout.html) on a temporary loopback port. It runs Lens twice with JSON output and separate temporary report directories. The first run exits 1 with LENS-OVERFLOW-001. The client checks the finding for footer#checkout before replacing the fixed width with `width: min(100%, 520px)` in memory. Lens supplies the evidence and the second check. The demo client supplies the CSS edit.

| Viewport | Initial document width | After the edit |
| --- | ---: | ---: |
| 1440 × 900 | 1440 px | 1440 px |
| 390 × 844 | 520 px | 390 px |

The second run exits 0. This verifies layout in two browser viewports. The button is illustrative and no order is submitted.

## Production

The Bloodshot caliper illustrates the 130-pixel difference. The compositor reveals the clipped area using the matching fixed-width footer from the desktop capture. The browser screenshots, [Lens artwork](https://kujolang.ai/assets/images/ecosystem/lens-browser-inspection.webp), Departure Mono, Kujo mark and score are included.

Use Node and FFmpeg. Run `npm ci` here and `bash render.sh preview` for stills. To regenerate caliper.mp4 and caliper.flac, set BLOODSHOT to an isolated configured Bloodshot checkout at a08a238 and run `bash bloodshot.sh`.

The mix lowers the original Sound instrumental under eight ElevenLabs v4 Siren cues. Run `node narrate.mjs --plan` to check for local takes. New takes require authorization and credits. Copy script.json to voice.json and run `node narrate.mjs --allow-tts` only for approved generation. With takes available, run `bash render.sh` and `node check.mjs` to rebuild and check the master, embedded captions and both Lens results.
