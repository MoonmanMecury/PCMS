import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

test('50 parcels move through four destination manifests', async t => {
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
  const admin = await login('admin.banda');
  const tenantId = (await call('billing', { token: admin, body: { action: 'tenant', name: '50 parcel QA' } })).id;
  const destinations = [
    ['b-kwe-01', 'kitwe', 15], ['b-ndl-01', 'ndola', 15],
    ['b-lvn-01', 'livingstone', 10], ['b-chp-01', 'chipata', 10],
  ];
  for (const [branchId, user] of [['b-lus-01','origin'], ...destinations]) {
    await call('billing', { token: admin, body: { action:'staff', tenantId, username:'qa.'+user, branchId, name:user, password, role:'BRANCH_MGR' } });
  }
  const source = await login('qa.origin');
  const post = (path, body, status = 200, token = source) => call(path, { token, body, status });
  const driver_roster_id = (await post('directory', { kind:'driver', name:'QA Driver', phone:'0970000003', branchId:'b-lus-01', tenantId, vehicle:'QA 101', enabled:true }, 201, admin)).id;
  await post('finance/shifts/open', { opening_float_zmw:0 }, 201);
  const shipments = [];
  const ids = new Set();
  const refs = new Set();
  for (const [branch, user, count] of destinations) {
    const manifest = await post('manifests', { destination_branch_id:branch }, 201);
    const parcels = [];
    for (let i=0;i<count;i++) {
      const parcel = await post('parcels/register', {
        destination_branch_id:branch, sender:{full_name:'QA Sender',phone:'0970000001'},
        recipient:{full_name:'QA Recipient',phone:'0970000002'}, goods_description:'QA parcel '+(ids.size+1),
        dimensions:{actual_weight_kg:1,length_cm:10,width_cm:10,height_cm:10},
      }, 201);
      ids.add(parcel.parcel_id);
      refs.add(parcel.tracking_reference);
      await post('finance/payments', { parcel_id:parcel.parcel_id,payment_method:'CASH',amount_tendered_zmw:parcel.calculations.total_payable_zmw });
      parcels.push(parcel.parcel_id);
    }
    shipments.push({manifest, parcels, user});
  }
  assert.equal(ids.size,50);
  assert.equal(refs.size,50);
  await post('manifests/'+shipments[0].manifest.manifest_id+'/items', { tracking_reference: shipments[1].parcels[0] },422);
  for (const {manifest, parcels, user} of shipments) {
    const path = 'manifests/'+manifest.manifest_id;
    const destination = await login('qa.'+user);
    const dispatch = {vehicle_registration:'QA 101',driver_roster_id,tamper_seal_number:'QA001'};
    for (const id of parcels) await post(path+'/items',{tracking_reference:id});
    await post(path+'/items',{tracking_reference:parcels[0]},409);
    await post(path+'/dispatch',dispatch,409);
    for (const id of parcels) await post(path+'/verify-load',{tracking_reference:id});
    const board = await call('manifests?board=dispatch',{token:source});
    assert.equal(board.rows.filter(r=>r.manifest===manifest.manifest_number && r.state==='LOADING_VERIFIED').length,parcels.length);
    await post(path+'/dispatch',dispatch);
    await post(path+'/arrival',{seal_status:'INTACT'},200,destination);
    await post(path+'/verify-scan',{barcode_scanned:parcels[0]},403);
    await post(path+'/finalize',{},409,destination);
    for (const id of parcels) {
      const detailPath='parcels/'+id;
      assert.equal((await call(detailPath,{token:destination})).parcel.current_parcel_status,'DISPATCHED');
      await post(path+'/verify-scan',{barcode_scanned:id},200,destination);
      await post(detailPath+'/storage-allocate',{storage_location_code:'QA-01'},200,destination);
      const detail = await call(detailPath,{token:destination});
      assert.equal(detail.parcel.current_parcel_status,'AWAITING_COLLECTION');
      assert.equal(detail.custody_history.filter(e=>e.new_status==='RECEIVED').length,1);
    }
    await post(path+'/verify-scan',{barcode_scanned:parcels[0]},409,destination);
    assert.equal((await post(path+'/finalize',{},200,destination)).final_status,'CLOSED_VERIFIED');
    t.diagnostic(user+' — '+parcels.length+' parcels dispatched, received and ready for collection');
  }
});
