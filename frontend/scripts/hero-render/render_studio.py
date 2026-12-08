"""REVV landing page: metallic blue car in a dark photo studio, rendered with Blender Cycles.

A 180-frame sequence the homepage scrubs with the scroll position
(src/components/hero3d/HeroScroll.tsx). Four scenes:
    0– 40  Entrance: the car emerges from darkness, headlights on, studio lights rise
   40–110  Discovery: the camera orbits from the front, past the side, to the rear
  110–145  Intelligence: the camera moves into a close-up of the rear wheel and lamp
  145–179  Marketplace: the camera lifts away while the lights dim to black

Usage (from frontend/scripts/hero-render):
  blender -b --factory-startup -P render_studio.py -- --out /tmp/studio \
      [--width 1920 --height 1080] [--samples 32] [--frames 0,40,75,110,145,179] [--scale 100]
Then encode_garage.sh /tmp/studio <out> --prefix studio turns the PNGs into web frames.

Vehicle: "BMW m4 CSL 2023" by Black Snow (CC BY 4.0), see public/hero3d/ATTRIBUTION.txt.
REVV repaints it metallic blue and removes every badge material.
"""

import argparse
import math
import sys
from pathlib import Path

import bpy
import mathutils

sys.path.insert(0, str(Path(__file__).parent))
import render_drive as base  # noqa: E402  (car import, material tuning, headlights)

FRAMES = 180
SMOOTH = '--rough-panels' not in sys.argv  # smooth painted panels by default
# weldsub (default) gave the cleanest long reflections in side-by-side tests.
PANEL_MODE = next((m for m in ('subsurf', 'weld', 'normals') if f'--{m}' in sys.argv), 'weldsub')
SOFT = '--old-lights' not in sys.argv
SCALE = 4.79 / 4.541  # true length of the car the model represents


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--scale", type=int, default=100)
    p.add_argument("--samples", type=int, default=32)
    p.add_argument("--frames", default="")
    p.add_argument("--rough-panels", action="store_true")
    p.add_argument("--subsurf", action="store_true")
    p.add_argument("--weld", action="store_true", help="weld split panel seams, then smooth normals")
    p.add_argument("--weldsub", action="store_true", help="weld seams, then subdivide (default)")
    p.add_argument("--normals", action="store_true", help="old shading-only smoothing")
    p.add_argument("--old-lights", action="store_true", help="first-version strip lighting")
    return p.parse_args(argv)


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ render
def setup_render(args):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for device in prefs.devices:
            device.use = True
        scene.cycles.device = "GPU"
    except Exception:
        scene.cycles.device = "CPU"
    scene.cycles.samples = args.samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.glossy_bounces = 4
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.blur_glossy = 1.0
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = args.scale
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    scene.render.fps = 30
    scene.frame_start, scene.frame_end = 0, FRAMES - 1
    world = bpy.data.worlds.new("Studio black")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    scene.world = world


