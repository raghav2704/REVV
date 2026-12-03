/* Small line icons that match the REVV type weight (replaces emoji, which render differently on every device). */
const PATHS = {
  car: "M4 15.5V12l2-4.5c.3-.6.9-1 1.6-1h8.8c.7 0 1.3.4 1.6 1L20 12v3.5M4 15.5h16M4 15.5V18h2.5v-2.5M20 15.5V18h-2.5v-2.5M7 12h10",
  offer: "M3 12l4-4 3 2 4-4 7 7-4 4M3 12l6 6 2-2M11 16l2-2M13 18l2-2",
  message: "M4 5h16v11H9l-5 4V5zM8 10h8M8 13h5",
  money: "M3 7h18v10H3zM7 7v10M17 7v10M12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  chart: "M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3",
  camera: "M4 8h3l2-2h6l2 2h3v11H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z",
  check: "M5 12.5l4.5 4.5L19 7.5",
} as const;

export type RevvIconName = keyof typeof PATHS;

export default function RevvIcon({ name, className = "h-5 w-5" }: { name: RevvIconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
