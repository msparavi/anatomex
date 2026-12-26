"""
AnatomeX — Headless Blender CLI GLB Exporter & Metadata Extractor
Rule 14, 15, 16, 17, 21, 36:
- Loads real Z-Anatomy (BodyParts3D-derived) collections via memory-safe library loading.
- Preserves true anatomical world positions/proportions and separate named meshes.
- Converts 3D anatomical curves (arteries, veins, nerves, bronchi, ducts, ureters) to clean meshes.
- Exports Draco-compressed GLB files across Low, Medium, and High quality tiers.
- Extracts verified medical descriptions, Wikipedia source links, and TA2 Latin nomenclature.

Usage:
  blender.exe --background --factory-startup --python tools/export.py -- \
    --blend "D:/anatomex_build/z-anatomy/extracted/Z-Anatomy/Startup.blend" \
    --ta2 "D:/anatomex_build/z-anatomy/TA2.csv" \
    --out "C:/xampp/htdocs/anatomex/assets/models" \
    --meta "C:/xampp/htdocs/anatomex/tools/structures_meta.json" \
    --system skeleton \
    --quality high
"""

import argparse
import csv
import json
import logging
import os
import re
import sys
import time
import bpy
from mathutils import Matrix, Vector

logging.getLogger("glTF2Exporter").setLevel(logging.WARNING)
logging.getLogger().setLevel(logging.WARNING)


SYSTEM_SPECS = {
    "skeleton": {
        "name": "Skeletal System",
        "collections": ["1: Skeletal system", "Cartilages"],
        "extra_filter_collections": [
            ("3: Joints", lambda n: any(k in n.lower() for k in ("intervertebral disc", "pubic symphysis", "articular disc", "meniscus")))
        ],
        "decimate": {"high": 0.48, "medium": 0.24, "low": 0.11},
        "curve_res": {"high": (8, 3), "medium": (5, 2), "low": (3, 1)},
    },
    "muscles": {
        "name": "Muscular System",
        "collections": ["4: Muscular system"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.26, "medium": 0.13, "low": 0.06},
        "curve_res": {"high": (8, 3), "medium": (5, 2), "low": (3, 1)},
    },
    "cardiovascular": {
        "name": "Heart and Vessels",
        "collections": ["5: Cardiovascular system", "Heart"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.65, "medium": 0.36, "low": 0.18},
        "curve_res": {"high": (6, 2), "medium": (4, 1), "low": (2, 1)},
    },
    "nervous": {
        "name": "Nervous System",
        "collections": ["7: Nervous system & Sense organs"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.45, "medium": 0.22, "low": 0.10},
        "curve_res": {"high": (6, 2), "medium": (4, 1), "low": (2, 1)},
    },
    "respiratory": {
        "name": "Breathing System",
        "collections": ["Respiratory system"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.75, "medium": 0.42, "low": 0.20},
        "curve_res": {"high": (7, 2), "medium": (4, 2), "low": (3, 1)},
    },
    "digestive": {
        "name": "Digestive System",
        "collections": ["Digestive system"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.65, "medium": 0.35, "low": 0.16},
        "curve_res": {"high": (7, 2), "medium": (4, 2), "low": (3, 1)},
    },
    "urinary": {
        "name": "Urinary System",
        "collections": ["Urinary system"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.80, "medium": 0.45, "low": 0.22},
        "curve_res": {"high": (8, 3), "medium": (5, 2), "low": (3, 1)},
    },
    "lymphatic": {
        "name": "Lymphatic System",
        "collections": ["6: Lymphoid organs", "Lymphoid system"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.75, "medium": 0.42, "low": 0.20},
        "curve_res": {"high": (6, 2), "medium": (4, 1), "low": (2, 1)},
    },
    "skin": {
        "name": "Integument and Surface Regions",
        "collections": ["9: Regions of human body"],
        "extra_filter_collections": [],
        "decimate": {"high": 0.55, "medium": 0.28, "low": 0.14},
        "curve_res": {"high": (6, 2), "medium": (4, 1), "low": (2, 1)},
    },
}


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
    """
    Convert Z-Anatomy object names like 'Parietal bone.r' or "(Accessory parotid gland).l'"
    into (mesh_key, display_name, lookup_base_name).
    """
    s = raw_name.strip().rstrip("'")
    # Strip Blender duplicate suffix like .001 if present after side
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
    # Use glTF-safe '__R' / '__L' suffix because Blender glTF exporter strips '.' from node names
    clean_base_key = re.sub(r"[^A-Za-z0-9_\- ]+", "", base_clean).strip().replace(" ", "_")
    if side == "Right":
        mesh_key = f"{clean_base_key}__R"
    elif side == "Left":
        mesh_key = f"{clean_base_key}__L"
    else:
        mesh_key = clean_base_key
    return mesh_key, display_name, base_clean


