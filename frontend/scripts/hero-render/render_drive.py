"""Photoreal REVV hero drive-in, rendered offline with Blender Cycles.

Usage (from the repo root):
  blender -b --factory-startup -P frontend/scripts/hero-render/render_drive.py -- \
      --out /path/to/frames --samples 128 [--frames 0,82] [--test]

Renders the car (with shadows) on a transparent background, framed exactly like
the live WebGL hero (same camera maths as CameraController.tsx at the plate's
native 1672x941). encode.sh composites the frames over the dusk plate.
The choreography mirrors hero3d/sequence.ts and Vehicle3D.tsx.
"""

import argparse
import json
import math
import re
import shutil
import sys
from pathlib import Path

import bpy
import mathutils

ROOT = Path(__file__).resolve().parents[2]
GLB = ROOT / "public/hero3d/bmw-m4-csl.glb"
HDR = ROOT / "public/hero3d/venice-sunset-1k.hdr"
PLATE = ROOT / "public/hero3d/reference-dusk-plate.webp"
CAMERA = Path(__file__).with_name("camera.json")
FRAME_COUNT = 150
PARKED_X, SCALE, START_X = 4.4, 1.25, 28.0
TYRE_RADIUS = 0.348


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--samples", type=int, default=128)
    parser.add_argument("--frames", default="")
    parser.add_argument("--test", action="store_true")
    parser.add_argument("--scale", type=int, default=100)
    parser.add_argument("--reflection", action="store_true",
                        help="render the car mirrored below the road (wet-road reflection pass)")
    parser.add_argument("--lightpass", action="store_true",
                        help="render only the headlight light falling on a wet road (added onto the plate)")
    return parser.parse_args(argv)


# ----- choreography: a direct port of sequence.ts / Vehicle3D.tsx -----
def clamp(v):
    return min(1.0, max(0.0, v))


def smooth(a, b, p):
    t = clamp((p - a) / (b - a))
    return t * t * (3 - 2 * t)


def vehicle_x(p):
    if p < 0.45:
        t = clamp((p - 0.04) / 0.41)
        travel = t * t * t * (t * (6 * t - 15) + 10)
        return START_X - (START_X - PARKED_X) * travel
    if p < 0.65:
        return PARKED_X
    t = clamp((p - 0.65) / 0.25)
    return PARKED_X - 38 * t * t * t


def pose(p):
    x = vehicle_x(p)
    entry = 1 - smooth(0.12, 0.45, p)
    exit_ = smooth(0.65, 0.9, p)
    braking = smooth(0.29, 0.39, p) * (1 - smooth(0.405, 0.47, p))
    departure = smooth(0.65, 0.72, p) * (1 - smooth(0.78, 0.86, p))
    return {
        "x": x,
        "z3": -entry * 0.4 + exit_ * 0.5,  # three.js +Z (towards camera) -> Blender -Y
        "yaw": entry * 0.025 + exit_ * 0.02,
        "pitch": braking * 0.012 - departure * 0.007,
        "dip": -braking * 0.009,
        "wheel": (START_X - x) / (TYRE_RADIUS * SCALE),
    }


def three_to_blender(v):
    x, y, z = v
    return mathutils.Vector((x, -z, y))


# ----- scene -----
def setup_render(args, cam_info):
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
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 6
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.render.film_transparent = True
    scene.render.resolution_x = cam_info["W"]
    scene.render.resolution_y = cam_info["H"]
    scene.render.resolution_percentage = args.scale
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    # Filmic-style tone mapping keeps the black paint's highlights natural.
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    scene.view_settings.exposure = 0.05
    # A real camera's shutter: spinning wheels and a fast exit blur naturally.
    scene.render.fps = 30
    scene.frame_start, scene.frame_end = 0, FRAME_COUNT - 1
    scene.render.use_motion_blur = True
    # Short shutter: wheels blur, but a frame paused mid-scroll still looks crisp.
    scene.render.motion_blur_shutter = 0.15


