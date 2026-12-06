-- =====================================================================
-- TwitchPanel - Markierungen an Zuschauern
--
-- Ergaenzt die Freitext-Notizen um einen filterbaren Zustand je Zuschauer:
-- beobachten, vertraut oder gesperrt.
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `admin_viewer_flags` (
  `id`               BIGINT       NOT NULL AUTO_INCREMENT,
  `viewer_user_id`   VARCHAR(32)  NOT NULL,
  `viewer_user_name` VARCHAR(64)  NOT NULL,
  `flag`             VARCHAR(24)  NOT NULL,
  `note`             VARCHAR(255) NULL DEFAULT NULL,
  `created_by_uuid`  CHAR(36)     NULL DEFAULT NULL,
  `created_by_name`  VARCHAR(96)  NULL DEFAULT NULL,
  `created_at`       DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_viewer_flags_viewer_flag` (`viewer_user_id`, `flag`),
  KEY `idx_viewer_flags_flag` (`flag`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Rechte an die Systemrollen verteilen
-- ---------------------------------------------------------------------

-- Markierungen setzen: Administrator und Moderator pflegen sie im Alltag.
INSERT IGNORE INTO `admin_role_permissions` (`role_uuid`, `permission`)
SELECT `uuid`, 'viewers.flags_manage' FROM `admin_roles` WHERE `key` IN ('admin', 'moderator');

-- Auswertungen (Heatmap, Kohorten, Vergleich, Einnahmen, Raids)
INSERT IGNORE INTO `admin_role_permissions` (`role_uuid`, `permission`)
SELECT `uuid`, 'analytics.view' FROM `admin_roles` WHERE `key` IN ('admin', 'moderator');

-- Risiko- und Spam-Erkennung
INSERT IGNORE INTO `admin_role_permissions` (`role_uuid`, `permission`)
SELECT `uuid`, 'moderation.risk' FROM `admin_roles` WHERE `key` IN ('admin', 'moderator');
