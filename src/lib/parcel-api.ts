import type { DbManifest, DbParcel } from './server/db';
import type { Manifest, Parcel } from '@/types';

export function parcelFromApi(row: DbParcel): Parcel {
  return {
    id: row.parcel_id, trackingReference: row.tracking_reference, originBranchId: row.origin_branch_id,
    destinationBranchId: row.destination_branch_id, currentCustodyBranchId: row.current_custody_branch_id,
    currentStatus: row.current_parcel_status as Parcel['currentStatus'],
    currentCustodyHolderType: row.current_custody_holder_type as Parcel['currentCustodyHolderType'],
    currentCustodyHolderId: row.current_custody_holder_id, storageLocationCode: row.storage_location_code,
    senderName: row.sender_name, senderPhone: row.sender_phone, recipientName: row.recipient_name,
    recipientPhone: row.recipient_phone, goodsDescription: row.description_of_goods, declaredValueZmw: row.declared_value_zmw,
    isFragile: row.is_fragile, isPerishable: row.is_perishable, specialHandlingNotes: row.special_handling_notes,
    dimensions: { actualWeightKg: row.actual_weight_kg, lengthCm: row.length_cm, widthCm: row.width_cm, heightCm: row.height_cm,
      volumetricWeightKg: row.volumetric_weight_kg, chargeableWeightKg: row.chargeable_weight_kg },
    pricing: { baseFreightZmw: row.base_freight_zmw, insuranceFeeZmw: row.insurance_fee_zmw,
      vatTaxZmw: row.vat_tax_zmw, totalPayableZmw: row.total_amount_zmw },
    paymentStatus: row.payment_status, paymentMethod: row.payment_method, paymentReference: row.payment_reference,
    paymentReceiptNumber: row.receipt_number, bookingTimestamp: row.booking_timestamp, lastUpdatedTimestamp: row.updated_at,
  };
}

export function manifestFromApi(row: DbManifest & { parcel_ids: string[] }): Manifest {
  return { id: row.manifest_id, manifestNumber: row.manifest_number, originBranchId: row.origin_branch_id,
    destinationBranchId: row.destination_branch_id, status: row.manifest_status, tamperSealNumber: row.tamper_seal_number,
    sealStatus: row.seal_status, vehicleRegistration: row.vehicle_registration, carrierType: row.carrier_type,
    driverFullName: row.driver_full_name, driverPhone: row.driver_phone, parcelIds: row.parcel_ids,
    totalWeightKg: row.total_weight_kg, createdAt: row.created_at, arrivedAt: row.arrived_at,
    closedAt: row.closed_at, dispatchedAt: row.dispatched_at };
}
