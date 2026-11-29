import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { Types } from 'mongoose';
import { connectTestDb, clearTestDb, disconnectTestDb } from '../test/dbSetup.js';
import { NotificationModel } from '../models/Notification.js';
import { handleNotify } from './notify.js';
import { env } from '../config/env.js';

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

function mockReq(body: unknown, secret: string | undefined = env.notificationInternalSecret) {
  return { body, header: (name: string) => (name === 'x-internal-secret' ? secret : undefined) } as any;
}

describe('handleNotify', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('rejects a request with a missing or incorrect internal secret', async () => {
    const res = mockRes();
    await handleNotify(mockReq({ recipients: [], type: 'new_request' }, 'wrong-secret'), res);
    expect(res.status).toHaveBeenCalledWith(401);

    const res2 = mockRes();
    await handleNotify(mockReq({ recipients: [], type: 'new_request' }, undefined), res2);
    expect(res2.status).toHaveBeenCalledWith(401);

    const docs = await NotificationModel.find({});
    expect(docs).toHaveLength(0);
  });

  it('rejects a request missing required fields', async () => {
    const res = mockRes();
    await handleNotify(mockReq({ recipientIds: [], type: 'new_request', message: 'x' }), res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('creates one notification document per recipient', async () => {
    const recipientIds = [new Types.ObjectId().toString(), new Types.ObjectId().toString()];
    const requestId = new Types.ObjectId().toString();
    const res = mockRes();
    await handleNotify(
      mockReq({
        recipients: recipientIds.map((id) => ({ id, message: 'New complaint registered' })),
        type: 'new_request',
        requestId,
      }),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(201);
    const docs = await NotificationModel.find({});
    expect(docs).toHaveLength(2);
    expect(docs.map((d) => String(d.recipient)).sort()).toEqual(recipientIds.sort());
    expect(docs[0].message).toBe('New complaint registered');
  });
});
