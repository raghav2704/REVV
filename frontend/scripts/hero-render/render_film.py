"""REVV cinematic hero film: a full 3D scene rendered with Blender Cycles.

Everything in the foreground is real 3D geometry (wet asphalt with puddles,
guardrail, hedge, street lights, the car, its headlights). The real Auckland
dusk plate is projected onto a distant backdrop so the opening frame matches
the reference exactly; the camera then glides in for a commercial-style shot.

Usage (from frontend/scripts/hero-render):
  blender -b --factory-startup -P render_film.py -- --out /tmp/film \
      [--width 3840 --height 2160] [--samples 64] [--frames 0,150,269]

Played as a normal (autoplaying) video, not scroll-scrubbed.
"""

import argparse
import math
import re
import sys
from pathlib import Path

import bpy
import mathutils

sys.path.insert(0, str(Path(__file__).parent))
import render_drive as base  # noqa: E402  (car import, materials, lights helpers)

FPS = 30
FRAMES = 270          # 9 seconds
ENTER, PARK = 10, 150  # car enters frame range / comes to rest
START_X, PARKED_X = 34.0, base.PARKED_X
# True size: a BMW M4 CSL is 4.79 m long; the model measures 4.541 m.
SCALE = 4.79 / 4.541


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--width", type=int, default=3840)
    parser.add_argument("--height", type=int, default=2160)
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--frames", default="")
    parser.add_argument("--blend", default="", help="also save the scene as a .blend file")
    parser.add_argument("--no-hedge", action="store_true", help="let the photo's real vegetation show")
    parser.add_argument("--procedural-hedge", action="store_true", help="old procedural hedge instead of scanned plants")
    return parser.parse_args(argv)


# ---------------------------------------------------------------- materials
def node_material(name):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    return material, nodes, material.node_tree.links, nodes["Principled BSDF"]


