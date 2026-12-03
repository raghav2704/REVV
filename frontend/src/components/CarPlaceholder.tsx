/*
 * Shown wherever a listing has no photos: a clean side profile matching the
 * listing's body type, with the make faintly behind it. Purely decorative.
 */

const PROFILES: Record<string, string> = {
  Sedan: "M14 70 V58 Q16 50 30 48 L72 44 Q88 30 108 27 H150 Q170 28 186 42 L214 47 Q228 50 228 60 V70",
  Hatchback: "M20 70 V57 Q22 49 36 47 L74 43 Q92 28 114 26 H170 Q190 27 200 40 L214 50 Q220 54 220 62 V70",
  SUV: "M14 70 V52 Q15 44 28 42 L62 40 Q76 22 96 20 H180 Q198 21 208 36 L222 41 Q228 45 228 56 V70",
  Wagon: "M14 70 V56 Q16 49 30 47 L70 43 Q88 29 108 27 H206 Q218 28 222 40 L226 50 Q228 54 228 62 V70",
  Ute: "M14 70 V52 Q15 45 28 43 L58 41 Q72 24 90 22 H132 L136 44 H226 L228 70",
  Coupe: "M12 70 V60 Q14 53 28 51 L80 47 Q100 33 122 31 L150 32 Q172 36 196 48 L220 52 Q230 55 230 62 V70",
  Convertible: "M12 70 V60 Q14 53 28 51 L92 48 L102 38 L108 48 H196 L220 52 Q230 55 230 62 V70",
  "People Mover": "M14 70 V48 Q15 32 30 27 L62 20 H208 Q222 20 224 32 L228 70",
  Van: "M14 70 V48 Q15 32 30 27 L62 20 H208 Q222 20 224 32 L228 70",
};
const WINDOWS: Record<string, string> = {
  Sedan: "M80 44 Q93 33 110 31 H146 Q162 32 176 43 Z",
  Hatchback: "M82 43 Q96 31 116 30 H166 Q182 31 190 43 Z",
  SUV: "M70 40 Q82 26 98 24 H176 Q192 25 200 38 Z",
  Wagon: "M78 43 Q92 32 110 31 H204 Q212 32 214 43 Z",
  Ute: "M66 41 Q78 27 92 26 H128 L130 41 Z",
  Coupe: "M90 46 Q104 36 124 35 L148 36 Q164 39 178 46 Z",
  Convertible: "",
  "People Mover": "M40 40 L64 25 H204 Q214 25 216 34 L218 40 Z",
  Van: "M40 40 L64 25 H120 V40 Z",
};

type Props = {
  bodyType?: string | null;
  make?: string | null;
  /** Smaller caption for thumbnails. */
  compact?: boolean;
  caption?: string;
};

export default function CarPlaceholder({ bodyType, make, compact = false, caption = "Photos coming soon" }: Props) {
  const body = bodyType && PROFILES[bodyType] ? bodyType : "Sedan";
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_50%_35%,#1b3a66_0%,#0d1b30_55%,#08111f_100%)]">
      {make && !compact && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 top-[12%] select-none overflow-hidden whitespace-nowrap text-center text-[clamp(22px,3.6vw,56px)] font-black uppercase tracking-[.06em] text-white/[0.035]"
        >
          {make}
        </span>
      )}
      <svg viewBox="0 0 242 90" className={compact ? "w-[78%]" : "w-[62%] max-w-[420px]"} aria-hidden="true">
        <defs>
          <linearGradient id="revv-placeholder-stroke" x1="0" x2="1">
            <stop offset="0" stopColor="#3d7bff" />
            <stop offset="1" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        <ellipse cx="121" cy="80" rx="108" ry="5" fill="#000" opacity=".35" />
        <path d={PROFILES[body]} fill="#ffffff08" stroke="url(#revv-placeholder-stroke)" strokeWidth="1.6" strokeLinejoin="round" />
        {WINDOWS[body] && <path d={WINDOWS[body]} fill="#9cc3ff14" stroke="#9cc3ff55" strokeWidth="1" />}
        <path d="M14 70 H46 M76 70 H166 M196 70 H228" stroke="url(#revv-placeholder-stroke)" strokeWidth="1.6" />
        {[61, 181].map((x) => (
          <g key={x}>
            <circle cx={x} cy="70" r="14" fill="#08111f" stroke="url(#revv-placeholder-stroke)" strokeWidth="1.6" />
            <circle cx={x} cy="70" r="6" fill="none" stroke="#9cc3ff55" strokeWidth="1" />
          </g>
        ))}
      </svg>
      <span className={`mt-3 font-medium text-slate-400 ${compact ? "text-[9px]" : "text-xs"}`}>{caption}</span>
    </div>
  );
}
