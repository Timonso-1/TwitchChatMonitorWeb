-- =====================================================================
-- TwitchPanel - Vertraute Geraete
--
-- Erlaubt es, den zweiten Faktor an einem bestimmten Browser fuer 7, 21
-- oder 30 Tage zu ueberspringen. Die Regel haengt am Account
-- (`admin_users.totp_trust_days`), das Vertrauen am einzelnen Geraet.
--
-- Hinweis: Das ALTER TABLE ist nicht wiederholbar - MySQL kennt kein
-- "ADD COLUMN IF NOT EXISTS". Beim zweiten Lauf bricht es mit
-- "Duplicate column name" ab, das ist unschaedlich.
-- =====================================================================

SET NAMES utf8mb4;

ALTER TABLE `admin_users`
  ADD COLUMN `totp_trust_days` INT NOT NULL DEFAULT 0 AFTER `totp_confirmed_at`;

CREATE TABLE IF NOT EXISTS `admin_trusted_devices` (
  `id`           BIGINT       NOT NULL AUTO_INCREMENT,
  `user_uuid`    CHAR(36)     NOT NULL,
  -- SHA-256 des Cookie-Tokens. Der Klartext liegt ausschliesslich im Cookie.
  `token_hash`   CHAR(64)     NOT NULL,
  `user_agent`   VARCHAR(255) NULL DEFAULT NULL,
  `ip_address`   VARCHAR(45)  NULL DEFAULT NULL,
  `created_at`   DATETIME     NOT NULL,
  -- Reine Anzeige. Verlaengert die Gueltigkeit bewusst nicht.
  `last_used_at` DATETIME     NOT NULL,
  `expires_at`   DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_trusted_devices_token` (`token_hash`),
  KEY `idx_trusted_devices_user` (`user_uuid`),
  KEY `idx_trusted_devices_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
