"""
AnatomeX — Photorealistic 3D Cell & Molecular Biology Model Builder
Builds 6 studio-grade biomedical GLB exhibits (low/medium/high Draco tiers) + transparent Home PNG renders:
  1. animal_cell   — 3/4 cutaway eukaryotic animal cell (9 clickable organelles)
  2. plant_cell    — 3/4 cutaway hexagonal plant cell with central vacuole & chloroplasts (9 organelles)
  3. neuron        — Multipolar nerve cell with branching dendrites, myelin sheaths & synaptic boutons (7 parts)
  4. dna_helix     — True right-handed B-DNA double helix with major/minor grooves & H-bonds (7 parts)
  5. cell_nucleus  — 3/4 cutaway double nuclear envelope with octagonal pore complexes & chromatin (7 parts)
  6. bacteriophage — Cutaway T4 bacteriophage capsid, coiled DNA, helical tail sheath & jointed fibers (7 parts)

Every model uses smooth curved organic surfaces, baked seamless organic lipid-bilayer normal/roughness
PBR maps packed into GLB, zero blocky noise/flat shading, and matches Mitochondrion & Plastid studio lighting.
"""

import logging
import math
import os
import sys
import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

logging.getLogger("glTF2Exporter").setLevel(logging.WARNING)
logging.getLogger().setLevel(logging.WARNING)

ROOT_DIR = r"C:\xampp\htdocs\anatomex"
MODELS_DIR = os.path.join(ROOT_DIR, "assets", "models")
RENDERS_DIR = os.path.join(MODELS_DIR, "renders")

_SHARED_NORMAL_IMG = None
_SHARED_ROUGH_IMG = None


def clear_scene():
    global _SHARED_NORMAL_IMG, _SHARED_ROUGH_IMG
    _SHARED_NORMAL_IMG = None
    _SHARED_ROUGH_IMG = None
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
    for c in list(bpy.data.curves):
        bpy.data.curves.remove(c)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)
    for l in list(bpy.data.lights):
        bpy.data.lights.remove(l)
    for cam in list(bpy.data.cameras):
        bpy.data.cameras.remove(cam)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(1e-6, e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def ensure_bio_membrane_textures():
    global _SHARED_NORMAL_IMG, _SHARED_ROUGH_IMG
    if _SHARED_NORMAL_IMG is not None and _SHARED_ROUGH_IMG is not None:
        return _SHARED_NORMAL_IMG, _SHARED_ROUGH_IMG

    size = 192
    two_pi = 2.0 * math.pi
    heights = [0.0] * (size * size)
    for y in range(size):
        v = (y / size) * two_pi
        for x in range(size):
            u = (x / size) * two_pi
            h = (
                0.38 * math.sin(u * 2.0 + 0.4 * math.cos(v * 2.0)) * math.cos(v * 2.0)
                + 0.28 * math.sin(u * 4.0 - v * 3.0 + 0.8)
                + 0.18 * math.cos(u * 5.0 + v * 6.0 - 0.5)
                + 0.10 * math.sin(u * 9.0 + v * 7.0)
                + 0.06 * math.cos(u * 13.0 - v * 11.0)
            )
            heights[y * size + x] = h

    norm_pixels = [0.0] * (size * size * 4)
    rough_pixels = [0.0] * (size * size * 4)
    strength = 1.55

    for y in range(size):
        ym = (y - 1) % size
        yp = (y + 1) % size
        for x in range(size):
            xm = (x - 1) % size
            xp = (x + 1) % size
            h_l = heights[y * size + xm]
            h_r = heights[y * size + xp]
            h_d = heights[ym * size + x]
            h_u = heights[yp * size + x]
            h_c = heights[y * size + x]

            nx = (h_l - h_r) * strength
            ny = (h_d - h_u) * strength
            nz = 1.0
            inv_l = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            idx = (y * size + x) * 4
            norm_pixels[idx] = (nx * inv_l) * 0.5 + 0.5
            norm_pixels[idx + 1] = (ny * inv_l) * 0.5 + 0.5
            norm_pixels[idx + 2] = (nz * inv_l) * 0.5 + 0.5
            norm_pixels[idx + 3] = 1.0

            rv = max(0.18, min(0.42, 0.28 + h_c * 0.09))
            rough_pixels[idx] = rv
            rough_pixels[idx + 1] = rv
            rough_pixels[idx + 2] = rv
            rough_pixels[idx + 3] = 1.0

    n_img = bpy.data.images.new("BioMembrane_Normal", width=size, height=size, alpha=False)
    n_img.colorspace_settings.name = "Non-Color"
    n_img.pixels = norm_pixels
    n_img.pack()

    r_img = bpy.data.images.new("BioMembrane_Rough", width=size, height=size, alpha=False)
    r_img.colorspace_settings.name = "Non-Color"
    r_img.pixels = rough_pixels
    r_img.pack()

    _SHARED_NORMAL_IMG = n_img
    _SHARED_ROUGH_IMG = r_img
    return n_img, r_img


def assign_triplanar_uvs(obj, scale=1.6):
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * scale, co.y * scale)
            elif ax >= ay and ax >= az:
                loop[uv_layer].uv = (co.y * scale, co.z * scale)
            else:
                loop[uv_layer].uv = (co.x * scale, co.z * scale)
    bm.to_mesh(mesh)
    bm.free()


def make_mat(name, color_hex, roughness=0.28, metallic=0.0, alpha=1.0, coat=0.35, normal_strength=0.20, use_bio_maps=True):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    r = srgb_to_linear(((color_hex >> 16) & 0xFF) / 255.0)
    g = srgb_to_linear(((color_hex >> 8) & 0xFF) / 255.0)
    b = srgb_to_linear((color_hex & 0xFF) / 255.0)

    bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular" in bsdf.inputs:
        bsdf.inputs["Specular"].default_value = 0.58
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    elif "Clearcoat" in bsdf.inputs:
        bsdf.inputs["Clearcoat"].default_value = coat
        bsdf.inputs["Clearcoat Roughness"].default_value = 0.20

    if use_bio_maps and normal_strength > 0.01:
        n_img, r_img = ensure_bio_membrane_textures()
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = n_img
        tex_n.extension = "REPEAT"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = r_img
        tex_r.extension = "REPEAT"
        mrange = nt.nodes.new("ShaderNodeMapRange")
        mrange.inputs["From Min"].default_value = 0.18
        mrange.inputs["From Max"].default_value = 0.42
        mrange.inputs["To Min"].default_value = max(0.08, roughness - 0.08)
        mrange.inputs["To Max"].default_value = min(0.88, roughness + 0.09)
        nt.links.new(tex_r.outputs["Color"], mrange.inputs["Value"])
        nt.links.new(mrange.outputs["Result"], bsdf.inputs["Roughness"])

    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
        if hasattr(mat, "shadow_method"):
            mat.shadow_method = "NONE"
    else:
        mat.blend_method = "OPAQUE"

    return mat


def set_smooth(obj):
    if obj.type != "MESH" or not obj.data:
        return
    for p in obj.data.polygons:
        p.use_smooth = True


def finalize_mesh(name, bm, mat, uv_scale=1.6):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    assign_triplanar_uvs(obj, scale=uv_scale)
    set_smooth(obj)
    return obj


def add_tube_to_bm(bm, points, radii, segs=12, closed=False, cap_ends=True):
    """Build a smooth swept organic tube along 3D points with per-point radius (or scalar)."""
    n = len(points)
    if n < 2:
        return
    if isinstance(radii, (int, float)):
        radii = [float(radii)] * n

    rings = []
    prev_n = None
    for i in range(n):
        p = Vector(points[i])
        if closed:
            p_prev = Vector(points[(i - 1) % n])
            p_next = Vector(points[(i + 1) % n])
            tang = (p_next - p_prev).normalized()
        elif i == 0:
            tang = (Vector(points[1]) - p).normalized()
        elif i == n - 1:
            tang = (p - Vector(points[n - 2])).normalized()
        else:
            tang = (Vector(points[i + 1]) - Vector(points[i - 1])).normalized()

        if tang.length < 1e-6:
            tang = Vector((0, 0, 1))

        if prev_n is None:
            ref = Vector((0, 0, 1)) if abs(tang.z) < 0.85 else Vector((1, 0, 0))
            bn = tang.cross(ref).normalized()
            nn = bn.cross(tang).normalized()
        else:
            nn = (prev_n - tang * prev_n.dot(tang))
            if nn.length < 1e-6:
                ref = Vector((0, 0, 1)) if abs(tang.z) < 0.85 else Vector((1, 0, 0))
                nn = tang.cross(ref).normalized()
            else:
                nn.normalize()
            bn = tang.cross(nn).normalized()
        prev_n = nn

        r = max(0.0015, radii[i])
        ring = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            vpos = p + (nn * math.cos(ang) + bn * math.sin(ang)) * r
            ring.append(bm.verts.new(vpos))
        rings.append(ring)

    count_links = n if closed else n - 1
    for i in range(count_links):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass

    if not closed and cap_ends:
        for cap_ring, flip in ((rings[0], True), (rings[-1], False)):
            center = sum((v.co for v in cap_ring), Vector((0, 0, 0))) / len(cap_ring)
            cv = bm.verts.new(center)
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    if flip:
                        bm.faces.new((cap_ring[sn], cap_ring[s], cv))
                    else:
                        bm.faces.new((cap_ring[s], cap_ring[sn], cv))
                except ValueError:
                    pass


