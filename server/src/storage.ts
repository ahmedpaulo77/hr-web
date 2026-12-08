import { createReadStream } from 'node:fs'
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, normalize, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { env } from './env.js'

/* Storage abstraction: local disk in development, S3-compatible
   (Neon Object Storage / R2 / AWS) in production. */

const uploadRoot = resolve(process.cwd(), env.UPLOAD_DIR)

let s3: S3Client | null = null
function s3Client() {
  if (!s3) {
    s3 = new S3Client({
      region: env.S3_REGION || 'auto',
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: Boolean(env.S3_ENDPOINT),
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID ?? '',
        secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '',
      },
    })
  }
  return s3
}

export function safeFileName(name: string) {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[^\w.\-\u0600-\u06FF]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return cleaned.slice(0, 120) || 'file'
}

/** Keys look like `tenantId/uuid-name.ext` and can never escape the root. */
export function buildKey(tenantId: string, fileName: string) {
  return `${tenantId}/${crypto.randomUUID()}-${safeFileName(fileName)}`
}

function localPath(key: string) {
  const target = resolve(join(uploadRoot, key))
  if (!target.startsWith(uploadRoot + sep) && target !== uploadRoot) {
    throw new Error('Invalid storage key')
  }
  return target
}

export async function putObject(key: string, body: Buffer, contentType: string) {
  if (env.STORAGE_DRIVER === 's3') {
    await s3Client().send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    )
    return
  }
  const target = localPath(normalize(key))
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, body)
}

export async function readObject(key: string): Promise<{ stream: Readable; contentType?: string }> {
  if (env.STORAGE_DRIVER === 's3') {
    const result = await s3Client().send(
      new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
    )
    return {
      stream: result.Body as unknown as Readable,
      contentType: result.ContentType,
    }
  }
  const target = localPath(normalize(key))
  return { stream: createReadStream(target) }
}

export async function deleteObject(key: string) {
  if (env.STORAGE_DRIVER === 's3') {
    await s3Client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
    return
  }
  try {
    await unlink(localPath(normalize(key)))
  } catch {
    /* already gone */
  }
}

export async function objectExists(key: string) {
  try {
    if (env.STORAGE_DRIVER === 's3') return true
    await stat(localPath(normalize(key)))
    return true
  } catch {
    return false
  }
}

export async function objectSize(key: string) {
  if (env.STORAGE_DRIVER === 's3') return null
  try {
    return (await stat(localPath(normalize(key)))).size
  } catch {
    return null
  }
}

export { readFile }
