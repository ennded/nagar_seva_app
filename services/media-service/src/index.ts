import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import { env } from './config/env.js';
import {
  uploadMiddleware,
  handleComplaintPhotoUpload,
  handleKycDocumentUpload,
  handleUploadInit,
} from './rest/upload.js';
import { handleKycRetrieval } from './rest/kyc.js';

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN?.split(',');

const app = express();
app.use(cors(CLIENT_ORIGIN ? { origin: CLIENT_ORIGIN } : undefined));

// Complaint/resolution-proof photos are plain public static files once uploaded. Only relevant
// in local-disk mode — under the r2 provider, save() already returns a directly-fetchable URL.
if (env.storageProvider === 'local') {
  app.use('/uploads/complaints', express.static(path.resolve(process.cwd(), env.uploadsDir, 'complaints')));
}

// Hostinger's edge actively blocks any multipart/form-data request (one with a filename= field)
// to a route it detects this app registers as a file-upload handler — renaming the path from
// "/api/upload/..." to "/api/files/..." didn't help, since the block follows the route's
// behavior, not its name. In cloudinary mode we sidestep it entirely: the client uploads file
// bytes directly to Cloudinary using a signed token from /api/files/upload-init (a plain JSON
// request, which isn't blocked), so no multipart request to this server is ever made. Local
// mode has no such restriction (nothing proxies it through Hostinger), so it keeps the original
// server-side multipart upload.
if (env.storageProvider === 'cloudinary') {
  app.post('/api/files/upload-init', express.json(), handleUploadInit);
} else {
  app.post('/api/files/complaint-photo', uploadMiddleware.single('file'), handleComplaintPhotoUpload);
  app.post('/api/files/kyc-document', uploadMiddleware.single('file'), handleKycDocumentUpload);
}

// Admin-only protected retrieval — deliberately NOT under express.static.
app.get('/api/kyc/*', handleKycRetrieval);

app.get('/healthz', (_req, res) => res.json({ ok: true }));

// Without this, a rejected upload (bad file type, too large) falls through to Express's
// default HTML error page instead of JSON — the client can't read `body.error` from that,
// so the failure looks like a silent no-op instead of showing the real reason.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError || err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: 'Upload failed' });
});

app.listen(env.port, () => {
  console.log(`media-service listening on :${env.port}`);
});
