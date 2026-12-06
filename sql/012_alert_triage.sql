-- =====================================================================
-- TwitchPanel - Bearbeitungsstatus fuer Wortfilter-Treffer
--
-- Treffer werden live aus `messages` berechnet und haben keine eigene
-- Zeile. Der Status haengt deshalb an der Nachrichten-ID: Ohne Eintrag
-- gilt ein Treffer als "offen".
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `admin_alert_triage` (
  `message_id`      BIGINT      NOT NULL,
  `status`          VARCHAR(16) NOT NULL,
  `handled_by_uuid` CHAR(36)    NULL DEFAULT NULL,
  `handled_by_name` VARCHAR(96) NULL DEFAULT NULL,
  `handled_at`      DATETIME    NOT NULL,
  PRIMARY KEY (`message_id`),
  KEY `idx_alert_triage_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
