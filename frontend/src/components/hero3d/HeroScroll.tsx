"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";

/*
 * Cinematic landing hero. A 180-frame Blender Cycles sequence of a metallic blue
 * car in a dark studio (scripts/hero-render/render_studio.py) is drawn on a canvas
 * and scrubbed by the native scroll position: forwards and backwards, no scroll
 * hijacking, no delays. Four scenes: Entrance, Discovery, Intelligence, Marketplace.
 *
 * Reduced motion, Save-Data, missing canvas support or frames that fail to load
 * all get the lightweight still layout: one image and the same content, stacked.
 */

const FRAME_COUNT = 180;
const SETS = [
  { maxPixels: 1100, dir: "/hero3d/studio/960" },
  { maxPixels: Infinity, dir: "/hero3d/studio/1600" },
];
const STILL = "/hero3d/studio/final.jpg";
const frameUrl = (dir: string, i: number) => `${dir}/g_${String(i).padStart(3, "0")}.webp`;

// Scroll-progress windows [fade in start, in end, fade out start, out end] per scene.
const SCENES = [
  [-1, 0, 0.15, 0.21],
  [0.24, 0.3, 0.55, 0.6],
  [0.63, 0.68, 0.79, 0.83],
  [0.86, 0.92, 2, 2],
] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const ramp = (p: number, a: number, b: number) => smooth(clamp01((p - a) / (b - a)));

type Props = { vehicleCount: number | null; locationCount: number | null };

