"use client";
/* Imperative animation refs and DOM styles are intentionally updated outside React renders. */
/* eslint-disable react-hooks/immutability */
import { useEffect, type RefObject, type MutableRefObject } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { chapter, CHAPTERS, introVisibility, logoVisibility, smooth } from "./sequence";

type Props = {
  root: RefObject<HTMLElement | null>;
  progress: MutableRefObject<number>;
  invalidateRef: MutableRefObject<(() => void) | null>;
  active: boolean;
};
export default function ScrollSequence({ root, progress, invalidateRef, active }: Props) {
  useEffect(() => {
    const element = root.current;
    if (!element || !active) return;
    gsap.registerPlugin(ScrollTrigger);
    const copy = element.querySelector<HTMLElement>("[data-hero-copy]")!;
    const caption = element.querySelector<HTMLElement>("[data-hero-chapter]")!;
    const intro = element.querySelector<HTMLElement>("[data-hero-intro]");
    const nav = document.querySelector<HTMLElement>("body > header");
    let visible = true;
    const update = (p: number) => {
      progress.current = p;
      element.style.setProperty("--hero-reveal", String(logoVisibility(p)));
      element.style.setProperty("--hero-intro", String(introVisibility(p)));
      element.style.setProperty("--hero-shift", `${(1 - smooth(0.3, 0.46, p)) * 24}px`);
      element.style.setProperty("--hero-exit", String(smooth(0.92, 1, p)));
      element.style.setProperty("--hero-progress", String(p));
      element.dataset.progress = p.toFixed(4);
      copy.inert = logoVisibility(p) < 0.35;
      if (intro) intro.inert = introVisibility(p) < 0.35;
      caption.textContent = CHAPTERS[chapter(p)];
      element.dataset.logo = logoVisibility(p).toFixed(4);
      if (visible && !document.hidden) invalidateRef.current?.();
    };
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: () => `top ${nav?.getBoundingClientRect().height ?? 74}px`,
      // A short scrub eases the car toward the scroll position, so wheel notches
      // and fast flicks read as continuous motion; it still reverses with scroll.
      end: "bottom bottom", scrub: 0.6,
      onUpdate: (self) => update(self.progress),
      onRefresh: (self) => update(self.progress),
    });
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) invalidateRef.current?.();
    });
    observer.observe(element);
    const resize = new ResizeObserver(() => {
      element.style.setProperty("--revv-nav-height", `${nav?.getBoundingClientRect().height ?? 74}px`);
      ScrollTrigger.refresh();
    });
    if (nav) resize.observe(nav);
    const resume = () => { if (!document.hidden && visible) invalidateRef.current?.(); };
    document.addEventListener("visibilitychange", resume);
    update(trigger.progress);
    return () => {
      trigger.kill(); observer.disconnect(); resize.disconnect();
      document.removeEventListener("visibilitychange", resume);
      copy.inert = false;
      if (intro) intro.inert = false;
    };
  }, [active, root, progress, invalidateRef]);
  return null;
}