def wet_asphalt():
    """Dark asphalt with fine grain, worn patches and mirror-like puddles."""
    material, nodes, links, bsdf = node_material("Wet asphalt")
    # World-space metres (object coordinates would be stretched by the road's scale).
    geometry = nodes.new("ShaderNodeNewGeometry")

    grain = nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 45
    grain.inputs["Detail"].default_value = 8
    links.new(geometry.outputs["Position"], grain.inputs["Vector"])

    patches = nodes.new("ShaderNodeTexNoise")
    patches.inputs["Scale"].default_value = 0.35
    patches.inputs["Detail"].default_value = 4
    links.new(geometry.outputs["Position"], patches.inputs["Vector"])

    puddles = nodes.new("ShaderNodeTexNoise")
    puddles.inputs["Scale"].default_value = 0.32
    puddles.inputs["Detail"].default_value = 3
    puddles.inputs["Roughness"].default_value = 0.6
    links.new(geometry.outputs["Position"], puddles.inputs["Vector"])
    puddle_mask = nodes.new("ShaderNodeValToRGB")
    puddle_mask.color_ramp.elements[0].position = 0.52
    puddle_mask.color_ramp.elements[1].position = 0.6
    links.new(puddles.outputs["Fac"], puddle_mask.inputs["Fac"])

    # Base colour: near-black asphalt with lighter worn patches, darker when wet.
    color = nodes.new("ShaderNodeValToRGB")
    color.color_ramp.elements[0].color = (0.01, 0.011, 0.012, 1)
    color.color_ramp.elements[1].color = (0.045, 0.046, 0.05, 1)
    mix_grain = nodes.new("ShaderNodeMath")
    mix_grain.operation = "MULTIPLY_ADD"
    mix_grain.inputs[1].default_value = 0.35
    links.new(grain.outputs["Fac"], mix_grain.inputs[0])
    links.new(patches.outputs["Fac"], mix_grain.inputs[2])
    links.new(mix_grain.outputs["Value"], color.inputs["Fac"])
    darken = nodes.new("ShaderNodeMix")
    darken.data_type = "RGBA"
    darken.blend_type = "MULTIPLY"
    darken.inputs["B"].default_value = (0.55, 0.55, 0.58, 1)
    links.new(puddle_mask.outputs["Color"], darken.inputs["Factor"])
    links.new(color.outputs["Color"], darken.inputs["A"])
    links.new(darken.outputs["Result"], bsdf.inputs["Base Color"])

    # Roughness: damp asphalt 0.32, puddles almost mirror (0.02).
    rough = nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.68
    rough.inputs["To Max"].default_value = 0.03
    links.new(puddle_mask.outputs["Color"], rough.inputs["Value"])
    links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])
    bsdf.inputs["Specular IOR Level"].default_value = 0.35

    # Surface texture everywhere except inside puddles (water is flat).
    # Stone aggregate: small cells give the coarse texture real asphalt has.
    stones = nodes.new("ShaderNodeTexVoronoi")
    stones.inputs["Scale"].default_value = 160
    links.new(geometry.outputs["Position"], stones.inputs["Vector"])
    aggregate = nodes.new("ShaderNodeMath")
    aggregate.operation = "ADD"
    links.new(grain.outputs["Fac"], aggregate.inputs[0])
    links.new(stones.outputs["Distance"], aggregate.inputs[1])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.32
    bump.inputs["Distance"].default_value = 0.02
    flat = nodes.new("ShaderNodeMath")
    flat.operation = "SUBTRACT"
    flat.inputs[0].default_value = 1.0
    links.new(puddle_mask.outputs["Color"], flat.inputs[1])
    height = nodes.new("ShaderNodeMath")
    height.operation = "MULTIPLY"
    links.new(aggregate.outputs["Value"], height.inputs[0])
    links.new(flat.outputs["Value"], height.inputs[1])
    links.new(height.outputs["Value"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return material


def galvanised_steel():
    material, nodes, links, bsdf = node_material("Galvanised steel")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 18
    ramp = nodes.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value = 0.28
    ramp.inputs["To Max"].default_value = 0.5
    links.new(noise.outputs["Fac"], ramp.inputs["Value"])
    links.new(ramp.outputs["Result"], bsdf.inputs["Roughness"])
    bsdf.inputs["Base Color"].default_value = (0.12, 0.125, 0.13, 1)  # weathered galvanised steel
    bsdf.inputs["Metallic"].default_value = 0.85
    return material


def foliage():
    material, nodes, links, bsdf = node_material("Dusk foliage")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9
    noise.inputs["Detail"].default_value = 10
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.0015, 0.003, 0.002, 1)
    ramp.color_ramp.elements[1].color = (0.005, 0.009, 0.005, 1)
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.92
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.8
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Subsurface Weight"].default_value = 0.0
    return material


# ---------------------------------------------------------------- geometry
def add_mesh(name, verts, faces, material):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


ASSETS = Path.home() / "REVV-render-assets"  # CC0 Poly Haven scans (see docs)
TILE = 2.4  # metres covered by one tile of the asphalt scan


def image_node(nodes, path, colour=True):
    node = nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(str(path), check_existing=True)
    if not colour:
        node.image.colorspace_settings.name = "Non-Color"
    node.interpolation = "Cubic"
    return node


def scanned_wet_asphalt():
    """Real scanned asphalt (Poly Haven asphalt_02), made wet physically:
    darker and glossier overall, water in the stone crevices, and puddles that
    collect in the low spots of the surface with damp rims and faint ripples."""
    folder = ASSETS / "asphalt_02"
    material, nodes, links, bsdf = node_material("Scanned wet asphalt")
    geometry = nodes.new("ShaderNodeNewGeometry")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1 / TILE, 1 / TILE, 1 / TILE)
    links.new(geometry.outputs["Position"], mapping.inputs["Vector"])
    diff = image_node(nodes, folder / "asphalt_02_diff_4k.jpg")
    rough = image_node(nodes, folder / "asphalt_02_rough_4k.jpg", colour=False)
    normal_map = image_node(nodes, folder / "asphalt_02_nor_gl_4k.jpg", colour=False)
    disp = image_node(nodes, folder / "asphalt_02_disp_4k.png", colour=False)
    for node in (diff, rough, normal_map, disp):
        links.new(mapping.outputs["Vector"], node.inputs["Vector"])

    def math(op, a=None, b=None, value=None):
        node = nodes.new("ShaderNodeMath")
        node.operation = op
        for index, item in enumerate((a, b)):
            if item is None:
                continue
            if isinstance(item, (int, float)):
                node.inputs[index].default_value = item
            else:
                links.new(item, node.inputs[index])
        return node.outputs[0]

    # Large, gentle dips in the road (metres-scale), plus the scan's own height.
    dips = nodes.new("ShaderNodeTexNoise")
    dips.inputs["Scale"].default_value = 0.11
    dips.inputs["Detail"].default_value = 3
    links.new(geometry.outputs["Position"], dips.inputs["Vector"])
    height = math("ADD", math("MULTIPLY", disp.outputs["Color"], 0.12), dips.outputs["Fac"])
    # Water level: below it is puddle, a band above it is damp.
    puddle = nodes.new("ShaderNodeMapRange")
    puddle.inputs["From Min"].default_value = 0.5
    puddle.inputs["From Max"].default_value = 0.46
    links.new(height, puddle.inputs["Value"])
    damp = nodes.new("ShaderNodeMapRange")
    damp.inputs["From Min"].default_value = 0.6
    damp.inputs["From Max"].default_value = 0.49
    links.new(height, damp.inputs["Value"])
    # Water also sits in the crevices between stones everywhere (wet road).
    crevice = nodes.new("ShaderNodeMapRange")
    crevice.inputs["From Min"].default_value = 0.42
    crevice.inputs["From Max"].default_value = 0.3
    links.new(disp.outputs["Color"], crevice.inputs["Value"])
    water = math("MAXIMUM", puddle.outputs["Result"], math("MULTIPLY", crevice.outputs["Result"], 0.6))

    # Colour: wet asphalt is darker and slightly richer; puddles darker still.
    wet_colour = nodes.new("ShaderNodeMix")
    wet_colour.data_type = "RGBA"
    wet_colour.blend_type = "MULTIPLY"
    wet_colour.inputs["Factor"].default_value = 1.0
    wet_colour.inputs["B"].default_value = (0.24, 0.24, 0.26, 1)
    links.new(diff.outputs["Color"], wet_colour.inputs["A"])
    deep = nodes.new("ShaderNodeMix")
    deep.data_type = "RGBA"
    deep.blend_type = "MULTIPLY"
    deep.inputs["B"].default_value = (0.45, 0.45, 0.47, 1)
    links.new(damp.outputs["Result"], deep.inputs["Factor"])
    links.new(wet_colour.outputs["Result"], deep.inputs["A"])
    links.new(deep.outputs["Result"], bsdf.inputs["Base Color"])

    # Roughness: scan x wear patches (wet sheen) -> damp 0.16 -> standing water 0.015.
    # The patches (worn, tyre-polished, drying) break street-light reflections into
    # streaks instead of even bands, as on a real wet road.
    wear = nodes.new("ShaderNodeTexNoise")
    wear.inputs["Scale"].default_value = 0.6
    wear.inputs["Detail"].default_value = 6
    wear.inputs["Roughness"].default_value = 0.65
    links.new(geometry.outputs["Position"], wear.inputs["Vector"])
    wear_range = nodes.new("ShaderNodeMapRange")
    wear_range.inputs["From Min"].default_value = 0.35
    wear_range.inputs["From Max"].default_value = 0.65
    wear_range.inputs["To Min"].default_value = 0.55
    wear_range.inputs["To Max"].default_value = 1.6
    links.new(wear.outputs["Fac"], wear_range.inputs["Value"])
    base_rough = math("MULTIPLY", math("MULTIPLY", rough.outputs["Color"], 0.42), wear_range.outputs["Result"])
    damp_rough = nodes.new("ShaderNodeMix")
    damp_rough.inputs["B"].default_value = 0.16
    links.new(damp.outputs["Result"], damp_rough.inputs["Factor"])
    links.new(base_rough, damp_rough.inputs["A"])
    water_rough = nodes.new("ShaderNodeMix")
    water_rough.inputs["B"].default_value = 0.015
    links.new(water, water_rough.inputs["Factor"])
    links.new(damp_rough.outputs["Result"], water_rough.inputs["A"])
    links.new(water_rough.outputs["Result"], bsdf.inputs["Roughness"])
    bsdf.inputs["Specular IOR Level"].default_value = 0.55

    # Normals: the scan's surface detail, flattened where water lies, with tiny ripples.
    surface = nodes.new("ShaderNodeNormalMap")
    links.new(normal_map.outputs["Color"], surface.inputs["Color"])
    dry = math("SUBTRACT", 1.0, water)
    links.new(dry, surface.inputs["Strength"])
    ripples = nodes.new("ShaderNodeTexNoise")
    ripples.inputs["Scale"].default_value = 9
    ripples.inputs["Detail"].default_value = 2
    links.new(geometry.outputs["Position"], ripples.inputs["Vector"])
    ripple_bump = nodes.new("ShaderNodeBump")
    ripple_bump.inputs["Strength"].default_value = 0.03
    links.new(ripples.outputs["Fac"], ripple_bump.inputs["Height"])
    links.new(surface.outputs["Normal"], ripple_bump.inputs["Normal"])
    links.new(ripple_bump.outputs["Normal"], bsdf.inputs["Normal"])
    return material


