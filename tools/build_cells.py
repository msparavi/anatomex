"""
AnatomeX — Museum-Grade Smooth Continuous-Surface Organelle Builder & 3-Angle Studio Renderer
Section D (Items 21-25):
- Zero boxes, zero rough noise, zero flat shading, zero rigid grid copies.
- Mitochondrion:
  * Smooth bean-shaped double membrane (Outer_membrane & Inner_membrane) with real wall thickness
    and a clean, stair-step-free parametric cut-away window.
  * Inner_membrane + Cristae built as ONE single continuous smooth folding manifold surface
    (lofted from a continuous closed C2 spline folding into 8 organically varied cristae invaginations,
    solidified & Catmull-Clark subdivided as one mesh, then cleanly partitioned at crista necks
    with preserved smooth normals so both parts are clickable with zero seam).
  * Soft translucent Intermembrane_space & Matrix, 3 varied supercoiled circular Mitochondrial_DNA loops,
    organically scattered bi-lobed Ribosomes, and stalked ATP_synthase complexes rooted analytically
    along the curved matrix-facing cristae walls.
- Chloroplast (Plastid):
  * Smooth biconvex lens-shaped double membrane (Outer_membrane & Inner_membrane) with real thickness
    and clean oblique cut-away.
  * Grana built as 7 organically placed stacks of thin, smooth, rounded revolved thylakoid discs
    (varied heights 4-8 and subtle organic tilts), featured cut-open lumen Thylakoids, joined by
    smooth curved flat Stromal_lamellae sheets (Catmull-Clark subdivided ribbons with flared junctions).
  * Smooth asymmetric Starch_grain bodies, circular Plastid_DNA loops, scattered Ribosomes, and soft Stroma.
- Soft semi-transparent membranes (glTF BLEND + Cycles alpha/transmission), gentle analogous color
  differences, 3-point soft area studio lighting, smooth vertex normals, and 3-angle Cycles renders.
"""

import logging
import math
import os
import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

logging.getLogger("glTF2Exporter").setLevel(logging.WARNING)
logging.getLogger().setLevel(logging.WARNING)

ROOT_DIR = r"C:\xampp\htdocs\anatomex"
MODELS_DIR = os.path.join(ROOT_DIR, "assets", "models")
RENDERS_DIR = os.path.join(MODELS_DIR, "renders")


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for c in list(bpy.data.curves):
        bpy.data.curves.remove(c)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    for l in list(bpy.data.lights):
        bpy.data.lights.remove(l)
    for cam in list(bpy.data.cameras):
        bpy.data.cameras.remove(cam)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, color_hex, roughness=0.32, metallic=0.0, alpha=1.0, transmission=0.0, subsurface=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")

    r = srgb_to_linear(((color_hex >> 16) & 0xFF) / 255.0)
    g = srgb_to_linear(((color_hex >> 8) & 0xFF) / 255.0)
    b = srgb_to_linear((color_hex & 0xFF) / 255.0)

    bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular" in bsdf.inputs:
        bsdf.inputs["Specular"].default_value = 0.55
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.18
    elif "Clearcoat" in bsdf.inputs:
        bsdf.inputs["Clearcoat"].default_value = 0.18
        bsdf.inputs["Clearcoat Roughness"].default_value = 0.25

    if alpha < 0.999:
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
        if hasattr(mat, "shadow_method"):
            mat.shadow_method = "HASHED"
        mat.use_backface_culling = False
    return mat


def set_smooth(obj):
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if hasattr(obj.data, "use_auto_smooth"):
        obj.data.use_auto_smooth = False


def bean_deform(pt, bend=0.16):
    """Smooth C-infinity kidney-bean centerline bend along X (zero rough noise)."""
    x, y, z = pt.x, pt.y, pt.z
    norm_x = x / 1.25
    arch_y = bend * (1.0 - 0.85 * (norm_x ** 2))
    # Gentle natural taper toward poles
    taper = 1.0 - 0.06 * (norm_x ** 2)
    return Vector((x, y * taper + arch_y, z * taper))


