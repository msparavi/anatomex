"""
AnatomeX — Single-Pass Z-Anatomy Focused Organ Exporter & Clinical Studio Renderer
Opens Z-Anatomy Startup.blend ONCE and exports 6 real medical-grade organ exhibits:
  1. human_heart  (chambers, valves, great vessels, coronary vessels)
  2. human_brain  (cerebrum, cerebellum, brainstem, deep structures, ventricles)
  3. human_skull  (neurocranium, facial bones, mandible, teeth)
  4. human_eye    (right eyeball: cornea, sclera, iris, lens, retina, optic nerve, extraocular muscles)
  5. human_ear    (right ear: auricle, tympanic membrane, malleus/incus/stapes, cochlea, vestibule, CN VIII)
  6. human_lungs  (larynx, trachea & bronchial tree, right lung lobes, left lung lobes, pleura)

Exports low/medium/high Draco GLBs with baked biomedical PBR materials, renders 780x560 transparent
clinical daylight Home PNGs, and outputs tools/organs_manifest.json for exact models.json layer wiring.
"""

import json
import logging
import math
import os
import re
import sys
import time
import bmesh
import bpy
from mathutils import Matrix, Vector

logging.getLogger("glTF2Exporter").setLevel(logging.WARNING)
logging.getLogger().setLevel(logging.WARNING)

BLEND_PATH = r"D:\anatomex_build\z-anatomy\extracted\Z-Anatomy\Startup.blend"
ROOT_DIR = r"C:\xampp\htdocs\anatomex"
MODELS_DIR = os.path.join(ROOT_DIR, "assets", "models")
RENDERS_DIR = os.path.join(MODELS_DIR, "renders")
MANIFEST_PATH = os.path.join(ROOT_DIR, "tools", "organs_manifest.json")

_SHARED_NORMAL_IMG = None
_SHARED_ROUGH_IMG = None


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def ensure_bio_textures():
    global _SHARED_NORMAL_IMG, _SHARED_ROUGH_IMG
    if _SHARED_NORMAL_IMG is not None and _SHARED_ROUGH_IMG is not None:
        return _SHARED_NORMAL_IMG, _SHARED_ROUGH_IMG

    size = 160
    two_pi = 2.0 * math.pi
    heights = [0.0] * (size * size)
    for y in range(size):
        v = (y / size) * two_pi
        for x in range(size):
            u = (x / size) * two_pi
            heights[y * size + x] = (
                0.35 * math.sin(u * 2.0) * math.cos(v * 2.0)
                + 0.25 * math.sin(u * 5.0 - v * 3.0)
                + 0.16 * math.cos(u * 7.0 + v * 6.0)
                + 0.08 * math.sin(u * 11.0 + v * 9.0)
            )

    norm_px = [0.0] * (size * size * 4)
    rough_px = [0.0] * (size * size * 4)
    strength = 1.25
    for y in range(size):
        ym, yp = (y - 1) % size, (y + 1) % size
        for x in range(size):
            xm, xp = (x - 1) % size, (x + 1) % size
            nx = (heights[y * size + xm] - heights[y * size + xp]) * strength
            ny = (heights[ym * size + x] - heights[yp * size + x]) * strength
            nz = 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            idx = (y * size + x) * 4
            norm_px[idx] = nx * inv * 0.5 + 0.5
            norm_px[idx + 1] = ny * inv * 0.5 + 0.5
            norm_px[idx + 2] = nz * inv * 0.5 + 0.5
            norm_px[idx + 3] = 1.0
            rv = max(0.20, min(0.45, 0.30 + heights[y * size + x] * 0.08))
            rough_px[idx] = rv
            rough_px[idx + 1] = rv
            rough_px[idx + 2] = rv
            rough_px[idx + 3] = 1.0

    n_img = bpy.data.images.new("OrganBio_Normal", width=size, height=size, alpha=False)
    n_img.colorspace_settings.name = "Non-Color"
    n_img.pixels = norm_px
    n_img.pack()

    r_img = bpy.data.images.new("OrganBio_Rough", width=size, height=size, alpha=False)
    r_img.colorspace_settings.name = "Non-Color"
    r_img.pixels = rough_px
    r_img.pack()

    _SHARED_NORMAL_IMG = n_img
    _SHARED_ROUGH_IMG = r_img
    return n_img, r_img