def real_trim_materials(meshes):
    """The model's carbon roof and black trims are perfect metal mirrors (metallic 1,
    roughness 0), which go white at grazing angles. Real ones are lacquered carbon and
    gloss-black plastic: dark dielectric under a clear coat."""
    for obj in meshes:  # the rims keep their dark chrome: give them their own copies
        if re.search(r"wheel|enkei|tire|tyre", obj.name, re.I):
            for slot in obj.material_slots:
                if slot.material and re.match(r"M4xNME_(Carbon1|Black)", slot.material.name):
                    slot.material = slot.material.copy()
                    slot.material.name = "Rim " + slot.material.name
    seen = set()
    for obj in meshes:
        if re.search(r"wheel|enkei|tire|tyre", obj.name, re.I):
            continue
        for slot in obj.material_slots:
            m = slot.material
            if not m or m.name in seen or not m.use_nodes:
                continue
            seen.add(m.name)
            if not re.match(r"M4xNME_(Carbon1|Black)(\.\d+)?$", m.name):
                continue
            bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if not bsdf:
                continue
            for key, value in (("Base Color", (0.012, 0.012, 0.013, 1)), ("Metallic", 0.0),
                               ("Roughness", 0.32), ("Coat Weight", 1.0), ("Coat Roughness", 0.04)):
                for link in list(bsdf.inputs[key].links):
                    m.node_tree.links.remove(link)
                bsdf.inputs[key].default_value = value


