"""Offline photoreal render of the AURORA flow with Blender Cycles.

Inputs (made by the site's export mode, see js/export.js):
    render/scene.glb, render/render.json
Usage:
    blender -b -P tools/blender_render.py -- setup
        imports the scene, sets sky/camera/render settings, saves render/scene.blend
    blender -b render/scene.blend -P tools/blender_render.py -- render [options]
        --clips tower,fly,enter,bath,bed   which clips (default: all)
        --every N        render every Nth frame only (quick previews)
        --only i,j       render just these frame indices
        --samples N      Cycles samples (default 64)
        --pct P          resolution percentage (default 100)
        --skip-existing  keep frames already on disk (resume after a stop)
Frames go to render/frames/<clip>/NNNN.png (tower still: render/frames/tower.png).
    blender -b -P tools/blender_render.py -- encode
        frames -> media/*.mp4 (+ reversed *_rev.mp4), media/*.jpg stills, media/layout.json
"""
import json
import math
import os
import sys
import time

import bpy
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RDIR = os.path.join(ROOT, "render")
META = json.load(open(os.path.join(RDIR, "render.json")))
# three.js is Y-up, Blender is Z-up: (x, y, z) -> (x, -z, y)
Y2Z = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def argv():
    a = sys.argv
    return a[a.index("--") + 1:] if "--" in a else []


def three_matrix(arr):
    """three.js Matrix4.toArray() is column-major"""
    return Matrix([[arr[c * 4 + r] for c in range(4)] for r in range(4)])


# ------------------------------------------------------------------ setup
def apartment_floor_z():
    """the apartment's floor height (Blender z): last frame of 'enter' is at eye height, 1.6 m above it"""
    f = META["clips"]["enter"][-1]
    return f["m"][13] - 1.6                         # three translation y -> Blender z


def add_window_fill(sc):
    """soft daylight through the apartment's two glass walls (front and right), like the live site's
    window lights: what a photographer's exposure + bounce would give. Invisible to the camera."""
    z = apartment_floor_z() + 1.5
    for name, loc, rot, size in (
        ("FillFront", (0, -7.8, z), (math.radians(90), 0, 0), (15.5, 2.8)),
        ("FillRight", (7.8, 0, z), (0, math.radians(90), 0), (2.8, 15.5)),
    ):
        ld = bpy.data.lights.new(name, "AREA")
        ld.shape = "RECTANGLE"
        ld.size, ld.size_y = size
        ld.energy = 900.0
        ld.color = (.92, .96, 1.0)
        ob = bpy.data.objects.new(name, ld)
        ob.location, ob.rotation_euler = loc, rot
        ob.visible_camera = False
        sc.collection.objects.link(ob)


def brightest_azimuth(img):
    import numpy as np
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    lum = px.reshape(-1, 4)[:, :3].sum(1)
    i = int(lum.argmax())
    x = i % w
    u = (x + .5) / w
    return (u - .5) * 2 * math.pi       # Blender equirect: phi = atan2(dy, -dx) = (u - .5) * 2pi


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=os.path.join(RDIR, "scene.glb"))

    # lights: drop the real-time sun/rim (the sky does the daylight); keep the apartment's lamps, made physical
    for ob in list(sc.objects):
        if ob.type == "LIGHT":
            if ob.data.type == "SUN":
                bpy.data.objects.remove(ob, do_unlink=True)
            elif ob.data.type in ("POINT", "SPOT"):
                ob.data.energy = 35.0
                ob.data.shadow_soft_size = .12
                ob.data.color = (1.0, .82, .62)

    # sky: the same HDRI the site uses, turned so its sun sits where the site's sun is
    world = bpy.data.worlds.new("Sky")
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    bg = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.new("ShaderNodeOutputWorld")
    env.image = bpy.data.images.load(os.path.join(ROOT, "assets", "hdri", META["sky"]["hdr"] + ".hdr"))
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    bg.inputs["Strength"].default_value = 1.0
    sx, sy, sz = META["sun"]["dir"]
    d = Vector((sx, -sz, sy))                       # site sun direction in Blender axes
    phi_target = math.atan2(d.y, -d.x)
    phi_hdr = brightest_azimuth(env.image)
    mp.inputs["Rotation"].default_value[2] = phi_target - phi_hdr
    print("sky rotation", math.degrees(phi_target - phi_hdr))

    add_window_fill(sc)

    # camera
    cd = bpy.data.cameras.new("Cam")
    cd.sensor_fit = "VERTICAL"
    cd.clip_start, cd.clip_end = .05, 3000
    cam = bpy.data.objects.new("Cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam

    # Cycles
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    cy.samples = 64
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = .05
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.max_bounces = 8
    cy.diffuse_bounces = 4
    cy.glossy_bounces = 4
    cy.transmission_bounces = 8
    cy.transparent_max_bounces = 24
    cy.sample_clamp_indirect = 8
    cy.caustics_reflective = cy.caustics_refractive = False
    sc.render.use_persistent_data = True
    sc.render.resolution_x = META["width"]
    sc.render.resolution_y = META["height"]
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.view_settings.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try:
            sc.view_settings.look = look
            break
        except TypeError:
            pass
    sc.view_settings.exposure = 0.0

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(RDIR, "scene.blend"))
    print("SETUP DONE")