def assign_box_uvs(mesh, scale=2.2):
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


def make_pbr_mat(name, color_hex, roughness=0.34, alpha=1.0, coat=0.25, normal_strength=0.14):
    existing = bpy.data.materials.get(name)
    if existing:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    r = srgb_to_linear(((color_hex >> 16) & 0xFF) / 255.0)
    g = srgb_to_linear(((color_hex >> 8) & 0xFF) / 255.0)
    b = srgb_to_linear((color_hex & 0xFF) / 255.0)
    bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular" in bsdf.inputs:
        bsdf.inputs["Specular"].default_value = 0.56
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    elif "Clearcoat" in bsdf.inputs:
        bsdf.inputs["Clearcoat"].default_value = coat
        bsdf.inputs["Clearcoat Roughness"].default_value = 0.22

    if normal_strength > 0.01:
        n_img, r_img = ensure_bio_textures()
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
        mrange.inputs["From Min"].default_value = 0.20
        mrange.inputs["From Max"].default_value = 0.45
        mrange.inputs["To Min"].default_value = max(0.06, roughness - 0.07)
        mrange.inputs["To Max"].default_value = min(0.88, roughness + 0.08)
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


def compute_exact_world_matrix(obj, cache):
    if obj.name in cache:
        return cache[obj.name]
    local_basis = obj.matrix_basis.copy()
    if obj.parent is None:
        mat = obj.matrix_local.copy()
    else:
        p_world = compute_exact_world_matrix(obj.parent, cache)
        mat = p_world @ obj.matrix_parent_inverse @ local_basis
    cache[obj.name] = mat
    return mat


def clean_structure_names(raw_name):
    s = raw_name.strip().rstrip("'")
    s = re.sub(r"\.\d{3}$", "", s)
    side = ""
    base = s
    if s.endswith(".r"):
        side = "Right"
        base = s[:-2]
    elif s.endswith(".l"):
        side = "Left"
        base = s[:-2]
    base_clean = base.strip()
    if base_clean.startswith("(") and base_clean.endswith(")"):
        base_clean = base_clean[1:-1].strip()
    display_name = f"{base_clean} ({side})" if side else base_clean
    clean_base_key = re.sub(r"[^A-Za-z0-9_\- ]+", "", base_clean).strip().replace(" ", "_")
    if side == "Right":
        mesh_key = f"{clean_base_key}__R"
    elif side == "Left":
        mesh_key = f"{clean_base_key}__L"
    else:
        mesh_key = clean_base_key
    return mesh_key, display_name, base_clean


def is_valid_obj(obj):
    n = obj.name
    if any(n.endswith(s) for s in (".g", ".i", ".j")) or "-profile" in n.lower() or "beziercircle" in n.lower():
        return False
    if obj.type == "MESH":
        return obj.data is not None and len(obj.data.polygons) > 0 and len(obj.data.vertices) >= 3
    if obj.type == "CURVE":
        return obj.data is not None and len(obj.data.splines) > 0 and (
            obj.data.bevel_depth > 0 or obj.data.bevel_object is not None or obj.data.extrude > 0
        )
    return False


