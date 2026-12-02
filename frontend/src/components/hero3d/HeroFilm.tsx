"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

/*
 * Cinematic hero: a 9-second fully rendered film (Blender Cycles, see
 * scripts/hero-render/render_film.py) that autoplays once, muted, and holds on
 * the final hero shot. Text is timed to the film. Reduced-motion visitors, and
 * any browser that can't play it, get the final frame as a still.
 */

const SOURCES = [
  { maxPixels: 1100, src: "/hero3d/film-720.mp4" },
  { maxPixels: 2600, src: "/hero3d/film-1440.mp4" },
  { maxPixels: Infinity, src: "/hero3d/film-2160.mp4" },
];
const FINAL_FRAME = "/hero3d/film-final.jpg";
const INTRO_OUT = [2.6, 3.4];  // seconds: opening headline fades out
const LOGO_IN = [4.4, 5.6];    // REVV arrives as the car comes to rest

const ramp = (t: number, [a, b]: number[]) => Math.min(1, Math.max(0, (t - a) / (b - a)));

type Props = { vehicleCount: number | null; locationCount: number | null };

export default function HeroFilm({ vehicleCount, locationCount }: Props) {
  const root = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"loading" | "playing" | "ended" | "still">("loading");

  const showStill = useCallback(() => {
    const element = root.current;
    element?.style.setProperty("--film-intro", "0");
    element?.style.setProperty("--film-logo", "1");
    setState("still");
  }, []);

  useEffect(() => {
    const element = root.current;
    const film = video.current;
    if (!element || !film) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reduced motion is only knowable in the browser
      showStill();
      return;
    }
    const pixels = window.innerWidth * Math.min(window.devicePixelRatio || 1, 2);
    film.src = (SOURCES.find((source) => pixels <= source.maxPixels) ?? SOURCES[1]).src;

    let frame = 0;
    const tick = () => {
      const t = film.currentTime;
      element.style.setProperty("--film-intro", String(1 - ramp(t, INTRO_OUT)));
      element.style.setProperty("--film-logo", String(ramp(t, LOGO_IN)));
      frame = requestAnimationFrame(tick);
    };
    const playing = () => {
      setState("playing");
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    };
    const ended = () => {
      cancelAnimationFrame(frame);
      element.style.setProperty("--film-intro", "0");
      element.style.setProperty("--film-logo", "1");
      setState("ended");
    };
    film.addEventListener("playing", playing);
    film.addEventListener("ended", ended);
    film.addEventListener("error", showStill);
    // Autoplay blocked (e.g. low-power mode) shows the still. An AbortError only
    // means this play() was superseded by a newer load, so it is not a failure.
    film.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) showStill();
    });
    // Never leave an empty hero on a slow connection.
    const timeout = window.setTimeout(() => {
      if (film.readyState < 3 && film.currentTime === 0) showStill();
    }, 9000);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      film.removeEventListener("playing", playing);
      film.removeEventListener("ended", ended);
      film.removeEventListener("error", showStill);
    };
  }, [showStill]);

  function replay() {
    const film = video.current;
    if (!film) return;
    film.currentTime = 0;
    void film.play().catch(showStill);
  }

  return (
    <section ref={root} className="revv-film" data-state={state} aria-label="REVV — Auckland after hours">
      <video
        ref={video}
        className="revv-film-video"
        poster="/hero3d/reference-dusk-plate.webp"
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        aria-hidden="true"
        tabIndex={-1}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="revv-film-still" src={FINAL_FRAME} alt="" aria-hidden="true" />
      <div className="revv-film-shade" aria-hidden="true" />

      <div className="revv3d-topline">
        <span><i /> AUCKLAND, NEW ZEALAND <span className="revv3d-coordinate">36.8485° S · 174.7633° E</span></span>
        <div className="revv3d-controls">
          {state === "ended" && <button type="button" onClick={replay}>Replay ↺</button>}
          <a href="#explore">Skip to vehicles <span aria-hidden="true">↗</span></a>
        </div>
      </div>

      <div className="revv3d-intro revv-film-intro" inert={state === "still" || state === "ended"}>
        <p className="revv3d-eyebrow">NEW ZEALAND’S SMARTER CAR MARKETPLACE</p>
        <p className="revv3d-intro-title">Find your<br />next drive.</p>
      </div>

      <div className="revv3d-copy revv-film-copy">
        <p className="revv3d-eyebrow">A NEW ERA OF AUTOMOTIVE</p>
        <h1 aria-label="REVV">REV<span>V</span></h1>
        <h2>Drive Smarter.<br /><span>Buy Better.</span></h2>
        <p className="revv3d-description">The next generation of buying, selling and managing vehicles in New Zealand.</p>
        <div className="revv3d-actions">
          <a className="revv3d-primary" href="#explore">Explore cars <span aria-hidden="true">↗</span></a>
          <Link className="revv3d-secondary" href="/ai-car-finder">Smart Car Finder</Link>
        </div>
      </div>

      <div className="revv3d-bottom">
        <div className="revv3d-stats" aria-label="Marketplace statistics">
          <div><strong>{vehicleCount === null ? "—" : vehicleCount.toLocaleString("en-NZ")}</strong><span>Vehicles listed</span></div>
          <div><strong>{locationCount === null ? "—" : locationCount.toLocaleString("en-NZ")}</strong><span>NZ locations</span></div>
          <div><strong className="revv3d-nz">REVV</strong><span>Built in NZ</span></div>
        </div>
      </div>
      <p className="revv3d-development">In development. Current listings are demonstration and testing data.</p>
      <a className="revv3d-credit" href="/hero3d/ATTRIBUTION.txt" target="_blank" rel="noreferrer">Scene credits ↗</a>
    </section>
  );
}
