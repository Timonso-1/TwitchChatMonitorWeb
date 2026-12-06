-- =====================================================================
-- TwitchPanel - Browser-Benachrichtigungen (Web Push)
--
-- Je Browser eines Accounts eine Zeile. `endpoint` ist zu lang fuer einen
-- eindeutigen Index; eindeutig ist deshalb sein SHA-256.
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `admin_push_subscriptions` (
  `id`            BIGINT        NOT NULL AUTO_INCREMENT,
  `user_uuid`     CHAR(36)      NOT NULL,
  `endpoint_hash` CHAR(64)      NOT NULL,
  `endpoint`      VARCHAR(1024) NOT NULL,
  `p256dh`        VARCHAR(128)  NOT NULL,
  `auth`          VARCHAR(64)   NOT NULL,
  `user_agent`    VARCHAR(255)  NULL DEFAULT NULL,
  `created_at`    DATETIME      NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_push_subscriptions_endpoint` (`endpoint_hash`),
  KEY `idx_push_subscriptions_user` (`user_uuid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
