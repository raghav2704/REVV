#!/usr/bin/env bash
# Encode the rendered hero film for the web.
#
#   frontend/scripts/hero-render/encode_film.sh /path/to/film-frames [output-dir]
#
# Input:  film_0000.png … film_0269.png from render_film.py (any resolution).
# Output: film-2160.mp4 (if the frames are 4K), film-1440.mp4, film-720.mp4 and
#         film-final.jpg (last frame, used as the still / reduced-motion image).
# Normal H.264 (not all-intra): it plays, it is never scrubbed, so it can be
# both smooth and small. A soft highlight bloom and fine grain give it a camera look.
set -euo pipefail

FRAMES="${1:?frames directory}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${2:-$HERE/../../public/hero3d}"
FPS=30
HEIGHT=$(ffprobe -v error -select_streams v:0 -show_entries stream=height -of csv=p=0 "$FRAMES/film_0000.png")
# Camera finish: highlight bloom, a touch of lens colour fringing, gentle
# vignette, a light grade (contrast/saturation), then fine grain.
LOOK="split=2[base][glow];[glow]colorlevels=rimin=0.72:gimin=0.72:bimin=0.72,gblur=sigma=18[bloom];[base][bloom]blend=all_mode=screen:all_opacity=0.3,rgbashift=rh=-1:bh=1,vignette=angle=PI/6,eq=contrast=1.04:saturation=1.06,noise=alls=2:allf=t"

encode() {  # height crf output
  ffmpeg -loglevel error -y -framerate "$FPS" -i "$FRAMES/film_%04d.png" \
    -filter_complex "[0]format=gbrp,$LOOK,scale=-2:$1:flags=lanczos,format=yuv420p[v]" -map "[v]" \
    -c:v libx264 -preset slow -crf "$2" -profile:v high -g 60 -bf 2 \
    -tune film -movflags +faststart -an "$3"
}

if [ "$HEIGHT" -ge 2160 ]; then encode 2160 20 "$OUT/film-2160.mp4"; fi
encode 1440 21 "$OUT/film-1440.mp4"
encode 720 23 "$OUT/film-720.mp4"

LAST=$(ls "$FRAMES"/film_*.png | sort | tail -1)
ffmpeg -loglevel error -y -i "$LAST" \
  -vf "format=gbrp,$LOOK,scale=-2:1440:flags=lanczos" -q:v 3 "$OUT/film-final.jpg"

ls -la "$OUT"/film-*
