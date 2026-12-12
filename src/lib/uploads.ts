import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const UPLOAD_ROOT = process.env.VERCEL
  ? '/tmp/lxcrm_uploads'
  : path.join(process.cwd(), 'uploads');

function safeExt(filename: string) {
  const ext = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, '');
  return ext.slice(0, 10);
}

export async function saveCenterUpload(
  centerId: string,
  file: File
): Promise<{
  fileName: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
}> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('FILE_TOO_LARGE');
  }
  const safeCenter = centerId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = path.join(UPLOAD_ROOT, safeCenter);
  await mkdir(dir, { recursive: true });

  const storedName = `${randomUUID()}${safeExt(file.name)}`;
  const relPath = path.join(safeCenter, storedName);
  const absPath = path.join(UPLOAD_ROOT, relPath);

  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(absPath, buffer);

  return {
    fileName: file.name || 'fayl',
    filePath: relPath,
    fileSize: file.size,
    mimeType: file.type || 'application/octet-stream',
  };
}

export async function readCenterUpload(relPath: string): Promise<Buffer> {
  const resolved = path.resolve(UPLOAD_ROOT, relPath);
  if (!resolved.startsWith(UPLOAD_ROOT + path.sep)) {
    throw new Error('INVALID_PATH');
  }
  return readFile(resolved);
}
