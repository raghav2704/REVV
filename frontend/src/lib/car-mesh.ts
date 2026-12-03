/*
 * REVV's original low-poly coupé, drawn as flat-shaded SVG polygons.
 *
 * A deliberately tiny renderer (no WebGL, no three.js): ~60 faces are rotated,
 * back-face culled, painter-sorted and projected. It runs identically on the
 * server, so every mark ships as a static SVG frame first and only animates
 * once it is on screen. The shape is a generic wedge coupé of our own design,
 * not modelled on any manufacturer's car.
 *
 * Axes: x = length (front is +x), y = up, z = width.
 */

type Vec = [number, number, number];
type Kind = "body" | "glass" | "wheel" | "hub" | "head" | "tail";
type Face = { pts: Vec[]; kind: Kind; layer: number; normal: Vec };

export type Poly = { points: string; fill: string; stroke: string; key: string };
export type Frame = { polys: Poly[]; shadow: string };

const BODY_W = 0.92;
const CABIN_BASE_W = 0.76;
const ROOF_W = 0.6;

// Side profile of the lower body (x, y), front to back along the top, then underneath.
const P = {
  frontLow: [2.12, 0.34],
  bumperTop: [2.22, 0.58],
  hoodFront: [1.96, 0.78],
  cowl: [0.62, 0.94],
  deck: [-1.62, 0.98],
  tailTop: [-2.14, 0.9],
  tailLow: [-2.16, 0.42],
  rearUnder: [-1.92, 0.3],
  frontUnder: [1.92, 0.3],
} as const;
const ROOF_FRONT: [number, number] = [-0.12, 1.36];
const ROOF_REAR: [number, number] = [-0.94, 1.32];

const v = (x: number, y: number, z: number): Vec => [x, y, z];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const centroid = (pts: Vec[]): Vec => {
  const c: Vec = [0, 0, 0];
  for (const p of pts) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
  return [c[0] / pts.length, c[1] / pts.length, c[2] / pts.length];
};

/** Normal from the first three points, flipped to point away from the part's centre. */
function face(pts: Vec[], kind: Kind, layer: number, centre: Vec): Face {
  let n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  if (dot(n, sub(centroid(pts), centre)) < 0) n = [-n[0], -n[1], -n[2]];
  return { pts, kind, layer, normal: n };
}

function buildMesh(): Face[] {
  const faces: Face[] = [];
  const bodyCentre = v(0, 0.62, 0);
  const cabinCentre = v(-0.5, 1.05, 0);
  const side = (pt: readonly [number, number] | [number, number], z: number) => v(pt[0], pt[1], z);

  // Lower body: two side panels plus the strips that join them around the profile.
  const ring = [P.frontLow, P.bumperTop, P.hoodFront, P.cowl, P.deck, P.tailTop, P.tailLow, P.rearUnder, P.frontUnder];
  // Layers: far wheels 0 < side panels 1 < near wheels 1.5 < profile strips 2 < cabin 3 < lamps 4.
  // Near wheels sit over the flat side panel but under the nose and tail strips in front of them.
  for (const z of [BODY_W, -BODY_W]) faces.push(face(ring.map((p) => side(p, z)), "body", 1, bodyCentre));
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    faces.push(face([side(a, BODY_W), side(b, BODY_W), side(b, -BODY_W), side(a, -BODY_W)], "body", 2, bodyCentre));
  }

  // Cabin (greenhouse), narrower than the body and tapering to the roof.
  const c3 = (z: number) => v(P.cowl[0] - 0.06, P.cowl[1], z);
  const c4 = (z: number) => v(ROOF_FRONT[0], ROOF_FRONT[1], z);
  const c5 = (z: number) => v(ROOF_REAR[0], ROOF_REAR[1], z);
  const c6 = (z: number) => v(P.deck[0] + 0.1, P.deck[1], z);
  for (const s of [1, -1]) {
    faces.push(face([c3(s * CABIN_BASE_W), c4(s * ROOF_W), c5(s * ROOF_W), c6(s * CABIN_BASE_W)], "glass", 3, cabinCentre));
  }
  faces.push(face([c3(CABIN_BASE_W), c3(-CABIN_BASE_W), c4(-ROOF_W), c4(ROOF_W)], "glass", 3, cabinCentre));
  faces.push(face([c4(ROOF_W), c4(-ROOF_W), c5(-ROOF_W), c5(ROOF_W)], "body", 3, cabinCentre));
  faces.push(face([c5(ROOF_W), c5(-ROOF_W), c6(-CABIN_BASE_W), c6(CABIN_BASE_W)], "glass", 3, cabinCentre));

  // Light bars sit a hair proud of their panels so they always win the sort.
  const lift = 0.012;
  for (const s of [1, -1]) {
    const zi = s * 0.42;
    const zo = s * 0.86;
    const at = (t: number, z: number) => {
      const x = P.bumperTop[0] + (P.hoodFront[0] - P.bumperTop[0]) * t;
      const y = P.bumperTop[1] + (P.hoodFront[1] - P.bumperTop[1]) * t;
      return v(x + lift, y + lift, z);
    };
    faces.push(face([at(0.18, zi), at(0.18, zo), at(0.62, zo), at(0.62, zi)], "head", 4, bodyCentre));
  }
  const tx = P.tailTop[0] - lift;
  faces.push(face([v(tx, 0.84, 0.86), v(tx, 0.84, -0.86), v(tx, 0.74, -0.86), v(tx, 0.74, 0.86)], "tail", 4, bodyCentre));

  // Wheels: octagonal prisms that stand slightly proud of the body.
  const SEG = 8;
  for (const wx of [1.34, -1.3]) {
    for (const s of [1, -1]) {
      const zIn = s * 0.74;
      const zOut = s * 1.02;
      const centre = v(wx, 0.36, s * 0.87);
      const rim = (z: number, r: number) =>
        Array.from({ length: SEG }, (_, k) => {
          const a = (k / SEG) * Math.PI * 2 + Math.PI / SEG;
          return v(wx + Math.cos(a) * r, 0.36 + Math.sin(a) * r, z);
        });
      const outer = rim(zOut, 0.37);
      const inner = rim(zIn, 0.37);
      faces.push(face(outer, "wheel", 0, centre)); // layer set per frame
      faces.push(face(rim(zOut + s * 0.004, 0.19), "hub", 0, centre));
      for (let k = 0; k < SEG; k++) {
        const n = (k + 1) % SEG;
        faces.push(face([outer[k], outer[n], inner[n], inner[k]], "wheel", 0, centre));
      }
    }
  }
  return faces;
}

