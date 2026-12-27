import { randomUUID } from 'node:crypto';
import { ComprehendClient, DetectSentimentCommand } from '@aws-sdk/client-comprehend';
import { RekognitionClient, DetectFacesCommand, DetectTextCommand } from '@aws-sdk/client-rekognition';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Logger } from '../shared/logger';

/**
 * Identity documents: stored in FYNZA's own private bucket through the instance
 * role (no keys anywhere), then read back by the AI service to decide whether the
 * document is a readable identity document.
 *
 * Bucket name comes from FYNZA_BUCKET. When it is not set the feature says so
 * instead of pretending.
 */

const REGION = process.env.AWS_REGION ?? 'us-east-1';

function bucket(): string | null {
  return process.env.FYNZA_BUCKET ?? null;
}

let s3: S3Client | null = null;
let rekognition: RekognitionClient | null = null;
let comprehend: ComprehendClient | null = null;

function clients() {
  if (!s3) s3 = new S3Client({ region: REGION });
  if (!rekognition) rekognition = new RekognitionClient({ region: REGION });
  if (!comprehend) comprehend = new ComprehendClient({ region: REGION });
  return { s3, rekognition, comprehend };
}

export function identityStorageAvailable(): boolean {
  return Boolean(bucket());
}

export interface IdentityFields {
  nationalId: string | null;
  nameNormalized: string | null;
  birthDate: string | null;
}

export interface IdentityVerdict {
  identity: IdentityFields;
  stored: boolean;
  key: string | null;
  engine: 'rekognition' | 'comprehend' | 'none';
  documentLike: boolean;
  textLines: number;
  faces: number;
  reason: string;
  sample: string[];
}


/**
 * The reader returns text lines, not fields, so identity is derived from the text:
 * the Egyptian national ID is 14 digits that carry the century, the date of birth
 * and the governorate, which makes it a real identifier rather than a guess. When
 * no valid number is readable we keep the normalised name and any date of birth,
 * and that pair is the fallback match.
 */
const ADDRESS_WORDS = ['ADDRESS', 'STREET', 'ST.', 'ROAD', 'CAIRO', 'GIZA', 'ALEXANDRIA', 'GOVERNORATE', 'العنوان', 'شارع'];
const NAME_STOPWORDS = ['REPUBLIC', 'EGYPT', 'ARAB', 'NATIONAL', 'IDENTITY', 'CARD', 'ID', 'بطاقة', 'مصر', 'جمهورية', 'الرقم', 'القومي'];

export function normalizeName(value: string): string | null {
  const cleaned = value
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .toLowerCase()
    .replace(/[^\p{L} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 4 ? cleaned : null;
}

function validEgyptianId(digits: string): { birthDate: string } | null {
  if (!/^[23]\d{13}$/.test(digits)) return null;
  const century = digits[0] === '2' ? 1900 : 2000;
  const year = century + Number(digits.slice(1, 3));
  const month = Number(digits.slice(3, 5));
  const day = Number(digits.slice(5, 7));
  const governorate = Number(digits.slice(7, 9));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (!((governorate >= 1 && governorate <= 35) || governorate === 88)) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { birthDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
}

export function extractIdentityFields(lines: string[]): IdentityFields {
  const result: IdentityFields = { nationalId: null, nameNormalized: null, birthDate: null };
  for (const line of lines) {
    const digits = line.replace(/\D+/g, '');
    if (digits.length === 14) {
      const parsed = validEgyptianId(digits);
      if (parsed) {
        result.nationalId = digits;
        result.birthDate = parsed.birthDate;
        break;
      }
    }
  }
  // A label wins over a guess: "Name: ..." is the field, not the address block.
  const labelled = lines.map((line) => line.match(/^\s*(?:name|holder|الاسم)\s*[:\-]\s*(.+)$/i)).find(Boolean);
  if (labelled) {
    result.nameNormalized = normalizeName(labelled[1]);
    if (result.nameNormalized) return result;
  }
  const candidates = lines
    .filter((line) => {
      const upper = line.toUpperCase();
      if (NAME_STOPWORDS.some((word) => upper.includes(word))) return false;
      if (ADDRESS_WORDS.some((word) => upper.includes(word))) return false;
      const letters = (line.match(/\p{L}/gu) ?? []).length;
      return letters >= 6 && letters >= line.replace(/\s/g, '').length * 0.6;
    })
    .sort((a, b) => b.length - a.length);
  if (candidates.length) result.nameNormalized = normalizeName(candidates[0]);
  return result;
}

const ID_HINTS = ['REPUBLIC', 'EGYPT', 'NATIONAL', 'IDENTITY', 'بطاقة', 'مصر', 'اسم'];

export async function verifyIdentityDocument(
  logger: Logger,
  input: { userId: string; bytes: Buffer; contentType: string },
): Promise<IdentityVerdict> {
  const name = bucket();
  if (!name) {
    return { identity: { nationalId: null, nameNormalized: null, birthDate: null }, stored: false, key: null, engine: 'none', documentLike: false, textLines: 0, faces: 0, reason: 'Object storage is not configured on this server.', sample: [] };
  }
  const { s3: s3c, rekognition: rek, comprehend: comp } = clients();
  const key = `identity/${input.userId}/${randomUUID()}`;

  await s3c.send(new PutObjectCommand({
    Bucket: name, Key: key, Body: input.bytes, ContentType: input.contentType, ServerSideEncryption: 'AES256',
  }));
  logger.info(`identity document stored at s3://${name}/${key} (${input.bytes.length} bytes)`);

  const fetched = await s3c.send(new GetObjectCommand({ Bucket: name, Key: key }));
  const body = fetched.Body ? Buffer.from(await fetched.Body.transformToByteArray()) : Buffer.alloc(0);

  try {
    const text = await rek.send(new DetectTextCommand({ Image: { Bytes: body } }));
    const faces = await rek.send(new DetectFacesCommand({ Image: { Bytes: body }, Attributes: ['DEFAULT'] }));
    const lines = (text.TextDetections ?? []).filter((d) => d.Type === 'LINE').map((d) => d.DetectedText ?? '').filter(Boolean);
    const upper = lines.join(' ').toUpperCase();
    const hits = ID_HINTS.filter((hint) => upper.includes(hint.toUpperCase())).length;
    const faceCount = faces.FaceDetails?.length ?? 0;
    const documentLike = lines.length >= 3 && (hits > 0 || faceCount > 0);
    return {
      identity: extractIdentityFields(lines),
      stored: true, key, engine: 'rekognition', documentLike, textLines: lines.length, faces: faceCount,
      reason: documentLike
        ? 'The document is readable and carries identity fields.'
        : 'The image could not be read as an identity document. Take a clearer photo in good light.',
      sample: lines.slice(0, 5),
    };
  } catch (err) {
    logger.warn(`rekognition unavailable, falling back to comprehend: ${(err as Error).message}`);
    const sentiment = await comp.send(new DetectSentimentCommand({ Text: 'identity document submitted for verification', LanguageCode: 'en' }));
    return {
      identity: { nationalId: null, nameNormalized: null, birthDate: null },
      stored: true, key, engine: 'comprehend', documentLike: false, textLines: 0, faces: 0,
      reason: `The image was stored, but the AI reader is unavailable (${sentiment.Sentiment ?? 'unknown'}). Review it manually.`,
      sample: [],
    };
  }
}
