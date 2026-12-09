import { Parcel, Manifest, UserRole } from '@/types';
import { calculateDimensions, calculatePricing } from './tariff-calculator';

const STORAGE_KEY_PARCELS = 'pcms_parcels_db_v1';
const STORAGE_KEY_MANIFESTS = 'pcms_manifests_db_v1';
const STORAGE_KEY_AUTH = 'pcms_current_user_v1';

// Seed initial sample data if empty
const INITIAL_PARCELS: Parcel[] = [
  {
    id: 'p-001',
    trackingReference: 'PLT-20261122-00001',
    originBranchId: 'b-lus-01',
    destinationBranchId: 'b-kwe-01',
    currentCustodyBranchId: 'b-kwe-01',
    currentStatus: 'AWAITING_COLLECTION',
    currentCustodyHolderType: 'BRANCH_INVENTORY',
    currentCustodyHolderId: 'RACK-B-04',
    storageLocationCode: 'RACK-B-04',
    senderName: 'Mutinta Hamoonga',
    senderPhone: '+260 977 123456',
    recipientName: 'Bwalya Chanda',
    recipientPhone: '+260 966 654321',
    recipientAddress: 'Stand 44, Parklands, Kitwe',
    goodsDescription: 'Medical diagnostic samples (Urgent)',
    declaredValueZmw: 2500,
    isFragile: true,
    isPerishable: false,
    dimensions: calculateDimensions(2.5, 30, 20, 15),
    pricing: calculatePricing(2.5, 2500),
    paymentStatus: 'PAID',
    paymentMethod: 'MOBILE_MONEY',
    paymentReference: 'MM-9928341',
    paymentReceiptNumber: 'RCP-LUS-20261122-0001',
    collectionOtpHash: '839201', // Plaintext demo display
    collectionOtpExpiry: new Date(Date.now() + 72 * 3600000).toISOString(),
    bookingTimestamp: new Date(Date.now() - 86400000).toISOString(),
    lastUpdatedTimestamp: new Date().toISOString()
  },
  {
    id: 'p-002',
    trackingReference: 'PLT-20261122-00002',
    originBranchId: 'b-lus-01',
    destinationBranchId: 'b-kwe-01',
    currentCustodyBranchId: 'b-lus-01',
    currentStatus: 'READY_FOR_DISPATCH',
    currentCustodyHolderType: 'BRANCH_STAGING',
    currentCustodyHolderId: 'OUTBOUND-BAY-01',
    senderName: 'Kondwani Phiri',
    senderPhone: '+260 955 889900',
    recipientName: 'Taonga Banda',
    recipientPhone: '+260 971 334455',
    goodsDescription: 'Legal tender documents and land registry deeds',
    declaredValueZmw: 500,
    isFragile: false,
    isPerishable: false,
    dimensions: calculateDimensions(1.0, 35, 25, 5),
    pricing: calculatePricing(1.0, 500),
    paymentStatus: 'PAID',
    paymentMethod: 'CASH',
    paymentReceiptNumber: 'RCP-LUS-20261122-0002',
    bookingTimestamp: new Date().toISOString(),
    lastUpdatedTimestamp: new Date().toISOString()
  }
];

// Initial demo manifests
const INITIAL_MANIFESTS: Manifest[] = [
  {
    id: 'm-001',
    manifestNumber: 'MAN-20261121-LUS-KWE-01',
    originBranchId: 'b-lus-01',
    destinationBranchId: 'b-kwe-01',
    status: 'ARRIVED',
    carrierType: 'INTERNAL_FLEET',
    vehicleRegistration: 'BAE 4920 ZM',
    driverFullName: 'Mabvuto Tembo',
    driverPhone: '+260 977 445566',
    driverLicenseNumber: 'DL-992011',
    tamperSealNumber: 'SEAL-88391',
    parcelIds: ['p-001'],
    totalWeightKg: 2.5,
    totalDeclaredValueZmw: 2500,
    dispatchedAt: new Date(Date.now() - 86400000).toISOString(),
    arrivedAt: new Date(Date.now() - 3600000).toISOString(),
    createdAt: new Date(Date.now() - 90000000).toISOString()
  }
];

export function getStoredParcels(): Parcel[] {
  if (typeof window === 'undefined') return INITIAL_PARCELS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PARCELS);
    const stored: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(stored) ? stored : INITIAL_PARCELS;
  } catch {
    return INITIAL_PARCELS;
  }
}

export function saveStoredParcels(parcels: Parcel[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY_PARCELS, JSON.stringify(parcels));
}

export function getStoredManifests(): Manifest[] {
  if (typeof window === 'undefined') return INITIAL_MANIFESTS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MANIFESTS);
    const stored: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(stored) ? stored : INITIAL_MANIFESTS;
  } catch {
    return INITIAL_MANIFESTS;
  }
}

export function saveStoredManifests(manifests: Manifest[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY_MANIFESTS, JSON.stringify(manifests));
}

// Generate new unique tracking sequence PLT-YYYYMMDD-NNNNN (FR-BOK-003)
export function generateNextTrackingNumber(): string {
  const parcels = getStoredParcels();
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const count = parcels.length + 1;
  const seq = String(count).padStart(5, '0');
  return `PLT-${dateStr}-${seq}`;
}

// Generate unique manifest sequence MAN-YYYYMMDD-ORIGIN-DEST-NN (DEC-001)
export function generateNextManifestNumber(originCode: string, destCode: string): string {
  const manifests = getStoredManifests();
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const oCode = originCode.split('-')[0] || originCode;
  const dCode = destCode.split('-')[0] || destCode;
  const prefix = `MAN-${dateStr}-${oCode}-${dCode}`;
  const matching = manifests.filter(m => m.manifestNumber.startsWith(prefix));
  const seq = String(matching.length + 1).padStart(2, '0');
  return `${prefix}-${seq}`;
}