def classify_region(center_z_up, name=""):
    """
    Classify anatomical region from Z-Anatomy Blender coordinates (meters, Z-up) + limb keywords
    so resting fingertips at z ~ 0.77m are never misclassified as Lower Limb.
    """
    nl = (name or "").lower()
    if any(k in nl for k in ("hand", "finger", "thumb", "metacarpal", "carpal", "wrist", "forearm", "ulna", "radius", "humerus", "elbow", "brachial", "clavicle", "scapula", "shoulder")):
        return "Upper Limb"
    if any(k in nl for k in ("foot", "toe", "metatarsal", "tarsal", "ankle", "femur", "patella", "tibia", "fibula", "knee", "hip bone", "thigh", "calcaneus", "talus")):
        return "Lower Limb"
    x, y, z = center_z_up
    abs_x = abs(x)
    if z >= 1.44:
        return "Head and Neck"
    if abs_x >= 0.21 and z >= 0.70:
        return "Upper Limb"
    if z < 0.78:
        return "Lower Limb"
    if z >= 1.12:
        if y > 0.05:
            return "Spine and Back"
        return "Thorax"
    if y > 0.06:
        return "Spine and Back"
    return "Abdomen and Pelvis"


def load_ta2_lookup(ta2_path):
    lookup = {}
    if not ta2_path or not os.path.isfile(ta2_path):
        return lookup
    with open(ta2_path, "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            raw = line.strip().strip('"')
            if not raw or raw.startswith("TA2ID;"):
                continue
            parts = raw.split(";")
            if len(parts) >= 3:
                ta2_id = parts[0].strip()
                eng = parts[1].strip()
                lat = parts[2].strip()
                key = eng.lower()
                if key and key not in lookup:
                    lookup[key] = {"ta2_id": ta2_id, "english": eng, "latin": lat}
    return lookup


def summarize_medical_text(raw_text):
    """
    Extract concise, simple-English 2-sentence summary and source URL from Z-Anatomy / Wikipedia text block.
    Strips raw Wikipedia markup, empty/IPA parentheses, and category prefixes like (BONE).
    Never invents facts (Section A Rule 4 & Section B Rule 6).
    """
    if not raw_text:
        return "", ""

    url_match = re.search(r"(https?://[^\s)\]]+)", raw_text)
    source_url = url_match.group(1).strip(".,;") if url_match else ""

    cleaned = re.sub(r"https?://\S+", "", raw_text)
    cleaned = re.sub(r"\[[^\]]*\]", "", cleaned)
    cleaned = re.sub(r"==+[^=]+==+", " ", cleaned)
    # Remove Z-Anatomy category prefixes such as (BONE), (MUSCLE), (ARTERY), (VEIN), (NERVE)
    cleaned = re.sub(r"^\s*\([A-Z\s/-]{2,24}\)\s*", "", cleaned)
    # Remove broken or pronunciation/plural parenthetical fragments like (, pl. femurs or femora ) or (/.../)
    cleaned = re.sub(r"\(\s*[,;:/][^)]*\)", "", cleaned)
    cleaned = re.sub(r"\(\s*(?:pl\.|plural|Latin|Greek|from Latin|from Greek|also known)[^)]*\)", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\(\s*\)", "", cleaned)
    cleaned = re.sub(r"\s+([,.;:!?])", r"\1", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    if len(cleaned) < 25:
        return "", source_url

    sentences = re.split(r"(?<=[.!?])\s+", cleaned)
    picked = []
    total_len = 0
    for sent in sentences:
        sent = sent.strip()
        if len(sent) < 18:
            continue
        if any(skip in sent.lower() for skip in ("wikipedia", "creative commons", "translated from")):
            continue
        picked.append(sent)
        total_len += len(sent)
        if len(picked) >= 2 or total_len >= 280:
            break

    summary = " ".join(picked).strip()
    if len(summary) > 420:
        summary = summary[:417].rsplit(" ", 1)[0] + "..."
    return summary, source_url


def clear_default_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)


def is_valid_anatomical_object(obj):
    name = obj.name
    # Exclude Z-Anatomy helper markers (.g group icons, .i landmark lines, .j hierarchy lines) and bevel profiles
    if any(name.endswith(suf) for suf in (".g", ".i", ".j")) or "-profile" in name.lower() or "beziercircle" in name.lower():
        return False
    if obj.type == "MESH":
        return obj.data is not None and len(obj.data.polygons) > 0 and len(obj.data.vertices) >= 3
    if obj.type == "CURVE":
        if obj.data is None or len(obj.data.splines) == 0:
            return False
        return obj.data.bevel_depth > 0 or obj.data.bevel_object is not None or obj.data.extrude > 0
    return False


def export_system_quality(blend_path, ta2_path, out_dir, meta_path, system_key, quality, extract_meta=False):
    t0 = time.time()
    spec = SYSTEM_SPECS[system_key]
    clear_default_scene()

    needed_cols = list(spec["collections"]) + [c for c, _ in spec["extra_filter_collections"]]

    with bpy.data.libraries.load(blend_path, link=False) as (data_from, data_to):
        avail_cols = set(data_from.collections)
        data_to.collections = [c for c in needed_cols if c in avail_cols]
        all_text_names = list(data_from.texts) if extract_meta else []

    # Collect target anatomical objects (deduplicated)
    selected_map = {}
    for cname in spec["collections"]:
        col = bpy.data.collections.get(cname)
        if not col:
            continue
        for obj in col.all_objects:
            if is_valid_anatomical_object(obj):
                selected_map[obj.name] = obj

    for cname, pred in spec["extra_filter_collections"]:
        col = bpy.data.collections.get(cname)
        if not col:
            continue
        for obj in col.all_objects:
            if is_valid_anatomical_object(obj) and pred(obj.name):
                selected_map[obj.name] = obj

    print(f"[{system_key}:{quality}] Selected {len(selected_map)} anatomical objects from {needed_cols}")

    # Compute exact world matrices BEFORE unparenting or linking to scene
    world_cache = {}
    world_matrices = {}
    for name, obj in selected_map.items():
        world_matrices[name] = compute_exact_world_matrix(obj, world_cache)

    # Break curve dependency cycles & clamp curve subdivisions BEFORE scene depsgraph evaluation
    res_u, bev_res = spec["curve_res"][quality]
    for name, obj in selected_map.items():
        if obj.type == "CURVE" and obj.data:
            cd = obj.data
            cd.resolution_u = min(cd.resolution_u or res_u, res_u)
            cd.render_resolution_u = cd.resolution_u
            cd.bevel_resolution = min(cd.bevel_resolution or bev_res, bev_res)
            if cd.bevel_object is not None:
                # Break cyclic parenting (e.g. Oesophagus <-> Oesophagus-profile) by replacing with clean circular bevel
                if cd.bevel_depth <= 0:
                    bbox = cd.bevel_object.bound_box
                    xs = [pt[0] for pt in bbox]
                    ys = [pt[1] for pt in bbox]
                    approx_r = max(0.002, min(0.018, (max(xs) - min(xs) + max(ys) - min(ys)) * 0.25))
                    cd.bevel_depth = approx_r
                cd.bevel_object = None
            obj.modifiers.clear()

    # Link clean unparented objects into active scene collection
    scene_col = bpy.context.scene.collection
    used_mesh_keys = set()
    export_objs = []
    meta_records = []

    for orig_name, obj in sorted(selected_map.items(), key=lambda kv: kv[0]):
        wmat = world_matrices[orig_name]
        obj.parent = None
        obj.matrix_parent_inverse = Matrix.Identity(4)

        mesh_key, display_name, base_clean = clean_structure_names(orig_name)
        base_mk = mesh_key
        suffix_idx = 2
        while mesh_key in used_mesh_keys:
            mesh_key = f"{base_mk}_{suffix_idx}"
            suffix_idx += 1
        used_mesh_keys.add(mesh_key)

        obj.name = mesh_key
        if obj.data:
            # Make single-user data where needed for modifier / curve conversion
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            obj.data.name = mesh_key

        scene_col.objects.link(obj)
        obj.matrix_world = wmat
        obj.hide_viewport = False
        obj.hide_render = False
        obj.hide_set(False)
        export_objs.append((obj, mesh_key, orig_name, display_name, base_clean))

    bpy.context.view_layer.update()

    # Convert CURVE objects to real MESH objects via evaluated depsgraph
    depsgraph = bpy.context.evaluated_depsgraph_get()
    final_meshes = []
    decimate_ratio = spec["decimate"][quality]

    for obj, mesh_key, orig_name, display_name, base_clean in export_objs:
        if obj.type == "CURVE":
            eval_obj = obj.evaluated_get(depsgraph)
            new_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=False, depsgraph=depsgraph)
            if new_mesh is None or len(new_mesh.polygons) == 0:
                scene_col.objects.unlink(obj)
                continue
            wmat = obj.matrix_world.copy()
            bpy.data.objects.remove(obj, do_unlink=True)
            new_mesh.name = mesh_key
            mesh_obj = bpy.data.objects.new(mesh_key, new_mesh)
            scene_col.objects.link(mesh_obj)
            mesh_obj.matrix_world = wmat
            obj = mesh_obj
        else:
            # Clear heavy modifiers on mesh objects and decimate if large enough
            obj.modifiers.clear()
            poly_count = len(obj.data.polygons)
            if decimate_ratio < 0.98 and poly_count > 140:
                target_ratio = decimate_ratio
                # Protect very small delicate structures from over-decimation
                if poly_count < 450:
                    target_ratio = min(1.0, max(decimate_ratio, 0.45))
                mod = obj.modifiers.new(name="AnatomeX_LOD", type="DECIMATE")
                mod.decimate_type = "COLLAPSE"
                mod.ratio = target_ratio

        # Strip heavy Blender procedural node materials so GLB stays compact & clean
        if obj.data and hasattr(obj.data, "materials"):
            obj.data.materials.clear()
            for poly in obj.data.polygons:
                poly.use_smooth = True

        # Compute bounding box center in world space for metadata & regional grouping
        bbox_world = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        cx = sum(v.x for v in bbox_world) / 8.0
        cy = sum(v.y for v in bbox_world) / 8.0
        cz = sum(v.z for v in bbox_world) / 8.0

        final_meshes.append(obj)
        if extract_meta:
            meta_records.append({
                "mesh_key": mesh_key,
                "mesh_name": mesh_key,
                "orig_name": orig_name,
                "display_name": display_name,
                "base_name": base_clean,
                "system_slug": system_key,
                "region": classify_region((cx, cy, cz), display_name),
                "center": [round(cx, 4), round(cy, 4), round(cz, 4)],
            })

    # Select only final_meshes for GLB export
    bpy.ops.object.select_all(action="DESELECT")
    for m in final_meshes:
        m.select_set(True)
    if final_meshes:
        bpy.context.view_layer.objects.active = final_meshes[0]

    quality_dir = os.path.join(out_dir, quality)
    os.makedirs(quality_dir, exist_ok=True)
    out_glb = os.path.join(quality_dir, f"{system_key}.glb")

    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="NONE",
        export_colors=False,
        export_cameras=False,
        export_lights=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
    )

    size_kb = round(os.path.getsize(out_glb) / 1024.0, 1)
    elapsed = round(time.time() - t0, 1)
    print(f"EXPORT_SUCCESS [{system_key}:{quality}] -> {out_glb} ({size_kb} KB, {len(final_meshes)} meshes, {elapsed}s)")

    if extract_meta and meta_path:
        enrich_and_save_metadata(blend_path, ta2_path, meta_path, system_key, meta_records, all_text_names)


