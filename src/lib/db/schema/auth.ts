import { relations } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  datetime,
  index,
  int,
  json,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/**
 * Panel-eigene Tabellen für Authentifizierung, Rollen und Auditierung.
 * Bewusst mit Präfix `admin_`, damit es keine Kollision mit den Twitch-Tabellen gibt.
 */

export const adminUsers = mysqlTable(
  "admin_users",
  {
    uuid: char("uuid", { length: 36 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    username: varchar("username", { length: 64 }).notNull(),
    displayName: varchar("display_name", { length: 96 }),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    /** AES-256-GCM verschlüsseltes TOTP-Secret (Format: iv:tag:ciphertext, base64url). */
    totpSecret: varchar("totp_secret", { length: 512 }),
    totpEnabled: boolean("totp_enabled").notNull().default(false),
    totpConfirmedAt: datetime("totp_confirmed_at"),
    /** 0 = bei jeder Anmeldung nach 2FA fragen, sonst 7, 21 oder 30 Tage. */
    totpTrustDays: int("totp_trust_days").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    failedLoginAttempts: int("failed_login_attempts").notNull().default(0),
    lockedUntil: datetime("locked_until"),
    lastLoginAt: datetime("last_login_at"),
    lastLoginIp: varchar("last_login_ip", { length: 45 }),
    passwordChangedAt: datetime("password_changed_at"),

    /** Verknüpfter Twitch-Account – Grundlage für Avatar und Anzeigename. */
    twitchUserId: varchar("twitch_user_id", { length: 32 }),
    twitchLogin: varchar("twitch_login", { length: 64 }),
    twitchDisplayName: varchar("twitch_display_name", { length: 64 }),
    twitchProfileImageUrl: varchar("twitch_profile_image_url", { length: 512 }),
    twitchLinkedAt: datetime("twitch_linked_at"),
    createdAt: datetime("created_at").notNull(),
    updatedAt: datetime("updated_at").notNull(),
    createdByUuid: char("created_by_uuid", { length: 36 }),
  },
  (table) => [
    primaryKey({ columns: [table.uuid] }),
    uniqueIndex("uq_admin_users_email").on(table.email),
    uniqueIndex("uq_admin_users_username").on(table.username),
    // Ein Twitch-Account darf nur zu genau einem Panel-Account gehören.
    uniqueIndex("uq_admin_users_twitch").on(table.twitchUserId),
    index("idx_admin_users_active").on(table.isActive),
  ],
);

export const adminRoles = mysqlTable(
  "admin_roles",
  {
    uuid: char("uuid", { length: 36 }).notNull(),
    /** Technischer Schlüssel, z. B. "superadmin". Unveränderlich bei Systemrollen. */
    key: varchar("key", { length: 64 }).notNull(),
    name: varchar("name", { length: 96 }).notNull(),
    description: varchar("description", { length: 255 }),
    /** Höhere Zahl = mächtigere Rolle. Verhindert Rechte-Eskalation nach oben. */
    priority: int("priority").notNull().default(0),
    color: varchar("color", { length: 16 }).notNull().default("#8b5cf6"),
    /** Systemrollen können nicht gelöscht werden. */
    isSystem: boolean("is_system").notNull().default(false),
    createdAt: datetime("created_at").notNull(),
    updatedAt: datetime("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uuid] }),
    uniqueIndex("uq_admin_roles_key").on(table.key),
    index("idx_admin_roles_priority").on(table.priority),
  ],
);

export const adminRolePermissions = mysqlTable(
  "admin_role_permissions",
  {
    roleUuid: char("role_uuid", { length: 36 }).notNull(),
    permission: varchar("permission", { length: 64 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.roleUuid, table.permission] }),
    index("idx_role_permissions_permission").on(table.permission),
  ],
);

export const adminUserRoles = mysqlTable(
  "admin_user_roles",
  {
    userUuid: char("user_uuid", { length: 36 }).notNull(),
    roleUuid: char("role_uuid", { length: 36 }).notNull(),
    assignedAt: datetime("assigned_at").notNull(),
    assignedByUuid: char("assigned_by_uuid", { length: 36 }),
  },
  (table) => [
    primaryKey({ columns: [table.userUuid, table.roleUuid] }),
    index("idx_user_roles_role").on(table.roleUuid),
  ],
);

export const adminSessions = mysqlTable(
  "admin_sessions",
  {
    /** SHA-256-Hash des Session-Tokens. Das Klartext-Token liegt nur im Cookie. */
    id: char("id", { length: 64 }).notNull(),
    userUuid: char("user_uuid", { length: 36 }).notNull(),
    /** false, solange der 2FA-Schritt noch aussteht. */
    twoFactorVerified: boolean("two_factor_verified").notNull().default(false),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: datetime("created_at").notNull(),
    lastActiveAt: datetime("last_active_at").notNull(),
    expiresAt: datetime("expires_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index("idx_admin_sessions_user").on(table.userUuid),
    index("idx_admin_sessions_expires").on(table.expiresAt),
  ],
);

/**
 * Browser, an denen der zweite Faktor fuer eine begrenzte Zeit entfaellt.
 *
 * Aufgebaut wie `admin_sessions`: In der Datenbank steht nur der SHA-256-Hash
 * des Tokens, der Klartext liegt im Cookie `tp_trusted_device`. Massgeblich ist
 * allein `expires_at` - anders als bei der Session wird es nie verlaengert,
 * sonst waeren "30 Tage" bei taeglicher Nutzung unbegrenzt.
 */
export const adminTrustedDevices = mysqlTable(
  "admin_trusted_devices",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    userUuid: char("user_uuid", { length: 36 }).notNull(),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    userAgent: varchar("user_agent", { length: 255 }),
    ipAddress: varchar("ip_address", { length: 45 }),
    createdAt: datetime("created_at").notNull(),
    /** Reine Anzeige - verlaengert die Gueltigkeit nicht. */
    lastUsedAt: datetime("last_used_at").notNull(),
    expiresAt: datetime("expires_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex("uq_trusted_devices_token").on(table.tokenHash),
    index("idx_trusted_devices_user").on(table.userUuid),
    index("idx_trusted_devices_expires").on(table.expiresAt),
  ],
);

export const adminRecoveryCodes = mysqlTable(
  "admin_recovery_codes",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    userUuid: char("user_uuid", { length: 36 }).notNull(),
    /** SHA-256-Hash des Recovery-Codes. */
    codeHash: char("code_hash", { length: 64 }).notNull(),
    usedAt: datetime("used_at"),
    createdAt: datetime("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index("idx_recovery_codes_user").on(table.userUuid),
    uniqueIndex("uq_recovery_codes_hash").on(table.codeHash),
  ],
);

/**
 * Interne Notizen zu Twitch-Zuschauern.
 * Bezug über die Twitch-User-ID, damit Notizen auch dann erhalten bleiben,
 * wenn der Nutzer seinen Namen ändert.
 */
export const adminViewerNotes = mysqlTable(
  "admin_viewer_notes",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    /** Twitch-User-ID (entspricht users.user_id). */
    viewerUserId: varchar("viewer_user_id", { length: 32 }).notNull(),
    /** Denormalisiert, damit die Notiz auch nach Namensänderung zuordenbar bleibt. */
    viewerUserName: varchar("viewer_user_name", { length: 64 }),
    content: text("content").notNull(),
    /** "info" | "warning" | "critical" */
    severity: varchar("severity", { length: 16 }).notNull().default("info"),
    /** Angeheftete Notizen erscheinen ganz oben. */
    pinned: boolean("pinned").notNull().default(false),
    authorUuid: char("author_uuid", { length: 36 }),
    authorName: varchar("author_name", { length: 96 }).notNull(),
    createdAt: datetime("created_at").notNull(),
    updatedAt: datetime("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index("idx_viewer_notes_viewer").on(table.viewerUserId),
    index("idx_viewer_notes_created").on(table.createdAt),
  ],
);

/**
 * Zwischenspeicher für Profildaten aus der Twitch-Helix-API.
 * Vermeidet, dass bei jedem Seitenaufruf erneut angefragt wird.
 */
export const adminViewerProfiles = mysqlTable(
  "admin_viewer_profiles",
  {
    /** Twitch-User-ID (entspricht users.user_id). */
    userId: varchar("user_id", { length: 32 }).notNull(),
    login: varchar("login", { length: 64 }),
    displayName: varchar("display_name", { length: 64 }),
    profileImageUrl: varchar("profile_image_url", { length: 512 }),
    offlineImageUrl: varchar("offline_image_url", { length: 512 }),
    description: text("description"),
    broadcasterType: varchar("broadcaster_type", { length: 24 }),
    twitchCreatedAt: datetime("twitch_created_at"),
    /** Zeitpunkt des letzten erfolgreichen Abrufs. */
    fetchedAt: datetime("fetched_at").notNull(),
    /** true, wenn die API den Account nicht mehr kennt (gelöscht oder gesperrt). */
    notFound: boolean("not_found").notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.userId] }),
    index("idx_viewer_profiles_fetched").on(table.fetchedAt),
  ],
);

