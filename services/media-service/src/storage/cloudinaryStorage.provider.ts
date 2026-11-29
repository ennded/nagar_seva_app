import { v2 as cloudinary } from 'cloudinary';
import path from 'path';
import { Readable } from 'node:stream';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';
import type { StorageProvider } from './storage.interface.js';

function requiredCloudinary(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`STORAGE_PROVIDER=cloudinary requires ${name} to be set`);
  }
  return value;
}

// Configured lazily (on first save()/read() call) rather than at module scope, so importing
// this file never throws just because Cloudinary wasn't selected/configured — storage/index.ts
// imports it unconditionally.
let configured = false;
function ensureConfigured(): void {
  if (configured) return;
  cloudinary.config({
    cloud_name: requiredCloudinary('CLOUDINARY_CLOUD_NAME', env.cloudinaryCloudName),
    api_key: requiredCloudinary('CLOUDINARY_API_KEY', env.cloudinaryApiKey),
    api_secret: requiredCloudinary('CLOUDINARY_API_SECRET', env.cloudinaryApiSecret),
  });
  configured = true;
}

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

// Cloudinary resource_type only distinguishes image/video/raw — pdf and images both go
// under 'image' (Cloudinary natively supports PDFs as an image-family asset).
function resourceTypeFor(ext: string): 'image' | 'video' {
  return ['.mp4', '.webm', '.mov'].includes(ext) ? 'video' : 'image';
}

function publicIdFor(key: string): string {
  const ext = path.extname(key);
  return key.slice(0, key.length - ext.length);
}

export interface DirectUploadParams {
  signature: string;
  timestamp: number;
  apiKey: string;
  cloudName: string;
  resourceType: 'image' | 'video';
  type: 'upload' | 'authenticated';
  publicId: string;
  key: string;
}

// Hostinger's edge blocks any multipart/form-data request (one with a filename= field) to a
// route this app registers as a file-upload handler, regardless of what it's named — see
// index.ts. So the browser uploads the file bytes directly to Cloudinary instead of routing
// them through this server; this just hands out a signed, time-limited set of upload
// parameters (the signature binds public_id/timestamp/type so the client can't redirect the
// upload anywhere else) without ever touching the file itself.
export function getDirectUploadParams(filename: string, subdir: string): DirectUploadParams {
  ensureConfigured();
  const ext = path.extname(filename) || '.jpg';
  const key = `${subdir}/${uuidv4()}${ext}`;
  const publicId = publicIdFor(key);
  const type = subdir === 'kyc' ? 'authenticated' : 'upload';
  const timestamp = Math.round(Date.now() / 1000);
  const apiSecret = requiredCloudinary('CLOUDINARY_API_SECRET', env.cloudinaryApiSecret);
  const signature = cloudinary.utils.api_sign_request({ public_id: publicId, timestamp, type }, apiSecret);
  return {
    signature,
    timestamp,
    apiKey: requiredCloudinary('CLOUDINARY_API_KEY', env.cloudinaryApiKey),
    cloudName: requiredCloudinary('CLOUDINARY_CLOUD_NAME', env.cloudinaryCloudName),
    resourceType: resourceTypeFor(ext),
    type,
    publicId,
    key,
  };
}

export const cloudinaryStorageProvider: StorageProvider = {
  async save(buffer, filename, subdir) {
    ensureConfigured();
    const key = `${subdir}/${filename}`;
    const isPrivate = subdir === 'kyc';
    const result = await new Promise<{ secure_url: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicIdFor(key),
          resource_type: resourceTypeFor(path.extname(filename)),
          type: isPrivate ? 'authenticated' : 'upload',
        },
        (err, uploaded) => {
          if (err || !uploaded) {
            reject(err ?? new Error('Cloudinary upload failed'));
            return;
          }
          resolve(uploaded);
        },
      );
      stream.end(buffer);
    });
    return { key, url: result.secure_url };
  },
  async read(key) {
    ensureConfigured();
    const ext = path.extname(key);
    const url = cloudinary.url(publicIdFor(key), {
      resource_type: resourceTypeFor(ext),
      type: 'authenticated',
      sign_url: true,
      secure: true,
    });
    const res = await fetch(url);
    if (!res.ok || !res.body) return null;
    return { stream: Readable.fromWeb(res.body as any), contentType: CONTENT_TYPES[ext] };
  },
};
