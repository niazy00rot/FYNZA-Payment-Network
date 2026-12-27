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

export interface IdentityVerdict {
  stored: boolean;
  key: string | null;
  engine: 'rekognition' | 'comprehend' | 'none';
  documentLike: boolean;
  textLines: number;
  faces: number;
  reason: string;
  sample: string[];
}

const ID_HINTS = ['REPUBLIC', 'EGYPT', 'NATIONAL', 'IDENTITY', 'بطاقة', 'مصر', 'اسم'];

export async function verifyIdentityDocument(
  logger: Logger,
  input: { userId: string; bytes: Buffer; contentType: string },
): Promise<IdentityVerdict> {
  const name = bucket();
  if (!name) {
    return { stored: false, key: null, engine: 'none', documentLike: false, textLines: 0, faces: 0, reason: 'Object storage is not configured on this server.', sample: [] };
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
      stored: true, key, engine: 'comprehend', documentLike: false, textLines: 0, faces: 0,
      reason: `The image was stored, but the AI reader is unavailable (${sentiment.Sentiment ?? 'unknown'}). Review it manually.`,
      sample: [],
    };
  }
}
