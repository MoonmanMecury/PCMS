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
  const provider = process.env.SMS_GATEWAY_PROVIDER || 'MOCK';

  const record: DbNotificationRecord = {
    notification_id: uuidv4(),
    parcel_id: params.parcel_id,
    event_type: params.event_type,
    recipient_phone: params.recipient_phone,
    message_body_masked: maskedBody,
    queued_at: now,
    delivery_status: 'QUEUED',
    retry_attempts_count: 0
  };

  try {
    // Simulated async gateway dispatch in MOCK mode (NFR-REL-001: never blocks commit)
    if (provider === 'MOCK') {
      record.delivery_status = 'SENT';
      record.sent_at = now;
      record.external_gateway_ref = `MOCK-SMS-${Date.now()}`;
    }
  } catch {
    record.delivery_status = 'FAILED_RETRYING';
    record.error_code = 'GATEWAY_DISPATCH_DEFERRED';
  }

  db.notification_queue.push(record);
  return record;
}
