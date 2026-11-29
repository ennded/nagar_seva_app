const MEDIA_URL = import.meta.env.VITE_MEDIA_URL ?? 'http://localhost:4003';

// media-service returns a relative path in "server" mode (e.g. "/uploads/complaints/x.jpg" or
// "/api/kyc/complaints/x.jpg") but an absolute Cloudinary URL for a direct-uploaded complaint
// photo — only prefix with MEDIA_URL in the relative case.
function resolveMediaUrl(url: string): string {
  return /^https?:\/\//.test(url) ? url : `${MEDIA_URL}${url}`;
}

interface DirectUploadInit {
  mode: 'direct';
  signature: string;
  timestamp: number;
  apiKey: string;
  cloudName: string;
  resourceType: string;
  type: string;
  publicId: string;
  key: string;
}

type UploadInit = DirectUploadInit | { mode: 'server' };

async function initUpload(filename: string, subdir: 'complaints' | 'kyc'): Promise<UploadInit> {
  const res = await fetch(`${MEDIA_URL}/api/files/upload-init`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ filename, subdir }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? 'Could not start upload');
  }
  return res.json();
}

// Hostinger's edge blocks multipart requests to any route this server registers as a
// file-upload handler, so in "direct" mode the file bytes go straight to Cloudinary — this
// server only ever issued a signed, single-use token for it (see media-service's
// cloudinaryStorage.provider.ts) and never sees the file itself.
async function uploadDirectToCloudinary(file: File, init: DirectUploadInit): Promise<{ secure_url: string }> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', init.apiKey);
  formData.append('timestamp', String(init.timestamp));
  formData.append('signature', init.signature);
  formData.append('public_id', init.publicId);
  formData.append('type', init.type);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${init.cloudName}/${init.resourceType}/upload`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    throw new Error('Upload to Cloudinary failed');
  }
  return res.json();
}

async function uploadViaServer(file: File, endpoint: string): Promise<{ url: string; key: string }> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`${MEDIA_URL}${endpoint}`, { method: 'POST', body: formData });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? 'Upload failed');
  }
  return res.json();
}

async function uploadFile(file: File, subdir: 'complaints' | 'kyc', serverEndpoint: string): Promise<string> {
  const init = await initUpload(file.name, subdir);
  if (init.mode === 'direct') {
    // KYC docs stay behind the existing admin-gated /api/kyc/:key route rather than exposing a
    // raw Cloudinary URL — the same retrieval path "server" mode already used.
    if (subdir === 'kyc') {
      await uploadDirectToCloudinary(file, init);
      return resolveMediaUrl(`/api/kyc/${init.key}`);
    }
    const uploaded = await uploadDirectToCloudinary(file, init);
    return uploaded.secure_url;
  }
  const saved = await uploadViaServer(file, serverEndpoint);
  return resolveMediaUrl(saved.url);
}

export function uploadComplaintPhoto(file: File): Promise<string> {
  return uploadFile(file, 'complaints', '/api/files/complaint-photo');
}

export function uploadKycDocument(file: File): Promise<string> {
  return uploadFile(file, 'kyc', '/api/files/kyc-document');
}
