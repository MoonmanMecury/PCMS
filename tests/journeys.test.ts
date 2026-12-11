import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canLoad, confirmJourney, type Journey, type JourneyAction } from '../src/lib/journeys.ts';

test('one journey processes ordered stops, retries and cargo holds', () => {
  const stops = ['Mufulira','Kitwe','Ndola','Kabwe','Lusaka'];
  const j: Journey = {id:'trip',routeId:'route',name:'Southbound',vehicleId:'van',driverId:'driver',stops,stopIndex:0,status:'AT_STOP',events:[]};
  const event = (action: JourneyAction) => ({action,key:'event-'+j.events.length,version:j.events.length,actor:'driver',occurredAt:'2026-12-10T08:00:00Z',syncedAt:'2026-12-10T09:00:00Z',device:'phone'});
  for (let i=0;i<stops.length-1;i++) {
    assert.equal(canLoad(j,stops[i],stops.at(-1)!),true);
    assert.equal(canLoad(j,stops[i],'Other'),false);
    assert.equal(canLoad(j,stops[i],stops[0]),false);
    const departure = event('depart');
    assert.throws(()=>confirmJourney(j,departure,true),/cargo/);
    assert.equal(confirmJourney(j,departure,false),true);
    assert.equal(confirmJourney(j,departure,false),false);
    assert.throws(()=>confirmJourney(j,{...event('arrive'),version:0},false),/changed/);
    confirmJourney(j,event('arrive'),true);
    assert.equal(j.stopIndex,i+1);
  }
  assert.throws(()=>confirmJourney(j,event('complete'),true),/cargo/);
  confirmJourney(j,event('complete'),false);
  assert.equal(j.status,'COMPLETED');
  assert.equal(j.events.length,9);
});