# ==============================================================================
# ORGAN SELECTION, LAYER CLASSIFICATION & BIOMEDICAL MATERIAL RULES
# ==============================================================================
def build_organ_mats():
    return {
        "heart_muscle": make_pbr_mat("O_HeartMuscle", 0xAD3D42, roughness=0.30, coat=0.40, normal_strength=0.16),
        "heart_valve": make_pbr_mat("O_HeartValve", 0xEFE6D4, roughness=0.32, coat=0.28, normal_strength=0.10),
        "artery": make_pbr_mat("O_Artery", 0xC6353B, roughness=0.28, coat=0.42, normal_strength=0.12),
        "vein": make_pbr_mat("O_Vein", 0x3A6EA5, roughness=0.30, coat=0.38, normal_strength=0.12),
        "brain_cortex": make_pbr_mat("O_BrainCortex", 0xDDA89E, roughness=0.32, coat=0.35, normal_strength=0.18),
        "cerebellum": make_pbr_mat("O_Cerebellum", 0xC88A84, roughness=0.34, coat=0.30, normal_strength=0.20),
        "brainstem": make_pbr_mat("O_Brainstem", 0xE6CBB2, roughness=0.36, coat=0.24, normal_strength=0.12),
        "deep_brain": make_pbr_mat("O_DeepBrain", 0xD8B488, roughness=0.34, coat=0.26, normal_strength=0.14),
        "ventricle_csf": make_pbr_mat("O_Ventricle", 0x4EA3C2, roughness=0.20, coat=0.45, normal_strength=0.08),
        "bone_cranial": make_pbr_mat("O_BoneCranial", 0xECE4D3, roughness=0.46, coat=0.12, normal_strength=0.14),
        "bone_facial": make_pbr_mat("O_BoneFacial", 0xE5D9C4, roughness=0.48, coat=0.12, normal_strength=0.14),
        "bone_jaw": make_pbr_mat("O_BoneJaw", 0xE9DFCC, roughness=0.46, coat=0.12, normal_strength=0.14),
        "tooth_enamel": make_pbr_mat("O_ToothEnamel", 0xFAF8F3, roughness=0.16, coat=0.52, normal_strength=0.04),
        "sclera": make_pbr_mat("O_Sclera", 0xF3F1ED, roughness=0.22, coat=0.48, normal_strength=0.06),
        "cornea": make_pbr_mat("O_Cornea", 0xD8F2FA, roughness=0.04, alpha=0.22, coat=0.80, normal_strength=0.0),
        "iris": make_pbr_mat("O_Iris", 0x1F7A7B, roughness=0.26, coat=0.42, normal_strength=0.18),
        "lens": make_pbr_mat("O_Lens", 0xE2F2F7, roughness=0.08, alpha=0.52, coat=0.68, normal_strength=0.0),
        "aqueous": make_pbr_mat("O_Aqueous", 0xD4F0F8, roughness=0.06, alpha=0.08, coat=0.50, normal_strength=0.0),
        "retina": make_pbr_mat("O_Retina", 0xC96850, roughness=0.30, coat=0.34, normal_strength=0.14),
        "vitreous": make_pbr_mat("O_Vitreous", 0xD2ECF5, roughness=0.10, alpha=0.28, coat=0.50, normal_strength=0.0),
        "nerve": make_pbr_mat("O_Nerve", 0xE4C162, roughness=0.32, coat=0.28, normal_strength=0.12),
        "muscle": make_pbr_mat("O_Muscle", 0xAE4944, roughness=0.36, coat=0.26, normal_strength=0.18),
        "gland": make_pbr_mat("O_Gland", 0xD8A286, roughness=0.34, coat=0.28, normal_strength=0.16),
        "ear_skin": make_pbr_mat("O_EarSkin", 0xDFB59B, roughness=0.42, alpha=0.78, coat=0.18, normal_strength=0.10),
        "tympanic": make_pbr_mat("O_Tympanic", 0xEAE0CC, roughness=0.24, alpha=0.82, coat=0.34, normal_strength=0.08),
        "ossicle": make_pbr_mat("O_Ossicle", 0xF2EAD8, roughness=0.38, coat=0.22, normal_strength=0.10),
        "labyrinth": make_pbr_mat("O_Labyrinth", 0xCC847D, roughness=0.28, coat=0.36, normal_strength=0.14),
        "cartilage": make_pbr_mat("O_Cartilage", 0xC4D8E2, roughness=0.30, coat=0.32, normal_strength=0.10),
        "bronchi": make_pbr_mat("O_Bronchi", 0xD9CFC3, roughness=0.36, coat=0.24, normal_strength=0.14),
        "lung_right": make_pbr_mat("O_LungRight", 0xD68F8C, roughness=0.38, coat=0.24, normal_strength=0.18),
        "lung_left": make_pbr_mat("O_LungLeft", 0xCC8582, roughness=0.38, coat=0.24, normal_strength=0.18),
        "pleura": make_pbr_mat("O_Pleura", 0xDCEEF2, roughness=0.14, alpha=0.24, coat=0.55, normal_strength=0.04),
    }


