// Platinum Courier Management System — Domain Type Definitions

export type UserRole = 
  | 'SYS_ADMIN'
  | 'HO_ADMIN'
  | 'BRANCH_MGR'
  | 'COUNTER_CLERK'
  | 'DISPATCH_CLERK'
  | 'RECEIVING_CLERK'
  | 'DRIVER'
  | 'COLLECTION_CLERK';

export interface Branch {
  id: string;
  code: string;
  name: string;
  city: string;
  isHub: boolean;
  phone: string;
}

export interface User {
  tenantId?: string;
  id: string;
  employeeNumber: string;
  username: string;
  fullName: string;
  role: UserRole;
  homeBranchId: string;
  mobilePhone: string;
}

export type ParcelStatus = 
  | 'REGISTERED'
  | 'READY_FOR_DISPATCH'
  | 'MANIFESTED'
  | 'DISPATCHED'
  | 'IN_TRANSIT'
  | 'ARRIVED_AT_BRANCH'
  | 'RECEIVED'
  | 'IN_STORAGE'
  | 'AWAITING_COLLECTION'
  | 'COLLECTED'
  | 'OVERDUE'
  | 'RETURN_INITIATED'
  | 'RETURN_DISPATCHED'
  | 'RETURNED_TO_SENDER'
  | 'DAMAGED'
  | 'MISSING'
  | 'DISPOSED'
  | 'VOID';

export type CustodyHolderType =
  | 'BRANCH_INTAKE'
  | 'BRANCH_STAGING'
  | 'IN_TRANSIT_CARRIER'
  | 'BRANCH_RECEIVING'
  | 'BRANCH_INVENTORY'
  | 'BRANCH_QUARANTINE'
  | 'RELEASED_CUSTOMER'
  | 'RELEASED_PROXY';

export type PaymentMethod = 'CASH' | 'MOBILE_MONEY' | 'POS_CARD';
export type PaymentStatus = 'PENDING' | 'PAID' | 'REVERSED_REFUND';

export interface ParcelDimensions {
  actualWeightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  volumetricWeightKg: number;
  chargeableWeightKg: number;
}

export interface ParcelPricing {
  baseFreightZmw: number;
  insuranceFeeZmw: number;
  vatTaxZmw: number;
  totalPayableZmw: number;
}

export interface Parcel {
  id: string;
  trackingReference: string; // PLT-YYYYMMDD-NNNNN
  originBranchId: string;
  destinationBranchId: string;
  currentCustodyBranchId: string;
  currentStatus: ParcelStatus;
  currentCustodyHolderType: CustodyHolderType;
  currentCustodyHolderId: string;
  storageLocationCode?: string;

  senderName: string;
  senderPhone: string;
  senderNationalId?: string;

  recipientName: string;
  recipientPhone: string;
  recipientAddress?: string;

  goodsDescription: string;
  declaredValueZmw: number;
  isFragile: boolean;
  isPerishable: boolean;
  specialHandlingNotes?: string;

  dimensions: ParcelDimensions;
  pricing: ParcelPricing;

  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  paymentReference?: string;
  paymentReceiptNumber?: string;

  collectionOtpHash?: string;
  collectionOtpExpiry?: string;

  isProxyCollection?: boolean;
  collectorName?: string;
  collectorIdType?: string;
  collectorIdNumber?: string;

  damageCategory?: 'CRUSHED' | 'TORN' | 'WET_LIQUID_LEAK' | 'BROKEN_CONTENTS' | 'TAMPERED_OPEN';
  damageNotes?: string;
  receivedAt?: string;
  discrepancyType?: 'DAMAGED' | 'MISSING' | 'SURPLUS';

  bookingTimestamp: string;
  lastUpdatedTimestamp: string;
}

export interface Manifest {
  id: string;
  manifestNumber: string; // MAN-YYYYMMDD-ORIGIN-DEST-NN
  originBranchId: string;
  destinationBranchId: string;
  status: 'OPEN' | 'SEALED' | 'DISPATCHED' | 'ARRIVED' | 'VERIFYING' | 'CANCELLED' | 'CLOSED_VERIFIED' | 'DISCREPANT';
  tamperSealNumber?: string;
  sealStatus?: 'INTACT' | 'BROKEN' | 'MISSING';
  vehicleRegistration?: string;
  carrierType?: 'INTERNAL_FLEET' | 'THIRD_PARTY_CARRIER';
  driverFullName?: string;
  driverPhone?: string;
  driverLicenseNumber?: string;
  parcelIds: string[];
  verifiedParcelIds?: string[];
  missingParcelIds?: string[];
  damagedParcelIds?: string[];
  totalWeightKg?: number;
  totalDeclaredValueZmw?: number;
  dispatchedAt?: string;
  arrivedAt?: string;
  closedAt?: string;
  createdAt: string;
}

export type NavView =
  | 'dashboard'
  | 'booking'
  | 'tracking'
  | 'roster'
  | 'manifests'
  | 'receiving'
  | 'collection'
  | 'exceptions'
  | 'payments'
  | 'reconciliation'
  | 'billing'
  | 'tariffs'
  | 'branches'
  | 'employees'
  | 'vehicles'
  | 'reports'
  | 'audit'
  | 'settings'
  | 'profile';