# ------------------------------------------------------------------ render
def set_cam(cam, f):
    cam.matrix_world = Y2Z @ three_matrix(f["m"])
    cam.data.angle_y = math.radians(f["fov"])


EXPO_OUT, EXPO_IN = 0.0, 1.0


def exposure(clip, i, n):
    """auto-exposure like a real camera: the fly-in brightens as it reaches the balcony"""
    if clip == "tower":
        return EXPO_OUT
    if clip == "fly":
        u = max(0.0, (i / (n - 1) - .55) / .45)
        u = u * u * (3 - 2 * u)
        return EXPO_OUT + (EXPO_IN - EXPO_OUT) * u
    return EXPO_IN


def render():
    a = argv()[1:]
    opt = lambda k, d=None: a[a.index(k) + 1] if k in a else d
    clips = (opt("--clips") or "tower,fly,enter,bath,bed").split(",")
    every = int(opt("--every", "1"))
    only = [int(x) for x in opt("--only").split(",")] if opt("--only") else None
    skip = "--skip-existing" in a
    sc = bpy.context.scene
    sc.cycles.samples = int(opt("--samples", "24"))
    sc.render.resolution_percentage = int(opt("--pct", "80"))
    cam = sc.camera
    for clip in clips:
        frames = [META["tower"]] if clip == "tower" else META["clips"][clip]
        idx = only if only is not None else list(range(0, len(frames), every))
        if clip != "tower" and only is None and (len(frames) - 1) not in idx:
            idx.append(len(frames) - 1)            # always include the last frame
        for i in idx:
            if i >= len(frames):
                continue
            path = os.path.join(RDIR, "frames", "tower.png") if clip == "tower" \
                else os.path.join(RDIR, "frames", clip, "%04d.png" % i)
            if skip and os.path.exists(path):
                continue
            os.makedirs(os.path.dirname(path), exist_ok=True)
            set_cam(cam, frames[i])
            sc.view_settings.exposure = exposure(clip, i, len(frames))
            t = time.time()
            sc.render.filepath = path
            bpy.ops.render.render(write_still=True)
            print("FRAME %s %d %.1fs" % (clip, i, time.time() - t), flush=True)
    print("RENDER DONE")


# ------------------------------------------------------------------ encode
def write_layout(media):
    """what the video page needs from render.json: floor outlines and hotspot positions (in frame pixels)"""
    keep = {k: META[k] for k in ("width", "height", "activeFloor", "floors", "spots")}
    with open(os.path.join(media, "layout.json"), "w") as f:
        json.dump(keep, f, separators=(",", ":"))


def encode():
    """frames -> media/<clip>.mp4 and media/<clip>_rev.mp4 (H.264, for the video site), plus JPEG stills:
    media/tower.jpg and media/<clip>_end.jpg (each clip's last frame, shown while the next video loads)"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    media = os.path.join(ROOT, "media")
    os.makedirs(media, exist_ok=True)
    write_layout(media)
    # frames are already display-ready: no second tone-mapping pass
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.render.fps = META["fps"]

    def still(src, dst, q=88):
        img = bpy.data.images.load(src)
        sc.render.image_settings.file_format = "JPEG"
        sc.render.image_settings.quality = q
        img.save_render(dst, scene=sc)
        print("STILL", dst, flush=True)

    still(os.path.join(RDIR, "frames", "tower.png"), os.path.join(media, "tower.jpg"), 90)

    se = sc.sequence_editor_create()
    strips = getattr(se, "strips", None) or se.sequences
    for clip in ("fly", "enter", "bath", "bed"):
        d = os.path.join(RDIR, "frames", clip)
        files = sorted(f for f in os.listdir(d) if f.endswith(".png")) if os.path.isdir(d) else []
        n = len(META["clips"][clip])
        if len(files) != n:
            print("SKIP %s: %d/%d frames" % (clip, len(files), n), flush=True)
            continue
        still(os.path.join(d, files[-1]), os.path.join(media, clip + "_end.jpg"))
        for rev in (False, True):
            for s in list(strips):
                strips.remove(s)
            st = strips.new_image(clip, os.path.join(d, files[0]), channel=1, frame_start=1)
            for f in files[1:]:
                st.elements.append(f)
            st.use_reverse_frames = rev
            img = bpy.data.images.load(os.path.join(d, files[0]))
            sc.render.resolution_x, sc.render.resolution_y = img.size
            sc.render.resolution_percentage = 100
            sc.frame_start, sc.frame_end = 1, len(files)
            r = sc.render
            r.image_settings.file_format = "FFMPEG"
            r.ffmpeg.format = "MPEG4"
            r.ffmpeg.codec = "H264"
            r.ffmpeg.constant_rate_factor = "HIGH"
            r.ffmpeg.ffmpeg_preset = "GOOD"
            r.ffmpeg.gopsize = 12
            r.ffmpeg.audio_codec = "NONE"
            r.use_file_extension = False
            out = os.path.join(media, clip + ("_rev" if rev else "") + ".mp4")
            r.filepath = out
            bpy.ops.render.render(animation=True)
            print("VIDEO", out, flush=True)
    print("ENCODE DONE")


mode = (argv() or ["setup"])[0]
{"setup": setup, "render": render, "encode": encode}[mode]()
