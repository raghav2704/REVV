"use client";

import { useEffect, useRef, useState } from "react";
import { renderCar } from "@/lib/car-mesh";

/*
 * REVV's 3D car mark: an original low-poly coupé on a slow turntable.
 *
 * - The server renders a static three-quarter frame, so there is always a
 *   picture with no JavaScript, and nothing shifts when the client takes over.
 * - It only animates while on screen and the tab is visible, and never when
 *   the visitor prefers reduced motion (it stays on the static frame).
 * - Pure SVG: no WebGL context, no three.js, about 2 kB gzipped in all.
 */

const REST_YAW = 0.62; // three-quarter front view used as the static frame

type Props = {
  /** Rendered width in CSS pixels (height is 64% of it). */
  size?: number;
  /**
   * "intro": one turn when it first comes into view, then rests; turns again on hover/focus.
   * "hover": rests; turns while the pointer or focus is on its parent link or button.
   * "spin": continuous turntable (loading states only: it is finite there).
   * "static": never moves.
   */
  motion?: "intro" | "spin" | "hover" | "static";
  /** Radians per second at idle. */
  speed?: number;
  /** Accessible name; omit when the mark is decorative (the default). */
  label?: string;
  className?: string;
};

export default function RevvCarMark({ size = 40, motion = "spin", speed = 0.55, label, className = "" }: Props) {
  const [yaw, setYaw] = useState(REST_YAW);
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (motion === "static") return;
    const node = ref.current;
    if (!node) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let hovering = false;
    let frame = 0;
    let last = 0;
    let angle = REST_YAW;
    let introLeft = motion === "intro" ? Math.PI * 2 : 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      const target = hovering ? speed * 4 : introLeft > 0 ? speed * 3 : motion === "spin" ? speed : 0;
      if (target > 0) {
        angle += target * dt;
        introLeft -= target * dt;
      } else {
        // Ease back to the resting view along the shortest way round.
        const twoPi = Math.PI * 2;
        const delta = ((((REST_YAW - angle) % twoPi) + twoPi * 1.5) % twoPi) - Math.PI;
        if (Math.abs(delta) < 0.002) { angle = REST_YAW; setYaw(angle); frame = 0; return; }
        angle += delta * Math.min(1, dt * 6);
      }
      setYaw(angle);
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      if (frame || reduced.matches || !visible) return;
      if (motion !== "spin" && !hovering && introLeft <= 0) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    const sync = () => {
      if (reduced.matches) { stop(); angle = REST_YAW; setYaw(REST_YAW); return; }
      if (visible) start(); else stop();
    };

    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    observer.observe(node);
    reduced.addEventListener("change", sync);

    // Hover on the nearest link/button (or the mark itself) speeds it up.
    const host = node.closest("a, button") ?? node;
    const enter = () => { hovering = true; start(); };
    const leave = () => { hovering = false; start(); };
    host.addEventListener("pointerenter", enter);
    host.addEventListener("pointerleave", leave);
    host.addEventListener("focusin", enter);
    host.addEventListener("focusout", leave);

    return () => {
      stop();
      observer.disconnect();
      reduced.removeEventListener("change", sync);
      host.removeEventListener("pointerenter", enter);
      host.removeEventListener("pointerleave", leave);
      host.removeEventListener("focusin", enter);
      host.removeEventListener("focusout", leave);
    };
  }, [motion, speed]);

  const { polys, shadow } = renderCar(yaw);

  return (
    <svg
      ref={ref}
      viewBox="0 36 100 58"
      width={size}
      height={Math.round(size * 0.58)}
      className={`shrink-0 overflow-visible ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {label && <title>{label}</title>}
      <polygon points={shadow} fill="#000" opacity=".45" />
      {polys.map((p) => (
        <polygon key={p.key} points={p.points} fill={p.fill} stroke={p.stroke} strokeWidth=".35" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