def setup_world():
    world = bpy.data.worlds.new("Dusk")
    bpy.context.scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    nodes.clear()
    coords = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Rotation"].default_value[2] = 2.4 + math.pi
    env = nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(HDR))
    background = nodes.new("ShaderNodeBackground")
    background.inputs["Strength"].default_value = 0.34
    output = nodes.new("ShaderNodeOutputWorld")
    links.new(coords.outputs["Generated"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], env.inputs["Vector"])
    links.new(env.outputs["Color"], background.inputs["Color"])
    links.new(background.outputs["Background"], output.inputs["Surface"])


def add_light(name, kind, location, target, energy, color, size=1.0, spot=None):
    data = bpy.data.lights.new(name, kind)
    data.energy = energy
    data.color = color
    if kind == "AREA":
        data.size = size
    if kind == "SUN":
        data.angle = math.radians(size)
    if kind == "SPOT" and spot:
        data.spot_size, data.spot_blend = spot
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    direction = mathutils.Vector(target) - mathutils.Vector(location)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return obj


def setup_lights():
    # Warm low sun behind the car (the sunset side of the plate), cool city/sky fill.
    # Low warm sun behind the car (the sunset side), a broad cool sky fill from the
    # camera side, and a long warm strip that draws the orange edge highlights.
    add_light("Sunset key", "SUN", (30, 40, 6), (0, 0, 0), 1.6, (1.0, 0.55, 0.3), size=2.5)
    add_light("Sky fill", "AREA", (-6, -12, 9), (4, 0, 0.6), 130, (0.55, 0.68, 1.0), size=12)
    add_light("Sunset strip", "AREA", (8, 22, 2.2), (4, 0, 0.9), 900, (1.0, 0.5, 0.25), size=18)


def setup_reflector():
    """The real Auckland dusk plate as a huge backdrop that only reflections see.

    The camera never sees it (the composited photo does that job); paint and glass
    mirror the actual orange sky and city lights instead of a generic HDR.
    """
    bpy.ops.mesh.primitive_plane_add(size=1, location=(6, 46, 16))
    board = bpy.context.active_object
    board.name = "Sky reflector"
    board.scale = (190, 70, 1)
    board.rotation_euler = (math.radians(90), 0, 0)
    material = bpy.data.materials.new("Plate emission")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    image = nodes.new("ShaderNodeTexImage")
    image.image = bpy.data.images.load(str(PLATE))
    image.extension = "EXTEND"
    emission = nodes.new("ShaderNodeEmission")
    emission.inputs["Strength"].default_value = 1.6
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(image.outputs["Color"], emission.inputs["Color"])
    links.new(emission.outputs["Emission"], output.inputs["Surface"])
    board.data.materials.append(material)
    board.visible_camera = False
    board.visible_shadow = False
    board.visible_diffuse = False
    board.visible_volume_scatter = False


def setup_ground():
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.name = "Road catcher"
    # Only the strip of road the car drives along, and matte: the catcher should
    # record shadows, not mirror the reflector (the wet sheen is a separate pass).
    ground.scale = (120, 12, 1)
    ground.is_shadow_catcher = True
    ground.visible_glossy = False
    material = bpy.data.materials.new("Road catcher")
    material.use_nodes = True
    bsdf = material.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.05, 0.05, 0.055, 1)
    bsdf.inputs["Roughness"].default_value = 1.0
    ground.data.materials.append(material)


def setup_camera(cam_info):
    data = bpy.data.cameras.new("Plate camera")
    data.sensor_fit = "VERTICAL"
    data.angle_y = math.radians(cam_info["fovV"])
    W, H = cam_info["W"], cam_info["H"]
    ox, oy = cam_info["offsetPx"]
    # three.js setViewOffset in px -> Blender lens shift. With a vertical sensor
    # fit, Blender measures shift in units of the image height (verified by
    # projecting the parked tyre: see the ANCHOR line printed at start-up).
    data.shift_x = ox / H
    data.shift_y = -oy / H
    data.clip_start, data.clip_end = 0.1, 400
    cam = bpy.data.objects.new("Plate camera", data)
    bpy.context.scene.collection.objects.link(cam)
    position = three_to_blender(cam_info["position"])
    target = three_to_blender(cam_info["target"])
    cam.location = position
    cam.rotation_euler = (target - position).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam
    return cam