def make_smooth_cutaway_ellipsoid_obj(
    name,
    mat,
    center,
    radii,
    thickness,
    plane_co,
    plane_no,
    u_segs=64,
    v_segs=42,
    organic_amp=0.0,
    solid_bed=False,
    uv_scale=1.6,
):
    """
    Create a RAZOR-SMOOTH surgical cutaway dome shell (or filled fluid bed when solid_bed=True)
    using analytical bmesh.ops.bisect_plane + Blender SOLIDIFY + subtle rim bevel.
    Zero jagged sawtooth quad edges!
    """
    bm = bmesh.new()
    rx, ry, rz = radii
    cx, cy, cz = center
    bmesh.ops.create_uvsphere(bm, u_segments=u_segs, v_segments=v_segs, radius=1.0)
    for v in bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        wobble = 1.0
        if organic_amp > 0.0:
            th = math.atan2(ny, nx)
            ph = math.asin(max(-1.0, min(1.0, nz)))
            wobble += organic_amp * (math.sin(th * 3.0 + ph * 2.0) * 0.5 + math.cos(th * 5.0 - ph * 3.0) * 0.35)
        v.co = Vector((cx + nx * rx * wobble, cy + ny * ry * wobble, cz + nz * rz * wobble))

    p_no = Vector(plane_no).normalized()
    p_co = Vector(plane_co)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        dist=1e-5,
        plane_co=p_co,
        plane_no=p_no,
        use_snap_center=False,
        clear_outer=True,
        clear_inner=False,
    )
    if solid_bed:
        open_edges = [e for e in bm.edges if e.is_boundary]
        if open_edges:
            bmesh.ops.contextual_create(bm, geom=open_edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)

    if not solid_bed and thickness > 0.001:
        sol = obj.modifiers.new("WallThickness", type="SOLIDIFY")
        sol.thickness = thickness
        sol.offset = -1.0
        sol.use_even_offset = True
        sol.use_rim = True
        bev = obj.modifiers.new("RimBevel", type="BEVEL")
        bev.width = min(0.012, thickness * 0.24)
        bev.segments = 2
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(38.0)

        depsgraph = bpy.context.evaluated_depsgraph_get()
        ev = obj.evaluated_get(depsgraph)
        baked = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=depsgraph)
        old_m = obj.data
        obj.modifiers.clear()
        obj.data = baked
        obj.data.name = name
        if len(obj.data.materials) == 0:
            obj.data.materials.append(mat)
        bpy.data.meshes.remove(old_m)

    assign_triplanar_uvs(obj, scale=uv_scale)
    set_smooth(obj)
    return obj


def make_smooth_cutaway_hex_obj(
    name,
    mat,
    base_r,
    height_z,
    thickness,
    plane_co,
    plane_no,
    solid_bed=False,
    uv_scale=1.6,
):
    """
    Create a RAZOR-SMOOTH rounded-hexagonal botanical plant cell shell sliced analytically
    with bisect_plane + SOLIDIFY + rim bevel (zero jagged edges!).
    """
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=72, v_segments=38, radius=1.0)
    for v in bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        th = math.atan2(ny, nx)
        a = ((th + math.pi / 6.0) % (math.pi / 3.0)) - (math.pi / 6.0)
        hr = base_r * 0.34 + (base_r / max(0.75, math.cos(a))) * 0.66
        # Soft pillowed prism vertical profile
        r_xy = math.hypot(nx, ny)
        z_sign = 1.0 if nz >= 0 else -1.0
        z_abs = abs(nz)
        r_pill = math.pow(max(0.0, r_xy), 0.58) if r_xy > 1e-4 else 0.0
        z_pill = z_sign * math.pow(z_abs, 0.55) * height_z
        v.co = Vector((math.cos(th) * hr * r_pill, math.sin(th) * hr * r_pill, z_pill))

    p_no = Vector(plane_no).normalized()
    p_co = Vector(plane_co)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        dist=1e-5,
        plane_co=p_co,
        plane_no=p_no,
        use_snap_center=False,
        clear_outer=True,
        clear_inner=False,
    )
    if solid_bed:
        open_edges = [e for e in bm.edges if e.is_boundary]
        if open_edges:
            bmesh.ops.contextual_create(bm, geom=open_edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)

    if not solid_bed and thickness > 0.001:
        sol = obj.modifiers.new("WallThickness", type="SOLIDIFY")
        sol.thickness = thickness
        sol.offset = -1.0
        sol.use_even_offset = True
        sol.use_rim = True
        bev = obj.modifiers.new("RimBevel", type="BEVEL")
        bev.width = min(0.014, thickness * 0.22)
        bev.segments = 2
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(38.0)

        depsgraph = bpy.context.evaluated_depsgraph_get()
        ev = obj.evaluated_get(depsgraph)
        baked = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=depsgraph)
        old_m = obj.data
        obj.modifiers.clear()
        obj.data = baked
        obj.data.name = name
        if len(obj.data.materials) == 0:
            obj.data.materials.append(mat)
        bpy.data.meshes.remove(old_m)

    assign_triplanar_uvs(obj, scale=uv_scale)
    set_smooth(obj)
    return obj


def add_ellipsoid(bm, center, radii, segs=24, rings=16, rot_euler=(0, 0, 0)):
    mat_rot = Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    mat_scale = Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    mat_t = Matrix.Translation(Vector(center))
    bmesh.ops.create_uvsphere(
        bm,
        u_segments=segs,
        v_segments=rings,
        radius=1.0,
        matrix=mat_t @ mat_rot @ mat_scale,
    )


def add_mini_mitochondrion(bm, center, scale=1.0, rot_euler=(0, 0, 0)):
    """Organic curved bean-shaped mitochondrion capsule for Animal & Plant Cells."""
    pts = []
    rads = []
    steps = 16
    for i in range(steps + 1):
        t = (i / steps) * 2.0 - 1.0
        x = t * 0.16 * scale
        y = math.sin(t * math.pi * 0.6) * 0.03 * scale
        z = (1.0 - t * t) * 0.015 * scale
        r = math.sqrt(max(0.02, 1.0 - t * t * 0.94)) * 0.068 * scale
        pts.append(Vector((x, y, z)))
        rads.append(r)

    rot_m = Euler(rot_euler, "XYZ").to_matrix()
    c_vec = Vector(center)
    w_pts = [c_vec + rot_m @ p for p in pts]
    add_tube_to_bm(bm, w_pts, rads, segs=14, closed=False, cap_ends=True)


def add_golgi_stack(bm, center, scale=1.0, rot_euler=(0, 0, 0)):
    """Curved crescent cisternae pancakes with swollen bulbous rims & budding vesicles."""
    rot_m = Euler(rot_euler, "XYZ").to_matrix()
    c_vec = Vector(center)

    # 6 curved crescent ribbons stacked along local Y
    for k in range(6):
        arc_len = (0.19 - abs(k - 2.5) * 0.018) * scale
        y_off = (k - 2.5) * 0.036 * scale
        pts = []
        rads = []
        n_pts = 15
        for i in range(n_pts):
            u = (i / (n_pts - 1)) * 2.0 - 1.0
            ang = u * 1.05
            rad_curve = 0.23 * scale + k * 0.012 * scale
            lx = math.sin(ang) * rad_curve * (arc_len / (0.20 * scale))
            ly = y_off + (1.0 - math.cos(ang)) * 0.065 * scale
            lz = math.sin(u * math.pi) * 0.012 * scale
            # Swollen bulbous cisternae ends
            r = (0.013 + 0.010 * (u ** 4)) * scale
            pts.append(c_vec + rot_m @ Vector((lx, ly, lz)))
            rads.append(r)
        add_tube_to_bm(bm, pts, rads, segs=12, closed=False, cap_ends=True)

    # Budding secretory vesicles near the trans face
    vesicles = [
        (-0.18, 0.14, 0.03, 0.024),
        (0.19, 0.12, -0.02, 0.022),
        (0.05, 0.17, 0.04, 0.028),
        (-0.08, 0.16, -0.04, 0.020),
        (0.14, 0.19, 0.02, 0.018),
    ]
    for vx, vy, vz, vr in vesicles:
        pos = c_vec + rot_m @ Vector((vx * scale, vy * scale, vz * scale))
        add_ellipsoid(bm, pos, (vr * scale, vr * scale, vr * scale), segs=12, rings=8)


