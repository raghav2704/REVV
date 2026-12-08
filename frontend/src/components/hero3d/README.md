# REVV real-time BMW hero

The live scene uses bmw-m4-csl.glb (Black Snow, CC BY 4.0), the existing dusk
reference clean plate, and the local Poly Haven CC0 sunset HDR for lighting.
It is an actual perspective-rendered 3D model, not the previous image slide.

Wheel groups rotate by travelled distance divided by tyre radius. Calipers stay
with the chassis. A small braking dip affects the sprung body only. A shallow
curve changes the vehicle perspective while approaching and departing; the
camera stays fixed throughout scrolling. Geometry is decoded to floating point
before transformation and batched by material. The source floor is measured
from precise transformed vertex bounds. Contact shadows travel under all four
tyres, with a broader ambient shadow and faint wet-road reflection.

CameraController fits the vehicle envelope and projects the near front tyre onto
the reference road coordinate. Desktop and portrait mobile have separate road
anchors so the car remains visible and does not sit on the guardrail/verge.

One reversible GSAP ScrollTrigger controls the sequence: 4–45% arrival,
45–65% parked hold, 65–90% exit. REVV fades in at 32–46%, out at 67–79%.
Canvas renders on demand only. DPR is capped at 1 with hardware antialiasing.
No refractive transmission, postprocessing or shadow-map render passes are used.
The 64x64 contact shadow is a procedural alpha texture. The mirrored model uses
simple unlit materials. Hidden/offscreen scenes do not invalidate continuously.
Reduced motion, Still view, WebGL failure and loading timeout use the static
reference composition. The marketplace and data are unchanged.

Full model/source/legal credits: public/hero3d/ATTRIBUTION.txt.

## Composition at every aspect ratio (25 Nov 2026)

`plateLayout()` in `sequence.ts` is the single source of truth for how the plate is cropped.
`CameraController`, `AucklandBackdrop` and the CSS fallback/still (`--revv-plate-x`,
`--revv-still-x`, set by `Revv3DHero`) all use it. The crop slides from 50% (wide) or 42%
(portrait) only as far as needed to keep the parked car's measured envelope on screen.
Portrait composition is used below 760px wide *or* when the window is taller than wide.
Previously 1024×768 clipped the car by 94px, 800×896 by 307px and 768×1024 (iPad portrait)
by 424px. Windows ≥1.78:1 are unchanged.

## Scroll-driven studio hero (December 2026)

The homepage now uses `HeroScroll.tsx`, not `HeroFilm.tsx` (kept for rollback).
`scripts/hero-render/render_studio.py` renders 180 frames in Blender Cycles: the same CC BY
model, repainted metallic blue with badges removed, in a dark studio. `encode_garage.sh
<frames> public/hero3d/studio studio` writes WebP frames at 1600 px (desktop) and 960 px
(phones) plus `final.jpg`. The page draws the frame matching the scroll position on a
canvas (native scroll, reversible, no scroll hijacking) and fades four scenes in and out:
Entrance, Discovery, Intelligence (available vs coming-later features), Marketplace.
Frames load coarse-to-fine (every 16th first). Reduced motion, Save-Data, no canvas or
failed frames show the still layout. "Skip to marketplace" jumps to `#explore`.
Render in batches of about 10 frames (`--frames 0,1,...`): long single runs can exhaust
memory on a laptop. Existing frames are skipped, so a stopped render resumes.
