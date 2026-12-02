const DEMO_PATTERN = /\s*[-–—]?\s*DEMO\s*[-–—]?\s*NOT\s+FOR\s+SALE\s*/i;

/**
 * Demo listings must stay clearly marked. This moves the marker out of the
 * title text so pages can show it as a prominent badge instead.
 */
export function demoLabel(value: string | null | undefined) {
  const text = value ?? "";
  return {
    isDemo: DEMO_PATTERN.test(text),
    clean: text.replace(DEMO_PATTERN, "").trim() || text,
  };
}