def add_er_folded_sheets(bm, center, inner_r, layers=4, z_span=0.34, angle_start=-1.9, angle_end=1.45, with_ribosomes=True):
    """Concentric smooth folded ER cisternae wrapping organically around a nucleus."""
    cx, cy, cz = center
    for l_idx in range(layers):
        rad = inner_r + l_idx * 0.058
        n_u = 28
        n_z = 9
        a0 = angle_start + l_idx * 0.14
        a1 = angle_end - l_idx * 0.10
        thick = 0.012
        # Build curved ribbon sheet (outer + inner surface bridged)
        grid_o = []
        grid_i = []
        for iz in range(n_z):
            tz = iz / (n_z - 1)
            z_val = cz + (tz - 0.5) * z_span * (1.0 - 0.10 * l_idx)
            row_o = []
            row_i = []
            for iu in range(n_u):
                tu = iu / (n_u - 1)
                ang = a0 + tu * (a1 - a0)
                ripple = math.sin(tu * math.pi * 4.0 + l_idx * 1.4) * 0.016
                z_wave = math.cos(tu * math.pi * 3.0 + l_idx) * 0.018
                ro = rad + ripple + thick
                ri = rad + ripple - thick
                # Pin edges gracefully at top/bottom/ends
                edge_t = math.sin(tz * math.pi) * math.sin(tu * math.pi)
                mid_r = rad + ripple
                ro = mid_r + thick * (0.35 + 0.65 * edge_t)
                ri = mid_r - thick * (0.35 + 0.65 * edge_t)
                row_o.append(bm.verts.new(Vector((cx + math.cos(ang) * ro, cy + math.sin(ang) * ro, z_val + z_wave))))
                row_i.append(bm.verts.new(Vector((cx + math.cos(ang) * ri, cy + math.sin(ang) * ri, z_val + z_wave))))
            grid_o.append(row_o)
            grid_i.append(row_i)

        for iz in range(n_z - 1):
            for iu in range(n_u - 1):
                try:
                    bm.faces.new((grid_o[iz][iu], grid_o[iz][iu + 1], grid_o[iz + 1][iu + 1], grid_o[iz + 1][iu]))
                    bm.faces.new((grid_i[iz][iu], grid_i[iz + 1][iu], grid_i[iz + 1][iu + 1], grid_i[iz][iu + 1]))
                except ValueError:
                    pass
        # Cap edges
        for iu in range(n_u - 1):
            try:
                bm.faces.new((grid_o[0][iu + 1], grid_o[0][iu], grid_i[0][iu], grid_i[0][iu + 1]))
                bm.faces.new((grid_o[-1][iu], grid_o[-1][iu + 1], grid_i[-1][iu + 1], grid_i[-1][iu]))
            except ValueError:
                pass
        for iz in range(n_z - 1):
            try:
                bm.faces.new((grid_o[iz][0], grid_o[iz + 1][0], grid_i[iz + 1][0], grid_i[iz][0]))
                bm.faces.new((grid_o[iz + 1][-1], grid_o[iz][-1], grid_i[iz][-1], grid_i[iz + 1][-1]))
            except ValueError:
                pass

        # Ribosome studs along outer cisternae face
        if with_ribosomes:
            for k in range(18):
                tu = (k + 0.5) / 18.0
                tz = 0.20 + 0.60 * ((k * 37) % 11) / 10.0
                ang = a0 + tu * (a1 - a0)
                ripple = math.sin(tu * math.pi * 4.0 + l_idx * 1.4) * 0.016
                r_dot = rad + ripple + thick + 0.008
                z_dot = cz + (tz - 0.5) * z_span * (1.0 - 0.10 * l_idx)
                add_ellipsoid(
                    bm,
                    (cx + math.cos(ang) * r_dot, cy + math.sin(ang) * r_dot, z_dot),
                    (0.011, 0.011, 0.011),
                    segs=8,
                    rings=6,
                )


def add_nuclear_pore(bm, pos, normal, radius=0.026):
    """Sculpted 8-fold octagonal nuclear pore protein rosette ring."""
    n = normal.normalized()
    ref = Vector((0, 0, 1)) if abs(n.z) < 0.85 else Vector((1, 0, 0))
    u = n.cross(ref).normalized()
    v = n.cross(u).normalized()
    for k in range(8):
        ang = (2.0 * math.pi * k) / 8.0
        sub_p = pos + (u * math.cos(ang) + v * math.sin(ang)) * radius + n * 0.006
        add_ellipsoid(bm, sub_p, (radius * 0.34, radius * 0.34, radius * 0.34), segs=8, rings=6)


