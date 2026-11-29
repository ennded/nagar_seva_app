import { afterAll, describe, it, expect } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';

// Isolate from the real dev uploads/ folder — env.uploadsDir is read once at import time,
// so this must be set before localStorage.provider.js (and its env.js import) is loaded.
process.env.UPLOADS_DIR = 'uploads-test-tmp';

const { localStorageProvider, absolutePathForKey } = await import('./localStorage.provider.js');

const testRoot = path.resolve(process.cwd(), 'uploads-test-tmp');

afterAll(async () => {
  await fs.rm(testRoot, { recursive: true, force: true });
});

describe('localStorageProvider', () => {
  it('writes the file to disk under the given subdir and returns a matching key/url', async () => {
    const buffer = Buffer.from('fake image bytes');
    const saved = await localStorageProvider.save(buffer, 'photo.jpg', 'complaints');

    expect(saved.key).toBe('complaints/photo.jpg');
    expect(saved.url).toBe('/uploads/complaints/photo.jpg');

    const written = await fs.readFile(path.join(testRoot, 'complaints', 'photo.jpg'));
    expect(written.equals(buffer)).toBe(true);
  });

  it('absolutePathForKey resolves a key back to the on-disk path', () => {
    const resolved = absolutePathForKey('complaints/photo.jpg');
    expect(resolved).toBe(path.join(testRoot, 'complaints', 'photo.jpg'));
  });

  it('read returns a stream for a key that was saved', async () => {
    await localStorageProvider.save(Buffer.from('doc bytes'), 'doc.pdf', 'kyc');
    const result = await localStorageProvider.read('kyc/doc.pdf');
    expect(result).not.toBeNull();

    const chunks: Buffer[] = [];
    for await (const chunk of result!.stream as any) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('doc bytes');
  });

  it('read returns null for a key that does not exist', async () => {
    const result = await localStorageProvider.read('kyc/does-not-exist.pdf');
    expect(result).toBeNull();
  });
});