def tune_materials(meshes):
    seen = set()
    for obj in meshes:
        for slot in obj.material_slots:
            m = slot.material
            if not m or m.name in seen or not m.use_nodes:
                continue
            seen.add(m.name)
            bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            name = m.name

            def put(key, value):
                if key in bsdf.inputs:
                    for link in list(bsdf.inputs[key].links):
                        m.node_tree.links.remove(link)
                    bsdf.inputs[key].default_value = value

            if re.match(r"M4xNME_Paint(\.\d+)?$", name):
                put("Base Color", (0.012, 0.016, 0.022, 1))
                put("Metallic", 0.6)
                put("Roughness", 0.32)
                put("Coat Weight", 1.0)
                put("Coat Roughness", 0.03)
                put("Coat IOR", 1.5)
            elif re.match(r"M4xNME_Paint2", name):
                put("Base Color", (0.008, 0.01, 0.014, 1))
                put("Metallic", 0.5)
                put("Roughness", 0.35)
                put("Coat Weight", 1.0)
                put("Coat Roughness", 0.05)
            elif "GlassClear" in name:
                put("Base Color", (0.05, 0.07, 0.08, 1))
                put("Metallic", 0.0)
                put("Roughness", 0.02)
                put("IOR", 1.5)
                put("Transmission Weight", 0.85)
            elif re.search(r"runningY|highbeam", name):
                put("Emission Color", (0.86, 0.92, 1.0, 1))
                put("Emission Strength", 25.0)
            elif re.search(r"taillight_top|fogred", name):
                put("Emission Color", (0.9, 0.05, 0.04, 1))
                put("Emission Strength", 8.0)
            elif re.search(r"silver|chrome", name, re.I):
                put("Metallic", 0.95)
                put("Roughness", 0.18)


def build_car():
    bpy.ops.import_scene.gltf(filepath=str(GLB))
    imported = list(bpy.context.selected_objects)
    meshes = [o for o in imported if o.type == "MESH"]
    # Flatten the hierarchy, keeping each mesh's world transform.
    for obj in meshes:
        world = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = world
    for obj in imported:
        if obj.type != "MESH":
            bpy.data.objects.remove(obj, do_unlink=True)
    lo = mathutils.Vector((1e9,) * 3)
    for obj in meshes:
        for corner in obj.bound_box:
            w = obj.matrix_world @ mathutils.Vector(corner)
            lo = mathutils.Vector(map(min, lo, w))
    # Nose -Y -> -X (the road direction), wheels on z = 0.
    orient = mathutils.Matrix.Translation((0, 0, -lo.z)) @ mathutils.Matrix.Rotation(-math.pi / 2, 4, "Z")
    for obj in meshes:
        obj.matrix_world = orient @ obj.matrix_world

    car = bpy.data.objects.new("Car", None)
    chassis = bpy.data.objects.new("Chassis", None)
    for obj in (car, chassis):
        bpy.context.scene.collection.objects.link(obj)
    chassis.parent = car

    wheel_pattern = re.compile(r"wheels_enkeif|Object_4\.|brakedisc.*(brake|misc)", re.I)
    buckets = {}
    for obj in meshes:
        if wheel_pattern.search(obj.name):
            corners = [obj.matrix_world @ mathutils.Vector(c) for c in obj.bound_box]
            center = sum(corners, mathutils.Vector()) / 8
            key = (center.x > 0, center.y > 0)
            buckets.setdefault(key, []).append((obj, center))
    wheels = []
    for key, items in buckets.items():
        # Rim meshes define the axle centre most precisely.
        rims = [c for o, c in items if "wheels_enkeif" in o.name] or [c for _, c in items]
        center = sum(rims, mathutils.Vector()) / len(rims)
        empty = bpy.data.objects.new(f"Wheel {len(wheels)}", None)
        bpy.context.scene.collection.objects.link(empty)
        empty.parent = car
        empty.location = center
        bpy.context.view_layer.update()
        for obj, _ in items:
            world = obj.matrix_world.copy()
            obj.parent = empty
            obj.matrix_world = world
        wheels.append(empty)
    for obj in meshes:
        if obj.parent is None:
            world = obj.matrix_world.copy()
            obj.parent = chassis
            obj.matrix_world = world
    tune_materials(meshes)
    return car, chassis, wheels, meshes


