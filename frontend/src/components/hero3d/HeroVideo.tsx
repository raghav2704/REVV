"use client";

import { useEffect, useRef, type MutableRefObject } from "react";

type Props = {
  progress: MutableRefObject<number>;
  invalidateRef: MutableRefObject<(() => void) | null>;
  onReady: () => void;
  onFailure: () => void;
};

/**
 * Pre-rendered (Blender Cycles) drive-in, scrubbed by the same scroll progress
 * as the live 3D scene. Encoded all-intra, so every frame is a keyframe and
 * seeking is instant. Framing matches the plate; CSS crops it like the still.
 */
export default function HeroVideo({ progress, invalidateRef, onReady, onFailure }: Props) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    // Phones get the lighter 960px encode; larger screens the 1600px one.
    const pixels = window.innerWidth * Math.min(window.devicePixelRatio || 1, 2);
    const source = pixels <= 1100 ? "/hero3d/drive-mobile.mp4" : "/hero3d/drive.mp4";
    if (!element.src.endsWith(source)) {
      element.src = source;
      element.load();
    }
    let pending = false;
    const seek = () => {
      if (!element.duration || Number.isNaN(element.duration)) return;
      const frame = 1 / 30;
      const target = Math.min(element.duration - frame, Math.max(0, progress.current * element.duration));
      if (element.seeking) {
        pending = true; // apply the latest position once the current seek lands
        return;
      }
      if (Math.abs(element.currentTime - target) > frame / 2) element.currentTime = target;
    };
    const seeked = () => {
      if (pending) {
        pending = false;
        seek();
      }
    };
    const ready = () => {
      invalidateRef.current = seek;
      seek();
      onReady();
    };
    element.addEventListener("seeked", seeked);
    element.addEventListener("error", onFailure);
    if (element.readyState >= 2) ready();
    else element.addEventListener("loadeddata", ready, { once: true });
    return () => {
      element.removeEventListener("seeked", seeked);
      element.removeEventListener("error", onFailure);
      element.removeEventListener("loadeddata", ready);
      if (invalidateRef.current === seek) invalidateRef.current = null;
    };
  }, [progress, invalidateRef, onReady, onFailure]);

  return (
    <video
      ref={video}
      className="revv3d-video"
      poster="/hero3d/reference-dusk-plate.webp"
      muted
      playsInline
      preload="auto"
      disablePictureInPicture
      aria-hidden="true"
      tabIndex={-1}
    />
  );
}