def collect_from_collections(col_names):
    found = {}
    for cn in col_names:
        col = bpy.data.collections.get(cn)
        if not col:
            continue
        for o in col.all_objects:
            if is_valid_obj(o):
                found[o.name] = o
    return found


def select_organ_objects():
    """Return dict: organ_slug -> list of (obj, layer_slug, mat_key)."""
    organs = {}

    # 1. HUMAN HEART
    cv_objs = collect_from_collections(["Heart", "Arteries of heart", "5: Cardiovascular system"])
    heart_list = []
    heart_col_names = set(collect_from_collections(["Heart", "Arteries of heart"]).keys())
    great_vessel_re = re.compile(
        r"^(ascending aorta|aortic arch|arch of aorta|pulmonary trunk|bifurcation of pulmonary trunk|"
        r"(left|right) pulmonary artery|(left|right) (superior|inferior) pulmonary vein|"
        r"superior vena cava|inferior vena cava \(thoracic part\)|brachiocephalic trunk|"
        r"coronary sinus|great cardiac vein|middle cardiac vein|small cardiac vein|"
        r"inferior vein of left ventricle|anterior cardiac vein)",
        re.IGNORECASE,
    )
    for name, o in sorted(cv_objs.items()):
        nl = name.lower().strip().rstrip("'")
        in_heart_col = name in heart_col_names
        if not in_heart_col and not great_vessel_re.search(nl):
            continue
        # Classify layer + realistic PBR material
        if any(k in nl for k in ("leaflet", "valve", "chordae")):
            layer, mkey = "valves", "heart_valve"
        elif any(k in nl for k in ("coronary", "interventricular artery", "circumflex", "cardiac vein", "inferior vein of left ventricle")):
            layer = "coronary_vessels"
            mkey = "vein" if ("vein" in nl or "sinus" in nl) else "artery"
        elif any(k in nl for k in ("aorta", "pulmonary", "vena cava", "brachiocephalic")):
            layer = "great_vessels"
            mkey = "vein" if ("vena cava" in nl or "pulmonary artery" in nl or "pulmonary trunk" in nl) else "artery"
        else:
            layer, mkey = "chambers", "heart_muscle"
        heart_list.append((o, layer, mkey))
    organs["human_heart"] = heart_list

    # 2. HUMAN BRAIN (exclude stray Z-Anatomy mis-positioned chest vertex outlier 'Hypothalamus')
    brain_objs = collect_from_collections(["Brain", "Brainstem"])
    brain_list = []
    for name, o in sorted(brain_objs.items()):
        nl = name.lower().strip().rstrip("'")
        if nl == "hypothalamus":
            continue
        if any(k in nl for k in ("ventricle", "aqueduct", "choroid plexus", "foramen of monro")):
            layer, mkey = "ventricles", "ventricle_csf"
        elif any(k in nl for k in ("cerebell", "vermis", "floccul", "nodule", "tonsilla", "uvula of", "pyramid of", "culmen", "declive", "folium", "tuber of", "lingula of cereb", "central lobule")):
            layer, mkey = "cerebellum", "cerebellum"
        elif any(k in nl for k in ("midbrain", "pons", "medulla", "brainstem", "collicul", "peduncle", "tegmentum", "tectum", "interpeduncular", "olive", "olivary", "pyramidal", "substantia nigra", "red nucleus")):
            layer, mkey = "brainstem", "brainstem"
        elif any(k in nl for k in ("thalam", "hypothalam", "hippocamp", "amygdal", "corpus callosum", "fornix", "caudate", "putamen", "globus", "striat", "lentiform", "claustrum", "capsule", "commissure", "pineal", "pituitary", "hypophysis", "septal", "habenul", "mammillary", "optic chiasm", "optic tract", "olfactory")):
            layer, mkey = "deep_structures", "deep_brain"
        else:
            layer, mkey = "cerebrum", "brain_cortex"
        brain_list.append((o, layer, mkey))
    organs["human_brain"] = brain_list

    # 3. HUMAN SKULL
    skull_objs = collect_from_collections(["Cranium", "Mandible", "Teeth"])
    skel_objs = collect_from_collections(["1: Skeletal system"])
    for n, o in skel_objs.items():
        if "hyoid" in n.lower():
            skull_objs[n] = o
    skull_list = []
    for name, o in sorted(skull_objs.items()):
        nl = name.lower()
        if any(k in nl for k in ("incisor", "canine", "premolar", "molar", "tooth", "teeth")):
            layer, mkey = "teeth", "tooth_enamel"
        elif any(k in nl for k in ("mandible", "hyoid")):
            layer, mkey = "mandible", "bone_jaw"
        elif any(k in nl for k in ("maxilla", "zygomatic", "nasal", "lacrimal", "palatine", "vomer", "concha")):
            layer, mkey = "facial_bones", "bone_facial"
        else:
            layer, mkey = "neurocranium", "bone_cranial"
        skull_list.append((o, layer, mkey))
    organs["human_skull"] = skull_list

    # 4. HUMAN EYE (Focused Right Eye .r macro exhibit!)
    nerv_objs = collect_from_collections(["7: Nervous system & Sense organs"])
    musc_objs = collect_from_collections(["4: Muscular system"])
    eye_list = []
    eye_nerv_re = re.compile(
        r"^(cornea|sclera|iris|lens|retina|vitreous body|"
        r"posterior segment of eyeball|suspensory ligament of eyeball|"
        r"optic nerve \(ii\)|lacrimal gland)\.r$",
        re.IGNORECASE,
    )
    eye_musc_re = re.compile(
        r"^(superior rectus muscle|inferior rectus muscle|medial rectus muscle|lateral rectus muscle|"
        r"superior oblique muscle|inferior oblique muscle|trochlea of superior oblique muscle|"
        r"levator palpebrae superioris)\.r$",
        re.IGNORECASE,
    )
    for name, o in sorted(nerv_objs.items()):
        nl = name.lower().strip().rstrip("'")
        if not eye_nerv_re.match(nl):
            continue
        if "cornea" in nl:
            layer, mkey = "outer_coat", "cornea"
        elif "sclera" in nl:
            layer, mkey = "outer_coat", "sclera"
        elif "iris" in nl:
            layer, mkey = "iris_lens", "iris"
        elif "lens" in nl:
            layer, mkey = "iris_lens", "lens"
        elif "anterior" in nl or "suspensory" in nl:
            layer, mkey = "iris_lens", "aqueous"
        elif "retina" in nl or "posterior segment" in nl:
            layer, mkey = "retina_vitreous", "retina"
        elif "vitreous" in nl:
            layer, mkey = "retina_vitreous", "vitreous"
        elif "optic" in nl:
            layer, mkey = "optic_nerve", "nerve"
        else:
            layer, mkey = "eye_muscles", "gland"
        eye_list.append((o, layer, mkey))
    for name, o in sorted(musc_objs.items()):
        nl = name.lower().strip().rstrip("'")
        if not eye_musc_re.match(nl):
            continue
        mkey = "cartilage" if "trochlea" in nl else "muscle"
        eye_list.append((o, "eye_muscles", mkey))
    organs["human_eye"] = eye_list

    # 5. HUMAN EAR (Focused Right Middle & Inner Ear .r macro exhibit — excludes fragmented skin patches!)
    ear_list = []
    ear_oss_re = re.compile(r"^(malleus|incus|stapes)\.r$", re.IGNORECASE)
    ear_nerv_re = re.compile(
        r"^(tympanic membrane|auditory tube|cochlea|vestibule|vestibulocochlear nerve \(viii\)|vestibular nerve)\.r$",
        re.IGNORECASE,
    )
    for name, o in sorted(skel_objs.items()):
        nl = name.lower().strip().rstrip("'")
        if ear_oss_re.match(nl):
            ear_list.append((o, "ossicles", "ossicle"))
    for name, o in sorted(nerv_objs.items()):
        nl = name.lower().strip().rstrip("'")
        if not ear_nerv_re.match(nl):
            continue
        if "tympanic" in nl:
            ear_list.append((o, "eardrum_tube", "tympanic"))
        elif "auditory tube" in nl:
            ear_list.append((o, "eardrum_tube", "labyrinth"))
        elif "nerve" in nl:
            ear_list.append((o, "inner_ear", "nerve"))
        else:
            ear_list.append((o, "inner_ear", "labyrinth"))
    organs["human_ear"] = ear_list

    # 6. LUNGS & TRACHEA
    resp_objs = collect_from_collections(["Respiratory system"])
    lung_list = []
    larynx_re = re.compile(r"^(thyroid cartilage|cricoid cartilage|epiglottis|arytenoid cartilage|corniculate cartilage|hyoid bone)", re.IGNORECASE)
    for name, o in sorted(skel_objs.items()):
        nl = name.lower().strip().rstrip("'")
        if larynx_re.match(nl):
            mkey = "bone_jaw" if "hyoid" in nl else "cartilage"
            lung_list.append((o, "larynx", mkey))
    for name, o in sorted(resp_objs.items()):
        nl = name.lower().strip().rstrip("'")
        if "pleura" in nl:
            lung_list.append((o, "pleura", "pleura"))
        elif "right lung" in nl and "lobe" in nl:
            lung_list.append((o, "right_lung", "lung_right"))
        elif "left lung" in nl and "lobe" in nl:
            lung_list.append((o, "left_lung", "lung_left"))
        else:
            lung_list.append((o, "trachea_bronchi", "bronchi"))
    organs["human_lungs"] = lung_list

    return organs