# ==============================================================================
# MODEL 1: ANIMAL CELL (3/4 Cutaway Dome)
# ==============================================================================
def build_animal_cell_scene():
    clear_scene()
    parts = []

    mat_mem = make_mat("AC_Plasma", 0xD8A27A, roughness=0.28, coat=0.40, normal_strength=0.18)
    mat_cyto = make_mat("AC_Cytoplasm", 0xD2E9EE, roughness=0.20, alpha=0.40, coat=0.45, normal_strength=0.06)
    mat_nuc = make_mat("AC_Nucleus", 0x735B9E, roughness=0.30, coat=0.34, normal_strength=0.22)
    mat_nucleolus = make_mat("AC_Nucleolus", 0x452D6E, roughness=0.36, coat=0.24, normal_strength=0.26)
    mat_rer = make_mat("AC_RoughER", 0x4984A2, roughness=0.30, coat=0.32, normal_strength=0.18)
    mat_ser = make_mat("AC_SmoothER", 0x6AA8BF, roughness=0.26, coat=0.36, normal_strength=0.14)
    mat_golgi = make_mat("AC_Golgi", 0xDA8E3A, roughness=0.28, coat=0.36, normal_strength=0.16)
    mat_mito = make_mat("AC_Mito", 0xC85A46, roughness=0.30, coat=0.32, normal_strength=0.20)
    mat_lyso = make_mat("AC_Lyso", 0x4B996B, roughness=0.24, coat=0.42, normal_strength=0.12)
    mat_centro = make_mat("AC_Centro", 0xE2BA50, roughness=0.26, coat=0.38, normal_strength=0.12)

    # Smooth diagonal surgical cutaway plane revealing the entire 3D interior clearly!
    cell_plane_co = (0.0, -0.04, 0.06)
    cell_plane_no = (0.0, -0.58, 0.81)

    # 1. Plasma_membrane (outer 3/4 smooth organic dome with beveled rim)
    parts.append(make_smooth_cutaway_ellipsoid_obj(
        "Plasma_membrane", mat_mem, (0, 0, 0), (0.86, 0.80, 0.72),
        thickness=0.055, plane_co=cell_plane_co, plane_no=cell_plane_no,
        u_segs=64, v_segs=42, organic_amp=0.02, uv_scale=1.6
    ))

    # 2. Cytoplasm (lower smooth translucent meniscus bed)
    parts.append(make_smooth_cutaway_ellipsoid_obj(
        "Cytoplasm", mat_cyto, (0, 0, -0.02), (0.78, 0.72, 0.64),
        thickness=0.0, plane_co=(0, 0, -0.07), plane_no=(0, 0, 1),
        u_segs=48, v_segs=28, organic_amp=0.01, solid_bed=True, uv_scale=1.2
    ))

    # 3. Nucleus (razor-smooth diagonal cutaway double envelope + nuclear pores)
    nuc_c = Vector((-0.08, 0.14, 0.08))
    nuc_pco = nuc_c + Vector((0.04, -0.05, 0.04))
    nuc_pno = Vector((0.36, -0.68, 0.63)).normalized()
    nuc_obj = make_smooth_cutaway_ellipsoid_obj(
        "Nucleus", mat_nuc, nuc_c, (0.29, 0.28, 0.28),
        thickness=0.032, plane_co=nuc_pco, plane_no=nuc_pno,
        u_segs=44, v_segs=28, uv_scale=2.2
    )
    # Add surface nuclear pores cleanly clear of the smooth rim
    bm_p = bmesh.new()
    bm_p.from_mesh(nuc_obj.data)
    for ip in range(18):
        phi = -0.3 + 1.5 * ((ip * 7) % 13) / 12.0
        th = 0.5 + ip * 1.15
        n = Vector((math.cos(phi) * math.cos(th), math.cos(phi) * math.sin(th), math.sin(phi)))
        pos = nuc_c + n * 0.285
        if (pos - nuc_pco).dot(nuc_pno) < -0.04:
            add_nuclear_pore(bm_p, pos, n, radius=0.018)
    bmesh.ops.recalc_face_normals(bm_p, faces=bm_p.faces)
    bm_p.to_mesh(nuc_obj.data)
    bm_p.free()
    assign_triplanar_uvs(nuc_obj, scale=2.2)
    set_smooth(nuc_obj)
    parts.append(nuc_obj)

    # 4. Nucleolus (dense interior sphere)
    bm = bmesh.new()
    add_ellipsoid(bm, nuc_c + Vector((0.02, -0.02, 0.01)), (0.115, 0.110, 0.115), segs=24, rings=16)
    parts.append(finalize_mesh("Nucleolus", bm, mat_nucleolus, uv_scale=3.0))

    # 5. Rough_ER (folded ribosome-studded sheets around nucleus)
    bm = bmesh.new()
    add_er_folded_sheets(bm, nuc_c, inner_r=0.335, layers=3, z_span=0.34, angle_start=2.05, angle_end=4.65, with_ribosomes=True)
    parts.append(finalize_mesh("Rough_ER", bm, mat_rer, uv_scale=2.0))

    # 6. Smooth_ER (branching coral-like tubular network extending left-front)
    bm = bmesh.new()
    ser_origin = Vector((-0.46, -0.18, 0.02))
    branches = [
        [(0, 0, 0), (-0.08, -0.06, 0.05), (-0.15, -0.10, 0.01), (-0.18, -0.02, -0.06)],
        [(0, 0, 0), (-0.06, -0.12, -0.04), (-0.02, -0.22, -0.02), (0.06, -0.26, 0.04)],
        [(-0.08, -0.06, 0.05), (-0.04, -0.15, 0.12), (0.04, -0.19, 0.09)],
        [(-0.06, -0.12, -0.04), (-0.14, -0.17, -0.11), (-0.08, -0.24, -0.12)],
        [(0.04, 0.04, 0.03), (-0.02, -0.05, 0.11), (-0.11, -0.02, 0.14)],
    ]
    for br in branches:
        wpts = [ser_origin + Vector(p) for p in br]
        add_tube_to_bm(bm, wpts, 0.022, segs=10, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Smooth_ER", bm, mat_ser, uv_scale=2.4))

    # 7. Golgi_apparatus (curved golden cisternae stack on right-front)
    bm = bmesh.new()
    add_golgi_stack(bm, (0.36, -0.16, 0.02), scale=1.08, rot_euler=(0.35, -0.22, -0.75))
    parts.append(finalize_mesh("Golgi_apparatus", bm, mat_golgi, uv_scale=2.2))

    # 8. Mitochondria (4 sculpted bean-shaped energy organelles)
    bm = bmesh.new()
    mito_spots = [
        ((0.44, 0.24, -0.04), 0.92, (0.25, 0.30, 0.65)),
        ((-0.44, 0.26, -0.08), 0.88, (-0.20, 0.18, -0.55)),
        ((0.08, -0.44, -0.12), 0.96, (0.18, -0.12, 0.22)),
        ((-0.18, -0.36, -0.22), 0.85, (0.32, 0.15, 1.10)),
    ]
    for pos, sc, rot in mito_spots:
        add_mini_mitochondrion(bm, pos, scale=sc, rot_euler=rot)
    parts.append(finalize_mesh("Mitochondria", bm, mat_mito, uv_scale=2.6))

    # 9. Lysosomes & Centrosome
    bm_lyso = bmesh.new()
    for lx, ly, lz, lr in [
        (0.24, -0.36, 0.04, 0.055),
        (-0.32, -0.34, 0.06, 0.048),
        (0.52, -0.02, -0.14, 0.050),
        (-0.52, 0.04, -0.16, 0.046),
        (0.18, 0.42, -0.18, 0.048),
        (-0.02, -0.18, -0.26, 0.052),
    ]:
        add_ellipsoid(bm_lyso, (lx, ly, lz), (lr, lr * 0.96, lr * 1.04), segs=16, rings=12)
    parts.append(finalize_mesh("Lysosomes", bm_lyso, mat_lyso, uv_scale=2.8))

    # 10. Centrosome (orthogonal pair of 9-triplet barrel centrioles)
    bm_c = bmesh.new()
    cc = Vector((0.26, 0.16, 0.12))
    for barrel_rot, offset in [((0.2, 0.3, 0.1), Vector((0, 0, 0))), ((1.75, 0.2, 0.6), Vector((0.09, -0.05, 0.02)))]:
        rm = Euler(barrel_rot, "XYZ").to_matrix()
        for k in range(9):
            ang = (2.0 * math.pi * k) / 9.0
            p0 = cc + offset + rm @ Vector((math.cos(ang) * 0.036, math.sin(ang) * 0.036, -0.065))
            p1 = cc + offset + rm @ Vector((math.cos(ang) * 0.036, math.sin(ang) * 0.036, 0.065))
            add_tube_to_bm(bm_c, [p0, p1], 0.0085, segs=8, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Centrosome", bm_c, mat_centro, uv_scale=3.0))

    return parts


# ==============================================================================
# MODEL 2: PLANT CELL (Rounded Hexagonal 3/4 Cutaway)
# ==============================================================================
def build_plant_cell_scene():
    clear_scene()
    parts = []

    mat_wall = make_mat("PC_Wall", 0x568B52, roughness=0.38, coat=0.22, normal_strength=0.24)
    mat_mem = make_mat("PC_Membrane", 0xA8CFA0, roughness=0.30, coat=0.30, normal_strength=0.14)
    mat_vac = make_mat("PC_Vacuole", 0x7EC8E3, roughness=0.14, alpha=0.58, coat=0.55, normal_strength=0.08)
    mat_nuc = make_mat("PC_Nucleus", 0x735CA0, roughness=0.30, coat=0.34, normal_strength=0.22)
    mat_chloro = make_mat("PC_Chloro", 0x298752, roughness=0.26, coat=0.38, normal_strength=0.18)
    mat_er = make_mat("PC_ER", 0x4A85A3, roughness=0.30, coat=0.32, normal_strength=0.18)
    mat_golgi = make_mat("PC_Golgi", 0xDB923B, roughness=0.28, coat=0.36, normal_strength=0.16)
    mat_mito = make_mat("PC_Mito", 0xC85C47, roughness=0.30, coat=0.32, normal_strength=0.20)
    mat_cyto = make_mat("PC_Cyto", 0xD6ECDD, roughness=0.22, alpha=0.34, coat=0.40, normal_strength=0.05)

    plant_plane_co = (0.0, -0.02, 0.04)
    plant_plane_no = (0.0, -0.52, 0.85)

    # 1. Cell_wall (razor-smooth diagonal cutaway rounded hexagon)
    parts.append(make_smooth_cutaway_hex_obj(
        "Cell_wall", mat_wall, base_r=0.84, height_z=0.54, thickness=0.075,
        plane_co=plant_plane_co, plane_no=plant_plane_no, uv_scale=1.6
    ))

    # 2. Plasma_membrane (thin inner lining matching the exact cutaway plane)
    parts.append(make_smooth_cutaway_hex_obj(
        "Plasma_membrane", mat_mem, base_r=0.752, height_z=0.452, thickness=0.024,
        plane_co=plant_plane_co, plane_no=plant_plane_no, uv_scale=1.8
    ))

    # 3. Cytoplasm (smooth translucent inner gel bed)
    parts.append(make_smooth_cutaway_hex_obj(
        "Cytoplasm", mat_cyto, base_r=0.72, height_z=0.42, thickness=0.0,
        plane_co=(0.0, 0.0, -0.06), plane_no=(0.0, 0.0, 1.0), solid_bed=True, uv_scale=1.4
    ))

    # 4. Central_vacuole (large turgid translucent aqua cushion on right-rear)
    bm = bmesh.new()
    add_ellipsoid(bm, (0.16, 0.10, -0.03), (0.37, 0.30, 0.25), segs=36, rings=24, rot_euler=(0.08, -0.12, 0.28))
    add_ellipsoid(bm, (0.34, -0.08, -0.06), (0.20, 0.18, 0.17), segs=24, rings=16, rot_euler=(0.0, 0.1, -0.3))
    parts.append(finalize_mesh("Central_vacuole", bm, mat_vac, uv_scale=1.6))

    # 5. Nucleus (pushed left-rear by large central vacuole, smooth cutaway showing nucleolus)
    nuc_c = Vector((-0.36, 0.14, 0.04))
    pnuc_obj = make_smooth_cutaway_ellipsoid_obj(
        "Nucleus", mat_nuc, nuc_c, (0.22, 0.21, 0.21), thickness=0.028,
        plane_co=nuc_c + Vector((0.03, -0.04, 0.03)), plane_no=(0.35, -0.68, 0.64),
        u_segs=36, v_segs=24, uv_scale=2.2
    )
    bm_pn = bmesh.new()
    bm_pn.from_mesh(pnuc_obj.data)
    add_ellipsoid(bm_pn, nuc_c + Vector((0.01, -0.01, 0.0)), (0.085, 0.082, 0.085), segs=18, rings=12)
    bmesh.ops.recalc_face_normals(bm_pn, faces=bm_pn.faces)
    bm_pn.to_mesh(pnuc_obj.data)
    bm_pn.free()
    assign_triplanar_uvs(pnuc_obj, scale=2.2)
    set_smooth(pnuc_obj)
    parts.append(pnuc_obj)

    # 6. Chloroplasts (5 sculpted lens-shaped green plastids with miniature inner grana stacks!)
    bm = bmesh.new()
    chloro_spots = [
        ((-0.24, -0.42, -0.04), (0.17, 0.11, 0.072), (0.28, -0.18, 0.42)),
        ((0.26, -0.44, -0.05), (0.16, 0.105, 0.068), (0.22, 0.20, -0.52)),
        ((0.54, 0.18, -0.06), (0.16, 0.10, 0.068), (-0.15, 0.32, 1.15)),
        ((-0.56, -0.14, -0.08), (0.15, 0.10, 0.066), (0.35, 0.22, -0.95)),
        ((-0.02, 0.48, -0.08), (0.16, 0.105, 0.068), (-0.28, 0.05, 0.15)),
    ]
    for pos, rad, rot in chloro_spots:
        add_ellipsoid(bm, pos, rad, segs=22, rings=14, rot_euler=rot)
        # Subtle exterior thylakoid ridge bands so they read distinctly as chloroplasts
        rm = Euler(rot, "XYZ").to_matrix()
        for gk in (-0.055, 0.0, 0.055):
            gp = Vector(pos) + rm @ Vector((gk, 0.0, rad[2] * 0.65))
            add_ellipsoid(bm, gp, (0.032, 0.032, 0.014), segs=12, rings=6, rot_euler=rot)
    parts.append(finalize_mesh("Chloroplasts", bm, mat_chloro, uv_scale=2.4))

    # 7. Endoplasmic_reticulum (cradling the nucleus)
    bm = bmesh.new()
    add_er_folded_sheets(bm, nuc_c, inner_r=0.25, layers=2, z_span=0.24, angle_start=2.4, angle_end=4.9, with_ribosomes=True)
    parts.append(finalize_mesh("Endoplasmic_reticulum", bm, mat_er, uv_scale=2.0))

    # 8. Golgi_apparatus (curved dictyosome)
    bm = bmesh.new()
    add_golgi_stack(bm, (-0.04, -0.26, -0.04), scale=0.88, rot_euler=(0.30, 0.15, 0.35))
    parts.append(finalize_mesh("Golgi_apparatus", bm, mat_golgi, uv_scale=2.2))

    # 9. Mitochondria (3 sculpted bean-shaped energy makers)
    bm = bmesh.new()
    for pos, sc, rot in [
        ((0.48, -0.26, -0.10), 0.78, (0.20, 0.15, 0.85)),
        ((-0.44, -0.34, -0.14), 0.74, (-0.18, 0.25, -0.35)),
        ((-0.24, 0.44, -0.14), 0.76, (0.22, -0.20, 0.55)),
    ]:
        add_mini_mitochondrion(bm, pos, scale=sc, rot_euler=rot)
    parts.append(finalize_mesh("Mitochondria", bm, mat_mito, uv_scale=2.6))

    return parts


# ==============================================================================
# MODEL 3: NEURON (Multipolar Nerve Cell)
# ==============================================================================
def build_neuron_scene():
    clear_scene()
    parts = []

    mat_soma = make_mat("N_Soma", 0x3E7F9C, roughness=0.28, coat=0.38, normal_strength=0.18)
    mat_nuc = make_mat("N_Nucleus", 0x7A5CA8, roughness=0.26, coat=0.40, normal_strength=0.20)
    mat_dend = make_mat("N_Dendrites", 0x2F6E8B, roughness=0.30, coat=0.34, normal_strength=0.16)
    mat_axon = make_mat("N_Axon", 0xDFA842, roughness=0.26, coat=0.42, normal_strength=0.14)
    mat_myelin = make_mat("N_Myelin", 0xF0E4C8, roughness=0.22, coat=0.48, normal_strength=0.12)
    mat_node = make_mat("N_Nodes", 0xC86B34, roughness=0.24, coat=0.44, normal_strength=0.14)
    mat_term = make_mat("N_Terminals", 0x289688, roughness=0.24, coat=0.44, normal_strength=0.14)

    soma_c = Vector((-0.62, 0.04, 0.12))

    # 1. Cell_body (organic 3/4 soma with razor-smooth cutaway revealing Nucleus + axon hillock flare)
    soma_obj = make_smooth_cutaway_ellipsoid_obj(
        "Cell_body", mat_soma, soma_c, (0.24, 0.22, 0.20), thickness=0.032,
        plane_co=soma_c + Vector((0.02, -0.04, 0.05)), plane_no=(0.15, -0.68, 0.72),
        u_segs=42, v_segs=26, organic_amp=0.04, uv_scale=2.0
    )
    bm_h = bmesh.new()
    bm_h.from_mesh(soma_obj.data)
    hillock_pts = [
        soma_c + Vector((0.18, -0.01, -0.02)),
        soma_c + Vector((0.28, -0.02, -0.05)),
        soma_c + Vector((0.36, -0.02, -0.07)),
    ]
    add_tube_to_bm(bm_h, hillock_pts, [0.095, 0.052, 0.028], segs=16, closed=False, cap_ends=True)
    bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
    bm_h.to_mesh(soma_obj.data)
    bm_h.free()
    assign_triplanar_uvs(soma_obj, scale=2.0)
    set_smooth(soma_obj)
    parts.append(soma_obj)

    # 2. Nucleus (inside soma cutaway)
    bm = bmesh.new()
    add_ellipsoid(bm, soma_c + Vector((-0.01, 0.01, 0.00)), (0.115, 0.105, 0.105), segs=24, rings=16)
    parts.append(finalize_mesh("Nucleus", bm, mat_nuc, uv_scale=2.6))

    # 3. Dendrites (6 lush multi-forking tapered trees radiating organically from soma)
    bm = bmesh.new()
    def grow_branch(start, direction, length, r_start, depth):
        d = direction.normalized()
        mid = start + d * (length * 0.52) + Vector((math.sin(start.z * 9.0) * 0.03, math.cos(start.x * 7.0) * 0.025, 0.02))
        end = start + d * length + Vector((0.0, math.sin(length * 14.0) * 0.02, -0.015))
        r_mid = r_start * 0.68
        r_end = r_start * 0.44
        add_tube_to_bm(bm, [start, mid, end], [r_start, r_mid, r_end], segs=10, closed=False, cap_ends=True)
        # Tiny synaptic dendritic spines along twigs
        if depth <= 1:
            for sp_t in (0.35, 0.72):
                sp_p = start.lerp(end, sp_t)
                add_ellipsoid(bm, sp_p + Vector((0, -r_mid * 1.1, r_mid * 0.9)), (0.011, 0.011, 0.011), segs=7, rings=5)
        if depth > 0:
            ref = Vector((0, 0, 1)) if abs(d.z) < 0.8 else Vector((0, 1, 0))
            side = d.cross(ref).normalized()
            up = side.cross(d).normalized()
            for sgn, lift in ((-1.0, 0.25), (1.0, -0.22)):
                child_d = (d * 0.76 + side * (sgn * 0.54) + up * lift).normalized()
                grow_branch(end, child_d, length * 0.68, r_end * 0.96, depth - 1)

    primary_dirs = [
        Vector((-0.92, 0.15, 0.42)),
        Vector((-0.82, -0.35, -0.45)),
        Vector((-0.38, 0.25, 0.88)),
        Vector((-0.28, -0.45, -0.82)),
        Vector((-0.55, 0.78, 0.22)),
        Vector((-0.45, -0.78, 0.30)),
    ]
    for pd in primary_dirs:
        p0 = soma_c + pd.normalized() * 0.18
        grow_branch(p0, pd, length=0.27, r_start=0.044, depth=2)
    parts.append(finalize_mesh("Dendrites", bm, mat_dend, uv_scale=2.4))

    # Curved 3D axon path running gracefully from soma hillock to right synaptic terminals
    def axon_pt(t):
        # t in [0, 1]
        x = -0.28 + t * 1.12
        y = -0.02 + math.sin(t * math.pi * 1.35) * 0.14
        z = 0.05 - math.sin(t * math.pi * 0.9) * 0.12 + t * 0.06
        return Vector((x, y, z))

    # 4. Axon (continuous inner golden conduction fiber)
    bm = bmesh.new()
    axon_samples = [axon_pt(i / 48.0) for i in range(49)]
    add_tube_to_bm(bm, axon_samples, 0.023, segs=12, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Axon", bm, mat_axon, uv_scale=2.8))

    # 5. Myelin_sheath (5 plump pillowy Schwann cell insulating sleeves with slight waist tapers)
    bm = bmesh.new()
    seg_ranges = [(0.04, 0.19), (0.23, 0.38), (0.42, 0.57), (0.61, 0.76), (0.80, 0.94)]
    for t0, t1 in seg_ranges:
        s_pts = []
        s_rads = []
        steps = 12
        for k in range(steps + 1):
            u = k / steps
            t = t0 + u * (t1 - t0)
            s_pts.append(axon_pt(t))
            # Pillowy Schwann sleeve profile with rounded tapered paranodal ends
            bulb = math.sin(u * math.pi)
            r = 0.028 + 0.048 * (bulb ** 0.42)
            s_rads.append(r)
        add_tube_to_bm(bm, s_pts, s_rads, segs=16, closed=False, cap_ends=True)
        # Subtle Schwann cell nucleus bump on outer curve of each sleeve
        mid_p = axon_pt((t0 + t1) * 0.5)
        add_ellipsoid(bm, mid_p + Vector((0.0, -0.056, 0.036)), (0.044, 0.022, 0.020), segs=12, rings=8)
    parts.append(finalize_mesh("Myelin_sheath", bm, mat_myelin, uv_scale=2.2))

    # 6. Nodes_of_Ranvier (distinct exposed ion-channel rings in each inter-myelin gap)
    bm = bmesh.new()
    gap_centers = [0.21, 0.40, 0.59, 0.78]
    for gc in gap_centers:
        g_pts = [axon_pt(gc - 0.014), axon_pt(gc), axon_pt(gc + 0.014)]
        add_tube_to_bm(bm, g_pts, [0.027, 0.033, 0.027], segs=14, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Nodes_of_Ranvier", bm, mat_node, uv_scale=3.0))

    # 7. Axon_terminals (branching synaptic arborization + swollen synaptic boutons)
    bm = bmesh.new()
    end_p = axon_pt(1.0)
    term_branches = [
        (Vector((0.20, 0.06, 0.24)), Vector((0.36, 0.10, 0.34))),
        (Vector((0.22, -0.10, 0.12)), Vector((0.40, -0.14, 0.16))),
        (Vector((0.24, 0.14, -0.04)), Vector((0.42, 0.22, -0.08))),
        (Vector((0.21, -0.08, -0.18)), Vector((0.36, -0.12, -0.28))),
        (Vector((0.18, 0.02, -0.26)), Vector((0.30, 0.06, -0.38))),
        (Vector((0.20, -0.20, 0.02)), Vector((0.34, -0.32, 0.04))),
    ]
    for mid_off, tip_off in term_branches:
        p1 = end_p + mid_off
        p2 = end_p + tip_off
        add_tube_to_bm(bm, [end_p, p1, p2], [0.022, 0.016, 0.013], segs=10, closed=False, cap_ends=True)
        # Swollen synaptic terminal bouton
        add_ellipsoid(bm, p2 + (tip_off - mid_off).normalized() * 0.022, (0.042, 0.036, 0.036), segs=14, rings=10)
    parts.append(finalize_mesh("Axon_terminals", bm, mat_term, uv_scale=2.4))

    return parts


# ==============================================================================
# MODEL 4: DNA DOUBLE HELIX (True Right-Handed B-DNA)
# ==============================================================================
def build_dna_helix_scene():
    clear_scene()
    parts = []

    mat_phos = make_mat("DNA_Phosphate", 0xD98B38, roughness=0.22, coat=0.45, normal_strength=0.10)
    mat_sugar = make_mat("DNA_Sugar", 0x2B7A8B, roughness=0.26, coat=0.38, normal_strength=0.14)
    mat_A = make_mat("DNA_Adenine", 0xD6534F, roughness=0.26, coat=0.38, normal_strength=0.12)
    mat_T = make_mat("DNA_Thymine", 0xE2A634, roughness=0.26, coat=0.38, normal_strength=0.12)
    mat_G = make_mat("DNA_Guanine", 0x2A8A6A, roughness=0.26, coat=0.38, normal_strength=0.12)
    mat_C = make_mat("DNA_Cytosine", 0x3D76BD, roughness=0.26, coat=0.38, normal_strength=0.12)
    mat_H = make_mat("DNA_Hbonds", 0xB8DCE6, roughness=0.16, alpha=0.78, coat=0.50, normal_strength=0.05)

    # Authentic B-DNA parameters: 10 bp per full 360 deg turn, asymmetric 138 deg strand offset (true Major & Minor grooves!)
    num_bp = 15
    rise = 0.115
    helix_r = 0.34
    twist_per_bp = (2.0 * math.pi) / 10.2
    strand_offset = math.radians(138.0)  # Creates distinct wide Major Groove & narrow Minor Groove!
    z_start = -((num_bp - 1) * rise) * 0.5

    bm_phos = bmesh.new()
    bm_sugar = bmesh.new()
    bm_A = bmesh.new()
    bm_T = bmesh.new()
    bm_G = bmesh.new()
    bm_C = bmesh.new()
    bm_H = bmesh.new()

    # Smooth helical backbone ribbons (Phosphate_backbone)
    strand1_pts = []
    strand2_pts = []
    fine_steps = 120
    for i in range(fine_steps + 1):
        bp_f = (i / fine_steps) * (num_bp - 1)
        th1 = bp_f * twist_per_bp
        th2 = th1 + strand_offset
        z = z_start + bp_f * rise
        strand1_pts.append(Vector((math.cos(th1) * helix_r, math.sin(th1) * helix_r, z)))
        strand2_pts.append(Vector((math.cos(th2) * helix_r, math.sin(th2) * helix_r, z)))

    add_tube_to_bm(bm_phos, strand1_pts, 0.032, segs=14, closed=False, cap_ends=True)
    add_tube_to_bm(bm_phos, strand2_pts, 0.032, segs=14, closed=False, cap_ends=True)

    # Nucleotide sequence with balanced A-T and G-C pairs
    seq = ["AT", "GC", "CG", "TA", "AT", "GC", "AT", "CG", "GC", "TA", "CG", "AT", "GC", "TA", "GC"]
    bm_map = {"A": bm_A, "T": bm_T, "G": bm_G, "C": bm_C}

    for i, pair in enumerate(seq):
        th1 = i * twist_per_bp
        th2 = th1 + strand_offset
        z = z_start + i * rise

        p1 = Vector((math.cos(th1) * helix_r, math.sin(th1) * helix_r, z))
        p2 = Vector((math.cos(th2) * helix_r, math.sin(th2) * helix_r, z))

        # Phosphate spheres protruding slightly outward along the helical backbone
        add_ellipsoid(bm_phos, p1 * Vector((1.08, 1.08, 1.0)), (0.048, 0.048, 0.048), segs=14, rings=10)
        add_ellipsoid(bm_phos, p2 * Vector((1.08, 1.08, 1.0)), (0.048, 0.048, 0.048), segs=14, rings=10)

        # Deoxyribose pentose sugars sitting just inward from the phosphate backbone
        span_dir = (p2 - p1).normalized()
        s1 = p1 + span_dir * 0.075
        s2 = p2 - span_dir * 0.075
        add_ellipsoid(bm_sugar, s1, (0.044, 0.044, 0.030), segs=10, rings=8)
        add_ellipsoid(bm_sugar, s2, (0.044, 0.044, 0.030), segs=10, rings=8)

        # Complementary base pair: Purines (A, G) are distinctly longer than Pyrimidines (T, C)!
        b1_code, b2_code = pair[0], pair[1]
        total_inner = (s2 - s1).length
        gap_h = 0.072  # Hydrogen bond central gap
        avail = max(0.10, total_inner - gap_h)
        len1 = avail * (0.58 if b1_code in ("A", "G") else 0.42)
        len2 = avail - len1

        b1_start = s1 + span_dir * 0.025
        b1_end = b1_start + span_dir * (len1 - 0.025)
        b2_start = s2 - span_dir * 0.025
        b2_end = b2_start - span_dir * (len2 - 0.025)

        # Sculpted flat-rounded nucleobase slabs (purines have a double-lobe ring silhouette!)
        add_tube_to_bm(bm_map[b1_code], [b1_start, b1_end], [0.026, 0.028], segs=12, closed=False, cap_ends=True)
        if b1_code in ("A", "G"):
            add_ellipsoid(bm_map[b1_code], b1_start.lerp(b1_end, 0.55), (0.042, 0.042, 0.020), segs=12, rings=8)
        add_tube_to_bm(bm_map[b2_code], [b2_start, b2_end], [0.026, 0.028], segs=12, closed=False, cap_ends=True)
        if b2_code in ("A", "G"):
            add_ellipsoid(bm_map[b2_code], b2_start.lerp(b2_end, 0.55), (0.042, 0.042, 0.020), segs=12, rings=8)

        # Hydrogen bonds: 2 crisp bridges for A=T, 3 crisp bridges for G≡C!
        perp = span_dir.cross(Vector((0, 0, 1))).normalized()
        n_hbonds = 3 if "G" in pair else 2
        offsets = (-0.022, 0.0, 0.022) if n_hbonds == 3 else (-0.015, 0.015)
        for ho in offsets:
            h_p0 = b1_end + perp * ho
            h_p1 = b2_end + perp * ho
            # Small glowing dots/bars along each H-bond
            add_tube_to_bm(bm_H, [h_p0, h_p1], 0.0085, segs=8, closed=False, cap_ends=True)

    parts.append(finalize_mesh("Phosphate_backbone", bm_phos, mat_phos, uv_scale=2.0))
    parts.append(finalize_mesh("Deoxyribose_sugar", bm_sugar, mat_sugar, uv_scale=2.2))
    parts.append(finalize_mesh("Adenine", bm_A, mat_A, uv_scale=2.6))
    parts.append(finalize_mesh("Thymine", bm_T, mat_T, uv_scale=2.6))
    parts.append(finalize_mesh("Guanine", bm_G, mat_G, uv_scale=2.6))
    parts.append(finalize_mesh("Cytosine", bm_C, mat_C, uv_scale=2.6))
    parts.append(finalize_mesh("Hydrogen_bonds", bm_H, mat_H, uv_scale=2.6))

    return parts


# ==============================================================================
# MODEL 5: CELL NUCLEUS (3/4 Cutaway Double Nuclear Envelope + NPCs + Chromatin)
# ==============================================================================
def build_cell_nucleus_scene():
    clear_scene()
    parts = []

    mat_outer = make_mat("CN_Outer", 0x695599, roughness=0.28, coat=0.38, normal_strength=0.22)
    mat_inner = make_mat("CN_Inner", 0x9C89C6, roughness=0.26, coat=0.36, normal_strength=0.16)
    mat_pores = make_mat("CN_Pores", 0xE2A642, roughness=0.24, coat=0.44, normal_strength=0.14)
    mat_nplasm = make_mat("CN_Nucleoplasm", 0xD5D2EE, roughness=0.18, alpha=0.34, coat=0.45, normal_strength=0.06)
    mat_chrom = make_mat("CN_Chromatin", 0x32849B, roughness=0.28, coat=0.36, normal_strength=0.18)
    mat_nucleolus = make_mat("CN_Nucleolus", 0x8F3A6B, roughness=0.34, coat=0.28, normal_strength=0.28)
    mat_rer = make_mat("CN_RoughER", 0x4A85A3, roughness=0.30, coat=0.32, normal_strength=0.18)

    cn_pco = Vector((0.06, -0.06, 0.05))
    cn_pno = Vector((0.32, -0.70, 0.64)).normalized()

    # 1. Outer_nuclear_membrane (razor-smooth diagonal cutaway dome with beveled rim)
    parts.append(make_smooth_cutaway_ellipsoid_obj(
        "Outer_nuclear_membrane", mat_outer, (0, 0, 0), (0.68, 0.68, 0.66),
        thickness=0.036, plane_co=cn_pco, plane_no=cn_pno,
        u_segs=64, v_segs=42, organic_amp=0.012, uv_scale=1.8
    ))

    # 2. Inner_nuclear_membrane (concentric smooth cutaway shell leaving clean perinuclear gap)
    parts.append(make_smooth_cutaway_ellipsoid_obj(
        "Inner_nuclear_membrane", mat_inner, (0, 0, 0), (0.625, 0.625, 0.605),
        thickness=0.026, plane_co=cn_pco, plane_no=cn_pno,
        u_segs=56, v_segs=38, organic_amp=0.008, uv_scale=1.8
    ))

    # 3. Nuclear_pores (sculpted 8-fold octagonal pore protein complexes strictly on intact dome!)
    bm = bmesh.new()
    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    total_pts = 66
    for i in range(total_pts):
        y_u = 1.0 - (i / float(total_pts - 1)) * 2.0
        r_u = math.sqrt(max(0.0, 1.0 - y_u * y_u))
        th = golden_angle * i
        nx, ny, nz = math.cos(th) * r_u, math.sin(th) * r_u, y_u
        pos = Vector((nx * 0.685, ny * 0.685, nz * 0.665))
        if (pos - cn_pco).dot(cn_pno) > -0.06:
            continue
        add_nuclear_pore(bm, pos, Vector((nx, ny, nz)), radius=0.044)
    parts.append(finalize_mesh("Nuclear_pores", bm, mat_pores, uv_scale=2.8))

    # 4. Nucleoplasm (smooth translucent interior fluid bed)
    parts.append(make_smooth_cutaway_ellipsoid_obj(
        "Nucleoplasm", mat_nplasm, (0, 0, 0), (0.58, 0.58, 0.56),
        thickness=0.0, plane_co=(0.0, 0.0, -0.08), plane_no=(0.0, 0.0, 1.0),
        u_segs=40, v_segs=26, solid_bed=True, uv_scale=1.4
    ))

    # 5. Chromatin (lush looping 3D intertwined DNA-histone strands around nucleolus)
    bm = bmesh.new()
    for strand_idx in range(7):
        pts = []
        n_s = 54
        ph_off = strand_idx * 0.92
        rad_base = 0.34 + (strand_idx % 3) * 0.08
        for k in range(n_s):
            t = (k / (n_s - 1)) * 2.0 * math.pi
            x = math.cos(t * 2.0 + ph_off) * rad_base * (0.75 + 0.25 * math.sin(t * 3.0 + ph_off))
            y = math.sin(t * 2.0 + ph_off) * rad_base * (0.75 + 0.25 * math.cos(t * 4.0))
            z = math.sin(t * 3.0 + ph_off * 1.4) * 0.36
            p = Vector((x, y, z))
            # Keep clear of central nucleolus sphere
            if p.length < 0.27:
                p = p.normalized() * 0.28
            if p.length > 0.54:
                p = p.normalized() * 0.53
            pts.append(p)
        add_tube_to_bm(bm, pts, 0.017, segs=8, closed=True)
    parts.append(finalize_mesh("Chromatin", bm, mat_chrom, uv_scale=2.4))

    # 6. Nucleolus (granular berry-like core + fibrillar sub-lobes)
    bm = bmesh.new()
    nuc_core = Vector((0.05, -0.02, 0.03))
    add_ellipsoid(bm, nuc_core, (0.21, 0.20, 0.20), segs=32, rings=22)
    for k in range(18):
        phi = -1.2 + 2.4 * ((k * 5) % 11) / 10.0
        th = k * 1.35
        off = Vector((math.cos(phi) * math.cos(th), math.cos(phi) * math.sin(th), math.sin(phi))) * 0.165
        add_ellipsoid(bm, nuc_core + off, (0.068, 0.064, 0.066), segs=12, rings=8)
    parts.append(finalize_mesh("Nucleolus", bm, mat_nucleolus, uv_scale=2.8))

    # 7. Rough_ER_collar (folded ribosome-studded cisternae continuous with outer membrane)
    bm = bmesh.new()
    add_er_folded_sheets(bm, (0, 0, -0.04), inner_r=0.73, layers=2, z_span=0.52, angle_start=2.35, angle_end=4.55, with_ribosomes=True)
    parts.append(finalize_mesh("Rough_ER_collar", bm, mat_rer, uv_scale=1.8))

    return parts


# ==============================================================================
# MODEL 6: BACTERIOPHAGE T4 (Cutaway Capsid, Coiled DNA, Helical Sheath & Fibers)
# ==============================================================================
def build_bacteriophage_scene():
    clear_scene()
    parts = []

    mat_capsid = make_mat("BP_Capsid", 0x2B7C8C, roughness=0.24, metallic=0.06, coat=0.45, normal_strength=0.14)
    mat_dna = make_mat("BP_DNA", 0xD85B45, roughness=0.26, coat=0.38, normal_strength=0.14)
    mat_collar = make_mat("BP_Collar", 0xDFA03E, roughness=0.24, metallic=0.08, coat=0.42, normal_strength=0.12)
    mat_sheath = make_mat("BP_Sheath", 0x3A6EA6, roughness=0.24, metallic=0.06, coat=0.44, normal_strength=0.14)
    mat_tube = make_mat("BP_Tube", 0xB8D0DA, roughness=0.20, metallic=0.12, coat=0.45, normal_strength=0.08)
    mat_base = make_mat("BP_Baseplate", 0xC67B3A, roughness=0.26, metallic=0.08, coat=0.40, normal_strength=0.14)
    mat_fibers = make_mat("BP_Fibers", 0x455E70, roughness=0.28, metallic=0.10, coat=0.36, normal_strength=0.10)

    head_c = Vector((0.0, 0.0, 0.56))

    # 1. Capsid_head (elongated prolate icosahedral faceted shell with clean front window cut open!)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.30)
    # Elongate vertically into authentic T4 prolate head
    for v in bm.verts:
        v.co.z *= 1.32
        v.co += head_c

    # Keep front-facing upper-middle faces removed so coiled viral DNA inside is clearly visible!
    bm.faces.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        fc = f.calc_center_median() - head_c
        if fc.y < -0.11 and abs(fc.x) < 0.21 and -0.18 < fc.z < 0.26:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")

    # Give capsid real wall thickness via bmesh solidify extrusion + slight bevel look
    orig_faces = list(bm.faces)
    ret = bmesh.ops.extrude_face_region(bm, geom=orig_faces)
    extruded_verts = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMVert)]
    for v in extruded_verts:
        d = (v.co - head_c)
        if d.length > 1e-4:
            v.co -= d.normalized() * 0.026
    parts.append(finalize_mesh("Capsid_head", bm, mat_capsid, uv_scale=2.2))

    # 2. Viral_DNA (tightly coiled glowing double-stranded spool packed inside capsid head)
    bm = bmesh.new()
    dna_pts = []
    n_dna = 160
    for i in range(n_dna):
        t = i / (n_dna - 1)
        z_local = (t * 2.0 - 1.0) * 0.27
        env_r = math.sqrt(max(0.04, 1.0 - (z_local / 0.30) ** 2)) * 0.195
        ang = t * 18.0 * math.pi
        r_wave = env_r * (0.72 + 0.28 * math.sin(t * 26.0))
        dna_pts.append(head_c + Vector((math.cos(ang) * r_wave, math.sin(ang) * r_wave, z_local)))
    add_tube_to_bm(bm, dna_pts, 0.017, segs=9, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Viral_DNA", bm, mat_dna, uv_scale=2.8))

    # 3. Collar_and_whiskers (hexagonal neck plate + 6 delicate curved fibritin whiskers)
    bm = bmesh.new()
    collar_z = 0.16
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=6,
        radius1=0.115, radius2=0.115, depth=0.046,
        matrix=Matrix.Translation((0, 0, collar_z))
    )
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=16,
        radius1=0.068, radius2=0.078, depth=0.08,
        matrix=Matrix.Translation((0, 0, collar_z + 0.04))
    )
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0 + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        wpts = [
            Vector((ca * 0.10, sa * 0.10, collar_z)),
            Vector((ca * 0.24, sa * 0.24, collar_z + 0.03)),
            Vector((ca * 0.34, sa * 0.34, collar_z + 0.10)),
        ]
        add_tube_to_bm(bm, wpts, [0.008, 0.006, 0.004], segs=7, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Collar_and_whiskers", bm, mat_collar, uv_scale=2.6))

    # 4. Tail_sheath (13 stacked ribbed helical protein rings with clean front cutaway notch!)
    bm = bmesh.new()
    for r_idx in range(13):
        rz = 0.105 - r_idx * 0.044
        # Partial C-ring arc leaving front notch (-122 deg to -58 deg) open to show Inner_tail_tube!
        ring_pts = []
        n_arc = 22
        a_start = math.radians(-52.0)
        a_end = math.radians(232.0)
        for j in range(n_arc):
            u = j / (n_arc - 1)
            ang = a_start + u * (a_end - a_start)
            rad = 0.090 + 0.006 * math.sin(ang * 6.0 + r_idx * 0.65)
            ring_pts.append(Vector((math.cos(ang) * rad, math.sin(ang) * rad, rz + 0.004 * math.sin(u * math.pi))))
        add_tube_to_bm(bm, ring_pts, 0.020, segs=10, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Tail_sheath", bm, mat_sheath, uv_scale=2.6))

    # 5. Inner_tail_tube (central hollow injection syringe core)
    bm = bmesh.new()
    add_tube_to_bm(bm, [Vector((0, 0, 0.22)), Vector((0, 0, -0.50))], [0.042, 0.038], segs=18, closed=False, cap_ends=True)
    parts.append(finalize_mesh("Inner_tail_tube", bm, mat_tube, uv_scale=2.6))

    # 6. Baseplate (hexagonal docking platform + 6 downward tail pins + central lysozyme spike)
    bm = bmesh.new()
    bp_z = -0.47
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=6,
        radius1=0.165, radius2=0.145, depth=0.068,
        matrix=Matrix.Translation((0, 0, bp_z))
    )
    # Central cell-puncturing spike
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=12,
        radius1=0.006, radius2=0.036, depth=0.11,
        matrix=Matrix.Translation((0, 0, bp_z - 0.085))
    )
    # 6 short tail pins around hexagonal vertices
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0
        px, py = math.cos(ang) * 0.138, math.sin(ang) * 0.138
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=8,
            radius1=0.006, radius2=0.018, depth=0.085,
            matrix=Matrix.Translation((px, py, bp_z - 0.068))
        )
    parts.append(finalize_mesh("Baseplate", bm, mat_base, uv_scale=2.6))

    # 7. Tail_fibers (6 articulated long jointed spider-like landing legs!)
    bm = bmesh.new()
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0
        ca, sa = math.cos(ang), math.sin(ang)
        p_hip = Vector((ca * 0.155, sa * 0.155, bp_z + 0.005))
        p_knee = Vector((ca * 0.44, sa * 0.44, bp_z + 0.24))
        p_ankle = Vector((ca * 0.62, sa * 0.62, bp_z - 0.18))
        p_foot = Vector((ca * 0.68, sa * 0.68, bp_z - 0.34))
        add_tube_to_bm(bm, [p_hip, p_knee], [0.014, 0.012], segs=9, closed=False, cap_ends=True)
        add_ellipsoid(bm, p_knee, (0.022, 0.022, 0.022), segs=10, rings=8)
        add_tube_to_bm(bm, [p_knee, p_ankle, p_foot], [0.012, 0.010, 0.008], segs=9, closed=False, cap_ends=True)
        add_ellipsoid(bm, p_foot, (0.016, 0.016, 0.012), segs=10, rings=8)
    parts.append(finalize_mesh("Tail_fibers", bm, mat_fibers, uv_scale=2.4))

    return parts