def enrich_and_save_metadata(blend_path, ta2_path, meta_path, system_key, records, all_text_names):
    ta2_map = load_ta2_lookup(ta2_path)

    # Map lowercase text block name -> exact text block name in Startup.blend
    text_lookup = {t.lower().strip().rstrip("'"): t for t in all_text_names}
    needed_texts = set()
    for rec in records:
        cand = rec["base_name"].lower()
        if cand in text_lookup:
            needed_texts.add(text_lookup[cand])
        elif cand.endswith("s") and cand[:-1] in text_lookup:
            needed_texts.add(text_lookup[cand[:-1]])

    if needed_texts:
        with bpy.data.libraries.load(blend_path, link=False) as (data_from, data_to):
            data_to.texts = list(needed_texts)

    loaded_texts = {}
    for t in bpy.data.texts:
        loaded_texts[t.name.lower().strip().rstrip("'")] = t.as_string()

    # Compute spatial neighbors prioritizing same anatomical region & side so thigh bones don't match resting fingers
    for i, rec in enumerate(records):
        c1 = rec["center"]
        reg1 = rec.get("region", "")
        dists = []
        for j, other in enumerate(records):
            if i == j or other["base_name"] == rec["base_name"]:
                continue
            c2 = other["center"]
            d2 = (c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2
            region_penalty = 0 if other.get("region", "") == reg1 else 1
            dists.append((region_penalty, d2, other["display_name"]))
        dists.sort(key=lambda x: (x[0], x[1]))
        seen_rel = []
        for _, _, dname in dists:
            if dname not in seen_rel:
                seen_rel.append(dname)
            if len(seen_rel) >= 4:
                break
        rec["related_parts"] = ", ".join(seen_rel)

        bkey = rec["base_name"].lower()
        ta2_entry = ta2_map.get(bkey) or ta2_map.get(bkey.rstrip("s")) or {}
        rec["ta2_id"] = ta2_entry.get("ta2_id", "")
        rec["latin_name"] = ta2_entry.get("latin", "")

        raw_txt = loaded_texts.get(bkey) or loaded_texts.get(bkey.rstrip("s")) or ""
        summary, source_url = summarize_medical_text(raw_txt)

        rec["location_text"] = f"Found in the {rec['region'].lower()} area as part of the {SYSTEM_SPECS[system_key]['name'].lower()}."
        # Section B Rule 6: NEVER auto-mark entries as verified; every generated entry stays needs_review until checked by an editor.
        rec["review_status"] = "needs_review"
        if summary:
            rec["function_text"] = summary
            rec["source_name"] = "Z-Anatomy / Wikipedia (CC BY-SA) & Terminologia Anatomica (TA2)"
            rec["source_url"] = source_url
        else:
            rec["function_text"] = (
                f"Part of the {SYSTEM_SPECS[system_key]['name'].lower()} in the {rec['region'].lower()} area. "
                "More details are waiting for review."
            )
            rec["source_name"] = "Terminologia Anatomica (TA2) / BodyParts3D-Z-Anatomy"
            rec["source_url"] = ""

    existing = {}
    if os.path.isfile(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8") as f:
                existing = json.load(f)
        except Exception:
            existing = {}

    existing[system_key] = records
    os.makedirs(os.path.dirname(meta_path), exist_ok=True)
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(existing, f, indent=2, ensure_ascii=False)
    verified_cnt = sum(1 for r in records if r["review_status"] == "verified")
    print(f"META_SAVED [{system_key}]: {len(records)} structures ({verified_cnt} verified with source, {len(records) - verified_cnt} marked needs_review)")


def main():
    argv = sys.argv
    args = argv[argv.index("--") + 1:] if "--" in argv else []

    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", required=True)
    parser.add_argument("--ta2", default="")
    parser.add_argument("--out", required=True)
    parser.add_argument("--meta", default="")
    parser.add_argument("--system", required=True)
    parser.add_argument("--quality", default="low,medium,high")
    parser.add_argument("--extract-meta", action="store_true")
    opts = parser.parse_args(args)

    systems = list(SYSTEM_SPECS.keys()) if opts.system == "all" else [s.strip() for s in opts.system.split(",")]
    qualities = [q.strip() for q in opts.quality.split(",")]

    for sys_key in systems:
        if sys_key not in SYSTEM_SPECS:
            raise ValueError(f"Unknown system '{sys_key}'. Valid: {list(SYSTEM_SPECS.keys())}")
        for idx, q in enumerate(qualities):
            do_meta = opts.extract_meta and (idx == 0)
            export_system_quality(opts.blend, opts.ta2, opts.out, opts.meta, sys_key, q, extract_meta=do_meta)


if __name__ == "__main__":
    main()
