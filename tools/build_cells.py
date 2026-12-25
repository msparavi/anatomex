"""
AnatomeX — Organic 3D Organelle Builder & Museum Exhibit Renderer
Rule 18, 21, 51, 52, 53:
1. Builds textbook-faithful organic 3D models for:
   - Mitochondrion (outer membrane, inner membrane, cristae, matrix, intermembrane space,
     mitochondrial DNA, ribosomes, ATP synthase) with an organic cut-open view.
   - Plastid / Chloroplast (outer membrane, inner membrane, stroma, thylakoids, grana,
     stromal lamellae, plastid DNA, ribosomes, starch grain) with an organic cut-open view.
2. Exports Draco-compressed Low, Medium, and High .glb files to assets/models/{low,medium,high}/.
3. Renders real ray-traced Cycles studio 3D exhibit PNGs (transparent background) for
   Human Body, Mitochondrion, and Plastid into assets/models/renders/.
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


def make_mat(name, color_hex, roughness=0.42, metallic=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    r = ((color_hex >> 16) & 0xFF) / 255.0
    g = ((color_hex >> 8) & 0xFF) / 255.0
    b = (color_hex & 0xFF) / 255.0
    # Convert sRGB to linear approx for Blender Cycles accuracy
    rl, gl, bl = r ** 2.2, g ** 2.2, b ** 2.2
    bsdf.inputs["Base Color"].default_value = (rl, gl, bl, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 1.0 and "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    return mat


def bend_bean(v, bend=0.22):
    """Apply subtle organic bean curvature along X axis so organelles feel alive, never rigid cylinders."""
    x, y, z = v.x, v.y, v.z
    curve_y = bend * (1.0 - min(1.3, (x / 1.15) ** 2))
    taper = 1.0 - 0.08 * (x / 1.2) ** 2
    organic = 0.025 * math.sin(x * 3.1 + y * 2.4) + 0.018 * math.cos(z * 3.7 - x * 2.0)
    return Vector((x, (y + curve_y) * taper + organic, z * taper + organic * 0.7))


def create_cutaway_shell(name, rx, ry, rz, thickness, cut_mode="quadrant", segs_u=64, segs_v=36, bean_bend=0.18):
    """
    Create an organic double-surfaced solid capsule/ellipsoid shell with a smooth cut-open window
    (cut quadrant: x > -0.65*rx and z > -0.05*rz and y < 0.75*ry removed cleanly with rim thickness).
    """
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs_u, v_segments=segs_v, radius=1.0)

    # Scale into ellipsoid/capsule and remove cut-window faces
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        cx, cy, cz = c.x * rx, c.y * ry, c.z * rz
        if cut_mode == "quadrant":
            # Front-upper-right cut-open window exposing interior along 78% of organelle length
            if (-0.68 * rx < cx < 0.78 * rx) and (cz > -0.04 * rz) and (cy < 0.05 * ry):
                to_del.append(f)
        elif cut_mode == "lens_top":
            # Chloroplast upper-front cut-open window exposing grana stacks and stroma
            if (-0.72 * rx < cx < 0.75 * rx) and (cz > 0.06 * rz) and (cy < 0.28 * ry):
                to_del.append(f)

    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")

    for v in bm.verts:
        p = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
        if bean_bend != 0.0:
            p = bend_bean(p, bean_bend)
        else:
            # Gentle organic lens undulation for plastid
            wobble = 0.02 * math.sin(p.x * 2.8 + p.y * 2.5)
            p.z += wobble
            p.y += wobble * 0.6
        v.co = p

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)

    if thickness > 0:
        sol = obj.modifiers.new("Thick", type="SOLIDIFY")
        sol.thickness = thickness
        sol.offset = -1.0
        sol.use_rim = True

    sub = obj.modifiers.new("Smooth", type="SUBSURF")
    sub.levels = 1
    sub.render_levels = 1

    bpy.context.view_layer.objects.active = obj
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def build_mitochondrion_scene():
    """
    Rule 51: Mitochondrion — outer membrane, inner membrane, cristae, matrix,
    intermembrane space, DNA, ribosomes, ATP synthase, cut-open view.
    """
    clear_scene()
    parts = {}

    # 1. Outer membrane (warm terracotta-amber phospholipid bilayer)
    outer = create_cutaway_shell("Outer_membrane", 1.18, 0.54, 0.50, 0.036, "quadrant", 64, 36, 0.18)
    outer.data.materials.append(make_mat("Mat_OuterMem", 0xB85335, roughness=0.38))
    parts["Outer_membrane"] = outer

    # 2. Intermembrane space (translucent golden-peach collar visible between membranes)
    ims = create_cutaway_shell("Intermembrane_space", 1.135, 0.498, 0.458, 0.022, "quadrant", 56, 30, 0.18)
    ims.data.materials.append(make_mat("Mat_IMS", 0xE5B486, roughness=0.28))
    parts["Intermembrane_space"] = ims

    # 3. Inner membrane (folded deep coral-ochre boundary membrane)
    inner = create_cutaway_shell("Inner_membrane", 1.10, 0.47, 0.43, 0.026, "quadrant", 56, 30, 0.18)
    inner.data.materials.append(make_mat("Mat_InnerMem", 0xD47A42, roughness=0.34))
    parts["Inner_membrane"] = inner

    # 4. Cristae (sinuous rounded lamellar folds projecting inward from the anterior and posterior inner membrane walls)
    cristae_meshes = []
    xs = [-0.72, -0.52, -0.32, -0.12, 0.08, 0.28, 0.48, 0.66]
    for idx, x0 in enumerate(xs):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=4, use_grid_fill=True)
        from_back = (idx % 2 == 0)
        for v in bm.verts:
            lx = x0 + v.co.x * 0.055 + 0.022 * math.sin(v.co.y * 3.2)
            # Extend fold from inner membrane wall (-0.42..+0.14 or -0.14..+0.42) so cristae visibly join the inner membrane
            t_y = (v.co.y + 1.0) * 0.5  # 0..1
            ly = (-0.41 + t_y * 0.56) if not from_back else (-0.12 + t_y * 0.53)
            lz = v.co.z * 0.31 - 0.02
            rad_clamp = max(0.38, 1.0 - 0.46 * (lx / 1.06) ** 2)
            p = bend_bean(Vector((lx, ly * rad_clamp, lz * rad_clamp)), 0.18)
            v.co = p
        m = bpy.data.meshes.new(f"Crista_{idx}")
        bm.to_mesh(m)
        bm.free()
        cristae_meshes.append(m)

    # Merge cristae plates into one clean named 'Cristae' mesh
    bm_c = bmesh.new()
    for m in cristae_meshes:
        bm_c.from_mesh(m)
        bpy.data.meshes.remove(m)
    cristae_mesh = bpy.data.meshes.new("Cristae")
    bm_c.to_mesh(cristae_mesh)
    bm_c.free()
    cristae_obj = bpy.data.objects.new("Cristae", cristae_mesh)
    bpy.context.scene.collection.objects.link(cristae_obj)
    sub_c = cristae_obj.modifiers.new("Smooth", type="SUBSURF")
    sub_c.levels = 1
    bpy.context.view_layer.objects.active = cristae_obj
    bpy.ops.object.modifier_apply(modifier=sub_c.name)
    for p in cristae_obj.data.polygons:
        p.use_smooth = True
    cristae_obj.data.materials.append(make_mat("Mat_Cristae", 0xDF9152, roughness=0.32))
    parts["Cristae"] = cristae_obj

    # 5. Matrix (sculpted lower-interior amber-cream fluid bed cradling cristae & mtDNA)
    bm_mat = bmesh.new()
    bmesh.ops.create_uvsphere(bm_mat, u_segments=48, v_segments=28, radius=1.0)
    for v in bm_mat.verts:
        # Flatten upper-front face into a smooth wavy cutaway floor so internal organelles sit visibly on/above it
        px = v.co.x * 1.02
        py = v.co.y * 0.41
        pz = v.co.z * 0.37
        if pz > -0.02 and py < 0.08 and (-0.66 < px < 0.75):
            pz = -0.02 + 0.025 * math.sin(px * 8.0) * math.cos(py * 6.0)
        v.co = bend_bean(Vector((px, py, pz)), 0.18)
    mat_mesh = bpy.data.meshes.new("Matrix")
    bm_mat.to_mesh(mat_mesh)
    bm_mat.free()
    matrix_obj = bpy.data.objects.new("Matrix", mat_mesh)
    bpy.context.scene.collection.objects.link(matrix_obj)
    for p in matrix_obj.data.polygons:
        p.use_smooth = True
    matrix_obj.data.materials.append(make_mat("Mat_Matrix", 0x7A4834, roughness=0.52))
    parts["Matrix"] = matrix_obj

    # 6. Mitochondrial DNA (twisted circular plasmid rings inside matrix pockets)
    bm_dna = bmesh.new()
    dna_centers = [(-0.44, -0.06, 0.05), (0.16, -0.08, 0.06), (0.55, -0.03, 0.02)]
    for cx, cy, cz in dna_centers:
        ring_verts = []
        steps = 44
        r_major = 0.075
        r_tube = 0.011
        for i in range(steps):
            ang = (i / steps) * math.pi * 2.0
            # Figure-8 supercoiled plasmid twist
            lx = cx + r_major * math.cos(ang)
            ly = cy + r_major * 0.72 * math.sin(ang) + 0.016 * math.sin(2 * ang)
            lz = cz + 0.024 * math.cos(2 * ang)
            ring_verts.append(bend_bean(Vector((lx, ly, lz)), 0.18))
        # Build tube segments along closed loop
        sides = 8
        loops = []
        for i in range(steps):
            p_curr = ring_verts[i]
            p_next = ring_verts[(i + 1) % steps]
            tangent = (p_next - p_curr).normalized()
            up = Vector((0, 0, 1)) if abs(tangent.z) < 0.9 else Vector((1, 0, 0))
            n1 = tangent.cross(up).normalized()
            n2 = tangent.cross(n1).normalized()
            ring = []
            for s in range(sides):
                phi = (s / sides) * math.pi * 2.0
                pt = p_curr + (n1 * math.cos(phi) + n2 * math.sin(phi)) * r_tube
                ring.append(bm_dna.verts.new(pt))
            loops.append(ring)
        for i in range(steps):
            l1 = loops[i]
            l2 = loops[(i + 1) % steps]
            for s in range(sides):
                s2 = (s + 1) % sides
                bm_dna.faces.new((l1[s], l2[s], l2[s2], l1[s2]))

    dna_mesh = bpy.data.meshes.new("Mitochondrial_DNA")
    bm_dna.to_mesh(dna_mesh)
    bm_dna.free()
    dna_obj = bpy.data.objects.new("Mitochondrial_DNA", dna_mesh)
    bpy.context.scene.collection.objects.link(dna_obj)
    for p in dna_obj.data.polygons:
        p.use_smooth = True
    dna_obj.data.materials.append(make_mat("Mat_mtDNA", 0x3D8BA8, roughness=0.28))
    parts["Mitochondrial_DNA"] = dna_obj

    # 7. Ribosomes (bi-lobed mitoribosome granules in matrix)
    bm_ribo = bmesh.new()
    ribo_pts = [
        (-0.60, -0.05, 0.04), (-0.25, -0.11, 0.05), (-0.04, -0.06, 0.08),
        (0.35, -0.10, 0.06), (0.48, -0.04, 0.09), (-0.18, 0.04, 0.11),
        (0.10, 0.05, 0.12), (-0.48, 0.03, 0.09), (0.28, 0.03, 0.10)
    ]
    for rx_p, ry_p, rz_p in ribo_pts:
        base = bend_bean(Vector((rx_p, ry_p, rz_p)), 0.18)
        bmesh.ops.create_icosphere(bm_ribo, subdivisions=2, radius=0.019, matrix=Matrix.Translation(base))
        bmesh.ops.create_icosphere(bm_ribo, subdivisions=2, radius=0.013, matrix=Matrix.Translation(base + Vector((0.012, 0.008, 0.012))))
    ribo_mesh = bpy.data.meshes.new("Ribosomes")
    bm_ribo.to_mesh(ribo_mesh)
    bm_ribo.free()
    ribo_obj = bpy.data.objects.new("Ribosomes", ribo_mesh)
    bpy.context.scene.collection.objects.link(ribo_obj)
    for p in ribo_obj.data.polygons:
        p.use_smooth = True
    ribo_obj.data.materials.append(make_mat("Mat_Ribo", 0xE8C86B, roughness=0.35))
    parts["Ribosomes"] = ribo_obj

    # 8. ATP synthase (stalked F0-F1 rotary complexes lining exposed cristae ridges)
    bm_atp = bmesh.new()
    for x0 in [-0.54, -0.34, -0.14, 0.06, 0.26, 0.46]:
        for z_off in [0.06, 0.15, 0.22]:
            anchor = bend_bean(Vector((x0 + 0.032, -0.06, z_off)), 0.18)
            head = anchor + Vector((0.028, -0.012, 0.014))
            mid = (anchor + head) * 0.5
            bmesh.ops.create_cone(
                bm_atp, cap_ends=True, cap_tris=False, segments=8,
                radius1=0.006, radius2=0.006, depth=0.032,
                matrix=Matrix.Translation(mid) @ Euler((0, math.pi * 0.38, 0)).to_matrix().to_4x4()
            )
            bmesh.ops.create_icosphere(bm_atp, subdivisions=2, radius=0.016, matrix=Matrix.Translation(head))
    atp_mesh = bpy.data.meshes.new("ATP_synthase")
    bm_atp.to_mesh(atp_mesh)
    bm_atp.free()
    atp_obj = bpy.data.objects.new("ATP_synthase", atp_mesh)
    bpy.context.scene.collection.objects.link(atp_obj)
    for p in atp_obj.data.polygons:
        p.use_smooth = True
    atp_obj.data.materials.append(make_mat("Mat_ATP", 0xF2EFE8, roughness=0.25))
    parts["ATP_synthase"] = atp_obj

    return parts


def build_plastid_scene():
    """
    Rule 52: Plastid (chloroplast) — outer and inner membranes, stroma, thylakoids,
    grana, stromal lamellae, DNA, ribosomes, starch grain.
    """
    clear_scene()
    parts = {}

    # 1. Outer membrane (biconvex botanical olive-emerald lens envelope)
    outer = create_cutaway_shell("Outer_membrane", 1.22, 0.78, 0.46, 0.032, "lens_top", 64, 36, 0.0)
    outer.data.materials.append(make_mat("Mat_PlastidOuter", 0x3D6E48, roughness=0.38))
    parts["Outer_membrane"] = outer

    # 2. Inner membrane (warm lighter leaf-green inner envelope)
    inner = create_cutaway_shell("Inner_membrane", 1.17, 0.73, 0.42, 0.024, "lens_top", 56, 32, 0.0)
    inner.data.materials.append(make_mat("Mat_PlastidInner", 0x5D8F5A, roughness=0.36))
    parts["Inner_membrane"] = inner

    # 3. Stroma (lower bowl semi-fluid matrix cradling the thylakoid network)
    bm_st = bmesh.new()
    bmesh.ops.create_uvsphere(bm_st, u_segments=52, v_segments=28, radius=1.0)
    for v in bm_st.verts:
        px = v.co.x * 1.11
        py = v.co.y * 0.68
        pz = v.co.z * 0.37
        if pz > -0.04:
            pz = -0.04 + 0.018 * math.sin(px * 6.0 + py * 5.0)
        v.co = Vector((px, py, pz))
    st_mesh = bpy.data.meshes.new("Stroma")
    bm_st.to_mesh(st_mesh)
    bm_st.free()
    stroma_obj = bpy.data.objects.new("Stroma", st_mesh)
    bpy.context.scene.collection.objects.link(stroma_obj)
    for p in stroma_obj.data.polygons:
        p.use_smooth = True
    stroma_obj.data.materials.append(make_mat("Mat_Stroma", 0x8AA87E, roughness=0.52))
    parts["Stroma"] = stroma_obj

    # 4. Grana (cylindrical coin-like stacks of thylakoid discs)
    grana_centers = [
        (-0.56, -0.14, -0.02, 6),
        (-0.22, 0.16, -0.01, 7),
        (-0.14, -0.24, -0.02, 5),
        (0.18, -0.06, -0.01, 7),
        (0.50, 0.12, -0.02, 6),
        (0.46, -0.22, -0.03, 5),
    ]
    bm_grana = bmesh.new()
    for gx, gy, gz, count in grana_centers:
        for k in range(count):
            dz = gz + k * 0.036
            tilt = Euler((0.06 * math.sin(gx * 3), -0.05 * math.cos(gy * 3), 0)).to_matrix().to_4x4()
            mat_t = Matrix.Translation((gx, gy, dz)) @ tilt @ Matrix.Diagonal((1.0, 1.0, 0.22, 1.0))
            bmesh.ops.create_uvsphere(bm_grana, u_segments=24, v_segments=12, radius=0.125, matrix=mat_t)
    grana_mesh = bpy.data.meshes.new("Grana")
    bm_grana.to_mesh(grana_mesh)
    bm_grana.free()
    grana_obj = bpy.data.objects.new("Grana", grana_mesh)
    bpy.context.scene.collection.objects.link(grana_obj)
    for p in grana_obj.data.polygons:
        p.use_smooth = True
    grana_obj.data.materials.append(make_mat("Mat_Grana", 0x2B7A4B, roughness=0.28))
    parts["Grana"] = grana_obj

    # 5. Thylakoids (featured cut-open upper lumenal thylakoid discs highlighting individual sac structure)
    bm_thy = bmesh.new()
    featured_tops = [(-0.56, -0.14, 0.196), (-0.22, 0.16, 0.242), (0.18, -0.06, 0.242), (0.50, 0.12, 0.196)]
    for tx, ty, tz in featured_tops:
        mat_t = Matrix.Translation((tx, ty, tz)) @ Matrix.Diagonal((1.04, 1.04, 0.24, 1.0))
        bmesh.ops.create_uvsphere(bm_thy, u_segments=28, v_segments=14, radius=0.126, matrix=mat_t)
    thy_mesh = bpy.data.meshes.new("Thylakoids")
    bm_thy.to_mesh(thy_mesh)
    bm_thy.free()
    thy_obj = bpy.data.objects.new("Thylakoids", thy_mesh)
    bpy.context.scene.collection.objects.link(thy_obj)
    for p in thy_obj.data.polygons:
        p.use_smooth = True
    thy_obj.data.materials.append(make_mat("Mat_Thylakoid", 0x3FA166, roughness=0.24))
    parts["Thylakoids"] = thy_obj

    # 6. Stromal lamellae (flat ribbon bridges linking adjacent grana stacks)
    bm_lam = bmesh.new()
    links = [
        (0, 1, 0.08), (0, 2, 0.05), (1, 3, 0.12), (2, 3, 0.06), (3, 4, 0.11), (3, 5, 0.05), (4, 5, 0.09)
    ]
    for i1, i2, z_lvl in links:
        p1 = Vector((grana_centers[i1][0], grana_centers[i1][1], z_lvl))
        p2 = Vector((grana_centers[i2][0], grana_centers[i2][1], z_lvl + 0.015))
        diff = p2 - p1
        length = diff.length
        mid = (p1 + p2) * 0.5
        ang_z = math.atan2(diff.y, diff.x)
        ang_y = -math.asin(max(-1.0, min(1.0, diff.z / max(0.001, length))))
        rot = Euler((0, ang_y, ang_z)).to_matrix().to_4x4()
        scale = Matrix.Diagonal((length * 0.88, 0.058, 0.012, 1.0))
        bmesh.ops.create_cube(bm_lam, size=1.0, matrix=Matrix.Translation(mid) @ rot @ scale)
    lam_mesh = bpy.data.meshes.new("Stromal_lamellae")
    bm_lam.to_mesh(lam_mesh)
    bm_lam.free()
    lam_obj = bpy.data.objects.new("Stromal_lamellae", lam_mesh)
    bpy.context.scene.collection.objects.link(lam_obj)
    sub_l = lam_obj.modifiers.new("Smooth", type="SUBSURF")
    sub_l.levels = 1
    bpy.context.view_layer.objects.active = lam_obj
    bpy.ops.object.modifier_apply(modifier=sub_l.name)
    for p in lam_obj.data.polygons:
        p.use_smooth = True
    lam_obj.data.materials.append(make_mat("Mat_Lamellae", 0x529968, roughness=0.32))
    parts["Stromal_lamellae"] = lam_obj

    # 7. Starch grain (smooth ivory-gold ovoid assimilation starch granules in stroma)
    bm_st_grain = bmesh.new()
    for sx, sy, sz, yaw in [(-0.38, 0.04, 0.04, 0.4), (0.32, -0.18, 0.03, -0.5)]:
        m_tr = Matrix.Translation((sx, sy, sz)) @ Euler((0.1, 0.12, yaw)).to_matrix().to_4x4() @ Matrix.Diagonal((0.145, 0.095, 0.072, 1.0))
        bmesh.ops.create_uvsphere(bm_st_grain, u_segments=28, v_segments=18, radius=1.0, matrix=m_tr)
    sg_mesh = bpy.data.meshes.new("Starch_grain")
    bm_st_grain.to_mesh(sg_mesh)
    bm_st_grain.free()
    sg_obj = bpy.data.objects.new("Starch_grain", sg_mesh)
    bpy.context.scene.collection.objects.link(sg_obj)
    for p in sg_obj.data.polygons:
        p.use_smooth = True
    sg_obj.data.materials.append(make_mat("Mat_Starch", 0xEAE0C8, roughness=0.30))
    parts["Starch_grain"] = sg_obj

    # 8. Plastid DNA (circular chloroplast ctDNA rings)
    bm_cpdna = bmesh.new()
    for cx, cy, cz in [(-0.02, 0.03, 0.04), (0.28, 0.18, 0.03)]:
        steps = 40
        r_maj = 0.072
        r_tub = 0.010
        pts = [
            Vector((cx + r_maj * math.cos(2 * math.pi * i / steps), cy + r_maj * 0.8 * math.sin(2 * math.pi * i / steps), cz + 0.015 * math.sin(4 * math.pi * i / steps)))
            for i in range(steps)
        ]
        loops = []
        for i in range(steps):
            t = (pts[(i + 1) % steps] - pts[i]).normalized()
            n1 = t.cross(Vector((0, 0, 1))).normalized()
            n2 = t.cross(n1).normalized()
            loops.append([bm_cpdna.verts.new(pts[i] + (n1 * math.cos(2 * math.pi * s / 8) + n2 * math.sin(2 * math.pi * s / 8)) * r_tub) for s in range(8)])
        for i in range(steps):
            for s in range(8):
                bm_cpdna.faces.new((loops[i][s], loops[(i + 1) % steps][s], loops[(i + 1) % steps][(s + 1) % 8], loops[i][(s + 1) % 8]))
    cpdna_mesh = bpy.data.meshes.new("Plastid_DNA")
    bm_cpdna.to_mesh(cpdna_mesh)
    bm_cpdna.free()
    cpdna_obj = bpy.data.objects.new("Plastid_DNA", cpdna_mesh)
    bpy.context.scene.collection.objects.link(cpdna_obj)
    for p in cpdna_obj.data.polygons:
        p.use_smooth = True
    cpdna_obj.data.materials.append(make_mat("Mat_cpDNA", 0x3A84A3, roughness=0.28))
    parts["Plastid_DNA"] = cpdna_obj

    # 9. Ribosomes (70S plastoribosomes across stroma)
    bm_pribo = bmesh.new()
    for rx_p, ry_p, rz_p in [
        (-0.68, 0.06, 0.03), (-0.34, -0.22, 0.04), (0.02, -0.22, 0.04),
        (0.06, 0.24, 0.05), (0.36, 0.02, 0.05), (0.64, -0.05, 0.03), (-0.08, -0.08, 0.05)
    ]:
        p0 = Vector((rx_p, ry_p, rz_p))
        bmesh.ops.create_icosphere(bm_pribo, subdivisions=2, radius=0.018, matrix=Matrix.Translation(p0))
        bmesh.ops.create_icosphere(bm_pribo, subdivisions=2, radius=0.012, matrix=Matrix.Translation(p0 + Vector((0.011, 0.008, 0.011))))
    pribo_mesh = bpy.data.meshes.new("Ribosomes")
    bm_pribo.to_mesh(pribo_mesh)
    bm_pribo.free()
    pribo_obj = bpy.data.objects.new("Ribosomes", pribo_mesh)
    bpy.context.scene.collection.objects.link(pribo_obj)
    for p in pribo_obj.data.polygons:
        p.use_smooth = True
    pribo_obj.data.materials.append(make_mat("Mat_PlastidRibo", 0xD9B45B, roughness=0.35))
    parts["Ribosomes"] = pribo_obj

    return parts


def export_glb_tiers(base_name, objects_dict):
    ratios = {"high": 1.0, "medium": 0.65, "low": 0.35}
    for tier, ratio in ratios.items():
        # Work on temporary copies when decimating
        temp_objs = []
        for key, src_obj in objects_dict.items():
            dup_mesh = src_obj.data.copy()
            dup_obj = bpy.data.objects.new(key, dup_mesh)
            dup_obj.matrix_world = src_obj.matrix_world.copy()
            # Clear materials in GLB if viewer assigns tissue/part colors, OR export materials so glTF carries natural colors too!
            bpy.context.scene.collection.objects.link(dup_obj)
            if ratio < 0.99 and len(dup_mesh.polygons) > 160:
                mod = dup_obj.modifiers.new("LOD", type="DECIMATE")
                mod.ratio = ratio
            temp_objs.append(dup_obj)

        # Hide originals during export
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
        print(f"CELL_EXPORT_OK [{base_name}:{tier}] -> {round(os.path.getsize(out_path)/1024.0, 1)} KB")

        for o in temp_objs:
            m = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.meshes.remove(m)


def render_studio_png(out_png, cam_loc, cam_target, ortho_or_lens=52, res=(760, 560)):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.film_transparent = True
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # Warm museum studio 3-point lighting
    def add_area(name, loc, energy, size, color=(1.0, 0.98, 0.95)):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        direction = Vector(cam_target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lo

    dist = (Vector(cam_loc) - Vector(cam_target)).length
    add_area("Key", (cam_loc[0] + dist * 0.7, cam_loc[1] - dist * 0.3, cam_loc[2] + dist * 0.8), energy=36 * (dist ** 2), size=dist * 0.9, color=(1.0, 0.97, 0.93))
    add_area("Fill", (cam_loc[0] - dist * 0.8, cam_loc[1] - dist * 0.2, cam_loc[2] + dist * 0.3), energy=16 * (dist ** 2), size=dist * 1.1, color=(0.92, 0.96, 1.0))
    add_area("Rim", (-cam_loc[0] * 0.5, -cam_loc[1] * 0.9, cam_loc[2] + dist * 0.7), energy=22 * (dist ** 2), size=dist * 0.8, color=(1.0, 0.98, 0.96))

    cam_data = bpy.data.cameras.new("ExhibitCam")
    cam_data.lens = ortho_or_lens
    cam_obj = bpy.data.objects.new("ExhibitCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(cam_loc)
    look_dir = Vector(cam_target) - Vector(cam_loc)
    cam_obj.rotation_euler = look_dir.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print(f"RENDER_OK -> {out_png} ({round(os.path.getsize(out_png)/1024.0, 1)} KB)")


def render_human_body_exhibit():
    clear_scene()
    # Import real exported GLB systems for a museum anatomical exhibit render (skeleton + thoracic/abdominal organs + major vessels)
    mat_bone = make_mat("Ex_Bone", 0xDFD3BE, roughness=0.45)
    mat_lung = make_mat("Ex_Lung", 0xC9827B, roughness=0.34)
    mat_digest = make_mat("Ex_Digest", 0x9C4739, roughness=0.30)
    mat_vessel = make_mat("Ex_Vessel", 0xB82E35, roughness=0.32)

    for slug, mat in [
        ("skeleton", mat_bone),
        ("respiratory", mat_lung),
        ("digestive", mat_digest),
        ("cardiovascular", mat_vessel),
    ]:
        glb_p = os.path.join(MODELS_DIR, "medium", f"{slug}.glb")
        if not os.path.isfile(glb_p):
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=glb_p)
        after = set(bpy.data.objects) - before
        for obj in after:
            if obj.type == "MESH" and obj.data:
                obj.data.materials.clear()
                obj.data.materials.append(mat)

    # Note: imported glTF in Blender sits in Z-up (height Z: 0..1.72, front -Y)
    render_studio_png(
        os.path.join(RENDERS_DIR, "human_body.png"),
        cam_loc=(0.62, -2.92, 0.96),
        cam_target=(0.0, 0.0, 0.87),
        ortho_or_lens=50,
        res=(680, 760),
    )


def main():
    mito_parts = build_mitochondrion_scene()
    export_glb_tiers("mitochondrion", mito_parts)
    render_studio_png(
        os.path.join(RENDERS_DIR, "mitochondrion.png"),
        cam_loc=(1.32, -2.62, 1.72),
        cam_target=(0.0, 0.08, 0.02),
        ortho_or_lens=48,
        res=(760, 560),
    )

    plastid_parts = build_plastid_scene()
    export_glb_tiers("plastid", plastid_parts)
    render_studio_png(
        os.path.join(RENDERS_DIR, "plastid.png"),
        cam_loc=(1.12, -2.55, 1.98),
        cam_target=(0.0, -0.01, 0.02),
        ortho_or_lens=48,
        res=(760, 560),
    )

    render_human_body_exhibit()


if __name__ == "__main__":
    main()
