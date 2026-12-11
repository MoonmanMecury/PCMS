import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attemptNotification } from '../src/lib/server/notification-delivery.ts';
import type { DbNotificationRecord } from '../src/lib/server/db.ts';

test('provider failure can be retried using the original event without changing parcel custody', async () => {
  const row: DbNotificationRecord = { notification_id: 'n1', event_type: 'DESTINATION_RECEIVED', parcel_id: 'p1',
    recipient_phone: 'test', message_body_masked: 'Received', queued_at: new Date().toISOString(),
    delivery_status: 'QUEUED', retry_attempts_count: 0 };
  await attemptNotification(row, async () => { throw new Error('offline'); });
  assert.equal(row.delivery_status, 'FAILED_RETRYING');
  assert.equal(row.retry_attempts_count, 1);
  row.delivery_status = 'QUEUED';
  await attemptNotification(row, async message => {
    assert.equal(message.idempotencyKey, 'n1');
    return { reference: 'synthetic-confirmation' };
  });
  assert.equal(row.delivery_status, 'SENT');
  assert.equal(row.retry_attempts_count, 2);
  await attemptNotification(row, async () => assert.fail('accepted message was sent again'));
});
