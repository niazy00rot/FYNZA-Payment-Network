import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Object storage for FYNZA. The bucket is private and the credentials come from
 * the instance role, so nothing here holds a key. A statement is written under
 * receipts/ and handed back to the customer as a short-lived signed link.
 */

const REGION = process.env.AWS_REGION ?? 'us-east-1';

let client: S3Client | null = null;

export function bucketName(): string | null {
  return process.env.FYNZA_BUCKET ?? null;
}

export function storageAvailable(): boolean {
  return Boolean(bucketName());
}

function s3(): S3Client {
  if (!client) client = new S3Client({ region: REGION });
  return client;
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const bucket = bucketName();
  if (!bucket) throw new Error('FYNZA_BUCKET is not set');
  await s3().send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, ServerSideEncryption: 'AES256' }),
  );
}

export async function presignGet(key: string, expiresInSeconds = 900): Promise<string> {
  const bucket = bucketName();
  if (!bucket) throw new Error('FYNZA_BUCKET is not set');
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expiresInSeconds });
}