/**
 * Beobachtete Begriffe. Nachrichten, die darauf passen, werden im Panel
 * hervorgehoben und in der Trefferliste gesammelt.
 */
export const adminWatchTerms = mysqlTable(
  "admin_watch_terms",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    /** Der gesuchte Begriff bzw. das Muster. */
    term: varchar("term", { length: 255 }).notNull(),
    /** "contains" | "word" | "regex" */
    matchType: varchar("match_type", { length: 16 }).notNull().default("contains"),
    /** "info" | "warning" | "critical" */
    severity: varchar("severity", { length: 16 }).notNull().default("warning"),
    caseSensitive: boolean("case_sensitive").notNull().default(false),
    active: boolean("active").notNull().default(true),
    /** Optionale Begründung für das Team. */
    note: varchar("note", { length: 255 }),
    /** Nur diesen Channel überwachen; leer = alle. */
    channelUuid: char("channel_uuid", { length: 36 }),
    createdByUuid: char("created_by_uuid", { length: 36 }),
    createdByName: varchar("created_by_name", { length: 96 }),
    createdAt: datetime("created_at").notNull(),
    updatedAt: datetime("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index("idx_watch_terms_active").on(table.active),
    uniqueIndex("uq_watch_terms_term").on(table.term, table.matchType, table.channelUuid),
  ],
);

