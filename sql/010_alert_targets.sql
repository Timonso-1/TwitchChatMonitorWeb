-- =====================================================================
-- TwitchPanel - Alarmziele fuer Wortfilter-Treffer
--
-- Loest die einzelne Umgebungsvariable WATCHLIST_WEBHOOK_URL ab. Ziele
-- werden im Panel gepflegt, koennen auf einen Channel eingegrenzt werden
-- und loesen ab einer waehlbaren Stufe aus. Die Variable bleibt als
-- Rueckfallebene bestehen, solange kein Ziel angelegt ist.
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `admin_alert_targets` (
  `id`              BIGINT       NOT NULL AUTO_INCREMENT,
  `name`            VARCHAR(96)  NOT NULL,
  `kind`            VARCHAR(16)  NOT NULL DEFAULT 'discord',
  `url`             VARCHAR(512) NOT NULL,
  `min_severity`    VARCHAR(16)  NOT NULL DEFAULT 'critical',
  `channel_uuid`    CHAR(36)     NULL DEFAULT NULL,
  `active`          TINYINT(1)   NOT NULL DEFAULT 1,
  `last_sent_at`    DATETIME     NULL DEFAULT NULL,
  `last_error`      VARCHAR(255) NULL DEFAULT NULL,
  `created_by_uuid` CHAR(36)     NULL DEFAULT NULL,
  `created_by_name` VARCHAR(96)  NULL DEFAULT NULL,
  `created_at`      DATETIME     NOT NULL,
  `updated_at`      DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_alert_targets_active` (`active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Der eindeutige Schluessel aus Ziel und Nachricht verhindert, dass ein
-- Neustart dieselben Treffer ein zweites Mal meldet.
CREATE TABLE IF NOT EXISTS `admin_alert_deliveries` (
  `id`             BIGINT       NOT NULL AUTO_INCREMENT,
  `target_id`      BIGINT       NOT NULL,
  `message_row_id` BIGINT       NOT NULL,
  `channel_name`   VARCHAR(64)  NOT NULL,
  `user_name`      VARCHAR(64)  NOT NULL,
  `severity`       VARCHAR(16)  NOT NULL,
  `terms`          VARCHAR(255) NOT NULL,
  `status`         VARCHAR(16)  NOT NULL,
  `error`          VARCHAR(255) NULL DEFAULT NULL,
  `created_at`     DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_alert_deliveries_target_message` (`target_id`, `message_row_id`),
  KEY `idx_alert_deliveries_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Rechte an die Systemrollen verteilen
-- ---------------------------------------------------------------------

INSERT IGNORE INTO `admin_role_permissions` (`role_uuid`, `permission`)
SELECT `uuid`, 'watchlist.alerts' FROM `admin_roles` WHERE `key` IN ('admin', 'moderator');
