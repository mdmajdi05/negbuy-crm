import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "./config";

export const s3 = new S3Client({
  region: config.S3_REGION,
  ...(config.S3_ENDPOINT !== undefined
    ? { endpoint: config.S3_ENDPOINT }
    : {}),
  forcePathStyle: config.S3_FORCE_PATH_STYLE === "true",
});

export async function putObject(key: string, body: Buffer, contentType?: string) {
  await s3.send(
    new PutObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType || "application/octet-stream",
    })
  );
}

export function presign(key: string, filename?: string, expiresIn = 300) {
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: key,
      ResponseContentDisposition: filename
        ? `attachment; filename="${filename.replace(/[\r\n"]/g, "_")}"`
        : undefined,
    }),
    { expiresIn }
  );
}
export async function deleteObject(key: string) {
  await s3.send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
}

export async function checkS3() {
  const key = `health-probes/${randomUUID()}.txt`;
  const expected = Buffer.from("mailserver-s3-health-probe");
  await putObject(key, expected, "text/plain");
  try {
    const response = await s3.send(new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
    const actual = Buffer.from(await response.Body!.transformToByteArray());
    if (!actual.equals(expected)) throw new Error("S3 probe content mismatch");
  } finally {
    await s3.send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
  }
  return true;
}

export async function getObjectBuffer(key: string): Promise<Buffer> {
  const response = await s3.send(new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
  if (!response.Body) throw new Error("S3 object body is empty");
  return Buffer.from(await response.Body.transformToByteArray());
}