/**
 * Farbige Markierungen an Zuschauern ("beobachten", "vertraut", "gesperrt").
 *
 * Bewusst getrennt von den Notizen: Eine Markierung ist ein einzelner Zustand,
 * nach dem sich Listen filtern lassen. Eine Notiz ist Fliesstext und beantwortet
 * die Frage nach dem Warum. Die zulaessigen Schluessel stehen in `lib/viewer-flags.ts`.
 */
export const adminViewerFlags = mysqlTable(
  "admin_viewer_flags",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    viewerUserId: varchar("viewer_user_id", { length: 32 }).notNull(),
    /** Denormalisiert, damit Listen ohne Join auf `users` auskommen. */
    viewerUserName: varchar("viewer_user_name", { length: 64 }).notNull(),
    /** "watch" | "trusted" | "blocked" – siehe VIEWER_FLAGS. */
    flag: varchar("flag", { length: 24 }).notNull(),
    /** Kurze Begruendung, optional. */
    note: varchar("note", { length: 255 }),
    createdByUuid: char("created_by_uuid", { length: 36 }),
    createdByName: varchar("created_by_name", { length: 96 }),
    createdAt: datetime("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    // Eine Markierung je Art und Zuschauer – doppelte Vergabe ist kein neuer Zustand.
    uniqueIndex("uq_viewer_flags_viewer_flag").on(table.viewerUserId, table.flag),
    index("idx_viewer_flags_flag").on(table.flag),
  ],
);

/**
 * Ziele, an die Wortfilter-Treffer gemeldet werden.
 *
 * Loest die einzelne Umgebungsvariable `WATCHLIST_WEBHOOK_URL` ab: Ziele lassen
 * sich hier im Panel pflegen, auf einen Channel eingrenzen und ab einer
 * gewaehlten Stufe ausloesen. Die Variable bleibt als Rueckfallebene bestehen.
 */
