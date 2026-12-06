import "dotenv/config";
import { randomUUID } from "node:crypto";
import { pool } from "../src/lib/db";

/**
 * Fuellt eine LOKALE Entwicklungsdatenbank mit erfundenen Chat-, Event- und
 * Moderationsdaten, damit Dashboard, Analytics, Risk und Spam etwas zeigen.
 *
 * Schutz: laeuft nur gegen localhost bzw. den Compose-Dienst `db` und nur,
 * solange `channels` leer ist. Zum Neufuellen: `docker compose down -v`.
 *
 * Aufruf: npm run seed:demo
 */

const SAFE_HOSTS = new Set(["127.0.0.1", "localhost", "db"]);
const DAYS = 45;
/** Vervielfacht das Chat-Aufkommen, um Auswertungen mit grossen Tabellen zu pruefen (DEMO_SCALE=80 ergibt rund 600.000 Nachrichten). */
const SCALE = Math.max(1, Number(process.env.DEMO_SCALE ?? 1));

/** Deterministischer Zufall, damit zwei Laeufe dieselben Daten ergeben. */
let state = 20260806;
function rand(): number {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
}
const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;

const CHANNELS = ["pixelpilot", "nightowl_tv", "cozycorner"];

const CHATTERS = Array.from({ length: 120 }, (_, i) => ({
  id: String(100000 + i),
  name: `viewer_${String(i + 1).padStart(3, "0")}`,
  mod: i < 3,
  sub: i % 4 === 0,
  vip: i % 17 === 0,
}));

const PHRASES = [
  "hello chat", "lol", "LUL that was great", "gg", "first time here, love the stream",
  "can someone explain the rules?", "what game is this?", "nice play!", "KEKW", "o7",
  "good evening everyone", "brb getting snacks", "that boss is so hard", "clip it!",
  "!discord", "pog", "this music slaps", "how long have you been streaming?",
];
const SPAM = [
  "BUY FOLLOWERS cheap at best-viewers.example", "FREE SKINS http://free-skins.example/claim",
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "!!!!! WIN A GIFT CARD !!!!! http://gift.example",
];

type Row = (string | number | Date | null)[];

async function insertChunks(sql: string, rows: Row[], size = 500): Promise<void> {
  for (let i = 0; i < rows.length; i += size) {
    await pool.query(sql, [rows.slice(i, i + size)]);
  }
}