# --------------------------------------------------------------- materials
def material(name, color, rough, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m, bsdf


def blue_paint(meshes):
    """REVV blue metallic with a clear coat; accents stay gloss black; badges removed."""
    paint, bsdf = material("REVV blue metallic", (0.012, 0.05, 0.27), 0.3, metal=0.9)
    bsdf.inputs["Coat Weight"].default_value = 1.0
    bsdf.inputs["Coat Roughness"].default_value = 0.025
    bsdf.inputs["Coat IOR"].default_value = 1.5
    # Fine metallic flake: tiny roughness variation so highlights sparkle a little.
    nodes, links = paint.node_tree.nodes, paint.node_tree.links
    flake = nodes.new("ShaderNodeTexNoise")
    flake.inputs["Scale"].default_value = 900
    rough = nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.24
    rough.inputs["To Max"].default_value = 0.36
    links.new(flake.outputs["Fac"], rough.inputs["Value"])
    links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    painted = set()
    plain, _ = material("Debadged", (0.01, 0.011, 0.013), 0.3)
    for obj in meshes:
        for slot in obj.material_slots:
            name = slot.material.name if slot.material else ""
            if "badge" in name.lower():
                slot.material = plain
            elif name.startswith("M4xNME_Paint") and not name.startswith("M4xNME_Paint2"):
                slot.material = paint
                painted.add(obj)
    # Smooth the simplified body panels so long reflections stay straight.
    if SMOOTH:
        for obj in painted:
            if PANEL_MODE in ("weld", "weldsub"):
                weld_panel(obj)
            if PANEL_MODE == "weldsub":
                mod = obj.modifiers.new("Smooth panels", "SUBSURF")
                mod.levels = mod.render_levels = 2
                mod.boundary_smooth = "PRESERVE_CORNERS"
                mod.use_creases = True
            elif PANEL_MODE == "subsurf":
                mod = obj.modifiers.new("Smooth panels", "SUBSURF")
                mod.levels = mod.render_levels = 1
                mod.boundary_smooth = "PRESERVE_CORNERS"
            else:  # shading only: geometry stays put, so no gaps open at panel edges
                for poly in obj.data.polygons:
                    poly.use_smooth = True
                mod = obj.modifiers.new("Panel normals", "WEIGHTED_NORMAL")
                mod.mode = "FACE_AREA"
                mod.weight = 80
                mod.keep_sharp = True


def weld_panel(obj):
    """The imported panels are triangles split along UV seams, so shading breaks at
    every seam and long reflections ripple. Weld the seams, pair triangles into
    quads, and mark only real creases sharp."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)
    bmesh.ops.join_triangles(bm, faces=bm.faces, angle_face_threshold=math.radians(30),
                             angle_shape_threshold=math.radians(40))
    for edge in bm.edges:
        edge.smooth = not (edge.is_manifold and edge.calc_face_angle(0) > math.radians(50))
    bm.to_mesh(obj.data)
    bm.free()
    for poly in obj.data.polygons:
        poly.use_smooth = True


def studio_floor():
    """Dark polished studio floor: glossy, with soft uneven roughness."""
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.scale = (60, 60, 1)
    m, bsdf = material("Studio floor", (0.012, 0.012, 0.014), 0.2)
    nodes, links = m.node_tree.nodes, m.node_tree.links
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.7
    noise.inputs["Detail"].default_value = 5
    rough = nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.34 if SOFT else 0.22
    rough.inputs["To Max"].default_value = 0.52 if SOFT else 0.42
    if SOFT:
        # Darker, less reflective, glossier: a dim mirror of the car, not a grey disc.
        bsdf.inputs["Base Color"].default_value = (0.006, 0.006, 0.008, 1)
        bsdf.inputs["Specular IOR Level"].default_value = 0.3
        rough.inputs["To Min"].default_value = 0.16
        rough.inputs["To Max"].default_value = 0.34
    links.new(noise.outputs["Fac"], rough.inputs["Value"])
    links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    floor.data.materials.append(m)


# ----------------------------------------------------------------- lights
def key_energy(light, values):
    for frame, value in sorted(values.items()):
        light.data.energy = value
        light.data.keyframe_insert("energy", frame=frame)


def rect_light(name, location, target, energy, size, size_y, color=(1, 1, 1)):
    light = base.add_light(name, "AREA", location, target, energy, color)
    light.data.shape = "RECTANGLE"
    light.data.size, light.data.size_y = size, size_y
    return light


def studio_lights():
    """Overhead softbox, two long side strips and a cool rim light. They rise as the
    car emerges and dim at the end, handing over to the dark marketplace page."""
    if SOFT:
        soft_studio_lights()
        return
    softbox = rect_light("Overhead softbox", (0, 0, 4.4), (0, 0, 0), 0, 7.5, 2.4)
    left = rect_light("Strip left", (0.2, -4.2, 2.8), (0, 0, 0.5), 0, 6.5, 0.22)
    right = rect_light("Strip right", (0.2, 4.2, 2.8), (0, 0, 0.5), 0, 6.5, 0.22)
    rim = rect_light("Rim", (5.5, 2.5, 1.6), (0, 0, 0.6), 160, 4, 1.2, (0.6, 0.75, 1.0))
    key_energy(softbox, {0: 0, 14: 0, 40: 420, 60: 700, 145: 700, 179: 120})
    for strip in (left, right):
        key_energy(strip, {0: 0, 24: 0, 52: 420, 145: 420, 179: 60})
    key_energy(rim, {0: 160, 40: 160, 70: 90, 179: 40})


def soft_studio_lights():
    """Large diffusers instead of thin strips: broad, even gradients along the
    panels (the way car studios shoot), a higher softbox so the floor gets a soft
    falloff instead of hot pools, and a low fill that opens up the close-up wheel."""
    softbox = rect_light("Overhead softbox", (0, 0, 5.6), (0, 0, 0), 0, 9.0, 3.6)
    left = rect_light("Side diffuser left", (0.3, -5.4, 3.1), (0, 0, 0.6), 0, 7.5, 1.6)
    right = rect_light("Side diffuser right", (0.3, 5.4, 3.1), (0, 0, 0.6), 0, 7.5, 1.6)
    rim = rect_light("Rim", (6.0, 2.8, 1.7), (0, 0, 0.6), 160, 4.5, 1.4, (0.6, 0.75, 1.0))
    fill = rect_light("Low fill", (3.4, -3.6, 0.55), (1.7, -0.9, 0.35), 0, 2.2, 0.8, (0.85, 0.9, 1.0))
    key_energy(softbox, {0: 0, 14: 0, 40: 400, 56: 420, 68: 220, 88: 220, 104: 520, 140: 420, 179: 100})
    key_energy(left, {0: 0, 24: 0, 52: 170, 70: 120, 145: 120, 179: 25})
    # The far-side diffuser mirrors in the floor during the side view: dip it there.
    key_energy(right, {0: 0, 24: 0, 52: 150, 64: 40, 92: 40, 108: 120, 145: 120, 179: 25})
    key_energy(rim, {0: 160, 40: 160, 70: 100, 179: 40})
    key_energy(fill, {0: 0, 115: 0, 138: 45, 152: 45, 170: 0})
    # Grid-style spread: the softbox and diffusers light the car, not the whole floor.
    softbox.data.spread = math.radians(75)
    for side in (left, right):
        side.data.spread = math.radians(80)


# ----------------------------------------------------------------- camera
# (frame, azimuth deg around the car, radius m, height m, look-at target, focal mm)
# The car's nose points to -X, so azimuth 180 looks at the front, 270 the left side.
CAMERA_KEYS = [
    (0,   190, 9.5, 0.62, (0.0, 0.0, 0.62), 50),
    (40,  216, 7.2, 0.95, (0.0, 0.0, 0.55), 42),
    (75,  268, 8.1, 1.2, (0.1, 0.0, 0.55), 40),
    (110, 322, 6.8, 1.45, (0.2, 0.0, 0.5), 40),
    (145, 316, 3.6, 1.0, (1.7, -0.5, 0.72), 50),
    (179, 300, 10.5, 5.2, (0.0, 0.0, 0.2), 35),
]


def camera_at(frame):
    for k0, k1 in zip(CAMERA_KEYS, CAMERA_KEYS[1:]):
        if k0[0] <= frame <= k1[0]:
            u = smooth((frame - k0[0]) / (k1[0] - k0[0]))
            mix = lambda a, b: a + (b - a) * u  # noqa: E731
            az, r, h = mix(k0[1], k1[1]), mix(k0[2], k1[2]), mix(k0[3], k1[3])
            target = tuple(mix(a, b) for a, b in zip(k0[4], k1[4]))
            lens = mix(k0[5], k1[5])
            break
    else:
        _, az, r, h, target, lens = CAMERA_KEYS[-1]
    a = math.radians(az)
    return (r * math.cos(a), r * math.sin(a), h), target, lens


def build_camera():
    data = bpy.data.cameras.new("Studio camera")
    data.sensor_width = 36
    data.clip_start, data.clip_end = 0.05, 200
    data.dof.use_dof = True
    data.dof.aperture_fstop = 2.4
    cam = bpy.data.objects.new("Studio camera", data)
    bpy.context.scene.collection.objects.link(cam)
    target = bpy.data.objects.new("Camera target", None)
    bpy.context.scene.collection.objects.link(target)
    track = cam.constraints.new("TRACK_TO")
    track.target = target
    track.track_axis, track.up_axis = "TRACK_NEGATIVE_Z", "UP_Y"
    data.dof.focus_object = target
    for frame in range(FRAMES):
        pos, tgt, lens = camera_at(frame)
        cam.location, target.location, data.lens = pos, tgt, lens
        cam.keyframe_insert("location", frame=frame)
        target.keyframe_insert("location", frame=frame)
        data.keyframe_insert("lens", frame=frame)
    bpy.context.scene.camera = cam


# ------------------------------------------------------------------- main
def main():
    args = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_render(args)
    car, chassis, _wheels, meshes = base.build_car()
    car.scale = (SCALE,) * 3
    bpy.context.view_layer.update()
    lo = mathutils.Vector((1e9,) * 3)
    hi = -lo
    for obj in meshes:
        for corner in obj.bound_box:
            w = obj.matrix_world @ mathutils.Vector(corner)
            lo, hi = mathutils.Vector(map(min, lo, w)), mathutils.Vector(map(max, hi, w))
    centre = (lo + hi) / 2
    car.location = (-centre.x, -centre.y, -lo.z + 0.002)
    bpy.context.view_layer.update()
    blue_paint(meshes)
    for light in base.add_headlights(chassis, meshes):
        light.data.energy = 260
    studio_floor()
    studio_lights()
    build_camera()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    frames = [int(f) for f in args.frames.split(",") if f] or list(range(FRAMES))
    scene = bpy.context.scene
    for frame in frames:
        target = out / f"studio_{frame:04d}.png"
        if target.exists():
            continue
        scene.frame_set(frame)
        scene.render.filepath = str(target)
        bpy.ops.render.render(write_still=True)
        print("FRAME", frame, flush=True)


main()