# ==============================================================================
# SHARED EXPORT & CLINICAL STUDIO RENDER PIPELINE
# ==============================================================================
def export_glb_tiers(base_name, objs):
    tiers = [("high", 1.0), ("medium", 0.78), ("low", 0.46)]
    for tier, ratio in tiers:
        temp_objs = []
        for src in objs:
            dup_mesh = src.data.copy()
            dup_obj = bpy.data.objects.new(src.name, dup_mesh)
            bpy.context.scene.collection.objects.link(dup_obj)
            dup_obj.matrix_world = src.matrix_world.copy()
            if ratio < 0.99 and len(dup_mesh.polygons) > 2200:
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
            export_texcoords=True,
            export_materials="EXPORT",
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=6,
        )
        print(f"EXTRA_CELL_EXPORT_OK [{base_name}:{tier}] -> {round(os.path.getsize(out_path)/1024.0, 1)} KB", flush=True)

        for o in temp_objs:
            m = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.meshes.remove(m)


def render_home_png(out_png, cam_loc, cam_target, lens=42, res=(680, 490)):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    if hasattr(scene.cycles, "denoiser"):
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 2
    scene.cycles.transparent_max_bounces = 3
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]

    if not scene.world:
        scene.world = bpy.data.worlds.new("StudioWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (srgb_to_linear(234/255.0), srgb_to_linear(242/255.0), srgb_to_linear(241/255.0), 1.0)
        bg.inputs["Strength"].default_value = 0.92

    for obj in list(scene.collection.objects):
        if obj.type in ("LIGHT", "CAMERA"):
            dref = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if isinstance(dref, bpy.types.Light):
                bpy.data.lights.remove(dref)
            elif isinstance(dref, bpy.types.Camera):
                bpy.data.cameras.remove(dref)

    def add_softbox(name, loc, energy, size, color=(1.0, 0.99, 0.97)):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(cam_target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    dist = (Vector(cam_loc) - Vector(cam_target)).length
    add_softbox("KeyLight", (cam_loc[0] + dist * 0.65, cam_loc[1] - dist * 0.45, abs(cam_loc[2]) + dist * 0.85), 26 * (dist ** 2), dist * 1.15, (1.0, 0.98, 0.95))
    add_softbox("FillLight", (cam_loc[0] - dist * 0.85, cam_loc[1] - dist * 0.25, abs(cam_loc[2]) + dist * 0.35), 12 * (dist ** 2), dist * 1.40, (0.91, 0.97, 1.0))
    add_softbox("RimLight", (-cam_loc[0] * 0.55, abs(cam_loc[1]) * 0.85 + 0.9, abs(cam_loc[2]) + dist * 0.65), 20 * (dist ** 2), dist * 0.90, (0.96, 0.99, 1.0))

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
    print(f"EXTRA_CELL_RENDER_OK -> {out_png} ({round(os.path.getsize(out_png)/1024.0, 1)} KB)", flush=True)


def main():
    extra_args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    render_only = "--render-only" in extra_args
    only = {a for a in extra_args if not a.startswith("--")}

    specs = [
        ("animal_cell", build_animal_cell_scene, (0.72, -2.52, 1.48), (0.0, 0.0, 0.0), 42),
        ("plant_cell", build_plant_cell_scene, (0.74, -2.55, 1.44), (0.0, 0.0, -0.02), 42),
        ("neuron", build_neuron_scene, (0.08, -3.45, 0.96), (0.06, 0.0, 0.0), 42),
        ("dna_helix", build_dna_helix_scene, (0.62, -3.05, 0.42), (0.0, 0.0, 0.0), 42),
        ("cell_nucleus", build_cell_nucleus_scene, (-0.75, -2.38, 1.28), (-0.02, 0.0, 0.0), 42),
        ("bacteriophage", build_bacteriophage_scene, (0.80, -3.42, 0.52), (0.0, 0.0, 0.02), 42),
    ]

    for slug, builder, cam_loc, cam_tgt, lens in specs:
        if only and slug not in only:
            continue
        objs = builder()
        if not render_only:
            export_glb_tiers(slug, objs)
        render_home_png(os.path.join(RENDERS_DIR, f"{slug}.png"), cam_loc, cam_tgt, lens=lens)


if __name__ == "__main__":
    main()