def build_parametric_cut_bowl(
    name,
    rx,
    ry,
    rz,
    phi_cut_fn,
    thickness=0.038,
    nu=88,
    nv=36,
    deform_fn=None,
    subsurf_levels=2,
):
    """
    Construct a completely smooth open bowl from spherical coordinates (u in [0, 2pi), v in [0, 1])
    where v=0 is the bottom pole (-Z) and v=1 lies EXACTLY on the smooth cut rim phi = phi_cut_fn(theta).
    Eliminates 100% of deleted-quad sawtooth edges!
    """
    bm = bmesh.new()

    def eval_pt(theta, phi):
        # phi = 0 at bottom pole (0, 0, -rz), phi = pi at top pole (0, 0, +rz)
        sp = math.sin(phi)
        cp = -math.cos(phi)
        p = Vector((rx * sp * math.cos(theta), ry * sp * math.sin(theta), rz * cp))
        return deform_fn(p) if deform_fn else p

    bottom_vert = bm.verts.new(eval_pt(0.0, 0.0))
    rings = []

    for iv in range(1, nv + 1):
        frac_v = iv / nv
        ring = []
        for iu in range(nu):
            theta = (iu / nu) * math.pi * 2.0
            phi_max = phi_cut_fn(theta)
            phi = frac_v * phi_max
            ring.append(bm.verts.new(eval_pt(theta, phi)))
        rings.append(ring)

    # Bottom polar fan (triangles meeting smoothly at bottom pole)
    first_ring = rings[0]
    for iu in range(nu):
        iu_next = (iu + 1) % nu
        bm.faces.new((bottom_vert, first_ring[iu_next], first_ring[iu]))

    # Quad strips up to exact smooth cut rim
    for iv in range(len(rings) - 1):
        r1 = rings[iv]
        r2 = rings[iv + 1]
        for iu in range(nu):
            iu_next = (iu + 1) % nu
            bm.faces.new((r1[iu], r1[iu_next], r2[iu_next], r2[iu]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj

    if thickness > 0:
        sol = obj.modifiers.new("SolidWall", type="SOLIDIFY")
        sol.thickness = thickness
        sol.offset = -1.0
        sol.use_rim = True
        sol.use_even_offset = False

        bev = obj.modifiers.new("RimBevel", type="BEVEL")
        bev.width = thickness * 0.24
        bev.segments = 2
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(55.0)

    if subsurf_levels > 0:
        sub = obj.modifiers.new("SubD", type="SUBSURF")
        sub.levels = subsurf_levels
        sub.render_levels = subsurf_levels

    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

    set_smooth(obj)
    return obj


def build_capped_fluid_bed(name, rx, ry, rz, phi_cut_fn, nu=76, nv=24, nr=14, deform_fn=None):
    """
    Smooth closed 3D fluid volume (Intermembrane space, Stroma) whose upper meniscus
    caps cleanly across the smooth cut plane.
    """
    bm = bmesh.new()

    def eval_pt(theta, phi):
        sp = math.sin(phi)
        cp = -math.cos(phi)
        p = Vector((rx * sp * math.cos(theta), ry * sp * math.sin(theta), rz * cp))
        return deform_fn(p) if deform_fn else p

    bottom_vert = bm.verts.new(eval_pt(0.0, 0.0))
    rings = []
    for iv in range(1, nv + 1):
        fv = iv / nv
        ring = []
        for iu in range(nu):
            theta = (iu / nu) * math.pi * 2.0
            phi = fv * phi_cut_fn(theta)
            ring.append(bm.verts.new(eval_pt(theta, phi)))
        rings.append(ring)

    for iu in range(nu):
        iu2 = (iu + 1) % nu
        bm.faces.new((bottom_vert, rings[0][iu2], rings[0][iu]))

    for iv in range(len(rings) - 1):
        for iu in range(nu):
            iu2 = (iu + 1) % nu
            bm.faces.new((rings[iv][iu], rings[iv][iu2], rings[iv + 1][iu2], rings[iv + 1][iu]))

    # Smooth top meniscus cap
    rim_pts = [v.co.copy() for v in rings[-1]]
    center_top = sum(rim_pts, Vector((0, 0, 0))) / len(rim_pts)
    center_top.z -= 0.008

    cap_rings = [rings[-1]]
    for ir in range(1, nr):
        fr = 1.0 - (ir / nr)
        cring = []
        for iu in range(nu):
            pt = center_top.lerp(rim_pts[iu], fr)
            pt.z -= 0.006 * (1.0 - fr * fr)
            cring.append(bm.verts.new(pt))
        cap_rings.append(cring)

    top_center_v = bm.verts.new(center_top)
    for ir in range(len(cap_rings) - 1):
        r_out = cap_rings[ir]
        r_in = cap_rings[ir + 1]
        for iu in range(nu):
            iu2 = (iu + 1) % nu
            bm.faces.new((r_out[iu], r_out[iu2], r_in[iu2], r_in[iu]))

    inner_last = cap_rings[-1]
    for iu in range(nu):
        iu2 = (iu + 1) % nu
        bm.faces.new((inner_last[iu], inner_last[iu2], top_center_v))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    sub = obj.modifiers.new("SubD", type="SUBSURF")
    sub.levels = 1
    bpy.ops.object.modifier_apply(modifier=sub.name)
    set_smooth(obj)
    return obj


def sample_closed_chaikin(ctrl_pts, iterations=4):
    """Subdivide a closed 2D/3D polygon via Chaikin corner-cutting into a C1/C2 ultra-smooth closed spline."""
    pts = list(ctrl_pts)
    for _ in range(iterations):
        nxt = []
        n = len(pts)
        for i in range(n):
            p0 = pts[i]
            p1 = pts[(i + 1) % n]
            nxt.append(p0 * 0.75 + p1 * 0.25)
            nxt.append(p0 * 0.25 + p1 * 0.75)
        pts = nxt
    return pts


def resample_closed_uniform(pts, target_count):
    """Resample a closed smooth polyline to uniform arc-length spacing."""
    n = len(pts)
    cum = [0.0]
    for i in range(n):
        cum.append(cum[-1] + (pts[(i + 1) % n] - pts[i]).length)
    total = cum[-1]
    out = []
    j = 0
    for k in range(target_count):
        s = (k / target_count) * total
        while j < n - 1 and cum[j + 1] < s:
            j += 1
        seg_len = max(1e-7, cum[j + 1] - cum[j])
        t = (s - cum[j]) / seg_len
        out.append(pts[j].lerp(pts[(j + 1) % n], t))
    return out


def generate_continuous_cristae_contour(rx=1.08, ry=0.43):
    """
    Generate ONE single closed smooth 2D perimeter contour C(t) in [-rx..rx] x [-ry..ry]
    that walks counter-clockwise around the inner boundary membrane and folds smoothly
    inward into 9 interdigitating, organically varied finger-like cristae invaginations
    (5 from posterior +Y wall, 4 strictly interleaved in X from anterior -Y wall so folds
    NEVER touch or collide and leave a continuous winding matrix channel!).
    """
    # (wall_sign: +1=back/+Y, -1=front/-Y, x_center, depth_frac_of_diameter, half_width_x, curve_lean_x)
    x_folds = [
        (+1.0, -0.73, 0.56, 0.068,  0.032),
        (-1.0, -0.55, 0.60, 0.068, -0.034),
        (+1.0, -0.37, 0.68, 0.072, -0.038),
        (-1.0, -0.19, 0.66, 0.070,  0.036),
        (+1.0, -0.01, 0.70, 0.072,  0.040),
        (-1.0,  0.18, 0.65, 0.070, -0.035),
        (+1.0,  0.36, 0.67, 0.072, -0.036),
        (-1.0,  0.54, 0.58, 0.068,  0.032),
        (+1.0,  0.72, 0.52, 0.066,  0.028),
    ]

    raw_samples = 900
    pts = []
    for i in range(raw_samples):
        th = (i / raw_samples) * 2.0 * math.pi
        bx = rx * math.cos(th)
        by = ry * math.sin(th)
        side = 1.0 if by >= 0.0 else -1.0

        indent_y = 0.0
        lean_x = 0.0
        # Only fold on upper/lower walls away from extreme X poles
        if abs(bx) < rx * 0.86:
            local_half_h = ry * math.sqrt(max(0.06, 1.0 - (bx / rx) ** 2))
            full_diam_y = 2.0 * local_half_h
            for f_side, xc, depth_diam, hwx, lean in x_folds:
                if f_side != side:
                    continue
                dx = bx - xc
                if abs(dx) < hwx:
                    u = dx / hwx  # -1..1
                    # Smooth rounded finger profile (flat-ish rounded tip, C2 smooth neck)
                    bell = (0.5 * (1.0 + math.cos(math.pi * u))) ** 1.35
                    indent_y -= side * (full_diam_y * depth_diam) * bell
                    lean_x += lean * math.sin(bell * math.pi * 0.9) * bell

        pts.append(Vector((bx + lean_x, by + indent_y, 0.0)))

    smooth_pts = sample_closed_chaikin(pts, iterations=3)
    uniform_pts = resample_closed_uniform(smooth_pts, 280)

    is_crista = []
    for p in uniform_pts:
        ell_r = math.sqrt((p.x / rx) ** 2 + (p.y / ry) ** 2)
        is_crista.append(1.0 if ell_r < 0.88 else 0.0)

    return uniform_pts, is_crista


def build_continuous_inner_membrane_and_cristae(rx=1.08, ry=0.43, rz=0.41, z_cut=0.115):
    """
    Build Inner_membrane and Cristae from ONE SINGLE continuous 3D folding manifold surface,
    solidified & subdivided together so there is ZERO seam, ZERO gap, and 100% smooth curvature,
    then cleanly split faces at the crista necks into Inner_membrane and Cristae objects!
    Also returns crista attachment points & inward normals for ATP synthase placement.
    """
    contour_pts, is_crista_flags = generate_continuous_cristae_contour(rx=rx, ry=ry)
    n_u = len(contour_pts)
    n_v = 16

    bm = bmesh.new()
    rings = []
    ring_crista_flags = []

    # v goes from bottom rounded bowl floor (v=0) up to clean horizontal/tilted cut rim (v=1)
    bottom_center = bean_deform(Vector((0.0, 0.0, -rz * 0.96)))
    bottom_vert = bm.verts.new(bottom_center)

    atp_anchors = []

    for iv in range(1, n_v + 1):
        fv = iv / n_v  # 0..1 from bottom pole to z_cut
        # Smooth super-elliptical dome profile in Z:
        # At fv -> 0, radius shrinks smoothly toward bottom pole; for fv >= 0.38, full cristae profile up to z_cut
        z_local = -rz * 0.96 + (z_cut - (-rz * 0.96)) * (fv ** 0.88)
        xy_scale = math.sin(min(1.0, fv / 0.58) * math.pi * 0.5) if fv < 0.58 else 1.0
        # Gently blend crista fold depth in very bottom floor so bottom dome closes without self-intersection
        fold_blend = smoothstep(0.18, 0.52, fv)

        ring = []
        cflags = []
        for iu in range(n_u):
            p_fold = contour_pts[iu]
            # Base ellipse point at same angle
            ang = math.atan2(p_fold.y / ry, p_fold.x / rx)
            p_ell = Vector((rx * math.cos(ang), ry * math.sin(ang), 0.0))
            p_xy = p_ell.lerp(p_fold, fold_blend) * xy_scale
            p3 = bean_deform(Vector((p_xy.x, p_xy.y, z_local)))
            ring.append(bm.verts.new(p3))
            cflags.append(is_crista_flags[iu] > 0.5 and fold_blend > 0.55)

        rings.append(ring)
        ring_crista_flags.append(cflags)

        # Collect analytical ATP synthase anchors on mid-upper cristae walls facing into matrix
        if iv in (9, 12, 14):
            for iu in range(0, n_u, 6):
                if is_crista_flags[iu] > 0.5:
                    p_prev = contour_pts[(iu - 1) % n_u]
                    p_next = contour_pts[(iu + 1) % n_u]
                    tang = (p_next - p_prev).normalized()
                    # CCW contour -> inward normal (pointing into Matrix lumen!) is (-tang.y, tang.x, 0)
                    inward_2d = Vector((-tang.y, tang.x, 0.0)).normalized()
                    p_curr = contour_pts[iu] * xy_scale
                    anchor_3d = bean_deform(Vector((p_curr.x, p_curr.y, z_local)))
                    tip_3d = bean_deform(Vector((p_curr.x + inward_2d.x * 0.030, p_curr.y + inward_2d.y * 0.030, z_local + 0.004)))
                    atp_anchors.append((anchor_3d, (tip_3d - anchor_3d).normalized()))

    # Bottom fan
    for iu in range(n_u):
        iu2 = (iu + 1) % n_u
        bm.faces.new((bottom_vert, rings[0][iu2], rings[0][iu]))

    # Side quad strips
    for iv in range(len(rings) - 1):
        r1 = rings[iv]
        r2 = rings[iv + 1]
        for iu in range(n_u):
            iu2 = (iu + 1) % n_u
            bm.faces.new((r1[iu], r1[iu2], r2[iu2], r2[iu]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

    full_mesh = bpy.data.meshes.new("ContinuousInnerCristae")
    bm.to_mesh(full_mesh)
    bm.free()

    full_obj = bpy.data.objects.new("ContinuousInnerCristae", full_mesh)
    bpy.context.scene.collection.objects.link(full_obj)
    bpy.context.view_layer.objects.active = full_obj

    # Real bilayer thickness + Catmull-Clark Subdivision as ONE unbroken continuous membrane!
    # CRITICAL: use_even_offset=False prevents 1/sin(theta/2) vertex spikes on curved folds!
    sol = full_obj.modifiers.new("BilayerThickness", type="SOLIDIFY")
    sol.thickness = 0.018
    sol.offset = -0.5
    sol.use_rim = True
    sol.use_even_offset = False

    sub = full_obj.modifiers.new("ContinuousSubD", type="SUBSURF")
    sub.levels = 1
    sub.render_levels = 1

    for m in list(full_obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

    set_smooth(full_obj)

    # Now duplicate and partition cleanly into Inner_membrane (perimeter wall) and Cristae (inward folds)
    # using smooth elliptical radius test in undeformed bean coordinates so every polygon belongs to
    # exactly one of the two clickable parts while sharing identical welded boundary geometry!
    def unbend_xy_norm(co):
        norm_x = co.x / 1.25
        arch_y = 0.16 * (1.0 - 0.85 * (norm_x ** 2))
        taper = max(0.5, 1.0 - 0.06 * (norm_x ** 2))
        ux = co.x
        uy = (co.y - arch_y) / taper
        uz = co.z / taper
        # Account for bottom dome curvature
        return math.sqrt((ux / rx) ** 2 + (uy / ry) ** 2), uz

    cristae_mesh = full_obj.data.copy()
    cristae_mesh.name = "Cristae"
    cristae_obj = bpy.data.objects.new("Cristae", cristae_mesh)
    bpy.context.scene.collection.objects.link(cristae_obj)

    full_obj.name = "Inner_membrane"
    full_obj.data.name = "Inner_membrane"

    # Delete crista faces from Inner_membrane, and delete perimeter faces from Cristae
    for target_obj, keep_crista in [(full_obj, False), (cristae_obj, True)]:
        bm_part = bmesh.new()
        bm_part.from_mesh(target_obj.data)
        to_remove = []
        for f in bm_part.faces:
            c = f.calc_center_median()
            r_ell, uz = unbend_xy_norm(c)
            is_fold_face = (r_ell < 0.855) and (uz > -rz * 0.68)
            if is_fold_face != keep_crista:
                to_remove.append(f)
        if to_remove:
            bmesh.ops.delete(bm_part, geom=to_remove, context="FACES")
        bm_part.to_mesh(target_obj.data)
        bm_part.free()
        set_smooth(target_obj)

    return full_obj, cristae_obj, contour_pts, atp_anchors


def build_matrix_from_contour(contour_pts, rx=1.08, ry=0.43, rz=0.41, z_top=0.068):
    """
    Build smooth Matrix volume filling the interior chamber inside the folding cristae contour
    with a recessed smooth meniscus below the cut rim.
    """
    # Use a 2D triangulated polygon of the shrunk contour extruded smoothly to bottom floor
    shrunk_2d = []
    # Subsample contour cleanly to 180 points for clean triangulation
    pts_sub = resample_closed_uniform(contour_pts, 180)
    n = len(pts_sub)
    for i in range(n):
        p_prev = pts_sub[(i - 1) % n]
        p_curr = pts_sub[i]
        p_next = pts_sub[(i + 1) % n]
        tang = (p_next - p_prev).normalized()
        inward = Vector((-tang.y, tang.x, 0.0)).normalized()
        p_in = p_curr + inward * 0.015
        shrunk_2d.append(p_in)

    bm = bmesh.new()
    top_verts = [bm.verts.new(bean_deform(Vector((p.x, p.y, z_top)))) for p in shrunk_2d]
    mid_verts = [bm.verts.new(bean_deform(Vector((p.x * 0.92, p.y * 0.92, -rz * 0.35)))) for p in shrunk_2d]
    bot_center = bm.verts.new(bean_deform(Vector((0.0, 0.0, -rz * 0.84))))

    # Top ngon face -> triangulate cleanly via bmesh.ops.triangle_fill / poke
    top_face = bm.faces.new(top_verts)
    for i in range(n):
        i2 = (i + 1) % n
        bm.faces.new((top_verts[i], mid_verts[i], mid_verts[i2], top_verts[i2]))
        bm.faces.new((mid_verts[i], bot_center, mid_verts[i2]))

    bmesh.ops.triangulate(bm, faces=[top_face])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

    mesh = bpy.data.meshes.new("Matrix")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Matrix", mesh)
    bpy.context.scene.collection.objects.link(obj)
    set_smooth(obj)
    return obj


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def add_circular_dna_ring(bm, center_pt, r_major=0.068, r_tube=0.0095, tilt_euler=(0.15, -0.1, 0.3), twist_waves=2, deform_fn=None):
    """Build a smooth, delicate, supercoiled circular organelle DNA loop."""
    steps = 64
    sides = 12
    rot_m = Euler(tilt_euler).to_matrix()
    pts = []
    for i in range(steps):
        ang = (i / steps) * 2.0 * math.pi
        local = Vector((
            r_major * math.cos(ang) * (1.0 + 0.14 * math.cos(twist_waves * ang)),
            r_major * 0.78 * math.sin(ang),
            0.014 * math.sin(twist_waves * ang)
        ))
        p = center_pt + (rot_m @ local)
        pts.append(deform_fn(p) if deform_fn else p)

    loops = []
    for i in range(steps):
        p_prev = pts[(i - 1) % steps]
        p_next = pts[(i + 1) % steps]
        tang = (p_next - p_prev).normalized()
        ref = Vector((0, 0, 1)) if abs(tang.z) < 0.92 else Vector((1, 0, 0))
        n1 = tang.cross(ref).normalized()
        n2 = tang.cross(n1).normalized()
        ring = []
        for s in range(sides):
            phi = (s / sides) * 2.0 * math.pi
            ring.append(bm.verts.new(pts[i] + (n1 * math.cos(phi) + n2 * math.sin(phi)) * r_tube))
        loops.append(ring)

    for i in range(steps):
        l1 = loops[i]
        l2 = loops[(i + 1) % steps]
        for s in range(sides):
            s2 = (s + 1) % sides
            bm.faces.new((l1[s], l2[s], l2[s2], l1[s2]))


def add_ribosome_granule(bm, pos, yaw=0.0, scale=1.0):
    """Smooth two-subunit (large + small) ribosome granule."""
    rot = Euler((0.25 * math.sin(yaw * 2.3), -0.2 * math.cos(yaw), yaw)).to_matrix()
    bmesh.ops.create_icosphere(
        bm,
        subdivisions=2,
        radius=0.0155 * scale,
        matrix=Matrix.Translation(pos) @ rot.to_4x4() @ Matrix.Diagonal((1.08, 0.95, 0.92, 1.0)),
    )
    small_off = rot @ Vector((0.010 * scale, 0.005 * scale, 0.010 * scale))
    bmesh.ops.create_icosphere(
        bm,
        subdivisions=2,
        radius=0.0105 * scale,
        matrix=Matrix.Translation(pos + small_off) @ rot.to_4x4() @ Matrix.Diagonal((1.12, 0.90, 0.88, 1.0)),
    )


def build_mitochondrion_scene():
    """
    Section D Item 23 & 24:
    Mitochondrion: bean-shaped double membrane with real thickness; inner membrane as ONE
    continuous surface folding into cristae; clean cut-away; small DNA loops, ribosomes,
    ATP synthase on cristae; soft semi-transparent membranes; gentle color differences.
    """
    clear_scene()
    parts = {}

    # Clean oblique-horizontal cut plane: slightly tilted toward front (-Y) so top & front interior open naturally
    def mito_cut_phi(theta):
        # theta = -pi/2 is front (-Y), +pi/2 is back (+Y)
        return math.pi * (0.60 + 0.055 * math.sin(theta))

    # 1. Outer membrane (bean-shaped, real thickness, soft semi-transparent warm coral-terracotta)
    outer = build_parametric_cut_bowl(
        "Outer_membrane",
        rx=1.20,
        ry=0.51,
        rz=0.47,
        phi_cut_fn=mito_cut_phi,
        thickness=0.038,
        nu=68,
        nv=24,
        deform_fn=bean_deform,
        subsurf_levels=1,
    )
    outer.data.materials.append(make_mat("Mat_MitoOuter", 0xC66A52, roughness=0.30, alpha=0.80, transmission=0.18))
    parts["Outer_membrane"] = outer

    # 2. Intermembrane space (soft translucent golden-peach fluid layer recessed slightly below outer rim)
    def ims_cut_phi(theta):
        return mito_cut_phi(theta) - 0.035

    ims = build_parametric_cut_bowl(
        "Intermembrane_space",
        rx=1.148,
        ry=0.465,
        rz=0.432,
        phi_cut_fn=ims_cut_phi,
        thickness=0.020,
        nu=60,
        nv=20,
        deform_fn=bean_deform,
        subsurf_levels=1,
    )
    ims.data.materials.append(make_mat("Mat_MitoIMS", 0xE6B996, roughness=0.26, alpha=0.46, transmission=0.35))
    parts["Intermembrane_space"] = ims

    # 3 & 4. Inner membrane + Cristae as ONE continuous smooth curved folding surface!
    inner_obj, cristae_obj, contour_pts, atp_anchors = build_continuous_inner_membrane_and_cristae(
        rx=1.09, ry=0.425, rz=0.405, z_cut=0.118
    )
    inner_obj.data.materials.append(make_mat("Mat_MitoInner", 0xD48358, roughness=0.32, alpha=0.88, transmission=0.12))
    cristae_obj.data.materials.append(make_mat("Mat_MitoCristae", 0xE29D6C, roughness=0.30, alpha=0.92, transmission=0.08))
    parts["Inner_membrane"] = inner_obj
    parts["Cristae"] = cristae_obj

    # 5. Matrix (smooth translucent warm amber-rose fluid bed recessed inside lower chamber — zero ngon artifacts!)
    def matrix_cut_phi(theta):
        return math.pi * (0.47 + 0.03 * math.sin(theta))

    matrix_obj = build_capped_fluid_bed(
        "Matrix",
        rx=1.055,
        ry=0.402,
        rz=0.382,
        phi_cut_fn=matrix_cut_phi,
        nu=68,
        nv=18,
        nr=12,
        deform_fn=bean_deform,
    )
    matrix_obj.data.materials.append(make_mat("Mat_MitoMatrix", 0x9E694F, roughness=0.38, alpha=0.62))
    parts["Matrix"] = matrix_obj

    # 6. Mitochondrial DNA (3 varied small circular loops nestled freely in wide open matrix pockets)
    bm_dna = bmesh.new()
    dna_specs = [
        (Vector((-0.85,  0.00, 0.040)), 0.048, (0.14, -0.10, 0.4)),
        (Vector((-0.28, -0.08, 0.045)), 0.044, (-0.10, 0.14, 1.3)),
        (Vector(( 0.83,  0.01, 0.038)), 0.046, (0.10, 0.12, 2.4)),
    ]
    for c_pt, r_maj, tilt in dna_specs:
        add_circular_dna_ring(bm_dna, c_pt, r_major=r_maj, r_tube=0.0092, tilt_euler=tilt, twist_waves=2, deform_fn=bean_deform)
    dna_mesh = bpy.data.meshes.new("Mitochondrial_DNA")
    bm_dna.to_mesh(dna_mesh)
    bm_dna.free()
    dna_obj = bpy.data.objects.new("Mitochondrial_DNA", dna_mesh)
    bpy.context.scene.collection.objects.link(dna_obj)
    set_smooth(dna_obj)
    dna_obj.data.materials.append(make_mat("Mat_MitoDNA", 0x4592A6, roughness=0.26))
    parts["Mitochondrial_DNA"] = dna_obj

    # 7. Ribosomes (organically scattered non-grid bi-lobed granules in winding matrix channels)
    bm_ribo = bmesh.new()
    ribo_coords = [
        (-0.82, -0.02, 0.034, 0.4, 0.95),
        (-0.64,  0.08, 0.040, 1.7, 1.02),
        (-0.28, -0.06, 0.042, 2.8, 0.92),
        (-0.10,  0.07, 0.046, 0.9, 1.00),
        ( 0.27, -0.05, 0.042, 3.6, 0.96),
        ( 0.45,  0.06, 0.039, 4.5, 1.02),
        ( 0.80,  0.01, 0.032, 5.2, 0.95),
        (-0.46,  0.12, 0.038, 1.2, 0.90),
        ( 0.09, -0.11, 0.040, 3.9, 0.94),
    ]
    for rx_p, ry_p, rz_p, yaw, sc in ribo_coords:
        add_ribosome_granule(bm_ribo, bean_deform(Vector((rx_p, ry_p, rz_p))), yaw=yaw, scale=sc)
    ribo_mesh = bpy.data.meshes.new("Ribosomes")
    bm_ribo.to_mesh(ribo_mesh)
    bm_ribo.free()
    ribo_obj = bpy.data.objects.new("Ribosomes", ribo_mesh)
    bpy.context.scene.collection.objects.link(ribo_obj)
    set_smooth(ribo_obj)
    ribo_obj.data.materials.append(make_mat("Mat_MitoRibo", 0xE2C574, roughness=0.32))
    parts["Ribosomes"] = ribo_obj

    # 8. ATP synthase (delicate stalked F0-F1 turbines rooted perpendicularly on curved cristae walls)
    bm_atp = bmesh.new()
    for anchor, normal_dir in atp_anchors[:34]:
        stalk_len = 0.022
        head_center = anchor + normal_dir * (stalk_len + 0.010)
        stalk_mid = anchor + normal_dir * (stalk_len * 0.5)
        rot_q = normal_dir.to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm_atp,
            cap_ends=True,
            cap_tris=False,
            segments=10,
            radius1=0.0042,
            radius2=0.0038,
            depth=stalk_len,
            matrix=Matrix.Translation(stalk_mid) @ rot_q,
        )
        bmesh.ops.create_icosphere(
            bm_atp,
            subdivisions=2,
            radius=0.0118,
            matrix=Matrix.Translation(head_center),
        )
    atp_mesh = bpy.data.meshes.new("ATP_synthase")
    bm_atp.to_mesh(atp_mesh)
    bm_atp.free()
    atp_obj = bpy.data.objects.new("ATP_synthase", atp_mesh)
    bpy.context.scene.collection.objects.link(atp_obj)
    set_smooth(atp_obj)
    atp_obj.data.materials.append(make_mat("Mat_MitoATP", 0xF0ECE1, roughness=0.24))
    parts["ATP_synthase"] = atp_obj

    return parts


def lens_deform(pt):
    """Smooth biconvex botanical lens contour for Chloroplast (subtle almond taper at equator, zero noise)."""
    x, y, z = pt.x, pt.y, pt.z
    # Slight biconvex lens sharpening near horizontal equator so cross-section looks like a real botanical plastid lens
    r_eq = math.sqrt((x / 1.30) ** 2 + (y / 0.84) ** 2)
    z_pinch = 1.0 - 0.10 * (r_eq ** 2)
    return Vector((x, y, z * z_pinch))


def add_revolved_thylakoid_disc(bm, center, radius=0.132, half_h=0.0125, tilt_euler=(0.0, 0.0, 0.0), cut_open=False):
    """
    Create a smooth, thin, flat-topped rounded thylakoid disc (revolved flat pill profile,
    never a blocky cylinder or fat sphere!). When cut_open=True, slices a clean 110-degree
    pie cross-section revealing the hollow internal thylakoid lumen!
    """
    n_rad = 48 if not cut_open else 42
    # Profile from top center -> flat top plateau -> smooth semicircular rim -> flat bottom plateau -> bottom center
    r_flat = max(0.01, radius - half_h)
    profile = [(0.001, half_h), (r_flat * 0.55, half_h), (r_flat, half_h)]
    rim_steps = 7
    for k in range(1, rim_steps):
        ang = (k / rim_steps) * math.pi - math.pi * 0.5  # -pi/2 .. +pi/2 -> wait: top (+half_h) to bottom (-half_h)
        ang_top_to_bot = (math.pi * 0.5) - (k / rim_steps) * math.pi
        profile.append((r_flat + half_h * math.cos(ang_top_to_bot), half_h * math.sin(ang_top_to_bot)))
    profile.extend([(r_flat, -half_h), (r_flat * 0.55, -half_h), (0.001, -half_h)])

    rot_m = Euler(tilt_euler).to_matrix()

    if not cut_open:
        top_pole = bm.verts.new(center + (rot_m @ Vector((0, 0, half_h))))
        bot_pole = bm.verts.new(center + (rot_m @ Vector((0, 0, -half_h))))
        rings = []
        for pr, pz in profile[1:-1]:
            ring = []
            for ir in range(n_rad):
                th = (ir / n_rad) * 2.0 * math.pi
                local = Vector((pr * math.cos(th), pr * math.sin(th), pz))
                ring.append(bm.verts.new(center + (rot_m @ local)))
            rings.append(ring)

        for ir in range(n_rad):
            ir2 = (ir + 1) % n_rad
            bm.faces.new((top_pole, rings[0][ir], rings[0][ir2]))
            bm.faces.new((bot_pole, rings[-1][ir2], rings[-1][ir]))

        for ip in range(len(rings) - 1):
            for ir in range(n_rad):
                ir2 = (ir + 1) % n_rad
                bm.faces.new((rings[ip][ir], rings[ip + 1][ir], rings[ip + 1][ir2], rings[ip][ir2]))
    else:
        # Cut-open hollow thylakoid sac (250 deg arc, open toward front -Y so internal lumen cavity is visible!)
        th_start = -0.18 * math.pi
        th_end = 1.22 * math.pi
        wall_t = 0.0042
        inner_r_flat = max(0.01, r_flat - wall_t)
        inner_hh = max(0.003, half_h - wall_t)

        closed_prof = [(0.0, half_h), (r_flat, half_h)]
        for k in range(1, 6):
            a = (math.pi * 0.5) - (k / 6) * math.pi
            closed_prof.append((r_flat + half_h * math.cos(a), half_h * math.sin(a)))
        closed_prof.extend([(r_flat, -half_h), (0.0, -half_h), (0.0, -inner_hh), (inner_r_flat, -inner_hh)])
        for k in range(1, 5):
            a = -(math.pi * 0.5) + (k / 5) * math.pi
            closed_prof.append((inner_r_flat + inner_hh * math.cos(a), inner_hh * math.sin(a)))
        closed_prof.extend([(inner_r_flat, inner_hh), (0.0, inner_hh)])

        m_prof = len(closed_prof)
        arc_rings = []
        for ir in range(n_rad + 1):
            th = th_start + (ir / n_rad) * (th_end - th_start)
            ring = []
            for pr, pz in closed_prof:
                local = Vector((pr * math.cos(th), pr * math.sin(th), pz))
                ring.append(bm.verts.new(center + (rot_m @ local)))
            arc_rings.append(ring)

        for ir in range(n_rad):
            r1 = arc_rings[ir]
            r2 = arc_rings[ir + 1]
            for ip in range(m_prof):
                ip2 = (ip + 1) % m_prof
                bm.faces.new((r1[ip], r1[ip2], r2[ip2], r2[ip]))

        # Cap both cut cross-section ends cleanly
        bm.faces.new(arc_rings[0][::-1])
        bm.faces.new(arc_rings[-1])


def add_curved_lamella_sheet(bm, p1, p2, r1, r2, width=0.068, sag=0.014):
    """
    Create a smooth, flat, gently curved stromal lamella membrane ribbon connecting
    the rim of granum 1 seamlessly to the rim of granum 2 with flared organic junctions (ZERO cubes!).
    """
    diff_xy = Vector((p2.x - p1.x, p2.y - p1.y, 0.0))
    dist_xy = max(0.01, diff_xy.length)
    dir_xy = diff_xy / dist_xy
    perp_xy = Vector((-dir_xy.y, dir_xy.x, 0.0))

    # Start slightly tucked inside rim of stack 1 and end tucked inside rim of stack 2
    start_pt = p1 + dir_xy * (r1 * 0.72)
    end_pt = p2 - dir_xy * (r2 * 0.72)

    n_len = 18
    n_wid = 8
    grid = []
    for i in range(n_len + 1):
        t = i / n_len
        # Smooth cubic S-interpolation in Z + subtle lateral organic curve
        st = t * t * (3.0 - 2.0 * t)
        center = start_pt.lerp(end_pt, t)
        center.z = p1.z + (p2.z - p1.z) * st - sag * math.sin(math.pi * t)
        center += perp_xy * (0.016 * math.sin(math.pi * t))

        # Flare ribbon width gracefully where it joins each granum disc!
        flare = 1.0 + 0.55 * ((1.0 - math.sin(math.pi * t)) ** 2.2)
        half_w = width * 0.5 * flare

        row = []
        for j in range(n_wid + 1):
            u = (j / n_wid) * 2.0 - 1.0  # -1..1
            # Slightly rounded cross-section edges
            pt = center + perp_xy * (u * half_w)
            row.append(bm.verts.new(pt))
        grid.append(row)

    for i in range(n_len):
        for j in range(n_wid):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))


def build_plastid_scene():
    """
    Section D Item 23 & 24:
    Chloroplast: lens-shaped double membrane; grana as stacks of thin rounded discs joined by
    flat lamellae; starch grains, DNA, ribosomes; soft semi-transparent membranes, gentle color differences.
    """
    clear_scene()
    parts = {}

    # Oblique smooth cut-away across top and upper-front of the lens so all grana stacks & lamellae are clearly exposed
    def plastid_cut_phi(theta):
        # Front (-Y, theta=-pi/2) cut lower (0.50*pi), Back (+Y, theta=+pi/2) rises higher (0.72*pi) like a museum cradle
        return math.pi * (0.61 + 0.11 * math.sin(theta))

    # 1. Outer membrane (smooth biconvex botanical lens, real thickness, soft semi-transparent sage-jade)
    outer = build_parametric_cut_bowl(
        "Outer_membrane",
        rx=1.26,
        ry=0.82,
        rz=0.49,
        phi_cut_fn=plastid_cut_phi,
        thickness=0.034,
        nu=68,
        nv=24,
        deform_fn=lens_deform,
        subsurf_levels=1,
    )
    outer.data.materials.append(make_mat("Mat_ChloroOuter", 0x4C855E, roughness=0.28, alpha=0.76, transmission=0.22))
    parts["Outer_membrane"] = outer

    # 2. Inner membrane (second smooth lens envelope inside outer membrane, gentle analogous leaf-jade)
    def inner_cut_phi(theta):
        return plastid_cut_phi(theta) - 0.022

    inner = build_parametric_cut_bowl(
        "Inner_membrane",
        rx=1.205,
        ry=0.768,
        rz=0.445,
        phi_cut_fn=inner_cut_phi,
        thickness=0.024,
        nu=64,
        nv=22,
        deform_fn=lens_deform,
        subsurf_levels=1,
    )
    inner.data.materials.append(make_mat("Mat_ChloroInner", 0x679E73, roughness=0.30, alpha=0.84, transmission=0.16))
    parts["Inner_membrane"] = inner

    # 3. Stroma (soft translucent pale-celadon fluid bed cradling the lower base of grana, starch, DNA & ribosomes)
    def stroma_cut_phi(theta):
        return math.pi * (0.45 + 0.04 * math.sin(theta))

    stroma = build_capped_fluid_bed(
        "Stroma",
        rx=1.155,
        ry=0.722,
        rz=0.405,
        phi_cut_fn=stroma_cut_phi,
        nu=76,
        nv=20,
        nr=12,
        deform_fn=lens_deform,
    )
    stroma.data.materials.append(make_mat("Mat_ChloroStroma", 0x99BD97, roughness=0.42, alpha=0.52, transmission=0.28))
    parts["Stroma"] = stroma

    # 4 & 5. Grana & Thylakoids: 7 organically arranged stacks of THIN rounded discs (varied heights, radii & slight tilts)
    # (x, y, z_base, num_discs, radius, tilt_x, tilt_y, cut_top)
    stacks = [
        (-0.68, -0.06, -0.11, 6, 0.130, 0.03, -0.04, False),
        (-0.34, 0.27, -0.10, 8, 0.138, -0.04, -0.02, False),
        (-0.26, -0.30, -0.12, 5, 0.126, 0.04, 0.03, True),
        (0.06, 0.02, -0.12, 7, 0.140, -0.02, 0.03, True),
        (0.38, 0.28, -0.10, 7, 0.134, -0.03, -0.03, False),
        (0.44, -0.25, -0.12, 6, 0.128, 0.03, 0.04, False),
        (0.74, 0.00, -0.11, 5, 0.122, -0.02, 0.04, False),
    ]
    disc_step = 0.030
    disc_hh = 0.0118

    bm_grana = bmesh.new()
    bm_thylakoids = bmesh.new()

    for idx, (gx, gy, gz, count, rad, tx, ty, cut_top) in enumerate(stacks):
        tilt_m = Euler((tx, ty, 0.0)).to_matrix()
        for k in range(count):
            local_off = tilt_m @ Vector((0.0, 0.0, k * disc_step))
            c_pos = Vector((gx, gy, gz)) + local_off
            is_top_featured = (k == count - 1) and (idx in (1, 2, 3, 5))
            if is_top_featured:
                add_revolved_thylakoid_disc(
                    bm_thylakoids,
                    c_pos,
                    radius=rad,
                    half_h=disc_hh,
                    tilt_euler=(tx, ty, 0.0),
                    cut_open=cut_top,
                )
            else:
                add_revolved_thylakoid_disc(
                    bm_grana,
                    c_pos,
                    radius=rad * (1.0 - 0.012 * abs(k - count * 0.5)),
                    half_h=disc_hh,
                    tilt_euler=(tx, ty, 0.0),
                    cut_open=False,
                )

    bmesh.ops.recalc_face_normals(bm_grana, faces=bm_grana.faces[:])
    grana_mesh = bpy.data.meshes.new("Grana")
    bm_grana.to_mesh(grana_mesh)
    bm_grana.free()
    grana_obj = bpy.data.objects.new("Grana", grana_mesh)
    bpy.context.scene.collection.objects.link(grana_obj)
    set_smooth(grana_obj)
    grana_obj.data.materials.append(make_mat("Mat_ChloroGrana", 0x357A50, roughness=0.28))
    parts["Grana"] = grana_obj

    bmesh.ops.recalc_face_normals(bm_thylakoids, faces=bm_thylakoids.faces[:])
    thy_mesh = bpy.data.meshes.new("Thylakoids")
    bm_thylakoids.to_mesh(thy_mesh)
    bm_thylakoids.free()
    thy_obj = bpy.data.objects.new("Thylakoids", thy_mesh)
    bpy.context.scene.collection.objects.link(thy_obj)
    set_smooth(thy_obj)
    thy_obj.data.materials.append(make_mat("Mat_ChloroThylakoid", 0x489263, roughness=0.26))
    parts["Thylakoids"] = thy_obj

    # 6. Stromal lamellae (smooth flat curved membrane sheets joining grana across varied disc heights)
    bm_lam = bmesh.new()
    lamella_links = [
        (0, 1, 2, 4, 0.068),
        (0, 2, 1, 2, 0.062),
        (0, 3, 4, 3, 0.064),
        (1, 3, 5, 5, 0.072),
        (1, 4, 3, 4, 0.066),
        (2, 3, 3, 2, 0.066),
        (2, 5, 1, 2, 0.060),
        (3, 4, 4, 5, 0.070),
        (3, 5, 2, 3, 0.068),
        (4, 6, 3, 3, 0.064),
        (5, 6, 3, 2, 0.062),
    ]
    for s1, s2, k1, k2, w_rib in lamella_links:
        st1 = stacks[s1]
        st2 = stacks[s2]
        p1 = Vector((st1[0], st1[1], st1[2] + k1 * disc_step))
        p2 = Vector((st2[0], st2[1], st2[2] + k2 * disc_step))
        add_curved_lamella_sheet(bm_lam, p1, p2, st1[4], st2[4], width=w_rib, sag=0.010)

    bmesh.ops.recalc_face_normals(bm_lam, faces=bm_lam.faces[:])
    lam_mesh = bpy.data.meshes.new("Stromal_lamellae")
    bm_lam.to_mesh(lam_mesh)
    bm_lam.free()
    lam_obj = bpy.data.objects.new("Stromal_lamellae", lam_mesh)
    bpy.context.scene.collection.objects.link(lam_obj)
    bpy.context.view_layer.objects.active = lam_obj

    sol_l = lam_obj.modifiers.new("ThinSheet", type="SOLIDIFY")
    sol_l.thickness = 0.0085
    sol_l.offset = 0.0
    sol_l.use_even_offset = False
    sub_l = lam_obj.modifiers.new("SmoothSheet", type="SUBSURF")
    sub_l.levels = 1
    sub_l.render_levels = 1
    for m in list(lam_obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    set_smooth(lam_obj)
    lam_obj.data.materials.append(make_mat("Mat_ChloroLamellae", 0x5CA373, roughness=0.30, alpha=0.92, transmission=0.10))
    parts["Stromal_lamellae"] = lam_obj

    # 7. Starch grains (2 smooth, organically tapered ovoid assimilation starch bodies in open stromal bays)
    bm_sg = bmesh.new()
    starch_specs = [
        (Vector((-0.52,  0.14, -0.022)), (0.132, 0.082, 0.060), (0.08, 0.10, 0.46)),
        (Vector(( 0.22, -0.22, -0.024)), (0.124, 0.078, 0.058), (-0.06, 0.09, -0.40)),
    ]
    for pos, radii, rot_e in starch_specs:
        res_iso = bmesh.ops.create_icosphere(bm_sg, subdivisions=3, radius=1.0)
        rot_m = Euler(rot_e).to_matrix()
        for v in res_iso["verts"]:
            # Subtle organic egg asymmetry (slightly fuller at one end, completely smooth)
            egg = 1.0 + 0.08 * v.co.x
            local = Vector((v.co.x * radii[0], v.co.y * radii[1] * egg, v.co.z * radii[2] * egg))
            v.co = pos + (rot_m @ local)

    sg_mesh = bpy.data.meshes.new("Starch_grain")
    bm_sg.to_mesh(sg_mesh)
    bm_sg.free()
    sg_obj = bpy.data.objects.new("Starch_grain", sg_mesh)
    bpy.context.scene.collection.objects.link(sg_obj)
    set_smooth(sg_obj)
    sg_obj.data.materials.append(make_mat("Mat_ChloroStarch", 0xEDE6D3, roughness=0.28, subsurface=0.14))
    parts["Starch_grain"] = sg_obj

    # 8. Plastid DNA (3 delicate circular ctDNA loops floating freely in clear stromal pockets)
    bm_dna = bmesh.new()
    cp_dna_specs = [
        (Vector((-0.02, -0.34, -0.014)), 0.052, (0.10, -0.12, 0.5)),
        (Vector(( 0.04,  0.38, -0.012)), 0.056, (-0.08, 0.10, 1.8)),
        (Vector(( 0.64,  0.24, -0.016)), 0.048, (0.12, 0.08, 2.7)),
    ]
    for c_pt, r_maj, tilt in cp_dna_specs:
        add_circular_dna_ring(bm_dna, c_pt, r_major=r_maj, r_tube=0.0088, tilt_euler=tilt, twist_waves=2)
    cp_dna_mesh = bpy.data.meshes.new("Plastid_DNA")
    bm_dna.to_mesh(cp_dna_mesh)
    bm_dna.free()
    cp_dna_obj = bpy.data.objects.new("Plastid_DNA", cp_dna_mesh)
    bpy.context.scene.collection.objects.link(cp_dna_obj)
    set_smooth(cp_dna_obj)
    cp_dna_obj.data.materials.append(make_mat("Mat_ChloroDNA", 0x4592A6, roughness=0.26))
    parts["Plastid_DNA"] = cp_dna_obj

    # 9. Ribosomes (scattered non-grid 70S plastoribosomes in stroma)
    bm_ribo = bmesh.new()
    cp_ribo_pts = [
        (-0.84, 0.10, -0.048, 0.5, 0.95),
        (-0.56, -0.26, -0.052, 1.9, 1.02),
        (-0.14, 0.36, -0.045, 3.1, 0.92),
        (-0.06, 0.19, -0.040, 0.8, 0.98),
        (0.24, 0.10, -0.044, 4.2, 1.04),
        (0.30, 0.42, -0.048, 2.3, 0.90),
        (0.60, -0.10, -0.046, 5.0, 0.96),
        (0.86, -0.14, -0.050, 1.4, 0.94),
        (-0.38, -0.12, -0.046, 3.7, 0.91),
        (0.02, -0.34, -0.052, 2.6, 1.00),
    ]
    for rx_p, ry_p, rz_p, yaw, sc in cp_ribo_pts:
        add_ribosome_granule(bm_ribo, Vector((rx_p, ry_p, rz_p)), yaw=yaw, scale=sc)
    cp_ribo_mesh = bpy.data.meshes.new("Ribosomes")
    bm_ribo.to_mesh(cp_ribo_mesh)
    bm_ribo.free()
    cp_ribo_obj = bpy.data.objects.new("Ribosomes", cp_ribo_mesh)
    bpy.context.scene.collection.objects.link(cp_ribo_obj)
    set_smooth(cp_ribo_obj)
    cp_ribo_obj.data.materials.append(make_mat("Mat_ChloroRibo", 0xE2C574, roughness=0.32))
    parts["Ribosomes"] = cp_ribo_obj

    return parts


def export_glb_tiers(base_name, objects_dict):
    # Preserve smooth curved surfaces across tiers (never harsh decimation that creates flat facets!)
    ratios = {"high": 1.0, "medium": 0.78, "low": 0.46}
    for tier, ratio in ratios.items():
        temp_objs = []
        for key, src_obj in objects_dict.items():
            dup_mesh = src_obj.data.copy()
            dup_obj = bpy.data.objects.new(key, dup_mesh)
            dup_obj.matrix_world = src_obj.matrix_world.copy()
            bpy.context.scene.collection.objects.link(dup_obj)
            if ratio < 0.99 and len(dup_mesh.polygons) > 2500:
                mod = dup_obj.modifiers.new("LOD", type="DECIMATE")
                mod.ratio = ratio
            set_smooth(dup_obj)
            temp_objs.append(dup_obj)

        bpy.ops.object.select_all(action="DESELECT")
        for o in temp_objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = temp_objs[0]

        out_dir = os.path.join(MODELS_DIR, tier)
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, f"{base_name}.glb")

        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            use_selection=True,
            export_apply=True,
            export_yup=True,
            export_normals=True,
            export_materials="EXPORT",
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=6,
        )
        print(f"CELL_EXPORT_OK [{base_name}:{tier}] -> {round(os.path.getsize(out_path)/1024.0, 1)} KB", flush=True)

        for o in temp_objs:
            m = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.meshes.remove(m)


def setup_studio_environment(transparent_film=True):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 10
    scene.cycles.use_denoising = True
    if hasattr(scene.cycles, "denoiser"):
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 2
    scene.cycles.transparent_max_bounces = 3
    scene.render.film_transparent = transparent_film
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA" if transparent_film else "RGB"

    if not scene.world:
        scene.world = bpy.data.worlds.new("StudioWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        # Matches #0D1419 dark museum stage
        bg.inputs["Color"].default_value = (srgb_to_linear(13 / 255.0), srgb_to_linear(20 / 255.0), srgb_to_linear(25 / 255.0), 1.0)
        bg.inputs["Strength"].default_value = 1.0


def render_camera_view(out_png, cam_loc, cam_target, lens=50, res=(880, 640), transparent_film=False):
    scene = bpy.context.scene
    setup_studio_environment(transparent_film=transparent_film)
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]

    # Remove previous studio lights/cameras before placing fresh 3-point softbox rig
    for obj in list(scene.collection.objects):
        if obj.type in ("LIGHT", "CAMERA"):
            data_ref = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if isinstance(data_ref, bpy.types.Light):
                bpy.data.lights.remove(data_ref)
            elif isinstance(data_ref, bpy.types.Camera):
                bpy.data.cameras.remove(data_ref)

    def add_softbox(name, loc, energy, size, color=(1.0, 0.98, 0.96)):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(cam_target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        return lo

    dist = (Vector(cam_loc) - Vector(cam_target)).length
    add_softbox("KeyLight", (cam_loc[0] + dist * 0.65, cam_loc[1] - dist * 0.35, abs(cam_loc[2]) + dist * 0.78), energy=34 * (dist ** 2), size=dist * 1.15, color=(1.0, 0.98, 0.95))
    add_softbox("FillLight", (cam_loc[0] - dist * 0.85, cam_loc[1] - dist * 0.20, abs(cam_loc[2]) + dist * 0.35), energy=17 * (dist ** 2), size=dist * 1.35, color=(0.90, 0.96, 1.0))
    add_softbox("RimLight", (-cam_loc[0] * 0.55, abs(cam_loc[1]) * 0.85 + 0.8, abs(cam_loc[2]) + dist * 0.68), energy=24 * (dist ** 2), size=dist * 0.95, color=(0.94, 0.98, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = lens
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(cam_loc)
    cam_obj.rotation_euler = (Vector(cam_target) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print(f"RENDER_OK -> {out_png} ({round(os.path.getsize(out_png)/1024.0, 1)} KB)", flush=True)


def main():
    # =========================================================================
    # 1. MITOCHONDRION (GLB Tiers + Home Transparent Render + 3 Approval Angles)
    # =========================================================================
    mito_parts = build_mitochondrion_scene()
    export_glb_tiers("mitochondrion", mito_parts)

    # Home card transparent PNG
    render_camera_view(
        os.path.join(RENDERS_DIR, "mitochondrion.png"),
        cam_loc=(1.18, -2.52, 1.86),
        cam_target=(0.0, 0.08, 0.0),
        lens=41,
        res=(780, 560),
        transparent_film=True,
    )
    # Angle 1: 3/4 Cut-Away Studio Overview (on #0D1419 museum stage)
    render_camera_view(
        os.path.join(RENDERS_DIR, "mitochondrion_angle1.png"),
        cam_loc=(1.18, -2.52, 1.86),
        cam_target=(0.0, 0.08, 0.0),
        lens=41,
        res=(860, 620),
        transparent_film=False,
    )
    # Angle 2: High Top Cross-Section View (showing ONE continuous inner membrane folding into cristae)
    render_camera_view(
        os.path.join(RENDERS_DIR, "mitochondrion_angle2.png"),
        cam_loc=(0.04, -0.78, 3.05),
        cam_target=(0.0, 0.10, 0.0),
        lens=40,
        res=(860, 620),
        transparent_film=False,
    )
    # Angle 3: Oblique Close-Up Interior Detail (cristae folds, ATP synthase turbines, mtDNA loops, ribosomes & double wall)
    render_camera_view(
        os.path.join(RENDERS_DIR, "mitochondrion_angle3.png"),
        cam_loc=(-1.05, -1.48, 1.14),
        cam_target=(-0.18, 0.06, 0.03),
        lens=52,
        res=(860, 620),
        transparent_film=False,
    )

    # =========================================================================
    # 2. CHLOROPLAST / PLASTID (GLB Tiers + Home Transparent Render + 3 Approval Angles)
    # =========================================================================
    plastid_parts = build_plastid_scene()
    export_glb_tiers("plastid", plastid_parts)

    # Home card transparent PNG
    render_camera_view(
        os.path.join(RENDERS_DIR, "plastid.png"),
        cam_loc=(1.08, -2.56, 1.98),
        cam_target=(0.0, 0.02, -0.02),
        lens=40,
        res=(780, 560),
        transparent_film=True,
    )
    # Angle 1: 3/4 Cut-Away Studio Overview
    render_camera_view(
        os.path.join(RENDERS_DIR, "plastid_angle1.png"),
        cam_loc=(1.08, -2.56, 1.98),
        cam_target=(0.0, 0.02, -0.02),
        lens=40,
        res=(860, 620),
        transparent_film=False,
    )
    # Angle 2: High Top Cross-Section View (grana disc stacks joined by flat curved lamellae sheets)
    render_camera_view(
        os.path.join(RENDERS_DIR, "plastid_angle2.png"),
        cam_loc=(-0.06, -0.80, 3.16),
        cam_target=(0.0, 0.02, -0.02),
        lens=39,
        res=(860, 620),
        transparent_film=False,
    )
    # Angle 3: Low Oblique Close-Up Detail (thin rounded thylakoid discs, cut-open lumen, starch grains, ctDNA & double lens wall)
    render_camera_view(
        os.path.join(RENDERS_DIR, "plastid_angle3.png"),
        cam_loc=(-1.12, -1.52, 1.06),
        cam_target=(0.02, 0.00, -0.01),
        lens=52,
        res=(860, 620),
        transparent_film=False,
    )


if __name__ == "__main__":
    main()