def render_organ_png(objs, out_png, cam_loc, cam_target=(0, 0, 0), lens=44, res=(680, 490)):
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
        bg.inputs["Strength"].default_value = 0.90

    # Clear old lights/camera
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
    add_softbox("KeyLight", (cam_loc[0] + dist * 0.65, cam_loc[1] - dist * 0.45, cam_loc[2] + dist * 0.80), 26 * (dist ** 2), dist * 1.15, (1.0, 0.98, 0.96))
    add_softbox("FillLight", (cam_loc[0] - dist * 0.85, cam_loc[1] - dist * 0.25, cam_loc[2] + dist * 0.35), 13 * (dist ** 2), dist * 1.40, (0.91, 0.97, 1.0))
    add_softbox("RimLight", (-cam_loc[0] * 0.55, abs(cam_loc[1]) * 0.85 + 0.8, cam_loc[2] + dist * 0.65), 18 * (dist ** 2), dist * 0.95, (0.96, 0.99, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = lens
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(cam_loc)
    cam_obj.rotation_euler = (Vector(cam_target) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    # Hide Pleura during lungs render so crisp pink lobes & trachea shine clearly
    hidden_render = []
    for o in objs:
        if "pleura" in o.name.lower():
            o.hide_render = True
            hidden_render.append(o)

    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)

    for o in hidden_render:
        o.hide_render = False
    print(f"ORGAN_RENDER_OK -> {out_png} ({round(os.path.getsize(out_png)/1024.0, 1)} KB)", flush=True)


def main():
    t0 = time.time()
    # Clear default startup scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)

    needed_cols = [
        "Heart", "Arteries of heart", "5: Cardiovascular system",
        "Brain", "Brainstem",
        "Cranium", "Mandible", "Teeth",
        "1: Skeletal system",
        "7: Nervous system & Sense organs",
        "4: Muscular system",
        "Respiratory system",
        "9: Regions of human body",
    ]
    with bpy.data.libraries.load(BLEND_PATH, link=False) as (df, dt):
        avail = set(df.collections)
        dt.collections = [c for c in needed_cols if c in avail]

    print(f"LOADED Startup.blend collections in {round(time.time() - t0, 1)}s", flush=True)

    organs_spec = select_organ_objects()
    mats = build_organ_mats()
    scene_col = bpy.context.scene.collection

    # Pre-compute world matrices across all selected objects BEFORE modifying parenting
    wcache = {}
    all_wmat = {}
    for slug, items in organs_spec.items():
        for o, _, _ in items:
            if o.name not in all_wmat:
                all_wmat[o.name] = compute_exact_world_matrix(o, wcache)

    # Optimal clinical studio camera positions per organ (in Blender Z-up after centering & scaling to 1.50)
    cam_presets = {
        "human_heart": ((0.56, -2.72, 0.36), 44),
        "human_brain": ((1.18, -2.26, 0.56), 44),
        "human_skull": ((0.88, -2.96, 0.28), 44),
        "human_eye":   ((0.98, -2.36, 0.40), 44),
        "human_ear":   ((0.46, -2.55, 0.44), 44),
        "human_lungs": ((0.38, -2.68, 0.24), 44),
    }

    only_organs = set()
    if "--" in sys.argv:
        only_organs = set(sys.argv[sys.argv.index("--") + 1:])

    manifest = {}
    if os.path.isfile(MANIFEST_PATH):
        try:
            with open(MANIFEST_PATH, "r", encoding="utf-8") as mf:
                manifest = json.load(mf)
        except Exception:
            manifest = {}

    for slug, items in organs_spec.items():
        if only_organs and slug not in only_organs:
            continue
        t_org = time.time()
        print(f"BUILDING_ORGAN [{slug}] ({len(items)} source objects)...", flush=True)

        # Clear scene collection objects from previous organ
        for o in list(scene_col.objects):
            if o.type in ("MESH", "CURVE"):
                scene_col.objects.unlink(o)

        used_keys = set()
        working_objs = []
        mesh_entries_meta = []

        # Link duplicated objects cleanly into scene so shared source objects can be reused safely
        for orig_obj, layer_slug, mat_key in items:
            wmat = all_wmat[orig_obj.name].copy()
            mesh_key, display_name, base_clean = clean_structure_names(orig_obj.name)
            mk = mesh_key
            idx = 2
            while mk in used_keys:
                mk = f"{mesh_key}_{idx}"
                idx += 1
            used_keys.add(mk)

            dup = orig_obj.copy()
            dup.data = orig_obj.data.copy()
            dup.parent = None
            dup.matrix_parent_inverse = Matrix.Identity(4)
            dup.modifiers.clear()
            dup.name = mk
            dup.data.name = mk

            if dup.type == "CURVE":
                cd = dup.data
                cd.resolution_u = min(cd.resolution_u or 6, 6)
                cd.render_resolution_u = cd.resolution_u
                cd.bevel_resolution = min(cd.bevel_resolution or 2, 2)
                if cd.bevel_object is not None:
                    if cd.bevel_depth <= 0:
                        bb = cd.bevel_object.bound_box
                        xs = [pt[0] for pt in bb]
                        ys = [pt[1] for pt in bb]
                        cd.bevel_depth = max(0.0015, min(0.012, (max(xs) - min(xs) + max(ys) - min(ys)) * 0.25))
                    cd.bevel_object = None

            scene_col.objects.link(dup)
            dup.matrix_world = wmat
            dup.hide_viewport = False
            dup.hide_render = False
            working_objs.append((dup, mk, display_name, layer_slug, mat_key))

        bpy.context.view_layer.update()
        depsgraph = bpy.context.evaluated_depsgraph_get()

        # Convert curves -> meshes & compute combined organ world bounding box
        organ_meshes = []
        min_v = Vector((1e9, 1e9, 1e9))
        max_v = Vector((-1e9, -1e9, -1e9))

        for dup, mk, display_name, layer_slug, mat_key in working_objs:
            if dup.type == "CURVE":
                ev = dup.evaluated_get(depsgraph)
                nm = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=depsgraph)
                if nm is None or len(nm.polygons) == 0:
                    bpy.data.objects.remove(dup, do_unlink=True)
                    continue
                wmat = dup.matrix_world.copy()
                bpy.data.objects.remove(dup, do_unlink=True)
                nm.name = mk
                mobj = bpy.data.objects.new(mk, nm)
                scene_col.objects.link(mobj)
                mobj.matrix_world = wmat
                dup = mobj

            for corner in dup.bound_box:
                wc = dup.matrix_world @ Vector(corner)
                min_v.x = min(min_v.x, wc.x); min_v.y = min(min_v.y, wc.y); min_v.z = min(min_v.z, wc.z)
                max_v.x = max(max_v.x, wc.x); max_v.y = max(max_v.y, wc.y); max_v.z = max(max_v.z, wc.z)

            organ_meshes.append((dup, mk, display_name, layer_slug, mat_key))

        if not organ_meshes:
            print(f"WARN_EMPTY_ORGAN [{slug}]", flush=True)
            continue

        # Normalize organ: center at (0, 0, 0) & scale uniformly so largest extent == 1.50 meters!
        center = (min_v + max_v) * 0.5
        extent = max_v - min_v
        max_dim = max(1e-4, extent.x, extent.y, extent.z)
        norm_scale = 1.50 / max_dim
        norm_mat = Matrix.Scale(norm_scale, 4) @ Matrix.Translation(-center)

        final_objs = []
        for obj, mk, display_name, layer_slug, mat_key in organ_meshes:
            # Bake normalized transform directly into vertices so origins/scales are clean identity!
            bake_m = norm_mat @ obj.matrix_world
            obj.data.transform(bake_m)
            obj.matrix_world = Matrix.Identity(4)

            obj.data.materials.clear()
            obj.data.materials.append(mats[mat_key])
            assign_box_uvs(obj.data, scale=2.2)
            for poly in obj.data.polygons:
                poly.use_smooth = True

            final_objs.append(obj)
            mesh_entries_meta.append({
                "mesh_key": mk,
                "display_name": display_name,
                "layer_slug": layer_slug,
            })

        # Render transparent studio PNG at full high-detail geometry!
        cam_loc, lens = cam_presets[slug]
        render_organ_png(final_objs, os.path.join(RENDERS_DIR, f"{slug}.png"), cam_loc=cam_loc, lens=lens)

        # Export high / medium / low Draco GLBs
        tier_ratios = [("high", 0.72), ("medium", 0.42), ("low", 0.18)]
        if slug in ("human_eye", "human_ear"):
            tier_ratios = [("high", 0.92), ("medium", 0.62), ("low", 0.32)]

        for tier, ratio in tier_ratios:
            temp_objs = []
            for src in final_objs:
                dm = src.data.copy()
                do = bpy.data.objects.new(src.name, dm)
                scene_col.objects.link(do)
                pcount = len(dm.polygons)
                if ratio < 0.98 and pcount > 220:
                    eff = min(1.0, max(ratio, 0.42)) if pcount < 600 else ratio
                    mod = do.modifiers.new("LOD", type="DECIMATE")
                    mod.ratio = eff
                temp_objs.append(do)

            bpy.ops.object.select_all(action="DESELECT")
            for o in temp_objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = temp_objs[0]

            out_dir = os.path.join(MODELS_DIR, tier)
            os.makedirs(out_dir, exist_ok=True)
            out_glb = os.path.join(out_dir, f"{slug}.glb")
            bpy.ops.export_scene.gltf(
                filepath=out_glb,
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
            print(f"ORGAN_EXPORT_OK [{slug}:{tier}] -> {round(os.path.getsize(out_glb)/1024.0, 1)} KB ({len(temp_objs)} meshes)", flush=True)

            for o in temp_objs:
                m = o.data
                bpy.data.objects.remove(o, do_unlink=True)
                bpy.data.meshes.remove(m)

        # Free working high-res meshes
        for o in final_objs:
            m = o.data
            bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.meshes.remove(m)

        manifest[slug] = mesh_entries_meta
        print(f"ORGAN_DONE [{slug}] in {round(time.time() - t_org, 1)}s", flush=True)

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print(f"ALL_ORGANS_COMPLETE in {round(time.time() - t0, 1)}s -> {MANIFEST_PATH}", flush=True)


if __name__ == "__main__":
    main()
