"""
AnatomeX — Zero-Depsgraph Library Inspector for Z-Anatomy Startup.blend
Uses bpy.data.libraries.load() to inspect collections, objects, materials, and texts
in < 1 second without evaluating full-scene curve bevels in memory.
"""

import json
import os
import sys
import bpy


def main():
    argv = sys.argv
    args = argv[argv.index("--") + 1:]
    blend_path = args[0]
    out_json = args[1]

    with bpy.data.libraries.load(blend_path, link=False) as (data_from, data_to):
        all_collections = list(data_from.collections)
        all_objects = list(data_from.objects)
        all_meshes = list(data_from.meshes)
        all_curves = list(data_from.curves)
        all_materials = list(data_from.materials)
        all_texts = list(data_from.texts)
        # Load only the collection hierarchy metadata? Wait: loading texts is tiny (<5 MB), let's load sample texts!
        data_to.texts = all_texts[:40]

    sample_texts = []
    for t in bpy.data.texts:
        if t.name in all_texts[:40]:
            s = t.as_string()
            sample_texts.append({
                "name": t.name,
                "length": len(s),
                "preview": s[:250].replace("\r", " ")
            })

    report = {
        "collections_count": len(all_collections),
        "collections": all_collections,
        "objects_count": len(all_objects),
        "sample_objects": all_objects[:80],
        "meshes_count": len(all_meshes),
        "curves_count": len(all_curves),
        "materials_count": len(all_materials),
        "materials": all_materials[:80],
        "texts_count": len(all_texts),
        "sample_text_names": all_texts[:80],
        "sample_texts": sample_texts,
    }

    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    print(f"LIB_INSPECT_OK: {len(all_collections)} collections, {len(all_objects)} objects ({len(all_meshes)} meshes, {len(all_curves)} curves), {len(all_texts)} texts")
    print("Top collections:")
    for c in all_collections[:60]:
        print("  -", c)


if __name__ == "__main__":
    main()
