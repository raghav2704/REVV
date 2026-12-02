#!/usr/bin/env bash
# Composite the rendered passes over the dusk plate and encode the scroll video.
#
#   frontend/scripts/hero-render/encode.sh /path/to/frames [output.mp4]
#
# Inputs (from render_drive.py):
#   frame_####.png  car + contact shadows (RGBA, full size)
#   refl_####.png   car mirrored below the road (RGBA, half size)
#   light_####.png  headlight light on a wet road, black elsewhere (RGB, half size)
# Output: frontend/public/hero3d/drive.mp4 (1600px) and drive-mobile.mp4 (960px), all-intra H.264 (every frame
#         is a keyframe, so scroll seeking is instant). Its poster is the plate
#         itself, because frame 0 is the empty road.
set -euo pipefail

FRAMES="${1:?frames directory}"
HERE="$(cd "$(dirname "$0")" && pwd)"
PUBLIC="$HERE/../../public/hero3d"
OUTPUT="${2:-$PUBLIC/drive.mp4}"
PLATE="$PUBLIC/reference-dusk-plate.webp"
FPS=30
W=1672
H=941
OUT_WIDTH=1600   # keeps the plate's 16:9 framing with even dimensions

# Layers, bottom to top:
#  1. the photo, with only the clouds drifting slowly (masked above the skyline,
#     feathered, so the Sky Tower and city never move);
#  2. headlight light added onto the wet road;
#  3. the car's soft, faint mirror image on the wet road;
#  4. the car with its shadows, softened a touch to match the photograph;
#  5. fine film grain over everything, so the car and photo share one texture.
ffmpeg -loglevel error -y \
  -loop 1 -framerate "$FPS" -i "$PLATE" \
  -framerate "$FPS" -i "$FRAMES/light_%04d.png" \
  -framerate "$FPS" -i "$FRAMES/refl_%04d.png" \
  -framerate "$FPS" -i "$FRAMES/frame_%04d.png" \
  -f lavfi -i "color=black:s=${W}x${H}:r=${FPS},format=gray,geq=lum='255*clip((410-Y)/80\,0\,1)'" \
  -filter_complex "\
    [0]format=rgba,scale=${W}:${H},setsar=1,split=2[base][skysrc];\
    [skysrc]scale=1756:988,format=rgba,crop=${W}:${H}:x='min(84\,10+t*12)':y=0,setsar=1[sky];\
    [4]format=gray,scale=${W}:${H},setsar=1[mask];\
    [sky][mask]alphamerge[skymasked];\
    [base][skymasked]overlay=0:0:shortest=1,format=gbrp[plate];\
    [1]scale=${W}:${H}:flags=bicubic,gblur=sigma=7,colorchannelmixer=rr=0.7:gg=0.7:bb=0.7,format=gbrp[light];\
    [plate][light]blend=all_mode=addition,format=rgba[lit];\
    [2]format=rgba,scale=${W}:${H}:flags=bicubic,gblur=sigma=2:sigmaV=9,colorchannelmixer=aa=0.24[refl];\
    [3]format=rgba,gblur=sigma=0.35[car];\
    [lit][refl]overlay=0:0[wet];\
    [wet][car]overlay=0:0,noise=alls=3:allf=t,split=2[full][small];\
    [full]scale=${OUT_WIDTH}:-2:flags=lanczos,format=yuv420p[v];\
    [small]scale=960:-2:flags=lanczos,format=yuv420p[m]" \
  -map "[v]" -frames:v 150 \
  -c:v libx264 -preset slow -crf 25 -g 1 -keyint_min 1 -sc_threshold 0 \
  -tune film -movflags +faststart -an "$OUTPUT" \
  -map "[m]" -frames:v 150 \
  -c:v libx264 -preset slow -crf 26 -g 1 -keyint_min 1 -sc_threshold 0 \
  -tune film -movflags +faststart -an "${OUTPUT%.mp4}-mobile.mp4"

ls -la "$OUTPUT" "${OUTPUT%.mp4}-mobile.mp4"
