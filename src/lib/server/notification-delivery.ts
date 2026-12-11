import { createDecipheriv, scryptSync } from 'node:crypto';
import type { DbNotificationRecord } from './db';

export type NotificationSender = (message: {
  channel: 'SMS' | 'WHATSAPP'; phone: string; body: string; idempotencyKey: string;
}) => Promise<{ reference: string }>;

export async function attemptNotification(row: DbNotificationRecord, send: NotificationSender) {
  if (row.delivery_status !== 'QUEUED') return;
  row.retry_attempts_count++;
  row.last_attempt_at = new Date().toISOString();
  try {
    let body = row.message_body_masked;
    if (row.protected_message) {
      const [iv, tag, encrypted] = row.protected_message.split('.').map(part => Buffer.from(part, 'base64'));
      const key = scryptSync(process.env.OTP_PEPPER!, 'pcms-notification-v1', 32);
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      body = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    }
    const receipt = await send({ channel: row.channel ?? 'SMS', phone: row.recipient_phone, body, idempotencyKey: row.notification_id });
    row.delivery_status = 'SENT';
    row.sent_at = new Date().toISOString();
    row.external_gateway_ref = receipt.reference;
    delete row.error_code;
    delete row.protected_message;
  } catch {
    row.delivery_status = 'FAILED_RETRYING';
    row.error_code = 'PROVIDER_ATTEMPT_FAILED';
  }
}