def import_asset(name, filename):
    """Import a Poly Haven glTF and join it into one object for instancing."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(ASSETS / name / filename))
    meshes = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    for obj in [o for o in bpy.data.objects if o not in before and o.type != "MESH"]:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        world = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = world
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    source = bpy.context.view_layer.objects.active
    source.name = f"{name} source"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return source


def scatter_plants():
    """Scanned shrubs and grass along the lookout verge, behind the guardrail."""
    import random
    rng = random.Random(11)
    # shrub_04 is a single 22 cm twig: scattered, it read as stray sticks. shrub_02
    # is a full 6 m hedge mass, overlapped into a continuous verge.
    shrubs = [import_asset("shrub_02", "shrub_02_2k.gltf")]
    grass = import_asset("grass_medium_02", "grass_medium_02_2k.gltf")
    sources = shrubs + [grass]
    placed = 0
    x = -70.0
    while x < 70:
        source = rng.choice(shrubs)
        copy = source.copy()  # linked duplicate: shares mesh data, cheap to render
        bpy.context.scene.collection.objects.link(copy)
        copy.location = (x, rng.uniform(5.6, 7.6), 0.12)
        copy.rotation_euler = (0, 0, rng.uniform(0, math.tau))
        size = rng.uniform(1.2, 1.8)
        copy.scale = (size, size, size * rng.uniform(0.19, 0.25))  # low, clipped hedge line
        x += rng.uniform(0.9, 1.7)
        placed += 1
    for _ in range(420):
        copy = grass.copy()
        bpy.context.scene.collection.objects.link(copy)
        copy.location = (rng.uniform(-70, 70), rng.uniform(3.9, 7.5), 0.12)
        copy.rotation_euler = (0, 0, rng.uniform(0, math.tau))
        size = rng.uniform(0.5, 0.85)
        copy.scale = (size, size, size * 0.38)
        placed += 1
    for source in sources:
        source.hide_render = True
        source.location.z -= 100
    print(f"PLANTS placed={placed}", flush=True)


def add_street_lamps():
    """Scanned street lamp posts behind the guardrail with warm lights in their heads."""
    lamp = import_asset("street_lamp_01", "street_lamp_01_2k.gltf")
    top = max((lamp.matrix_world @ mathutils.Vector(c)).z for c in lamp.bound_box)
    target_height = 7.0
    factor = target_height / top if top > 0 else 1.0
    for i, x in enumerate((-30.0, -6.0, 18.0, 42.0)):
        copy = lamp.copy()
        bpy.context.scene.collection.objects.link(copy)
        copy.location = (x, 4.4, 0.0)
        copy.scale = (factor, factor, factor)
        copy.rotation_euler = (0, 0, math.radians(-90))  # arm over the road
        data = bpy.data.lights.new(f"Lamp head {i}", "SPOT")
        data.energy = 1500
        data.color = (1.0, 0.74, 0.46)
        data.spot_size = math.radians(110)
        data.spot_blend = 0.7
        data.shadow_soft_size = 0.15
        head = bpy.data.objects.new(f"Lamp head {i}", data)
        bpy.context.scene.collection.objects.link(head)
        head.location = (x, 3.2, target_height - 0.35)
        head.rotation_euler = (0, 0, 0)  # pointing straight down
    lamp.hide_render = True
    lamp.location.z -= 100


def build_road():
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, -12, 0))
    road = bpy.context.active_object
    road.name = "Road"
    road.scale = (200, 40, 1)
    road.data.materials.append(scanned_wet_asphalt())
    # Kerb along the guardrail side.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 3.35, 0.07))
    kerb = bpy.context.active_object
    kerb.name = "Kerb"
    kerb.scale = (200, 0.3, 0.14)
    concrete, *_ , bsdf = node_material("Concrete")
    bsdf.inputs["Base Color"].default_value = (0.09, 0.09, 0.09, 1)
    bsdf.inputs["Roughness"].default_value = 0.6
    kerb.data.materials.append(concrete)
    # Verge behind the kerb (dark grass).
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 6.5, 0.12))
    verge = bpy.context.active_object
    verge.name = "Verge"
    verge.scale = (200, 6, 1)
    verge.data.materials.append(foliage())


def build_guardrail():
    """W-beam guardrail: a profiled rail on posts every 2 m."""
    steel = galvanised_steel()
    profile = [(0, 0.0), (0.06, 0.04), (0.0, 0.09), (0.06, 0.14), (0.0, 0.18),
               (-0.01, 0.18), (0.05, 0.14), (-0.01, 0.09), (0.05, 0.04), (-0.01, 0.0)]
    xs = [-90 + i * 2.0 for i in range(91)]
    verts, faces = [], []
    for x in xs:
        for dy, dz in profile:
            verts.append((x, 3.75 + dy, 0.55 + dz))
    n = len(profile)
    for i in range(len(xs) - 1):
        for j in range(n - 1):
            a, b = i * n + j, i * n + j + 1
            faces.append((a, b, b + n, a + n))
    add_mesh("Guardrail", verts, faces, steel)
    for i, x in enumerate(xs[::1]):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, 3.85, 0.38))
        post = bpy.context.active_object
        post.name = f"Post {i}"
        post.scale = (0.1, 0.08, 0.76)
        post.data.materials.append(steel)


def build_hedge():
    """Low displaced hedge line behind the guardrail; reads as dark foliage at dusk."""
    material = foliage()
    verts, faces = [], []
    cols, rows = 400, 6
    noise = mathutils.noise
    for i in range(cols + 1):
        x = -100 + 200 * i / cols
        for j in range(rows + 1):
            t = j / rows
            y = 4.6 + 3.2 * t
            # Lookout hedge: below eye level, so the city stays visible over it.
            top = 0.42 + 0.14 * noise.noise((x * 0.35, 0.0, 0.0)) + 0.06 * noise.noise((x * 1.7, 3.0, 0.0))
            z = top * math.sin(math.pi * min(1, t * 1.15)) + 0.12
            jitter = 0.12 * noise.noise((x * 3.1, y * 2.7, 7.0))
            verts.append((x, y + jitter, max(0.12, z + jitter)))
    for i in range(cols):
        for j in range(rows):
            a = i * (rows + 1) + j
            faces.append((a, a + 1, a + rows + 2, a + rows + 1))
    hedge = add_mesh("Hedge", verts, faces, material)
    displace = hedge.modifiers.new("Leaf clumps", "DISPLACE")
    texture = bpy.data.textures.new("Leaves", "CLOUDS")
    texture.noise_scale = 0.35
    displace.texture = texture
    displace.strength = 0.18
    subdiv = hedge.modifiers.new("Detail", "SUBSURF")
    subdiv.levels = subdiv.render_levels = 2
    hedge.modifiers.move(1, 0)


def build_backdrop(plate_camera):
    """Project the real plate onto a distant curved backdrop, exactly as the
    reference camera saw it, so frame 0 matches the photograph."""
    scene = bpy.context.scene
    material = bpy.data.materials.new("Auckland plate")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    uv = nodes.new("ShaderNodeUVMap")
    image = nodes.new("ShaderNodeTexImage")
    image.image = bpy.data.images.load(str(base.PLATE))
    image.extension = "MIRROR"  # beyond the photo, the sky mirrors naturally
    image.interpolation = "Cubic"
    emission = nodes.new("ShaderNodeEmission")
    emission.inputs["Strength"].default_value = 1.0
    output = nodes.new("ShaderNodeOutputMaterial")
    links.new(uv.outputs["UV"], image.inputs["Vector"])
    links.new(image.outputs["Color"], emission.inputs["Color"])
    links.new(emission.outputs["Emission"], output.inputs["Surface"])

    # A large, finely divided plane square to the reference camera's view,
    # far behind the scene. Blender's UV Project modifier (with the reference
    # camera as projector, lens shift included) maps the photo onto it exactly.
    forward = plate_camera.matrix_world.to_quaternion() @ mathutils.Vector((0, 0, -1))
    forward.z = 0
    forward.normalize()
    centre = plate_camera.location + forward * 420.0
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=160, y_subdivisions=80, size=1, location=centre)
    backdrop = bpy.context.active_object
    backdrop.name = "Backdrop"
    backdrop.scale = (1400, 700, 1)
    backdrop.rotation_euler = forward.to_track_quat("Z", "Y").to_euler()
    backdrop.data.uv_layers.new(name="UVMap") if not backdrop.data.uv_layers else None
    project = backdrop.modifiers.new("Plate projection", "UV_PROJECT")
    project.uv_layer = backdrop.data.uv_layers[0].name
    project.projector_count = 1
    project.projectors[0].object = plate_camera
    project.aspect_x, project.aspect_y = 1672, 941
    backdrop.data.materials.append(material)
    backdrop.visible_shadow = False
    backdrop.visible_diffuse = False
    return backdrop


def build_street_lights():
    """Warm lamps out of frame: they draw the long streaks on the wet asphalt."""
    for i, x in enumerate((-26, -10, 6, 22, 38)):
        data = bpy.data.lights.new(f"Street lamp {i}", "POINT")
        data.energy = 650
        data.color = (1.0, 0.72, 0.42)
        data.shadow_soft_size = 0.12
        lamp = bpy.data.objects.new(f"Street lamp {i}", data)
        bpy.context.scene.collection.objects.link(lamp)
        lamp.location = (x, 18.0, 9.0)  # over the drop-off: road streaks, hedge unlit


# ---------------------------------------------------------------- animation
def ease_out(u, power=2.4):
    return 1 - (1 - u) ** power


def car_state(frame):
    """Arrive from the right, brake firmly, settle with a small suspension rebound."""
    u = base.clamp((frame - ENTER) / (PARK - ENTER))
    x = PARKED_X + (START_X - PARKED_X) * (1 - ease_out(u))
    braking = base.smooth(0.62, 0.9, u) * (1 - base.smooth(0.97, 1.0, u))
    settle = 0.0
    if frame > PARK:
        t = (frame - PARK) / FPS
        settle = -0.35 * math.exp(-6 * t) * math.sin(14 * t)  # rebound after stopping
    return {
        "x": x,
        "pitch": 0.016 * braking + 0.01 * settle,
        "dip": -0.012 * braking + 0.004 * settle,
        "wheel": (START_X - x) / (base.TYRE_RADIUS * SCALE),
        "lateral": 0.35 * (1 - ease_out(u, 3)),  # drifts in from the outer lane
    }


CAMERA_KEYS = [
    # frame, location, look-at, focal length (mm)
    (0,   None,                    None,                 None),   # the plate camera
    (110, (-5.2, -9.6, 2.2),       (4.0, 1.4, 1.05),     46),
    (175, (-1.8, -6.8, 1.55),      (3.8, 0.6, 0.75),     40),
    (269, (0.2, -5.1, 1.3),        (3.6, 0.5, 0.68),     40),
]


def animate(scene, cam, plate_info, car, chassis, wheels):
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "BEZIER"
    for frame in range(FRAMES):
        q = car_state(frame)
        car.location = (q["x"], -q["lateral"], 0.002)
        car.rotation_euler = (0, 0, 0.012 * q["lateral"])
        chassis.rotation_euler = (0, -q["pitch"], 0)
        chassis.location = (0, 0, q["dip"])
        car.keyframe_insert("location", frame=frame)
        car.keyframe_insert("rotation_euler", frame=frame)
        chassis.keyframe_insert("location", frame=frame)
        chassis.keyframe_insert("rotation_euler", frame=frame)
        for wheel in wheels:
            wheel.rotation_euler = (0, -q["wheel"], 0)
            wheel.keyframe_insert("rotation_euler", frame=frame)

    # Camera: starts exactly as the reference photo, then glides lower and closer.
    W, H = plate_info["W"], plate_info["H"]
    start_shift = (plate_info["offsetPx"][0] / H, -plate_info["offsetPx"][1] / H)
    start_target = base.three_to_blender(plate_info["target"])
    sensor = cam.data.sensor_height
    for frame, location, target, lens in CAMERA_KEYS:
        if location is None:
            cam.location = base.three_to_blender(plate_info["position"])
            look = start_target
            cam.data.angle_y = math.radians(plate_info["fovV"])
            cam.data.shift_x, cam.data.shift_y = start_shift
        else:
            cam.location = location
            look = mathutils.Vector(target)
            cam.data.lens = lens * sensor / 24.0  # lens in full-frame-equivalent mm
            cam.data.shift_x = cam.data.shift_y = 0.0
        cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
        cam.keyframe_insert("location", frame=frame)
        cam.keyframe_insert("rotation_euler", frame=frame)
        cam.data.keyframe_insert("lens", frame=frame)
        cam.data.keyframe_insert("shift_x", frame=frame)
        cam.data.keyframe_insert("shift_y", frame=frame)
        # Focus follows the car.
        car_pos = mathutils.Vector((car_state(frame)["x"], 0, 0.7))
        cam.data.dof.focus_distance = (car_pos - cam.location).length
        cam.data.dof.keyframe_insert("focus_distance", frame=frame)


def main():
    args = parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    plate_info = __import__("json").loads(base.CAMERA.read_text())
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    base.setup_render(argparse.Namespace(samples=args.samples, scale=100), plate_info)
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.height
    scene.render.film_transparent = False
    scene.render.use_persistent_data = True
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 0, FRAMES - 1
    scene.render.motion_blur_shutter = 0.5  # plays as real video now: natural blur
    scene.cycles.adaptive_threshold = 0.015
    scene.render.image_settings.color_mode = "RGB"

    base.setup_world()
    env = next(n for n in scene.world.node_tree.nodes if n.type == "TEX_ENVIRONMENT")
    env.image = bpy.data.images.load(str(ASSETS / "cedar_bridge_sunset_1" / "cedar_bridge_sunset_1_2k.hdr"))
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.32
    scene.view_settings.exposure = 0.2
    base.setup_lights()
    bpy.data.objects["Sky fill"].data.energy *= 0.35
    bpy.data.objects["Sky fill"].visible_glossy = False
    bpy.data.objects["Sunset strip"].data.energy *= 0.6
    # No separate reflection board: the real backdrop is now in the scene.

    # The reference camera, used for frame 0 and to project the plate.
    plate_camera = base.setup_camera(plate_info)
    plate_camera.name = "Plate reference"
    film_camera = bpy.data.objects.new("Film camera", plate_camera.data.copy())
    scene.collection.objects.link(film_camera)
    # The backdrop sits 420 m away; the reference camera clips at 400 m.
    plate_camera.data.clip_end = film_camera.data.clip_end = 3000
    film_camera.data.dof.use_dof = True
    film_camera.data.dof.aperture_fstop = 4.0
    film_camera.data.sensor_fit = "VERTICAL"
    film_camera.data.sensor_height = 24.0
    scene.camera = film_camera
    bpy.context.view_layer.update()

    build_backdrop(plate_camera)
    build_road()
    build_guardrail()
    if args.no_hedge:
        pass
    elif args.procedural_hedge:
        build_hedge()
    else:
        scatter_plants()
    build_street_lights()
    # Commercial-style car lighting: a big soft key from the camera side that
    # shapes the bodywork, and a warm rim that separates the roof from the sky.
    key = base.add_light("Car key", "AREA", (-1.5, -9.5, 2.4), (4.2, 0.2, 0.7), 260, (0.92, 0.95, 1.0), size=7)
    key.data.spread = math.radians(42)
    # Bigger and dimmer than a hard rim: the low camera sees it mirrored in the roof,
    # where a small bright source clipped to a flat white panel.
    rim = base.add_light("Car rim", "AREA", (9.5, 6.0, 3.2), (4.2, 0.0, 1.0), 380, (1.0, 0.62, 0.36), size=7)

    car, chassis, wheels, meshes = base.build_car()
    car.scale = (SCALE, SCALE, SCALE)
    real_trim_materials(meshes)
    # Light linking, as in real car photography: the studio key and rim light
    # only the car, so the road stays dark and wet instead of floodlit.
    car_collection = bpy.data.collections.new("Car lit")
    scene.collection.children.link(car_collection)
    for obj in meshes:
        car_collection.objects.link(obj)
    for name in ("Car key", "Car rim"):
        bpy.data.objects[name].light_linking.receiver_collection = car_collection
    headlights = base.add_headlights(chassis, meshes)
    for light in headlights:
        light.data.energy = 1000
    animate(scene, film_camera, plate_info, car, chassis, wheels)
    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=args.blend)

    frames = [int(f) for f in args.frames.split(",")] if args.frames else list(range(FRAMES))
    for frame in frames:
        scene.frame_set(frame)
        target = out / f"film_{frame:04d}.png"
        if target.exists() and target.stat().st_size > 0 and not args.frames:
            print(f"FRAME {frame} exists, skipped", flush=True)  # resume after a stop
            continue
        scene.render.filepath = str(target)
        bpy.ops.render.render(write_still=True)
        print(f"FRAME {frame}", flush=True)


if __name__ == "__main__":
    main()
