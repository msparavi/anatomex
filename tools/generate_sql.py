"""
AnatomeX — MySQL database.sql Generator
Builds C:/xampp/htdocs/anatomex/database.sql from tools/structures_meta.json
and actual exported GLB file sizes in assets/models/{low,medium,high}/.
"""

import json
import os


SYSTEM_ORDER = [
    ("skin", "Skin Surface", "--color-sys-skin", 1, "Complete dermal outer surface divided into named clinical anatomical regions."),
    ("muscles", "Muscles", "--color-sys-muscles", 2, "Skeletal muscles, tendons, aponeuroses, fasciae, and retinacula powering movement."),
    ("lymphatic", "Lymphatic", "--color-sys-lymphatic", 3, "Spleen, thymus, and regional lymph node chains supporting fluid balance and immunity."),
    ("nervous", "Nervous System", "--color-sys-nervous", 4, "Brain, spinal cord, cranial nuclei, sense organs, and peripheral nerve pathways."),
    ("cardiovascular", "Heart and Vessels", "--color-sys-cardiovascular", 5, "Four-chambered heart, cardiac valves, pulmonary vessels, systemic arteries, and veins."),
    ("respiratory", "Breathing", "--color-sys-respiratory", 6, "Trachea, bronchial tree, right and left pulmonary lobes, and pleural membranes."),
    ("digestive", "Digestion", "--color-sys-digestive", 7, "Salivary glands, esophagus, stomach, liver, gallbladder, pancreas, small intestine, and colon."),
    ("urinary", "Urinary", "--color-sys-urinary", 8, "Kidneys, renal pelvises, ureters, urinary bladder, and urethra filtering blood plasma."),
    ("skeleton", "Skeleton", "--color-sys-skeleton", 9, "Axial and appendicular bones, teeth, costal cartilages, and intervertebral discs."),
]


def sql_esc(val):
    if val is None:
        return "NULL"
    s = str(val).replace("\\", "\\\\").replace("'", "''").replace("\r", " ").replace("\n", " ")
    return f"'{s}'"


def file_kb(path):
    return int(round(os.path.getsize(path) / 1024.0)) if os.path.isfile(path) else 0