const MESH = buildMesh();

// Brand palette: midnight paint with a blue rake light, cyan lamps.
const LIGHT = norm([0.45, 0.85, 0.55]);
const RIM = norm([-0.6, 0.2, -0.8]);
const BASE: Record<Kind, [number, number, number]> = {
  body: [44, 96, 214],
  glass: [10, 20, 40],
  wheel: [14, 18, 26],
  hub: [120, 140, 170],
  head: [190, 245, 255],
  tail: [61, 123, 255],
};

function shade(kind: Kind, n: Vec): [string, string] {
  const [r, g, b] = BASE[kind];
  if (kind === "head" || kind === "tail") {
    const c = `rgb(${r},${g},${b})`;
    return [c, c];
  }
  const diffuse = Math.max(0, dot(n, LIGHT));
  const rim = Math.max(0, dot(n, RIM)) * 0.35;
  const amb = kind === "glass" ? 0.9 : 0.32;
  const k = amb + diffuse * (kind === "glass" ? 0.9 : 0.85) + rim;
  const glassSky = kind === "glass" ? Math.max(0, n[1]) * 70 : 0;
  const f = (c: number, extra = 0) => Math.min(255, Math.round(c * k + extra));
  const fill = `rgb(${f(r, glassSky * 0.5)},${f(g, glassSky * 0.8)},${f(b, glassSky)})`;
  const stroke = `rgba(170,205,255,${kind === "wheel" ? 0.08 : 0.22})`;
  return [fill, stroke];
}

/**
 * Projects the car at a heading (radians, 0 = side on) for a square viewBox
 * of `size` units. Pitch tilts the camera down onto the car.
 */
export function renderCar(yaw: number, size = 100, pitch = 0.32): Frame {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const scale = size / 5.1;
  const ox = size / 2;
  const oy = size * 0.6;

  const turn = (p: Vec, lift: number): Vec => {
    // yaw about y, then pitch about x; the viewer sits on +z in view space
    const x = p[0] * cy - p[2] * sy;
    const z0 = p[0] * sy + p[2] * cy;
    const y0 = p[1] - lift;
    return [x, y0 * cp - z0 * sp, y0 * sp + z0 * cp];
  };
  const rotate = (p: Vec) => turn(p, 0.6);
  const rotateDir = (d: Vec) => turn(d, 0);
  const project = (p: Vec) => {
    const persp = 1 / (1 - p[2] * 0.045);
    return [ox + p[0] * scale * persp, oy - p[1] * scale * persp] as const;
  };
  const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

  // Which side of the car faces the camera? Its wheels are drawn last.
  const nearPositive = rotateDir([0, 0, 1])[2] > 0;

  const drawn: { depth: number; layer: number; poly: Poly }[] = [];
  MESH.forEach((f, i) => {
    const n = rotateDir(f.normal);
    if (n[2] <= 0.001) return; // back face
    const pts = f.pts.map(rotate);
    let layer = f.layer;
    if (f.kind === "wheel" || f.kind === "hub") {
      const near = centroid(f.pts)[2] > 0 === nearPositive;
      layer = (near ? 1.5 : 0) + (f.kind === "hub" ? 0.25 : 0);
    }
    const [fill, stroke] = shade(f.kind, n);
    drawn.push({
      depth: centroid(pts)[2],
      layer,
      poly: { key: String(i), fill, stroke, points: pts.map((p) => project(p).map(fmt).join(",")).join(" ") },
    });
  });
  drawn.sort((a, b) => a.layer - b.layer || a.depth - b.depth);

  const shadow = Array.from({ length: 18 }, (_, k) => {
    const a = (k / 18) * Math.PI * 2;
    return project(rotate([Math.cos(a) * 2.45, 0, Math.sin(a) * 1.25])).map(fmt).join(",");
  }).join(" ");

  return { polys: drawn.map((d) => d.poly), shadow };
}