async function main(): Promise<void> {
  const host = process.env.DB_HOST ?? "";
  if (!SAFE_HOSTS.has(host) || process.env.DB_PORT === "13306") {
    throw new Error(`Abbruch: DB_HOST=${host}:${process.env.DB_PORT} sieht nicht nach der lokalen Docker-DB aus.`);
  }

  const [existing] = await pool.query("SELECT COUNT(*) AS n FROM channels");
  if (Number((existing as { n: number }[])[0]?.n) > 0) {
    throw new Error("Abbruch: `channels` ist nicht leer. Erst `docker compose down -v` ausfuehren.");
  }

  const now = new Date();
  const start = now.getTime() - DAYS * 86_400_000;
  const channels = CHANNELS.map((name, i) => ({ uuid: randomUUID(), id: String(900000 + i), name }));

  await insertChunks(
    "INSERT INTO channels (uuid, broadcaster_id, name, active, created_at, updated_at) VALUES ?",
    channels.map((c) => [c.uuid, c.id, c.name, 1, new Date(start), now]),
  );

  const messages: Row[] = [];
  const events: Row[] = [];
  const mods: Row[] = [];
  const recent = new Map<string, string[]>();
  const stats = new Map<string, { first: Date; last: Date; count: number }>();

  for (let d = 0; d < DAYS; d++) {
    for (const ch of channels) {
      // Abends mehr Betrieb, am Wochenende etwas mehr.
      const dayStart = start + d * 86_400_000;
      const weekend = [0, 6].includes(new Date(dayStart).getUTCDay());
      const count = Math.floor((30 + rand() * 40) * (weekend ? 1.5 : 1) * SCALE);

      for (let m = 0; m < count; m++) {
        const hour = Math.min(23, Math.floor(14 + rand() * rand() * 12));
        const at = new Date(dayStart + hour * 3_600_000 + Math.floor(rand() * 3_600_000));
        if (at > now) continue;

        const isSpam = rand() < 0.02;
        const chatter = isSpam ? CHATTERS[100 + Math.floor(rand() * 20)]! : pick(CHATTERS.slice(0, 100));
        const content = isSpam ? pick(SPAM) : pick(PHRASES);
        const bits = !isSpam && rand() < 0.01 ? 100 * (1 + Math.floor(rand() * 5)) : 0;
        const messageId = randomUUID();
        const earlier = recent.get(ch.uuid) ?? [];
        const replyTo = !isSpam && earlier.length > 10 && rand() < 0.12 ? pick(earlier.slice(-40)) : null;
        earlier.push(messageId);
        recent.set(ch.uuid, earlier);

        messages.push([
          ch.uuid, ch.id, ch.name, chatter.id, chatter.name, chatter.name,
          chatter.mod ? 1 : 0, chatter.sub ? 1 : 0, chatter.vip ? 1 : 0, 0, 0,
          rand() < 0.03 ? 1 : 0, 0, null, null, null, bits, content, null, replyTo, messageId, at,
        ]);

        const s = stats.get(chatter.id);
        if (s) {
          s.count++;
          if (at < s.first) s.first = at;
          if (at > s.last) s.last = at;
        } else {
          stats.set(chatter.id, { first: at, last: at, count: 1 });
        }

        if (isSpam && rand() < 0.6) {
          const action = rand() < 0.5 ? "delete" : rand() < 0.5 ? "timeout" : "ban";
          mods.push([
            ch.uuid, ch.id, ch.name, action, chatter.id, chatter.name,
            action === "timeout" ? 600 : null, action === "delete" ? null : "spam",
            action === "delete" ? messageId : null, action === "delete" ? content : null,
            new Date(at.getTime() + 20_000),
          ]);
        }
      }

      // Ein paar Abos und Geschenke pro Tag, gelegentlich ein Raid.
      for (let e = 0; e < Math.floor(rand() * 6); e++) {
        const type = pick(["subscription", "resub", "resub", "subgift", "submysterygift"] as const);
        const who = pick(CHATTERS);
        const gifts = type === "submysterygift" ? 1 + Math.floor(rand() * 10) : type === "subgift" ? 1 : null;
        events.push([
          ch.uuid, ch.id, ch.name, type, who.id, who.name,
          type === "subgift" ? pick(CHATTERS).name : null, pick(["1000", "1000", "2000", "3000"]),
          type === "resub" ? 2 + Math.floor(rand() * 24) : 1, gifts, null, null,
          new Date(dayStart + Math.floor((14 + rand() * 10) * 3_600_000)),
        ]);
      }
      if (rand() < 0.08) {
        events.push([
          ch.uuid, ch.id, ch.name, "raid", String(700000 + Math.floor(rand() * 50)),
          pick(["bigstreamer", "friendlyraiders", "lateshow_live"]), null, null, null, null,
          10 + Math.floor(rand() * 400), null, new Date(dayStart + 20 * 3_600_000),
        ]);
      }
    }
  }

  await insertChunks(
    `INSERT INTO messages (channel_uuid, channel_id, channel_name, user_id, user_name, display_name,
       is_mod, is_subscriber, is_vip, is_broadcaster, is_turbo, is_first_message, is_action,
       badges, badge_info, color, bits, content, emotes, reply_to_message_id, message_id, received_at) VALUES ?`,
    messages,
  );
  await insertChunks(
    `INSERT INTO events (channel_uuid, channel_id, channel_name, event_type, user_id, user_name,
       gifted_by_name, sub_tier, months, gift_count, viewer_count, message, occurred_at) VALUES ?`,
    events,
  );
  await insertChunks(
    `INSERT INTO moderation_actions (channel_uuid, channel_id, channel_name, action, target_user_id,
       target_user_name, duration_seconds, reason, deleted_message_id, deleted_message_content, occurred_at) VALUES ?`,
    mods,
  );
  await insertChunks(
    "INSERT INTO users (user_id, user_name, display_name, first_seen_at, last_seen_at, message_count) VALUES ?",
    CHATTERS.filter((c) => stats.has(c.id)).map((c) => {
      const s = stats.get(c.id)!;
      return [c.id, c.name, c.name, s.first, s.last, s.count];
    }),
  );

  console.log(
    `Demo-Daten angelegt: ${channels.length} Channels, ${messages.length} Nachrichten, ` +
      `${events.length} Events, ${mods.length} Moderationsaktionen.`,
  );
  await pool.end();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