export const adminAlertTargets = mysqlTable(
  "admin_alert_targets",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    name: varchar("name", { length: 96 }).notNull(),
    /** "discord" | "webhook" – bestimmt das Format der Nutzlast. */
    kind: varchar("kind", { length: 16 }).notNull().default("discord"),
    url: varchar("url", { length: 512 }).notNull(),
    /** Meldet erst ab dieser Stufe: "info" | "warning" | "critical". */
    minSeverity: varchar("min_severity", { length: 16 }).notNull().default("critical"),
    /** Nur Treffer aus diesem Channel; leer = alle. */
    channelUuid: char("channel_uuid", { length: 36 }),
    active: boolean("active").notNull().default(true),
    /** Zeitpunkt und Ergebnis der letzten Zustellung – fuer die Statusanzeige. */
    lastSentAt: datetime("last_sent_at"),
    lastError: varchar("last_error", { length: 255 }),
    createdByUuid: char("created_by_uuid", { length: 36 }),
    createdByName: varchar("created_by_name", { length: 96 }),
    createdAt: datetime("created_at").notNull(),
    updatedAt: datetime("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.id] }), index("idx_alert_targets_active").on(table.active)],
);

/**
 * Protokoll der verschickten Alarme.
 *
 * Zwei Aufgaben: Es beantwortet die Frage "ist das rausgegangen?" und
 * verhindert ueber den eindeutigen Schluessel, dass dieselbe Nachricht nach
 * einem Neustart ein zweites Mal gemeldet wird.
 */
export const adminAlertDeliveries = mysqlTable(
  "admin_alert_deliveries",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    targetId: bigint("target_id", { mode: "number" }).notNull(),
    /** Zeilen-ID aus `messages`, nicht die Twitch-Nachrichten-ID. */
    messageRowId: bigint("message_row_id", { mode: "number" }).notNull(),
    channelName: varchar("channel_name", { length: 64 }).notNull(),
    userName: varchar("user_name", { length: 64 }).notNull(),
    severity: varchar("severity", { length: 16 }).notNull(),
    /** Getroffene Begriffe, kommasepariert – reicht fuer die Anzeige. */
    terms: varchar("terms", { length: 255 }).notNull(),
    /** "sent" | "failed" */
    status: varchar("status", { length: 16 }).notNull(),
    error: varchar("error", { length: 255 }),
    createdAt: datetime("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex("uq_alert_deliveries_target_message").on(table.targetId, table.messageRowId),
    index("idx_alert_deliveries_created").on(table.createdAt),
  ],
);

export const adminAuditLog = mysqlTable(
  "admin_audit_log",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    actorUuid: char("actor_uuid", { length: 36 }),
    actorName: varchar("actor_name", { length: 96 }),
    action: varchar("action", { length: 64 }).notNull(),
    targetType: varchar("target_type", { length: 32 }),
    targetId: varchar("target_id", { length: 96 }),
    targetLabel: varchar("target_label", { length: 128 }),
    metadata: json("metadata"),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: varchar("user_agent", { length: 255 }),
    /** "success" | "failure" */
    outcome: varchar("outcome", { length: 16 }).notNull().default("success"),
    note: text("note"),
    createdAt: datetime("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    index("idx_audit_created").on(table.createdAt),
    index("idx_audit_actor").on(table.actorUuid),
    index("idx_audit_action").on(table.action),
  ],
);

export const adminUsersRelations = relations(adminUsers, ({ many }) => ({
  userRoles: many(adminUserRoles),
  sessions: many(adminSessions),
  recoveryCodes: many(adminRecoveryCodes),
}));

export const adminRolesRelations = relations(adminRoles, ({ many }) => ({
  permissions: many(adminRolePermissions),
  userRoles: many(adminUserRoles),
}));

export const adminUserRolesRelations = relations(adminUserRoles, ({ one }) => ({
  user: one(adminUsers, {
    fields: [adminUserRoles.userUuid],
    references: [adminUsers.uuid],
  }),
  role: one(adminRoles, {
    fields: [adminUserRoles.roleUuid],
    references: [adminRoles.uuid],
  }),
}));

export const adminRolePermissionsRelations = relations(adminRolePermissions, ({ one }) => ({
  role: one(adminRoles, {
    fields: [adminRolePermissions.roleUuid],
    references: [adminRoles.uuid],
  }),
}));

export const adminSessionsRelations = relations(adminSessions, ({ one }) => ({
  user: one(adminUsers, {
    fields: [adminSessions.userUuid],
    references: [adminUsers.uuid],
  }),
}));

export type AdminUser = typeof adminUsers.$inferSelect;
export type NewAdminUser = typeof adminUsers.$inferInsert;
export type AdminRole = typeof adminRoles.$inferSelect;
export type NewAdminRole = typeof adminRoles.$inferInsert;
export type AdminSession = typeof adminSessions.$inferSelect;
export type AdminAuditEntry = typeof adminAuditLog.$inferSelect;
export type ViewerNote = typeof adminViewerNotes.$inferSelect;
export type NewViewerNote = typeof adminViewerNotes.$inferInsert;
export type ViewerProfile = typeof adminViewerProfiles.$inferSelect;
export type WatchTerm = typeof adminWatchTerms.$inferSelect;
export type NewWatchTerm = typeof adminWatchTerms.$inferInsert;

/**
 * Bearbeitungsstatus von Wortfilter-Treffern, verknuepft ueber die Nachrichten-ID.
 * Ein Treffer ohne Zeile ist offen; siehe lib/alert-triage.ts.
 */
export const adminAlertTriage = mysqlTable(
  "admin_alert_triage",
  {
    messageId: bigint("message_id", { mode: "number" }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    handledByUuid: char("handled_by_uuid", { length: 36 }),
    handledByName: varchar("handled_by_name", { length: 96 }),
    handledAt: datetime("handled_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.messageId] }), index("idx_alert_triage_status").on(table.status)],
);

/** Gespeicherte Ansichten (Favoriten samt Filtern) je Account; siehe lib/saved-views.ts. */
export const adminSavedViews = mysqlTable(
  "admin_saved_views",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    userUuid: char("user_uuid", { length: 36 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    href: varchar("href", { length: 300 }).notNull(),
    createdAt: datetime("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.id] }), uniqueIndex("uq_saved_views_user_href").on(table.userUuid, table.href)],
);

/** Browser-Anmeldungen fuer Web Push; siehe lib/push.ts. */
export const adminPushSubscriptions = mysqlTable(
  "admin_push_subscriptions",
  {
    id: bigint("id", { mode: "number" }).autoincrement().notNull(),
    userUuid: char("user_uuid", { length: 36 }).notNull(),
    /** SHA-256 des Endpunkts - der Endpunkt selbst ist fuer einen Index zu lang. */
    endpointHash: char("endpoint_hash", { length: 64 }).notNull(),
    endpoint: varchar("endpoint", { length: 1024 }).notNull(),
    p256dh: varchar("p256dh", { length: 128 }).notNull(),
    auth: varchar("auth", { length: 64 }).notNull(),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: datetime("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.id] }),
    uniqueIndex("uq_push_subscriptions_endpoint").on(table.endpointHash),
    index("idx_push_subscriptions_user").on(table.userUuid),
  ],
);

export type PushSubscriptionRow = typeof adminPushSubscriptions.$inferSelect;
export type SavedView =typeof adminSavedViews.$inferSelect;
export type AlertTriage =typeof adminAlertTriage.$inferSelect;
export type ViewerFlagRow = typeof adminViewerFlags.$inferSelect;
export type NewViewerFlagRow = typeof adminViewerFlags.$inferInsert;
export type AlertTarget = typeof adminAlertTargets.$inferSelect;
export type NewAlertTarget = typeof adminAlertTargets.$inferInsert;
export type AlertDelivery = typeof adminAlertDeliveries.$inferSelect;
export type TrustedDevice = typeof adminTrustedDevices.$inferSelect;
export type NewTrustedDevice = typeof adminTrustedDevices.$inferInsert;
