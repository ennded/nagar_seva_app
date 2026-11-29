import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { NotificationModel } from '../models/Notification.js';

interface NotifyBody {
  recipients: { id: string; message: string }[];
  type: string;
  requestId?: string;
  announcementId?: string;
}

// Called by core-service. On Docker/k8s this endpoint is only reachable over the internal
// network; on hosts without network isolation (e.g. Hostinger) it's reachable from the public
// internet, so it's guarded by a shared secret both services are configured with.
// Each recipient carries its own already-localized message (rendered server-side by
// core-service's notifyRecipients() per the recipient's stored language preference).
export async function handleNotify(req: Request, res: Response) {
  if (req.header('x-internal-secret') !== env.notificationInternalSecret) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const body = req.body as NotifyBody;
  if (!Array.isArray(body.recipients) || body.recipients.length === 0 || !body.type) {
    res.status(400).json({ error: 'recipients and type are required' });
    return;
  }
  const docs = body.recipients.map(({ id, message }) => ({
    recipient: id,
    type: body.type,
    message,
    request: body.requestId,
    announcement: body.announcementId,
  }));
  await NotificationModel.insertMany(docs);
  res.status(201).json({ created: docs.length });
}
