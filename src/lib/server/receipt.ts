import { db } from './db';

export function findReceipt(key: string) {
  const partitions = [{ payment_transactions: db.payment_transactions, parcels: db.parcels },
    ...Object.values(db.tenant_operations ?? {})];
  const scope = partitions.find(partition => partition.payment_transactions.some(p => p.receipt_key === key));
  const payment = scope?.payment_transactions.find(p => p.receipt_key === key);
  const parcel = payment && scope?.parcels.find(p => p.parcel_id === payment.parcel_id);
  if (!payment || !parcel) return null;
  const branch = (id: string) => db.branches.find(b => b.branch_id === id)?.city_town || id;
  return { payment, parcel, route: branch(parcel.origin_branch_id) + ' to ' + branch(parcel.destination_branch_id) };
}
