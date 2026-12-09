import { db } from './db';

export function findReceipt(key: string) {
  const payment = db.payment_transactions.find(p => p.receipt_key === key);
  const parcel = payment && db.parcels.find(p => p.parcel_id === payment.parcel_id);
  if (!payment || !parcel) return null;
  const branch = (id: string) => db.branches.find(b => b.branch_id === id)?.city_town || id;
  return { payment, parcel, route: branch(parcel.origin_branch_id) + ' to ' + branch(parcel.destination_branch_id) };
}
