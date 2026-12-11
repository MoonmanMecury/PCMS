import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

test('parcel lifecycle, tenant boundaries, invoice PDF and verified settlement over HTTP', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'pcms-billing-'));
  const clock = join(directory, 'clock');
  writeFileSync(clock, '2026-10-18T08:00:00Z');
  const preload = join(directory, 'clock.mjs');
  writeFileSync(preload, "import crypto from 'node:crypto';const randomInt=crypto.randomInt.bind(crypto);crypto.randomInt=(min,max,...args)=>min===100000&&max===1000000?593812:randomInt(min,max,...args);import {readFileSync} from 'node:fs';const Real=Date;const now=()=>Real.parse(readFileSync(process.env.PCMS_TEST_CLOCK,'utf8'));globalThis.Date=class extends Real {constructor(...args){super(...(args.length?args:[now()]))}static now(){return now()}static parse(value){return Real.parse(value)}static UTC(...args){return Real.UTC(...args)}};");
  const port = process.env.PCMS_TEST_PORT ?? '3267';
  const origin = 'http://127.0.0.1:' + port;
  const password = randomBytes(24).toString('hex');
  const server = spawn(process.execPath, ['--import', pathToFileURL(preload).href, 'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port], {
    stdio: 'ignore',
    env: { ...process.env, PCMS_TEST_CLOCK: clock, PCMS_DATABASE_URL: process.env.PCMS_E2E_DATABASE_URL ?? '', NODE_ENV: 'production',
      JWT_SECRET: randomBytes(32).toString('hex'), OTP_PEPPER: randomBytes(32).toString('hex'),
      SMS_GATEWAY_PROVIDER: 'MOCK', DEMO_USER_PASSWORD: password },
  });
  t.after(async () => {
    if (server.exitCode === null) { const ended = new Promise(resolve => server.once('exit', resolve)); server.kill(); await ended; }
    unlinkSync(clock);
    unlinkSync(preload);
    rmdirSync(directory);
  });

  let ready = false;
  for (let retry = 0; retry < 40 && server.exitCode === null; retry++) {
    try { ready = (await fetch(origin + '/api/v1/health')).ok; if (ready) break; } catch {}
    await delay(250);
  }
  assert.ok(ready, 'isolated built application started');

  async function call(path, { token, body, status = 200, idempotencyKey } = {}) {
    const response = await fetch(origin + '/api/v1/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (/application\/pdf|text\/csv/.test(response.headers.get('content-type') ?? '')) {
      assert.equal(response.status, status);
      return Buffer.from(await response.arrayBuffer());
    }
    const json = await response.json();
    assert.equal(response.status, status, path + ' ' + JSON.stringify(json));
    return json.data;
  }

  const login = async username => (await call('auth/login', { body: { username, password } })).access_token;
  let admin = await login('admin.banda');
  const command = (token, action, body, status) => call('billing', { token, body: { action, ...body }, status });
  const a = (await command(admin, 'tenant', { name: 'QA Courier A' })).id;
  const b = (await command(admin, 'tenant', { name: 'QA Courier B' })).id;
  for (const [tenantId, username, branchId] of [
    [a, 'qa.origin', 'b-lus-01'], [a, 'qa.destination', 'b-kwe-01'], [b, 'qa.foreign', 'b-lus-01'],
  ]) await command(admin, 'staff', { tenantId, username, branchId, name: username, password, role: 'BRANCH_MGR' });
  let source = await login('qa.origin');
  let destination = await login('qa.destination');
  let foreign = await login('qa.foreign');
  // Directory writes stay restricted to administrators, and dispatch only receives its own roster.
  await call('directory', { token: source, status: 403 });
  const driver = { kind: 'driver', name: 'QA Roster Driver', phone: '0970000003', branchId: 'b-lus-01',
    vehicle: 'QA 101', license: 'TEST-LICENCE', tenantId: a, enabled: true };
  const driverId = (await call('directory', { token: admin, body: driver, status: 201 })).id;
  assert.equal((await call('directory?view=dispatch', { token: source }))[0].name, driver.name);
  assert.ok(!('license' in (await call('directory?view=dispatch', { token: source }))[0]));
  assert.deepEqual(await call('directory?view=dispatch', { token: foreign }), []);
  await call('directory', { token: admin, body: { ...driver, id: driverId, enabled: false } });
  assert.deepEqual(await call('directory?view=dispatch', { token: source }), []);
  const clerk = { kind: 'staff', name: 'QA Clerk', username: 'qa.directory.clerk', role: 'COUNTER_CLERK',
    password, branchId: 'b-lus-01', tenantId: a, enabled: true };
  const clerkId = (await call('directory', { token: admin, body: clerk, status: 201 })).id;
  const clerkToken = await login(clerk.username);
  assert.ok(!('password' in (await call('directory', { token: admin })).staff.find(item => item.id === clerkId)));
  await call('directory', { token: admin, body: { ...clerk, id: clerkId, enabled: false } });
  await call('parcels', { token: clerkToken, status: 401 });
  await call('finance/shifts/open', { token: source, body: { opening_float_zmw: 0 }, status: 201 });
  const registration = {
    destination_branch_id: 'b-kwe-01', sender: { full_name: 'QA Sender', phone: '0970000001' },
    recipient: { full_name: 'QA Collector', phone: '0970000002' },
    dimensions: { actual_weight_kg: 1, length_cm: 10, width_cm: 10, height_cm: 10 }, goods_description: 'Billing test',
  };
  await call('parcels/register', { token: source, body: { ...registration, destination_branch_id: 'b-lus-01' }, status: 422 });
  const request = { token: source, body: registration, status: 201, idempotencyKey: 'parcel-registration-retry' };
  const [parcel, retry] = await Promise.all([call('parcels/register', request), call('parcels/register', request)]);
  assert.equal(parcel.parcel_id, retry.parcel_id);
  assert.equal((await call('parcels/' + parcel.parcel_id.toUpperCase(), { token: source })).parcel.parcel_id, parcel.parcel_id);
  await call('finance/payments', { token: source, body: { parcel_id: parcel.parcel_id,
    payment_method: 'CASH', amount_tendered_zmw: parcel.calculations.total_payable_zmw } });
  assert.deepEqual(await call('parcels', { token: foreign }), []);
  const manifest = await call('manifests', { token: source, body: { destination_branch_id: 'b-kwe-01' }, status: 201 });
  const path = 'manifests/' + manifest.manifest_id;
  await call(path + '/items', { token: source, body: { tracking_reference: parcel.tracking_reference } });
  const unassigned = await call('parcels/register', { token: source, body: registration, status: 201 });
  const exceptions = [];
  for (const type of ['MISSING_FROM_MANIFEST', 'DAMAGED_CARGO', 'MISROUTED']) {
    const other = await call('parcels/register', { token: source, body: registration, status: 201 });
    assert.notEqual(other.tracking_reference, parcel.tracking_reference);
    await call('finance/payments', { token: source, body: { parcel_id: other.parcel_id, payment_method: 'CASH', amount_tendered_zmw: other.calculations.total_payable_zmw } });
    await call(path + '/items', { token: source, body: { tracking_reference: other.tracking_reference } });
    await call(path + '/verify-load', { token: source, body: { tracking_reference: other.tracking_reference } });
    exceptions.push({ type, other });
  }
  const secondManifest = await call('manifests', { token: source, body: { destination_branch_id: 'b-kwe-01' }, status: 201 });
  await call('manifests/' + secondManifest.manifest_id + '/items', { token: source, body: { tracking_reference: parcel.tracking_reference }, status: 409 });
  const dispatchDetails = { vehicle_registration: 'QA 101', driver_full_name: 'QA Driver', driver_phone: '0970000003', tamper_seal_number: 'QA001' };
  await call(path + '/dispatch', { token: source, body: dispatchDetails, status: 409 });
  await call(path + '/verify-load', { token: source, body: { tracking_reference: parcel.parcel_id } });
  await call(path + '/dispatch', { token: source, body: { vehicle_registration: 'QA 101', driver_full_name: 'QA Driver',
    driver_phone: '0970000003', tamper_seal_number: 'QA001' } });
  await call(path + '/arrival', { token: destination, body: { seal_status: 'INTACT' } });
  const detail = async (p, token) => (await call('parcels/' + p.parcel_id, { token })).parcel;
  assert.equal((await detail(parcel, destination)).current_parcel_status, 'DISPATCHED');
  assert.equal((await detail(unassigned, source)).current_parcel_status, 'REGISTERED');
  await call(path + '/dispatch', { token: source, body: dispatchDetails, status: 409 });
  await call(path + '/verify-scan', { token: source, body: { barcode_scanned: parcel.parcel_id }, status: 403 });
  await call(path + '/finalize', { token: destination, body: {}, status: 409 });
  for (const { type, other } of exceptions) {
    await call(path + '/verify-scan', { token: destination, body: { barcode_scanned: other.tracking_reference, exception: type, notes: 'Synthetic receiving discrepancy' } });
    assert.equal((await detail(other, destination)).current_parcel_status, 'DISPATCHED');
  }
  await call(path + '/verify-scan', { token: destination, body: { barcode_scanned: parcel.parcel_id } });
  await call(path + '/verify-scan', { token: destination, body: { barcode_scanned: parcel.parcel_id }, status: 409 });
  const inbound = await call('manifests?board=receiving', { token: destination });
  const issue = inbound.issues.find(row => row.type === 'MISROUTED');
  await call(path + '/verify-scan', { token: destination, body: { barcode_scanned: issue.ref, correction: issue.id, notes: 'Verified paperwork corrected' } });
  await call(path + '/verify-scan', { token: destination, body: { barcode_scanned: issue.ref, exception: 'OTHER', notes: 'Physical parcel still under investigation' } });
  const finalized = await call(path + '/finalize', { token: destination, body: {} });
  assert.equal(finalized.final_status, 'DISCREPANT');
  assert.equal((await detail(parcel, destination)).current_parcel_status, 'RECEIVED');
  const collection = 'parcels/' + parcel.parcel_id + '/collect';
  const handover = { otp_code: '593812', collector_name: 'QA Collector', collector_phone: '0970000002' };
  await call(collection, { token: destination, body: handover, status: 409 });
  await call('parcels/' + parcel.parcel_id + '/storage-allocate', { token: destination, body: { storage_location_code: 'QA-01' } });
  await call(collection, { token: destination, body: { ...handover, otp_code: '000000' }, status: 401 });
  writeFileSync(clock, '2026-10-22T08:00:00Z');
  destination = await login('qa.destination');
  source = await login('qa.origin');
  foreign = await login('qa.foreign');
  await call(collection, { token: destination, body: handover, status: 401 });
  await call('parcels/' + parcel.parcel_id + '/otp/regenerate', { token: destination, body: {} });
  await call(collection, { token: destination, body: handover });
  await call(collection, { token: destination, body: handover, status: 409 });
  const events = (await call('notifications', { token: destination })).filter(row => row.parcelId === parcel.parcel_id);
  for (const event of ['BOOKING_CONFIRMATION', 'DISPATCH_CONFIRMATION', 'DESTINATION_RECEIVED', 'COLLECTION_CONFIRMATION']) {
    assert.equal(events.filter(row => row.event === event).length, 1, event);
  }
  assert.ok(events.every(row => row.state === 'QUEUED'));
  assert.deepEqual(await call('notifications', { token: foreign }), []);
  assert.equal((await call('billing', { token: source })).charges.length, 1);
  assert.equal((await call('billing', { token: foreign })).charges.length, 0);

  writeFileSync(clock, '2026-11-01T08:00:00Z');
  admin = await login('admin.banda');
  source = await login('qa.origin');
  foreign = await login('qa.foreign');
  await command(source, 'draft', { tenantId: a, period: '2026-10' }, 403);
  await command(admin, 'draft', { tenantId: a, period: '2026-10' });
  await command(admin, 'draft', { tenantId: a, period: '2026-10' });
  const drafts = (await call('billing', { token: admin })).drafts;
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].totalNgwee, 50);
  assert.equal((await call('billing', { token: foreign })).drafts, undefined);
  const invoice = (await command(admin, 'issue', { tenantId: a, period: '2026-10' })).id;
  assert.equal((await command(admin, 'issue', { tenantId: a, period: '2026-10' })).id, invoice);
  const url = 'billing?invoice=' + encodeURIComponent(invoice);
  assert.match((await call(url, { token: source })).subarray(0, 4).toString(), /^%PDF/);
  await call(url, { token: foreign, status: 404 });
  const csv = (await call('billing?export=invoices', { token: source })).toString();
  assert.ok(csv.includes(invoice));
  assert.ok(!(await call('billing?export=invoices', { token: foreign })).toString().includes(invoice));
  assert.equal((await call('billing', { token: source })).invoices[0].totalNgwee, 50);
  await command(source, 'review', { paymentId: 'unknown', decision: 'APPROVED' }, 403);
  const partial = (await command(source, 'partial_submit', { invoiceId: invoice, amountNgwee: 20, reference: 'QA-PARTIAL', paidOn: '2026-11-01', proof: 'data:application/pdf;base64,JVBERi0xLjc=' })).id;
  const proofUrl = 'billing?proof=' + partial;
  assert.equal((await call(proofUrl, { token: admin })).toString(), '%PDF-1.7');
  await call(proofUrl, { token: foreign, status: 404 });
  writeFileSync(clock, '2026-11-08T08:00:00Z');
  admin = await login('admin.banda');
  source = await login('qa.origin');
  assert.equal((await call('billing', { token: source })).invoices[0].status, 'PENDING_VERIFICATION');
  await command(admin, 'partial_review', { paymentId: partial, decision: 'APPROVED' });
  await call('parcels/register', { token: source, body: registration, status: 423 });
  assert.equal((await call('parcels', { token: source })).length, 5);
  await command(source, 'dispute', { invoiceId: invoice, reason: 'Check parcel charge' });
  await call('parcels/register', { token: source, body: registration, status: 423 });
  await command(admin, 'resolve', { invoiceId: invoice, reason: 'Verified parcel collection' });
  const final = (await command(source, 'submit', { invoiceId: invoice, amountNgwee: 30, reference: 'QA-FINAL', paidOn: '2026-11-08' })).id;
  assert.equal((await call('billing', { token: source })).invoices[0].balanceNgwee, 30);
  await command(admin, 'review', { paymentId: final, decision: 'APPROVED' });
  assert.equal((await call('billing', { token: source })).invoices[0].status, 'PAID');
  await call('parcels/register', { token: source, body: registration, status: 201 });
  await command(admin, 'hold', { tenantId: a, state: 'SUSPENDED', reason: 'Account review' });
  await call('parcels/register', { token: source, body: registration, status: 423 });
  await command(admin, 'hold', { tenantId: a, state: 'ACTIVE', reason: 'Review complete' });
  await call('parcels/register', { token: source, body: registration, status: 201 });

  const chargeId = (await call('billing', { token: source })).invoices[0].lineItems[0].id;
  await command(admin, 'reverse', { chargeId, reason: 'Approved customer reversal' });
  let updated = (await call('billing', { token: source })).invoices[0];
  assert.equal(updated.totalNgwee, 50);
  assert.equal(updated.refundDueNgwee, 50);
  await command(admin, 'refund', { invoiceId: invoice, amountNgwee: 50, reference: 'QA-REFUND', reason: 'Verified external transfer' });
  updated = (await call('billing', { token: source })).invoices[0];
  assert.equal(updated.refundDueNgwee, 0);
  const overview = await call('billing', { token: admin });
  assert.ok(overview.audit.some(entry => entry.action === 'refund'));
  assert.equal(overview.enforcement.at(-1).state, 'ACTIVE');
});
