import crypto from 'node:crypto';
import type { Pool } from '../shared/db';

/**
 * The console says a hold out loud. A browser without an Arabic voice asks the
 * server for the sentence instead, and the server speaks it with an Egyptian
 * Arabic neural voice.
 *
 * The voice comes from the `tts` service (Edge TTS, ar-EG-SalmaNeural), not
 * from Polly: Polly's only Arabic voice is Zeina, which reads Egyptian text in
 * Modern Standard Arabic, and it needs an IAM grant this deployment does not
 * have. Edge TTS needs no key, so nothing here depends on AWS permissions.
 *
 * Every sentence is cached twice: the service keeps the mp3 on disk, and this
 * table keeps it in the database, so a repeat never synthesises twice and a
 * restart does not re-render a sentence.
 */
const TTS_URL = process.env.TTS_URL || 'http://tts:8000';

export const VOICE_ID = process.env.TTS_VOICE_FEMALE || 'ar-EG-SalmaNeural';
export const VOICE_ENGINE = 'neural';

let ready: Promise<void> | null = null;

/** The cache lives in the database so a restart does not re-render a sentence. */
async function ensureTable(pool: Pool) {
  if (!ready) {
    ready = pool
      .query(`create table if not exists tts_cache (
                hash text primary key,
                text text not null,
                audio bytea not null,
                created_at timestamptz not null default now())`)
      .then(() => undefined)
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  return ready;
}

export type SpeakResult =
  | { ok: true; audio: Buffer; cached: boolean }
  | { ok: false; reason: 'no_text' | 'no_permission' | 'failed'; detail?: string };

export async function speak(pool: Pool, rawText: string): Promise<SpeakResult> {
  const text = String(rawText || '').trim().slice(0, 500);
  if (!text) return { ok: false, reason: 'no_text' };

  await ensureTable(pool);
  const hash = crypto.createHash('sha256').update(text).digest('hex');

  const hit = await pool.query('select audio from tts_cache where hash = $1', [hash]);
  if (hit.rows[0]?.audio) return { ok: true, audio: hit.rows[0].audio as Buffer, cached: true };

  try {
    const response = await fetch(`${TTS_URL}/speak?text=${encodeURIComponent(text)}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200);
      return { ok: false, reason: 'failed', detail: `tts ${response.status} ${detail}` };
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) return { ok: false, reason: 'failed', detail: 'tts returned no audio' };

    await pool.query(
      'insert into tts_cache (hash, text, audio) values ($1, $2, $3) on conflict (hash) do nothing',
      [hash, text, bytes],
    );
    return { ok: true, audio: bytes, cached: false };
  } catch (error) {
    const name = (error as { name?: string })?.name ?? '';
    const message = (error as { message?: string })?.message ?? 'unknown error';
    // The voice service being down is a 502 the page turns into the text
    // banner, not a crash. Nothing here depends on an IAM grant any more.
    return { ok: false, reason: 'failed', detail: `${name} ${message}`.slice(0, 200) };
  }
}
