"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Component, useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import ScrollSequence from "./ScrollSequence";
import HeroVideo from "./HeroVideo";
import { plateLayout } from "./sequence";

const HeroCanvas = dynamic(() => import("./HeroCanvas"), { ssr: false });
class SceneBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

type SceneProps = {
  progress: MutableRefObject<number>;
  invalidateRef: MutableRefObject<(() => void) | null>;
  onReady: () => void;
  onFailure: () => void;
};
/** Live WebGL fallback, used only if the pre-rendered video can't play. */
function WebGLScene({ progress, invalidateRef, onReady, onFailure }: SceneProps) {
  const [supported] = useState(() => {
    const probe = document.createElement("canvas");
    const context = probe.getContext("webgl2");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(context);
  });
  useEffect(() => {
    if (!supported) onFailure();
  }, [supported, onFailure]);
  if (!supported) return null;
  return <div className="revv3d-canvas" aria-hidden="true">
    <SceneBoundary onFailure={onFailure}>
      <HeroCanvas progress={progress} invalidateRef={invalidateRef} onReady={onReady} onFailure={onFailure} />
    </SceneBoundary>
  </div>;
}

type Props = { vehicleCount: number | null; locationCount: number | null };
export default function Revv3DHero({ vehicleCount, locationCount }: Props) {
  const root = useRef<HTMLElement>(null);
  const progress = useRef(0);
  const invalidateRef = useRef<(() => void) | null>(null);
  const [mode, setMode] = useState<"loading" | "ready" | "static">("loading");
  const [mountScene, setMountScene] = useState(false);
  // Prefer the pre-rendered photoreal drive; fall back to live WebGL if it can't play.
  const [engine, setEngine] = useState<"video" | "webgl">("video");
  const videoFailed = useCallback(() => setEngine("webgl"), []);
  const ready = useCallback(() => setMode("ready"), []);
  const failure = useCallback(() => { setMode("static"); setMountScene(false); }, []);
  // Keep the CSS fallback/still cropped exactly like the WebGL backdrop.
  useEffect(() => {
    const element = root.current;
    const stage = element?.querySelector<HTMLElement>(".revv3d-stage");
    if (!element || !stage) return;
    const update = () => {
      const { width, height } = stage.getBoundingClientRect();
      if (!width || !height) return;
      const layout = plateLayout(width, height);
      element.style.setProperty("--revv-plate-x", `${(layout.crop * 100).toFixed(2)}%`);
      element.style.setProperty("--revv-still-x", `${(layout.stillCrop * 100).toFixed(2)}%`);
      element.style.setProperty("--revv-video-x", `${(layout.videoCrop * 100).toFixed(2)}%`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const setup = () => {
      if (disposed) return;
      clearTimeout(timer);
      if (preference.matches) { failure(); return; }
      setMode("loading"); setMountScene(true);
      // Failed downloads or a stalled graphics driver must never leave an empty, long hero.
      timer = setTimeout(() => {
        if (root.current?.dataset.mode !== "ready") failure();
      }, 12000);
    };
    const frame = requestAnimationFrame(setup);
    preference.addEventListener("change", setup);
    return () => { disposed = true; cancelAnimationFrame(frame); clearTimeout(timer); preference.removeEventListener("change", setup); };
  }, [failure]);

  return <section ref={root} className="revv3d" data-mode={mode} aria-label="REVV — Auckland after hours">
    <div className="revv3d-stage">
      <div className="revv3d-fallback" aria-hidden="true" />
      {mountScene && engine === "video" && <div className="revv3d-canvas" aria-hidden="true">
        <HeroVideo progress={progress} invalidateRef={invalidateRef} onReady={ready} onFailure={videoFailed} />
      </div>}
      {mountScene && engine === "webgl" && <WebGLScene progress={progress} invalidateRef={invalidateRef} onReady={ready} onFailure={failure} />}
      <div className="revv3d-shade" aria-hidden="true" />
      <div className="revv3d-topline">
        <span><i /> AUCKLAND, NEW ZEALAND <span className="revv3d-coordinate">36.8485° S · 174.7633° E</span></span>
        <div className="revv3d-controls">
          {mode === "ready" && <button type="button" onClick={failure}>Still view</button>}
          <a href="#explore">Skip to vehicles <span aria-hidden="true">↗</span></a>
        </div>
      </div>
      {/* First screen: a clear headline and actions before any scrolling. */}
      <div className="revv3d-intro" data-hero-intro>
        <p className="revv3d-eyebrow">NEW ZEALAND’S SMARTER CAR MARKETPLACE</p>
        <p className="revv3d-intro-title">Find your<br />next drive.</p>
        <p className="revv3d-intro-note">Real listings, honest matching and clear prices, from Auckland to Invercargill.</p>
        <div className="revv3d-actions">
          <a className="revv3d-primary" href="#explore">Explore cars <span aria-hidden="true">↗</span></a>
          <Link className="revv3d-secondary" href="/ai-car-finder">Smart Car Finder</Link>
        </div>
      </div>
      <div className="revv3d-copy" data-hero-copy inert={mode === "loading"}>
        <p className="revv3d-eyebrow">A NEW ERA OF AUTOMOTIVE</p>
        <h1 aria-label="REVV">REV<span>V</span></h1>
        <h2>Drive Smarter.<br /><span>Buy Better.</span></h2>
        <p className="revv3d-description">The next generation of buying, selling and managing vehicles in New Zealand.</p>
        <div className="revv3d-actions">
          <a className="revv3d-primary" href="#explore">Explore Vehicles <span aria-hidden="true">↗</span></a>
          <Link className="revv3d-secondary" href="/sell">Sell Your Vehicle</Link>
        </div>
      </div>
      <div className="revv3d-bottom">
        <div className="revv3d-stats" aria-label="Marketplace statistics">
          <div><strong>{vehicleCount === null ? "—" : vehicleCount.toLocaleString("en-NZ")}</strong><span>Vehicles listed</span></div>
          <div><strong>{locationCount === null ? "—" : locationCount.toLocaleString("en-NZ")}</strong><span>NZ locations</span></div>
          <div><strong className="revv3d-nz">REVV</strong><span>Built in NZ</span></div>
        </div>
        <div className="revv3d-scroll" aria-hidden="true"><span data-hero-chapter>The city</span><b /><span>SCROLL TO DRIVE ↓</span></div>
      </div>
      <p className="revv3d-development">In development. Current listings are demonstration and testing data.</p>
      <div className="revv3d-transition" aria-hidden="true" />
      <a className="revv3d-credit" href="/hero3d/ATTRIBUTION.txt" target="_blank" rel="noreferrer">Scene credits ↗</a>
    </div>
    <ScrollSequence root={root} progress={progress} invalidateRef={invalidateRef} active={mode === "ready"} />
  </section>;
}