export default function HeroScroll({ vehicleCount, locationCount }: Props) {
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<"loading" | "scroll" | "still">("loading");

  useEffect(() => {
    const section = root.current;
    const view = stage.current;
    const board = canvas.current;
    if (!section || !view || !board) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const context = board.getContext("2d");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || connection?.saveData || !context) {
      setMode("still");
      return;
    }

    const pixels = Math.max(window.innerWidth, window.innerHeight * 16 / 9) * Math.min(window.devicePixelRatio || 1, 2);
    const dir = (SETS.find((set) => pixels <= set.maxPixels) ?? SETS[1]).dir;
    const images: (HTMLImageElement | null)[] = new Array(FRAME_COUNT).fill(null);
    let cancelled = false;
    let failures = 0;

    // Coarse-to-fine loading (every 16th frame, then 8th, 4th, 2nd, all), so the
    // whole scroll range works early and fills in detail while the visitor reads.
    const order: number[] = [];
    for (const step of [16, 8, 4, 2, 1]) {
      for (let i = 0; i < FRAME_COUNT; i += step) if (!order.includes(i)) order.push(i);
    }
    if (!order.includes(FRAME_COUNT - 1)) order.splice(1, 0, FRAME_COUNT - 1);
    let next = 0;
    const loadOne = () => {
      if (cancelled || next >= order.length) return;
      const index = order[next++];
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (cancelled) return;
        images[index] = img;
        if (index === 0) setMode("scroll");
        draw(true);
        loadOne();
      };
      img.onerror = () => {
        failures += 1;
        if (index === 0 || failures > 8) setMode("still");
        loadOne();
      };
      img.src = frameUrl(dir, index);
    };
    for (let k = 0; k < 6; k++) loadOne();

    const nearest = (i: number) => {
      for (let d = 0; d < FRAME_COUNT; d++) {
        if (images[i - d]) return images[i - d];
        if (images[i + d]) return images[i + d];
      }
      return null;
    };

    let width = 0;
    let height = 0;
    let drawn: HTMLImageElement | null = null;
    let current = 0;
    function draw(force = false) {
      const img = nearest(Math.round(current));
      if (!img || !context || (!force && img === drawn)) return;
      drawn = img;
      // Cover-fit; every frame keeps the car centred. On wide screens the frame
      // slides right so the text column on the left stays clear of the car (the
      // frame edges are dark studio, so the uncovered strip is filled to match).
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      const shift = width > height * 1.25 ? width * 0.12 : 0;
      context.fillStyle = "#030407";
      context.fillRect(0, 0, width, height);
      context.drawImage(img, (width - w) / 2 + shift, (height - h) / 2, w, h);
    }
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = view.clientWidth;
      height = view.clientHeight;
      board.width = Math.round(width * ratio);
      board.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingQuality = "high";
      draw(true);
    };

    const progress = () => {
      const travel = section.offsetHeight - view.offsetHeight;
      return travel > 0 ? clamp01(-section.getBoundingClientRect().top / travel) : 0;
    };

    // The frame follows the scroll position exactly (forwards and back); light
    // easing only smooths the jumps a mouse wheel makes between notches.
    let frame = 0;
    let lastP = -1;
    const tick = () => {
      const p = progress();
      const target = p * (FRAME_COUNT - 1);
      current += (target - current) * 0.35;
      if (Math.abs(target - current) < 0.02) current = target;
      draw();
      if (p !== lastP) {
        lastP = p;
        SCENES.forEach(([a, b, c, d], i) => {
          const shown = Math.min(a < 0 ? 1 : ramp(p, a, b), 1 - ramp(p, c, d));
          section.style.setProperty(`--scene-${i}`, shown.toFixed(3));
        });
        section.style.setProperty("--progress", p.toFixed(4));
      }
      frame = requestAnimationFrame(tick);
    };

    // Only animate while the hero is on screen.
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (entry.isIntersecting) frame = requestAnimationFrame(tick);
    });
    observer.observe(section);

    resize();
    window.addEventListener("resize", resize);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  const scene = (i: number) => ({ "--scene": `var(--scene-${i})` }) as CSSProperties;

  return (
    <section ref={root} className="revv-cine" data-mode={mode} aria-labelledby="revv-cine-title">
      <div ref={stage} className="revv-cine-stage">
        <canvas ref={canvas} className="revv-cine-canvas" aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="revv-cine-still" src={STILL} alt="" aria-hidden="true" />
        <div className="revv-cine-shade" aria-hidden="true" />

        <div className="revv-cine-topline">
          <span className="revv-cine-place"><i aria-hidden="true" /> New Zealand</span>
          <a className="revv-cine-skip" href="#explore">Skip to marketplace <span aria-hidden="true">↓</span></a>
        </div>

        <div className="revv-cine-content">
          {/* Scene 1 — Entrance */}
          <div className="revv-cine-scene revv-cine-entrance" style={scene(0)}>
            <p className="revv-cine-kicker">REVV · New Zealand’s car marketplace</p>
            <h1 id="revv-cine-title" className="revv-cine-title">
              The future of buying <span>and selling cars.</span>
            </h1>
          </div>

          {/* Scene 2 — Discovery */}
          <div className="revv-cine-scene" style={scene(1)}>
            <p className="revv-cine-kicker">01 · Discovery</p>
            <h2 className="revv-cine-heading">Every car. <span>One place.</span></h2>
            <ul className="revv-cine-list">
              <li>Browse vehicles listed across New Zealand, with full specs and real photos.</li>
              <li>Filter by what matters: price, year, body style, fuel and more.</li>
              <li>Compare up to three cars side by side.</li>
            </ul>
          </div>

          {/* Scene 3 — Intelligence */}
          <div className="revv-cine-scene" style={scene(2)}>
            <p className="revv-cine-kicker">02 · Intelligence</p>
            <h2 className="revv-cine-heading">Smarter, <span>by design.</span></h2>
            <ul className="revv-cine-features">
              <li>
                <span className="revv-cine-status" data-live="true">Available</span>
                <strong>Smart Car Finder</strong>
                Describe what you need in plain words. It ranks listings and explains every match.
              </li>
              <li>
                <span className="revv-cine-status" data-live="true">Available</span>
                <strong>Seller insights</strong>
                Views, watchers and enquiries, plus price guidance from comparable REVV listings.
              </li>
              <li>
                <span className="revv-cine-status">Coming later</span>
                <strong>AI valuations</strong>
                Price estimates with clear confidence ranges.
              </li>
            </ul>
          </div>

          {/* Scene 4 — Marketplace */}
          <div className="revv-cine-scene revv-cine-market" style={scene(3)}>
            <p className="revv-cine-kicker">03 · Marketplace</p>
            <h2 className="revv-cine-heading">Your next car <span>starts here.</span></h2>
            <div className="revv-cine-actions">
              <a className="revv-cine-primary" href="#explore">Browse cars <span aria-hidden="true">↓</span></a>
              <Link className="revv-cine-secondary" href="/sell">Sell your car</Link>
            </div>
            <dl className="revv-cine-stats">
              <div><dt>Vehicles listed</dt><dd>{vehicleCount === null ? "—" : vehicleCount.toLocaleString("en-NZ")}</dd></div>
              <div><dt>NZ locations</dt><dd>{locationCount === null ? "—" : locationCount.toLocaleString("en-NZ")}</dd></div>
              <div><dt>Built in</dt><dd>Aotearoa</dd></div>
            </dl>
          </div>
        </div>

        <div className="revv-cine-hint" aria-hidden="true"><span />Scroll</div>
        <div className="revv-cine-bar" aria-hidden="true"><i /></div>
        <p className="revv-cine-note">Private beta. Current listings are demonstration and testing data.</p>
        <a className="revv-cine-credit" href="/hero3d/ATTRIBUTION.txt" target="_blank" rel="noreferrer">Scene credits ↗</a>
      </div>
    </section>
  );
}
