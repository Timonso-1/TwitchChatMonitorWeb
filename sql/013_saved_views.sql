-- =====================================================================
-- TwitchPanel - Gespeicherte Ansichten (Favoriten mit Filtern)
--
-- Je Account eine Liste von Panel-Adressen samt Suchparametern. Ohne
-- Fremdschluessel, wie die uebrigen Panel-Tabellen: Beim Loeschen eines
-- Accounts raeumt die Anwendung auf.
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `admin_saved_views` (
  `id`         BIGINT       NOT NULL AUTO_INCREMENT,
  `user_uuid`  CHAR(36)     NOT NULL,
  `name`       VARCHAR(80)  NOT NULL,
  `href`       VARCHAR(300) NOT NULL,
  `created_at` DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_saved_views_user_href` (`user_uuid`, `href`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
