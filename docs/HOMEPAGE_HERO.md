# REVV homepage hero

## Current: cinematic film (HeroFilm.tsx)

A 9-second, fully rendered film that **autoplays once (muted, inline) and holds on the
final hero shot**, with a Replay button. It is played as normal video, not scrubbed by scroll,
which is what makes it smooth.

- **Scene** (`scripts/hero-render/render_film.py`, Blender Cycles): scanned Poly Haven wet
  asphalt (CC0) with puddles and damp patches, scanned shrubs and grass along the verge, W-beam
  guardrail, street lights for wet-road streaks, commercial key/rim car lighting that is
  light-linked to the car only, real headlight spot lights, motion blur and depth of field.
  Assets are read from `~/REVV-render-assets` (not in the repo). The real Auckland plate is camera-projected (UV Project modifier) onto a
  distant backdrop, so frame 0 matches the reference photo exactly.
- **Car at true size:** BMW M4 CSL 4.79 m (model scale 4.79 / 4.541).
- **Shot:** car enters from the right (headlights on), brakes, settles on its suspension; the
  camera glides from the reference view down to a close front three-quarter hero view.
- **Copy timing:** opening headline fades out at 2.6–3.4 s; REVV fades in at 4.4–5.6 s.
- **Files:** `film-2160.mp4` (4K screens, ~21 MB), `film-1440.mp4` (desktop, ~8 MB), `film-720.mp4` (phones, ~1.8 MB),
  chosen by screen pixels; `film-final.jpg` is the still for reduced motion, blocked autoplay,
  playback errors or a 9-second loading timeout.

Render and encode:

```bash
cd frontend/scripts/hero-render
blender -b --factory-startup -P render_film.py -- --out /tmp/revv-film --width 3840 --height 2160 --samples 64
./encode_film.sh /tmp/revv-film
```

The shipped 4K render (270 frames, 64 samples) took about 10.5 hours on an Apple M3 (~2.3 min/frame);
encoding takes about 2 minutes. On phones the frame is cropped to the car's front (`object-position: 42%`),
since a portrait screen shows only about a quarter of the 16:9 width.

Realism fixes in the current version of the script:
- The model's carbon roof and black trims were perfect metal mirrors that went white at grazing
  angles; they are now lacquered dark dielectric (the rims keep their dark chrome).
- The rim light is larger and dimmer, so its reflection in the roof is a soft gradient, not a white panel.
- The road's gloss varies in worn and drying patches, so street lights break into wet streaks.
- The verge is a continuous low hedge (shrub_02 only); the scattered shrub_04 twigs read as stray sticks.

Re-running the render skips frames that already exist, so a stopped render resumes.
Preview a few frames quickly with `--width 1280 --height 720 --samples 48 --frames 0,110,269`.

---

## Previous: scroll-scrubbed hero (kept for reference, no longer used on the page)

### How it worked

The hero is a scroll-scrubbed, **pre-rendered** drive-in (Blender Cycles) over the real
Auckland dusk plate. Scroll progress (GSAP ScrollTrigger, `scrub: 0.6`) drives one timeline:

| Progress | What happens |
| --- | --- |
| 0–0.39 | Opening screen: "Find your next drive." with Explore cars / Smart Car Finder |
| 0.04–0.45 | Car drives in, brakes (slight nose dip) and parks |
| 0.24–0.40 | REVV logo and copy fade in (the opening screen fades out) |
| 0.45–0.65 | Parked hold |
| 0.65–0.90 | Car pulls away to the left; REVV fades out (0.66–0.78) |

Engines, in order of preference:

1. `HeroVideo.tsx`: `public/hero3d/drive.mp4` (all-intra H.264, every frame a keyframe so
   seeking is instant). Cropped with the same `--revv-still-x` as the still, so the parked car
   stays in frame at every aspect ratio.
2. Live WebGL (`HeroCanvas` + `Vehicle3D`), only if the video fails to play.
3. The static still (`reference-still.webp`) for reduced motion, the "Still view" button,
   no WebGL, or a 12-second loading timeout.

## Why pre-rendered

The live WebGL car was lit by a generic HDR rather than the photo, had no true reflections,
and rendered at half resolution on HiDPI screens. The offline render uses full light
transport: clearcoat paint that mirrors the *actual* Auckland sky (the plate is placed as a
reflection-only backdrop), real contact shadows (shadow catcher), glass with transmission,
emissive headlights, and a physically mirrored wet-road reflection pass.

## Realism layers

- **Car pass:** Cycles path tracing, clearcoat paint and glass reflecting the real Auckland plate
  (a reflection-only backdrop), shadow-catcher contact shadows, emissive head/tail lights, and
  keyframed motion blur (shutter 0.15: wheels blur; a frame paused mid-scroll stays crisp).
- **Reflection pass:** the car mirrored below the road, blurred and faint, for the wet surface.
- **Light pass:** real spot lights at the headlamp units lighting a wet-asphalt road (car hidden
  but still blocking light), softened and added onto the photo.
- **Background:** clouds above the skyline drift slowly with scroll through a feathered mask;
  the Sky Tower, city and road never move. Fine film grain over the whole frame.
- `drive.mp4` (1600px, ~6.7 MB) for larger screens, `drive-mobile.mp4` (960px, ~2.3 MB) for
  phones, both all-intra so any scroll position seeks instantly.

## Re-rendering

Requires Blender (5.x) and ffmpeg (`brew install --cask blender`, `brew install ffmpeg`).

```bash
cd frontend/scripts/hero-render
blender -b --factory-startup -P render_drive.py -- --out /tmp/revv-frames --samples 96
blender -b --factory-startup -P render_drive.py -- --out /tmp/revv-frames --samples 96 --reflection
blender -b --factory-startup -P render_drive.py -- --out /tmp/revv-frames --samples 96 --lightpass
./encode.sh /tmp/revv-frames
```

- `camera.json` holds the camera from the exact `CameraController` maths for the plate's native
  1672x941 framing. The script prints `ANCHOR`; the parked near-front tyre must land at
  (1295.8, 738.7).
- 150 frames cover progress 0→1. Identical parked frames are rendered once; off-screen car
  frames are written as empty images.
- On an Apple M3 the three passes take about 1 h 45 min in total.
- `--frames 82 --scale 50 --samples 32` gives a quick single-frame preview.

## Model and licences

`bmw-m4-csl.glb` (Black Snow, CC BY 4.0) and the Poly Haven CC0 HDR; credits in
`public/hero3d/ATTRIBUTION.txt`. The rendered video is a derivative of the CC BY model, so
keep the attribution link ("Scene credits") on the page.