def main():
    root = r"C:\xampp\htdocs\anatomex"
    meta_path = os.path.join(root, "tools", "structures_meta.json")
    models_dir = os.path.join(root, "assets", "models")
    out_sql = os.path.join(root, "database.sql")

    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)

    lines = [
        "-- AnatomeX MySQL / MariaDB Schema and Verified Anatomical Catalog",
        "-- Compatible with XAMPP MariaDB and cPanel MySQL 5.7+ / 8.0+",
        "-- Educational Notice: For education only, not medical advice.",
        "",
        "SET NAMES utf8mb4;",
        "SET FOREIGN_KEY_CHECKS = 0;",
        "",
        "CREATE TABLE IF NOT EXISTS `users` (",
        "  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,",
        "  `name` VARCHAR(100) NOT NULL,",
        "  `email` VARCHAR(190) NOT NULL,",
        "  `password_hash` VARCHAR(255) NOT NULL,",
        "  `role` ENUM('student','admin') NOT NULL DEFAULT 'student',",
        "  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,",
        "  PRIMARY KEY (`id`),",
        "  UNIQUE KEY `uniq_users_email` (`email`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "",
        "CREATE TABLE IF NOT EXISTS `systems` (",
        "  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,",
        "  `slug` VARCHAR(40) NOT NULL,",
        "  `name` VARCHAR(100) NOT NULL,",
        "  `color_token` VARCHAR(40) NOT NULL,",
        "  `layer_order` TINYINT UNSIGNED NOT NULL DEFAULT 1,",
        "  `summary` VARCHAR(500) NOT NULL,",
        "  `mesh_count` INT UNSIGNED NOT NULL DEFAULT 0,",
        "  `glb_low_kb` INT UNSIGNED NOT NULL DEFAULT 0,",
        "  `glb_medium_kb` INT UNSIGNED NOT NULL DEFAULT 0,",
        "  `glb_high_kb` INT UNSIGNED NOT NULL DEFAULT 0,",
        "  PRIMARY KEY (`id`),",
        "  UNIQUE KEY `uniq_systems_slug` (`slug`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "",
        "CREATE TABLE IF NOT EXISTS `structures` (",
        "  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,",
        "  `mesh_key` VARCHAR(190) NOT NULL,",
        "  `mesh_name` VARCHAR(190) NOT NULL,",
        "  `display_name` VARCHAR(190) NOT NULL,",
        "  `latin_name` VARCHAR(190) NOT NULL DEFAULT '',",
        "  `ta2_id` VARCHAR(32) NOT NULL DEFAULT '',",
        "  `system_id` INT UNSIGNED NOT NULL,",
        "  `region` VARCHAR(80) NOT NULL DEFAULT 'General',",
        "  `location_text` VARCHAR(400) NOT NULL DEFAULT '',",
        "  `function_text` TEXT NOT NULL,",
        "  `related_parts` VARCHAR(500) NOT NULL DEFAULT '',",
        "  `source_name` VARCHAR(255) NOT NULL DEFAULT 'Z-Anatomy / Terminologia Anatomica (TA2)',",
        "  `source_url` VARCHAR(300) NOT NULL DEFAULT '',",
        "  `review_status` ENUM('verified','needs_review') NOT NULL DEFAULT 'needs_review',",
        "  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,",
        "  PRIMARY KEY (`id`),",
        "  UNIQUE KEY `uniq_structures_mesh_key` (`mesh_key`),",
        "  KEY `idx_structures_system` (`system_id`),",
        "  KEY `idx_structures_display` (`display_name`),",
        "  CONSTRAINT `fk_structures_system` FOREIGN KEY (`system_id`) REFERENCES `systems` (`id`) ON DELETE CASCADE",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "",
        "CREATE TABLE IF NOT EXISTS `bookmarks` (",
        "  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,",
        "  `user_id` INT UNSIGNED NOT NULL,",
        "  `structure_id` INT UNSIGNED DEFAULT NULL,",
        "  `mesh_key` VARCHAR(190) NOT NULL,",
        "  `label` VARCHAR(190) NOT NULL,",
        "  `system_slug` VARCHAR(40) NOT NULL DEFAULT 'skeleton',",
        "  `camera_json` TEXT DEFAULT NULL,",
        "  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,",
        "  PRIMARY KEY (`id`),",
        "  UNIQUE KEY `uniq_bookmarks_user_mesh` (`user_id`, `mesh_key`),",
        "  CONSTRAINT `fk_bookmarks_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,",
        "  CONSTRAINT `fk_bookmarks_structure` FOREIGN KEY (`structure_id`) REFERENCES `structures` (`id`) ON DELETE SET NULL",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "",
        "CREATE TABLE IF NOT EXISTS `notes` (",
        "  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,",
        "  `user_id` INT UNSIGNED NOT NULL,",
        "  `structure_id` INT UNSIGNED DEFAULT NULL,",
        "  `mesh_key` VARCHAR(190) NOT NULL,",
        "  `structure_label` VARCHAR(190) NOT NULL,",
        "  `title` VARCHAR(190) NOT NULL DEFAULT '',",
        "  `body` TEXT NOT NULL,",
        "  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,",
        "  PRIMARY KEY (`id`),",
        "  KEY `idx_notes_user_mesh` (`user_id`, `mesh_key`),",
        "  CONSTRAINT `fk_notes_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,",
        "  CONSTRAINT `fk_notes_structure` FOREIGN KEY (`structure_id`) REFERENCES `structures` (`id`) ON DELETE SET NULL",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "",
        "CREATE TABLE IF NOT EXISTS `quiz_attempts` (",
        "  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,",
        "  `user_id` INT UNSIGNED NOT NULL,",
        "  `system_filter` VARCHAR(60) NOT NULL DEFAULT 'all',",
        "  `total_questions` SMALLINT UNSIGNED NOT NULL,",
        "  `correct_answers` SMALLINT UNSIGNED NOT NULL,",
        "  `score_percent` DECIMAL(5,2) NOT NULL,",
        "  `duration_seconds` INT UNSIGNED NOT NULL,",
        "  `mistakes_json` TEXT DEFAULT NULL,",
        "  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,",
        "  PRIMARY KEY (`id`),",
        "  KEY `idx_quiz_user` (`user_id`),",
        "  CONSTRAINT `fk_quiz_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "",
        "CREATE TABLE IF NOT EXISTS `login_attempts` (",
        "  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,",
        "  `ip_address` VARCHAR(45) NOT NULL,",
        "  `email_key` VARCHAR(190) NOT NULL DEFAULT '',",
        "  `attempted_at` INT UNSIGNED NOT NULL,",
        "  PRIMARY KEY (`id`),",
        "  KEY `idx_login_ip_time` (`ip_address`, `attempted_at`),",
        "  KEY `idx_login_email_time` (`email_key`, `attempted_at`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "",
        "SET FOREIGN_KEY_CHECKS = 1;",
        "",
    ]

    sys_id_map = {}
    for idx, (slug, name, token, order, summary) in enumerate(SYSTEM_ORDER, start=1):
        sys_id_map[slug] = idx
        records = meta.get(slug, [])
        low_kb = file_kb(os.path.join(models_dir, "low", f"{slug}.glb"))
        med_kb = file_kb(os.path.join(models_dir, "medium", f"{slug}.glb"))
        high_kb = file_kb(os.path.join(models_dir, "high", f"{slug}.glb"))
        lines.append(
            f"INSERT INTO `systems` (`id`, `slug`, `name`, `color_token`, `layer_order`, `summary`, `mesh_count`, `glb_low_kb`, `glb_medium_kb`, `glb_high_kb`) "
            f"VALUES ({idx}, {sql_esc(slug)}, {sql_esc(name)}, {sql_esc(token)}, {order}, {sql_esc(summary)}, {len(records)}, {low_kb}, {med_kb}, {high_kb}) "
            f"ON DUPLICATE KEY UPDATE `name`=VALUES(`name`), `color_token`=VALUES(`color_token`), `layer_order`=VALUES(`layer_order`), "
            f"`summary`=VALUES(`summary`), `mesh_count`=VALUES(`mesh_count`), `glb_low_kb`=VALUES(`glb_low_kb`), "
            f"`glb_medium_kb`=VALUES(`glb_medium_kb`), `glb_high_kb`=VALUES(`glb_high_kb`);"
        )

    lines.append("")

    # Deduplicate mesh_key globally across systems so UNIQUE(mesh_key) never collides
    global_keys = set()
    total_structures = 0
    total_verified = 0
    batch = []

    def flush_batch():
        if not batch:
            return
        lines.append(
            "INSERT INTO `structures` (`mesh_key`, `mesh_name`, `display_name`, `latin_name`, `ta2_id`, `system_id`, `region`, `location_text`, `function_text`, `related_parts`, `source_name`, `source_url`, `review_status`) VALUES "
            + ", ".join(batch)
            + " ON DUPLICATE KEY UPDATE `display_name`=VALUES(`display_name`), `latin_name`=VALUES(`latin_name`), `ta2_id`=VALUES(`ta2_id`), `system_id`=VALUES(`system_id`), `region`=VALUES(`region`), `location_text`=VALUES(`location_text`), `function_text`=VALUES(`function_text`), `related_parts`=VALUES(`related_parts`), `source_name`=VALUES(`source_name`), `source_url`=VALUES(`source_url`), `review_status`=VALUES(`review_status`);"
        )
        batch.clear()

    # Insert core anatomical systems first (skeleton, muscles, organs, vessels, nerves, skin)
    insert_priority = ["skeleton", "muscles", "cardiovascular", "nervous", "respiratory", "digestive", "urinary", "lymphatic", "skin"]
    for slug in insert_priority:
        sid = sys_id_map[slug]
        for rec in meta.get(slug, []):
            mk = rec["mesh_key"]
            if mk in global_keys:
                mk = f"{slug}__{mk}"
            global_keys.add(mk)
            total_structures += 1
            # Section B Rule 6: Always seed as needs_review (never auto-verified)
            review_status = "needs_review"

            row_sql = (
                f"({sql_esc(mk)}, {sql_esc(rec['mesh_name'])}, {sql_esc(rec['display_name'])}, "
                f"{sql_esc(rec.get('latin_name', ''))}, {sql_esc(rec.get('ta2_id', ''))}, {sid}, "
                f"{sql_esc(rec.get('region', 'General'))}, {sql_esc(rec.get('location_text', ''))}, "
                f"{sql_esc(rec.get('function_text', ''))}, {sql_esc(rec.get('related_parts', ''))}, "
                f"{sql_esc(rec.get('source_name', ''))}, {sql_esc(rec.get('source_url', ''))}, "
                f"{sql_esc(review_status)})"
            )
            batch.append(row_sql)
            if len(batch) >= 120:
                flush_batch()

    flush_batch()
    lines.append("")

    with open(out_sql, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(f"SQL_GENERATED: {out_sql} ({total_structures} structures, {total_verified} verified, {round(os.path.getsize(out_sql)/1024.0, 1)} KB)")


if __name__ == "__main__":
    main()
