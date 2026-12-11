import { attemptNotification, type NotificationSender } from './notification-delivery';
import { createCipheriv, randomBytes, scryptSync } from 'node:crypto';
// PCMS Backend — Asynchronous Notification Queue Adapter (NFR-REL-001)
// Queues SMS payloads without blocking database transaction commits;
// strictly masks sensitive OTP codes before persisting to notification_queue.

import { v4 as uuidv4 } from 'uuid';
import { db, DbNotificationRecord, NotificationEventType } from './db';

export function maskOtpForLog(rawMessage: string, otp?: string): string {
  if (!otp) return rawMessage;
  return rawMessage.split(otp).join('[OTP_REDACTED]');
}

export function queueNotification(params: {
  parcel_id?: string;
  event_type: NotificationEventType;
  recipient_phone: string;
  raw_message: string;
  otp_to_redact?: string;
}): DbNotificationRecord {
  const now = new Date().toISOString();
  const maskedBody = maskOtpForLog(params.raw_message, params.otp_to_redact);
  if (params.parcel_id && !params.otp_to_redact) {
    const prior = db.notification_queue.find(row => row.parcel_id === params.parcel_id &&
      row.recipient_phone === params.recipient_phone && row.event_type === params.event_type && row.message_body_masked === maskedBody);
    if (prior) return prior;
  }
  const parcel = db.parcels.find(row => row.parcel_id === params.parcel_id);
  let protectedMessage: string | undefined;
  if (params.otp_to_redact) {
    const secret = process.env.OTP_PEPPER;
    if (!secret) throw new Error('OTP protection is not configured.');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', scryptSync(secret, 'pcms-notification-v1', 32), iv);
    const encrypted = Buffer.concat([cipher.update(params.raw_message, 'utf8'), cipher.final()]);
    protectedMessage = [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('base64')).join('.');
  }
  const record: DbNotificationRecord = {
    notification_id: uuidv4(),
    parcel_id: params.parcel_id,
    event_type: params.event_type,
    recipient_phone: params.recipient_phone,
    message_body_masked: maskedBody,
    tenant_id: parcel?.tenant_id,
    channel: process.env.PCMS_NOTIFICATION_CHANNEL === 'WHATSAPP' ? 'WHATSAPP' : 'SMS',
    protected_message: protectedMessage,
    otp_id: params.otp_to_redact ? db.otp_records.findLast(otp => otp.parcel_id === params.parcel_id && !otp.is_used)?.otp_id : undefined,
    queued_at: now,
    delivery_status: 'QUEUED',
    retry_attempts_count: 0
  };

  db.notification_queue.push(record);
  return record;
}


export async function deliverNotification(row: DbNotificationRecord, send: NotificationSender) {
  if (row.event_type === 'ARRIVAL_OTP') {
    const otp = db.otp_records.find(item => item.otp_id === row.otp_id);
    if (!otp || otp.is_used || otp.is_locked || Date.parse(otp.expiration_timestamp) <= Date.now() || !row.protected_message) {
      row.delivery_status = 'FAILED_TERMINAL';
      row.error_code = 'OTP_UNAVAILABLE';
      return;
    }
  }
  await attemptNotification(row, send);
}
