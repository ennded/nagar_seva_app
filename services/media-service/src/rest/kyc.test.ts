import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import { handleKycRetrieval } from './kyc.js';
import { env } from '../config/env.js';
import { storageProvider } from '../storage/index.js';

vi.mock('../storage/index.js', () => ({
  storageProvider: { read: vi.fn() },
}));

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.setHeader = vi.fn();
  return res;
}

beforeEach(() => {
  vi.mocked(storageProvider.read).mockReset();
});

function adminToken() {
  return jwt.sign({ sub: 'admin-1', role: 'admin', city: 'city-1' }, env.jwtSecret);
}

describe('handleKycRetrieval', () => {
  it('rejects a request with no auth header', async () => {
    const res = mockRes();
    await handleKycRetrieval({ headers: {}, params: { 0: 'kyc/file.jpg' } } as any, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(storageProvider.read).not.toHaveBeenCalled();
  });

  it('rejects a non-admin caller (e.g. an officer)', async () => {
    const token = jwt.sign({ sub: 'officer-1', role: 'officer', city: 'city-1' }, env.jwtSecret);
    const res = mockRes();
    await handleKycRetrieval(
      { headers: { authorization: `Bearer ${token}` }, params: { 0: 'kyc/file.jpg' } } as any,
      res,
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(storageProvider.read).not.toHaveBeenCalled();
  });

  it('rejects a path-traversal attempt in the key', async () => {
    const res = mockRes();
    await handleKycRetrieval(
      { headers: { authorization: `Bearer ${adminToken()}` }, params: { 0: '../../etc/passwd' } } as any,
      res,
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(storageProvider.read).not.toHaveBeenCalled();
  });

  it('rejects an empty key', async () => {
    const res = mockRes();
    await handleKycRetrieval({ headers: { authorization: `Bearer ${adminToken()}` }, params: { 0: '' } } as any, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('serves the file for a valid admin request with a clean key', async () => {
    const res = mockRes();
    const stream = { pipe: vi.fn() };
    vi.mocked(storageProvider.read).mockResolvedValue({ stream: stream as any, contentType: 'image/jpeg' });

    await handleKycRetrieval(
      { headers: { authorization: `Bearer ${adminToken()}` }, params: { 0: 'kyc/genuine-file.jpg' } } as any,
      res,
    );

    expect(storageProvider.read).toHaveBeenCalledWith('kyc/genuine-file.jpg');
    expect(res.setHeader).toHaveBeenCalledWith('content-type', 'image/jpeg');
    expect(stream.pipe).toHaveBeenCalledWith(res);
  });

  it('returns 404 when the key does not exist', async () => {
    const res = mockRes();
    vi.mocked(storageProvider.read).mockResolvedValue(null);

    await handleKycRetrieval(
      { headers: { authorization: `Bearer ${adminToken()}` }, params: { 0: 'kyc/missing.jpg' } } as any,
      res,
    );

    expect(res.status).toHaveBeenCalledWith(404);
  });
});
