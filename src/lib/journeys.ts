export interface CourierRoute { id: string; name: string; stops: string[]; active: boolean }
export interface FleetVehicle { id: string; registration: string; type: string; capacityKg?: number; active: boolean }
export type JourneyAction = 'depart' | 'arrive' | 'complete';
export interface TripEvent { key: string; action: JourneyAction; version: number; stop: string; actor: string; occurredAt: string; syncedAt: string; device: string }
export interface Journey { id: string; name: string; routeId: string; stops: string[]; vehicleId: string; driverId: string; stopIndex: number; status: 'AT_STOP' | 'IN_TRANSIT' | 'COMPLETED'; events: TripEvent[] }
export interface Fleet { routes: CourierRoute[]; vehicles: FleetVehicle[]; journeys: Journey[] }
export const emptyFleet = (): Fleet => ({ routes: [], vehicles: [], journeys: [] });
export function canLoad(j: Journey, origin: string, destination: string) {
  return j.status === 'AT_STOP' && j.stops[j.stopIndex] === origin && j.stops.indexOf(destination) > j.stopIndex;
}
export function confirmJourney(j: Journey, event: Omit<TripEvent, 'stop'>, blocked: boolean) {
  const prior = j.events.find(e => e.key === event.key);
  if (prior) {
    if (prior.action !== event.action || prior.version !== event.version || prior.actor !== event.actor) throw Error('Confirmation conflicts with an earlier event.');
    return false;
  }
  if (event.version !== j.events.length) throw Error('Journey changed. Refresh before confirming.');
  const final = j.stopIndex === j.stops.length - 1;
  if (event.action === 'arrive' && j.status === 'IN_TRANSIT' && !final) {
    j.stopIndex++;
    j.status = 'AT_STOP';
  } else if (j.status === 'AT_STOP' && ((event.action === 'complete' && final) || (event.action === 'depart' && !final))) {
    if (blocked) throw Error('Branch staff must finish cargo operations at this stop.');
    j.status = final ? 'COMPLETED' : 'IN_TRANSIT';
  } else throw Error('Confirmation does not match the current stop.');
  j.events.push({ ...event, stop: j.stops[j.stopIndex] });
  return true;
}