MIRROR = False


def apply_pose(car, chassis, wheels, p):
    q = pose(p)
    car.location = (q["x"], -q["z3"], -0.002 if MIRROR else 0.002)
    car.rotation_euler = (0, 0, q["yaw"])
    car.scale = (SCALE, SCALE, -SCALE if MIRROR else SCALE)
    chassis.rotation_euler = (0, -q["pitch"], 0)
    chassis.location = (0, 0, q["dip"])
    for wheel in wheels:
        wheel.rotation_euler = (0, -q["wheel"], 0)
    bpy.context.view_layer.update()


def add_headlights(chassis, meshes):
    """Real spot lights at the headlamp units, aimed down the road (-X)."""
    lights = []
    for side in ("L", "R"):
        parts = [o for o in meshes if f"headlight_{side}" in o.name]
        if not parts:
            continue
        corners = [o.matrix_world @ mathutils.Vector(c) for o in parts for c in o.bound_box]
        center = sum(corners, mathutils.Vector()) / len(corners)
        data = bpy.data.lights.new(f"Headlight {side}", "SPOT")
        data.energy = 2200
        data.color = (1.0, 0.95, 0.86)
        data.spot_size = math.radians(72)
        data.spot_blend = 0.65
        data.shadow_soft_size = 0.05
        light = bpy.data.objects.new(f"Headlight {side}", data)
        bpy.context.scene.collection.objects.link(light)
        light.location = center + mathutils.Vector((-0.08, 0, 0))
        light.rotation_euler = mathutils.Vector((-1, 0, -0.07)).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()
        world = light.matrix_world.copy()
        light.parent = chassis
        light.matrix_world = world
        lights.append(light)
    return lights


def bake_animation(car, chassis, wheels):
    """Keyframe every pose so Cycles can compute true motion blur between frames."""
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    scene = bpy.context.scene
    for frame in range(FRAME_COUNT):
        scene.frame_set(frame)
        apply_pose(car, chassis, wheels, frame / (FRAME_COUNT - 1))
        car.keyframe_insert("location", frame=frame)
        car.keyframe_insert("rotation_euler", frame=frame)
        chassis.keyframe_insert("location", frame=frame)
        chassis.keyframe_insert("rotation_euler", frame=frame)
        for wheel in wheels:
            wheel.keyframe_insert("rotation_euler", frame=frame)


def write_blank(target):
    scene = bpy.context.scene
    width = scene.render.resolution_x * scene.render.resolution_percentage // 100
    height = scene.render.resolution_y * scene.render.resolution_percentage // 100
    image = bpy.data.images.new("blank", width, height, alpha=True)
    image.generated_color = (0, 0, 0, 0)
    image.filepath_raw = str(target)
    image.file_format = "PNG"
    image.save()
    bpy.data.images.remove(image)


