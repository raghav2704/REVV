/** Pure, reversible scroll choreography. No elapsed time enters this timeline. */
export const clamp = (value: number) => Math.min(1, Math.max(0, value));
export const smooth = (a: number, b: number, p: number) => {
  const t = clamp((p - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const PARKED_X = 4.4;
export const VEHICLE_SCALE = 1.25;
export function vehicleX(p: number) {
  if (p < 0.45) {
    const t = clamp((p - 0.04) / 0.41);
    // Quintic ease has continuous velocity/acceleration at both ends.
    const travel = t * t * t * (t * (6 * t - 15) + 10);
    return 28 - (28 - PARKED_X) * travel;
  }
  if (p < 0.65) return PARKED_X;
  const t = clamp((p - 0.65) / 0.25);
  return PARKED_X - 38 * t * t * t;
}
// The opening headline leaves completely before REVV arrives (no overlapping
// text). REVV arrives while the car brakes into place and leaves as it pulls away.
export const introVisibility = (p: number) => 1 - smooth(0.18, 0.28, p);
export const logoVisibility = (p: number) => smooth(0.3, 0.42, p) * (1 - smooth(0.66, 0.78, p));
export const CHAPTERS = ["The city", "The arrival", "Your next drive", "The open road", "Discover"];
export function chapter(p: number) {
  return p < 0.2 ? 0 : p < 0.45 ? 1 : p < 0.65 ? 2 : p < 0.9 ? 3 : 4;
}

/*
 * Plate composition shared by the camera, the WebGL backdrop and the CSS
 * fallback so all three crop the 1672x941 reference plate identically.
 *
 * The parked car's projected envelope is a fixed fraction of plate width
 * (the camera fit is scale-invariant), measured from CameraController:
 * desktop 0.126 left / 0.169 right of the tyre anchor; portrait 0.133 / 0.177.
 * The crop slides from its preferred position only as far as needed to keep
 * that envelope on screen. Without this, windows narrower than ~1.65:1
 * (e.g. 1024x768, iPad portrait) pushed the car partly or fully off-screen.
 */
export const PLATE_WIDTH = 1672;
export const PLATE_HEIGHT = 941;
const EDGE_PADDING = 12;

function cropFactor(width: number, plate: number, preferred: number, left: number, right: number) {
  const spare = plate - width;
  if (spare <= 0) return preferred;
  const lowest = (plate * right - width + EDGE_PADDING) / spare;
  const highest = (plate * left - EDGE_PADDING) / spare;
  // If the car is wider than the window, centre it rather than favour one edge.
  const factor = lowest > highest ? (lowest + highest) / 2 : Math.min(highest, Math.max(lowest, preferred));
  return Math.min(1, Math.max(0, factor));
}

export function plateLayout(width: number, height: number) {
  const portrait = width < 760 || width / height < 1;
  const scale = Math.max(width / PLATE_WIDTH, height / PLATE_HEIGHT);
  const plate = PLATE_WIDTH * scale;
  const anchor = portrait ? 0.42 : 0.775;
  return {
    portrait,
    scale,
    anchor,
    anchorY: portrait ? 0.85 : 0.785,
    carWidth: portrait ? 0.31 : 0.295,
    crop: cropFactor(width, plate, portrait ? 0.42 : 0.5,
      anchor - (portrait ? 0.14 : 0.135), anchor + (portrait ? 0.185 : 0.175)),
    // The static still has a car baked in at 64.6%–90.6% of its width.
    stillCrop: cropFactor(width, plate, portrait ? 0.42 : 0.5, 0.646, 0.906),
    // The pre-rendered video's parked car (desktop anchor 0.775) spans 64.9%–94.4%.
    videoCrop: cropFactor(width, plate, portrait ? 0.42 : 0.5, 0.645, 0.95),
  };
}
