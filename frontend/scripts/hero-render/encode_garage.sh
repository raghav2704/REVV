#!/usr/bin/env bash
# Turn render_garage.py's PNGs into the scroll hero's web frames.
#
#   frontend/scripts/hero-render/encode_garage.sh /path/to/frames [output-dir] [prefix]
#   (prefix: garage for render_garage.py, studio for render_studio.py)
#
# Output: <out>/1600/g_000.webp … (desktop), <out>/960/… (phones) and <out>/final.jpg
# (the still for reduced motion; STILL_FRAME=n picks which frame). Each frame gets a soft
# highlight bloom and a light grade; no grain, so frames stay small and a
# paused scroll looks clean.
set -euo pipefail
FRAMES="${1:?frames directory}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${2:-$HERE/../../public/hero3d/garage}"
PREFIX="${3:-garage}"
[ "$PREFIX" = studio ] && STILL_FRAME="${STILL_FRAME:-40}"
LOOK="split=2[base][glow];[glow]colorlevels=rimin=0.7:gimin=0.7:bimin=0.7,gblur=sigma=16[bloom];[base][bloom]blend=all_mode=screen:all_opacity=0.28,vignette=angle=PI/6,eq=contrast=1.05:saturation=1.08"
mkdir -p "$OUT/1600" "$OUT/960"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
for size in 1600:72 960:68; do
  w=${size%%:*}; q=${size##*:}
  ffmpeg -loglevel error -y -start_number 0 -i "$FRAMES/${PREFIX}_%04d.png" \
    -filter_complex "[0]format=gbrp,$LOOK,scale=$w:-2:flags=lanczos,format=rgb24" \
    -start_number 0 "$TMP/f_%03d.png"
  for png in "$TMP"/f_*.png; do
    n=$(basename "$png" .png); n=${n#f_}
    cwebp -quiet -q "$q" -m 6 "$png" -o "$OUT/$w/g_$n.webp"
  done
  rm -f "$TMP"/f_*.png
done
# The still is the frame where the car is fully lit and whole (end of the orbit).
STILL="$FRAMES/${PREFIX}_$(printf %04d "${STILL_FRAME:-$(( $(ls "$FRAMES"/${PREFIX}_*.png | wc -l) - 1 ))}").png"
ffmpeg -loglevel error -y -i "$STILL" -vf "format=gbrp,$LOOK,scale=1920:-2:flags=lanczos" -q:v 3 "$OUT/final.jpg"
du -sh "$OUT/1600" "$OUT/960" "$OUT/final.jpg"