def setup_light_pass(meshes, headlights):
    """Only the headlights, on a wet-asphalt road; the car blocks but isn't seen."""
    scene = bpy.context.scene
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    for obj in scene.objects:
        if obj.type == "LIGHT" and obj not in headlights:
            obj.hide_render = True
    bpy.data.objects["Sky reflector"].hide_render = True
    road = bpy.data.objects["Road catcher"]
    road.is_shadow_catcher = False
    road.visible_glossy = True
    bsdf = road.data.materials[0].node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.035, 0.035, 0.04, 1)
    bsdf.inputs["Roughness"].default_value = 0.28  # wet asphalt: broad glossy streaks
    for obj in meshes:
        obj.visible_camera = False
    scene.render.film_transparent = False
    scene.cycles.samples = 64
    scene.render.resolution_percentage = 50
    scene.view_settings.look = "None"


def car_visible(cam, meshes):
    scene = bpy.context.scene
    from bpy_extras.object_utils import world_to_camera_view
    for obj in meshes[::6]:
        for corner in obj.bound_box:
            v = world_to_camera_view(scene, cam, obj.matrix_world @ mathutils.Vector(corner))
            if -0.02 <= v.x <= 1.02 and -0.02 <= v.y <= 1.02 and v.z > 0:
                return True
    return False


def main():
    args = parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    cam_info = json.loads(CAMERA.read_text())
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_render(args, cam_info)
    setup_world()
    setup_lights()
    setup_ground()
    setup_reflector()
    cam = setup_camera(cam_info)
    car, chassis, wheels, meshes = build_car()
    headlights = add_headlights(chassis, meshes)
    prefix = "frame"
    if args.reflection:
        # A flat wet road mirrors the car: render it flipped below z = 0, no road.
        global MIRROR
        MIRROR = True
        prefix = "refl"
        bpy.data.objects["Road catcher"].hide_render = True
        bpy.context.scene.cycles.samples = max(16, args.samples // 4)
        # It is heavily blurred when composited, so half resolution is invisible.
        bpy.context.scene.render.resolution_percentage = 50
    if args.lightpass:
        prefix = "light"
        setup_light_pass(meshes, headlights)
    else:
        for light in headlights:  # their light is composited from the light pass
            light.hide_render = True

    # Report where the parked near-front tyre lands (should match the live hero's anchor).
    from bpy_extras.object_utils import world_to_camera_view
    apply_pose(car, chassis, wheels, 0.55)
    tyre = three_to_blender((PARKED_X - 1.284 * SCALE, 0, 0.738 * SCALE))
    v = world_to_camera_view(bpy.context.scene, cam, tyre)
    print(f"ANCHOR px=({v.x * cam_info['W']:.1f}, {(1 - v.y) * cam_info['H']:.1f}) "
          f"expected=({0.775 * cam_info['W']:.1f}, {0.785 * cam_info['H']:.1f}) "
          f"wheels={len(wheels)} headlights={len(headlights)}", flush=True)
    bake_animation(car, chassis, wheels)

    frames = [int(f) for f in args.frames.split(",")] if args.frames else list(range(FRAME_COUNT))
    previous = {}
    scene = bpy.context.scene
    for frame in frames:
        p = frame / (FRAME_COUNT - 1)
        q = pose(p)
        # Include the neighbouring poses: identical only if motion blur is identical too.
        key = tuple(round(v, 5) for v in (*q.values(), *pose(min(1, p + 1 / FRAME_COUNT)).values()))
        target = out / f"{prefix}_{frame:04d}.png"
        if key in previous:  # parked hold: reuse the render
            shutil.copyfile(previous[key], target)
            print(f"FRAME {frame} copied", flush=True)
            continue
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        # Headlight beams reach the road before the car is on screen; the car layers don't.
        if not args.lightpass and not car_visible(cam, meshes):
            write_blank(target)
            print(f"FRAME {frame} p={p:.3f} x={q['x']:.2f} (empty)", flush=True)
            continue
        scene.render.filepath = str(target)
        bpy.ops.render.render(write_still=True)
        previous[key] = target
        print(f"FRAME {frame} p={p:.3f} x={q['x']:.2f}", flush=True)


if __name__ == "__main__":
    main()
