// PCMS Backend — In-Memory Database Store
// Mirrors PostgreSQL 16 DDL schema (01-schema-ddl.sql) for zero-dependency dev & test;
// database queries are cleanly isolated so production can swap to a pg connection pool.

import { hashPassword, hashOtp, generateSalt } from './crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool } from 'pg';
import type { DriverRecord } from '../directory';
import { createBillingLedger, recordUsage, type BillingLedger } from './billing-ledger';

// ============================================================================
// TYPES (mirror DDL enums)
// ============================================================================

export type UserRole =
  | 'SYS_ADMIN'
  | 'HO_ADMIN'
  | 'BRANCH_MGR'
  | 'COUNTER_CLERK'
  | 'DISPATCH_CLERK'
  | 'RECEIVING_CLERK'
  | 'DRIVER'
  | 'COLLECTION_CLERK';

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
  | 'IN_TRANSIT_INVESTIGATION'
  | 'RELEASED_CUSTOMER'
  | 'RELEASED_PROXY'
  | 'DISPOSED_AUTHORITY';

export type PaymentMethod = 'CASH' | 'MOBILE_MONEY' | 'POS_CARD';
export type PaymentStatus = 'PENDING' | 'PAID' | 'REVERSED_REFUND';
export type ManifestStatus =
  | 'OPEN'
  | 'SEALED'
  | 'DISPATCHED'
  | 'ARRIVED'
  | 'VERIFYING'
  | 'CANCELLED'
  | 'CLOSED_VERIFIED'
  | 'DISCREPANT';
export type ShiftStatus =
  | 'OPEN'
  | 'SUBMITTED'
  | 'BALANCED'
  | 'VARIANCE_UNRESOLVED'
  | 'VARIANCE_APPROVED';

export type IdDocumentType = 'NRC' | 'PASSPORT' | 'DRIVERS_LICENCE';
export type ProxyRelationship = 'SELF' | 'FAMILY' | 'COLLEAGUE' | 'COURIER_AGENT' | 'OTHER';
export type DiscrepancyType =
  | 'MISSING_FROM_MANIFEST'
  | 'DAMAGED_CARGO'
  | 'SURPLUS_UNMANIFESTED'
  | 'MISROUTED' | 'WRONG_BRANCH' | 'OTHER'
  | 'LABEL_UNREADABLE';
export type DamageCategory =
  | 'CRUSHED'
  | 'TORN'
  | 'WET_LIQUID_LEAK'
  | 'BROKEN_CONTENTS'
  | 'TAMPERED_OPEN';
export type NotificationEventType =
  | 'DISPATCH_CONFIRMATION'
  | 'DESTINATION_RECEIVED'
  | 'PAYMENT_CONFIRMATION'
  | 'BOOKING_CONFIRMATION'
  | 'ARRIVAL_OTP'
  | 'OVERDUE_REMINDER'
  | 'COLLECTION_CONFIRMATION'
  | 'RETURN_NOTICE';

// ============================================================================
// ROW INTERFACES (mirror DDL tables)
// ============================================================================

export interface DbBranch {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  city_town: string;
  physical_address: string;
  contact_phone: string;
  is_hub: boolean;
  is_active: boolean;
  created_at: string;
}

export interface DbUser {
  tenant_id?: string;
  user_id: string;
  employee_number: string;
  username: string;
  password_hash: string; // scrypt salt:derived hash
  full_name: string;
  mobile_phone: string;
  home_branch_id: string;
  assigned_role: UserRole;
  account_status: 'ACTIVE' | 'SUSPENDED' | 'LOCKED' | 'DEACTIVATED';
  failed_login_attempts: number;
  locked_until?: string;
  last_login_at?: string;
  created_at: string;
}

export interface DbParcel {
  tenant_id?: string;
  parcel_id: string;
  tracking_reference: string;
  origin_branch_id: string;
  destination_branch_id: string;
  current_custody_branch_id: string;
  current_parcel_status: ParcelStatus;
  current_custody_holder_type: CustodyHolderType;
  current_custody_holder_id: string;
  storage_location_code?: string;
  sender_name: string;
  sender_phone: string;
  sender_national_id?: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_physical_address?: string;
  description_of_goods: string;
  declared_value_zmw: number;
  is_fragile: boolean;
  is_perishable: boolean;
  special_handling_notes?: string;
  is_proxy_collection: boolean;
  is_manager_override_release: boolean;
  booking_timestamp: string;
  created_at: string;
  updated_at: string;
  // Dimensions
  actual_weight_kg: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  volumetric_weight_kg: number;
  chargeable_weight_kg: number;
  // Pricing & Payment
  base_freight_zmw: number;
  insurance_fee_zmw: number;
  vat_tax_zmw: number;
  total_amount_zmw: number;
  payment_method?: PaymentMethod;
  payment_status: PaymentStatus;
  payment_reference?: string;
  receipt_number?: string;
}

export interface DbManifest {
  journey_id?: string;
  manifest_id: string;
  manifest_number: string;
  origin_branch_id: string;
  destination_branch_id: string;
  manifest_type: 'STANDARD' | 'RETURN' | 'TRANSSHIPMENT';
  manifest_status: ManifestStatus;
  tamper_seal_number?: string;
  seal_status?: 'INTACT' | 'BROKEN' | 'MISSING';
  vehicle_registration?: string;
  carrier_type?: 'INTERNAL_FLEET' | 'THIRD_PARTY_CARRIER';
  driver_full_name?: string;
  driver_phone?: string;
  driver_id_number?: string;
  created_by_user_id: string;
  dispatched_at?: string;
  arrived_at?: string;
  closed_at?: string;
  total_parcels_count: number;
  total_weight_kg: number;
  created_at: string;
  updated_at: string;
}

export interface DbManifestItem {
  manifest_item_id: string;
  manifest_id: string;
  parcel_id: string;
  loading_scanned_at?: string;
  loading_verified_by?: string;
  receiving_scanned_at?: string;
  verification_status: 'PENDING' | 'VERIFIED_PRESENT' | 'FLAGGED_MISSING' | 'FLAGGED_DAMAGED' | 'UNDER_INVESTIGATION';
}

export interface DbOtpRecord {
  otp_id: string;
  parcel_id: string;
  hashed_otp: string; // Strictly salted HMAC-SHA256 (DEC-015) — zero plaintext
  salt: string;
  expiration_timestamp: string;
  failed_attempts_count: number;
  is_locked: boolean;
  is_used: boolean;
  regeneration_count: number;
  dispatched_to_phone: string;
  created_at: string;
}

export interface DbCollectionRecord {
  collection_id: string;
  parcel_id: string;
  release_receipt_number: string;
  collection_timestamp: string;
  collection_clerk_user_id: string;
  branch_id: string;
  is_proxy_collection: boolean;
  is_manager_override: boolean;
  collector_full_name: string;
  collector_id_type?: IdDocumentType;
  collector_id_number?: string;
  collector_phone: string;
  relationship_to_recipient: ProxyRelationship;
  override_justification?: string;
  approved_by_manager_id?: string;
  created_at: string;
}

export interface DbDiscrepancyRecord {
  discrepancy_id: string;
  parcel_id?: string;
  manifest_id?: string;
  reporting_branch_id: string;
  reporting_user_id: string;
  discrepancy_type: DiscrepancyType;
  damage_category?: DamageCategory;
  severity_level?: 'COSMETIC' | 'MODERATE' | 'TOTAL_LOSS';
  narrative_notes: string;
  quarantine_bin_code?: string;
  discrepancy_status: 'OPEN_INVESTIGATION' | 'RESOLVED_DELIVERABLE' | 'RETURN_AUTHORIZED' | 'CLAIMS_ESCALATED';
  resolution_notes?: string;
  resolved_by_manager_id?: string;
  resolved_at?: string;
  created_at: string;
}

export interface DbNotificationRecord {
  notification_id: string;
  parcel_id?: string;
  event_type: NotificationEventType;
  recipient_phone: string;
  message_body_masked: string;
  tenant_id?: string;
  channel?: 'SMS' | 'WHATSAPP';
  last_attempt_at?: string;
  protected_message?: string;
  otp_id?: string;
  queued_at: string;
  sent_at?: string;
  delivery_status: 'QUEUED' | 'SENT' | 'FAILED_RETRYING' | 'FAILED_TERMINAL';
  retry_attempts_count: number;
  external_gateway_ref?: string;
  error_code?: string;
}

export interface DbCustodyEvent {
  event_id: number;
  parcel_id: string;
  previous_status?: ParcelStatus;
  new_status: ParcelStatus;
  transition_rule_id: string;
  previous_custody_holder?: string;
  new_custody_holder: string;
  branch_id: string;
  acting_user_id: string;
  acting_role: UserRole;
  sub_location_code?: string;
  related_entity_id?: string;
  justification_text?: string;
  timestamp_utc: string;
}

export interface DbAuditLog {
  audit_id: number;
  timestamp_utc: string;
  acting_user_id: string;
  acting_role: UserRole;
  branch_id: string;
  event_name: string;
  entity_type: string;
  entity_id: string;
  override_type?: string;
  justification_text?: string;
  details_jsonb?: Record<string, unknown>;
}

export interface DbCashierShift {
  shift_id: string;
  branch_id: string;
  cashier_user_id: string;
  opened_at: string;
  closed_at?: string;
  opening_float_zmw: number;
  counted_cash_zmw: number;
  counted_pos_zmw: number;
  counted_momo_zmw: number;
  expected_cash_zmw: number;
  expected_pos_zmw: number;
  expected_momo_zmw: number;
  cash_variance_zmw: number;
  shift_status: ShiftStatus;
  variance_justification?: string;
  approved_by_manager_id?: string;
}

export interface DbPaymentTransaction {
  receipt_key?: string;
  whatsapp_status?: 'sending' | 'accepted' | 'failed' | 'unknown';
  payment_id: string;
  receipt_number: string;
  parcel_id: string;
  cashier_shift_id: string;
  cashier_user_id: string;
  branch_id: string;
  payment_method: PaymentMethod;
  base_freight_zmw: number;
  insurance_fee_zmw: number;
  vat_tax_zmw: number;
  total_amount_zmw: number;
  amount_tendered_zmw: number;
  change_given_zmw: number;
  external_reference?: string;
  payment_status: PaymentStatus;
  payment_timestamp: string;
}

export interface DbDailyReconciliation {
  reconciliation_id: string;
  branch_id: string;
  trading_date: string;
  authorizing_manager_id: string;
  total_revenue_zmw: number;
  total_cash_zmw: number;
  total_pos_zmw: number;
  total_momo_zmw: number;
  net_variance_zmw: number;
  variance_justification?: string;
  is_locked: boolean;
  sign_off_timestamp: string;
}

// ============================================================================
// SEED DATA
// ============================================================================

const SEED_BRANCHES: DbBranch[] = [
  { branch_id: 'b-lus-01', branch_code: 'LUS-CENTRAL', branch_name: 'Lusaka Central Main Hub', city_town: 'Lusaka', physical_address: 'Plot 1234 Cairo Road', contact_phone: '+260 211 250001', is_hub: true, is_active: true, created_at: '2026-01-01T00:00:00Z' },
  { branch_id: 'b-kwe-01', branch_code: 'KWE-MAIN', branch_name: 'Kitwe Copperbelt Depot', city_town: 'Kitwe', physical_address: 'Stand 456 Freedom Ave', contact_phone: '+260 212 220002', is_hub: true, is_active: true, created_at: '2026-01-01T00:00:00Z' },
  { branch_id: 'b-ndl-01', branch_code: 'NDL-DEPOT', branch_name: 'Ndola Commercial Depot', city_town: 'Ndola', physical_address: 'Plot 789 Buteko Ave', contact_phone: '+260 212 610003', is_hub: false, is_active: true, created_at: '2026-01-01T00:00:00Z' },
  { branch_id: 'b-lvn-01', branch_code: 'LVN-SOUTH', branch_name: 'Livingstone Southern Hub', city_town: 'Livingstone', physical_address: 'Mosi-oa-Tunya Rd', contact_phone: '+260 213 320004', is_hub: false, is_active: true, created_at: '2026-01-01T00:00:00Z' },
  { branch_id: 'b-chp-01', branch_code: 'CHP-EAST', branch_name: 'Chipata Eastern Depot', city_town: 'Chipata', physical_address: 'Main Market Rd', contact_phone: '+260 216 220005', is_hub: false, is_active: true, created_at: '2026-01-01T00:00:00Z' }
];

function createSeedUsers(): DbUser[] {
  const password = process.env.DEMO_USER_PASSWORD ||
    (process.env.NODE_ENV === 'production' ? undefined : 'platinum123');
  if (!password) return [];
  const defaultPassHash = hashPassword(password);
  return [
    { user_id: 'u-grace', employee_number: 'EMP-0012', username: 'grace.mwamba', password_hash: defaultPassHash, full_name: 'Grace Mwamba', mobile_phone: '+260 971 112233', home_branch_id: 'b-lus-01', assigned_role: 'COUNTER_CLERK', account_status: 'ACTIVE', failed_login_attempts: 0, created_at: '2026-01-01T00:00:00Z' },
    { user_id: 'u-joseph', employee_number: 'EMP-0004', username: 'joseph.banda', password_hash: defaultPassHash, full_name: 'Joseph Banda', mobile_phone: '+260 966 223344', home_branch_id: 'b-lus-01', assigned_role: 'BRANCH_MGR', account_status: 'ACTIVE', failed_login_attempts: 0, created_at: '2026-01-01T00:00:00Z' },
    { user_id: 'u-chimwemwe', employee_number: 'EMP-0021', username: 'chimwemwe.phiri', password_hash: defaultPassHash, full_name: 'Chimwemwe Phiri', mobile_phone: '+260 977 334455', home_branch_id: 'b-lus-01', assigned_role: 'DISPATCH_CLERK', account_status: 'ACTIVE', failed_login_attempts: 0, created_at: '2026-01-01T00:00:00Z' },
    { user_id: 'u-natasha', employee_number: 'EMP-0019', username: 'natasha.siame', password_hash: defaultPassHash, full_name: 'Natasha Siame', mobile_phone: '+260 955 445566', home_branch_id: 'b-kwe-01', assigned_role: 'COLLECTION_CLERK', account_status: 'ACTIVE', failed_login_attempts: 0, created_at: '2026-01-01T00:00:00Z' },
    { user_id: 'u-mutale', employee_number: 'EMP-0025', username: 'mutale.chanda', password_hash: defaultPassHash, full_name: 'Mutale Chanda', mobile_phone: '+260 975 778899', home_branch_id: 'b-kwe-01', assigned_role: 'RECEIVING_CLERK', account_status: 'ACTIVE', failed_login_attempts: 0, created_at: '2026-01-01T00:00:00Z' },
    { user_id: 'u-kelvin', employee_number: 'EMP-0008', username: 'kelvin.mulenga', password_hash: defaultPassHash, full_name: 'Kelvin Mulenga', mobile_phone: '+260 966 889900', home_branch_id: 'b-kwe-01', assigned_role: 'BRANCH_MGR', account_status: 'ACTIVE', failed_login_attempts: 0, created_at: '2026-01-01T00:00:00Z' },
    { user_id: 'u-admin', employee_number: 'EMP-0001', username: 'admin.banda', password_hash: defaultPassHash, full_name: 'Executive Administrator', mobile_phone: '+260 977 000111', home_branch_id: 'b-lus-01', assigned_role: 'SYS_ADMIN', account_status: 'ACTIVE', failed_login_attempts: 0, created_at: '2026-01-01T00:00:00Z' }
  ];
}

// ============================================================================
// SINGLETON IN-MEMORY DB (survives HMR via globalThis)
// ============================================================================

export interface InMemoryDb {
  fleet?: import('../journeys').Fleet;
  billing?: BillingLedger;
  drivers?: DriverRecord[];
  tenant_operations?: Record<string, OperationalState>;
  branches: DbBranch[];
  users: DbUser[];
  parcels: DbParcel[];
  manifests: DbManifest[];
  manifest_items: DbManifestItem[];
  otp_records: DbOtpRecord[];
  collection_records: DbCollectionRecord[];
  discrepancy_records: DbDiscrepancyRecord[];
  notification_queue: DbNotificationRecord[];
  custody_events: DbCustodyEvent[];
  audit_logs: DbAuditLog[];
  cashier_shifts: DbCashierShift[];
  payment_transactions: DbPaymentTransaction[];
  daily_reconciliations: DbDailyReconciliation[];
  active_sessions: Map<string, string>;
  revoked_jtis: Set<string>;
  idempotency_cache: Map<string, { status: number; body: unknown }>;
  _parcelSeq: number;
  _auditSeq: number;
  _custodySeq: number;
  _releaseSeq: number;
}

const globalRef = globalThis as unknown as { __pcms_db_v2?: InMemoryDb };

function initDb(): InMemoryDb {
  if (globalRef.__pcms_db_v2) return globalRef.__pcms_db_v2;

  const seedSalt = generateSalt();
  const seedOtpHash = hashOtp(process.env.DEMO_SEED_OTP || '839201', seedSalt);

  const seedParcel: DbParcel = {
    parcel_id: 'p-001',
    tracking_reference: 'PLT-20261122-00001',
    origin_branch_id: 'b-lus-01',
    destination_branch_id: 'b-kwe-01',
    current_custody_branch_id: 'b-kwe-01',
    current_parcel_status: 'AWAITING_COLLECTION',
    current_custody_holder_type: 'BRANCH_INVENTORY',
    current_custody_holder_id: 'RACK-B-04',
    storage_location_code: 'RACK-B-04',
    sender_name: 'Mutinta Hamoonga',
    sender_phone: '+260 977 123456',
    recipient_name: 'Bwalya Chanda',
    recipient_phone: '+260 966 654321',
    recipient_physical_address: 'Stand 44, Parklands, Kitwe',
    description_of_goods: 'Medical diagnostic samples (Urgent)',
    declared_value_zmw: 2500,
    is_fragile: true,
    is_perishable: false,
    is_proxy_collection: false,
    is_manager_override_release: false,
    booking_timestamp: '2026-11-22T08:00:00Z',
    created_at: '2026-11-22T08:00:00Z',
    updated_at: '2026-11-22T12:00:00Z',
    actual_weight_kg: 2.5,
    length_cm: 30,
    width_cm: 20,
    height_cm: 15,
    volumetric_weight_kg: 1.8,
    chargeable_weight_kg: 2.5,
    base_freight_zmw: 50,
    insurance_fee_zmw: 37.5,
    vat_tax_zmw: 8,
    total_amount_zmw: 95.5,
    payment_method: 'MOBILE_MONEY',
    payment_status: 'PAID',
    payment_reference: 'MM-9928341',
    receipt_number: 'RCP-LUS-20261122-0001'
  };

  const dbInstance: InMemoryDb = {
    branches: [...SEED_BRANCHES],
    users: createSeedUsers(),
    parcels: [seedParcel],
    manifests: [],
    manifest_items: [],
    otp_records: [
      {
        otp_id: 'otp-seed-001',
        parcel_id: 'p-001',
        hashed_otp: seedOtpHash,
        salt: seedSalt,
        expiration_timestamp: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        failed_attempts_count: 0,
        is_locked: false,
        is_used: false,
        regeneration_count: 0,
        dispatched_to_phone: '+260 966 654321',
        created_at: '2026-11-22T12:00:00Z'
      }
    ],
    collection_records: [],
    discrepancy_records: [],
    notification_queue: [],
    custody_events: [],
    audit_logs: [],
    cashier_shifts: [],
    payment_transactions: [],
    daily_reconciliations: [],
    active_sessions: new Map(),
    revoked_jtis: new Set(),
    idempotency_cache: new Map(),
    _parcelSeq: 1,
    _auditSeq: 0,
    _custodySeq: 0,
    _releaseSeq: 0
  };

  globalRef.__pcms_db_v2 = dbInstance;
  return dbInstance;
}

const requestDatabase = new AsyncLocalStorage<InMemoryDb>();
const tenantOperation = new AsyncLocalStorage<OperationalState>();
let pool: Pool | undefined;

const operationalDefaults = () => ({
  fleet: undefined as import('../journeys').Fleet | undefined,
  parcels: [] as DbParcel[], manifests: [] as DbManifest[], manifest_items: [] as DbManifestItem[],
  otp_records: [] as DbOtpRecord[], collection_records: [] as DbCollectionRecord[],
  discrepancy_records: [] as DbDiscrepancyRecord[], notification_queue: [] as DbNotificationRecord[],
  custody_events: [] as DbCustodyEvent[], audit_logs: [] as DbAuditLog[], cashier_shifts: [] as DbCashierShift[],
  payment_transactions: [] as DbPaymentTransaction[], daily_reconciliations: [] as DbDailyReconciliation[],
  _parcelSeq: 0, _auditSeq: 0, _custodySeq: 0, _releaseSeq: 0,
});

type OperationalState = ReturnType<typeof operationalDefaults>;

function stateForKey(key: keyof InMemoryDb) {
  const operational = tenantOperation.getStore();
  return operational && (key === 'fleet' || Object.hasOwn(operational, key)) ? operational : requestDatabase.getStore() ?? initDb();
}

export const db = new Proxy({} as InMemoryDb, {
  get(_, key: keyof InMemoryDb) {
    return Reflect.get(stateForKey(key), key);
  },
  set(_, key: keyof InMemoryDb, value: unknown) {
    return Reflect.set(stateForKey(key), key, value);
  },
});

/** Called inside the same database write as the successful collection. */
export function recordCollectedParcelCharge(parcel: DbParcel, completedAt: string) {
  if (!parcel.tenant_id) return;
  db.billing ??= createBillingLedger();
  recordUsage(db.billing, {
    tenantId: parcel.tenant_id, parcelId: parcel.parcel_id, trackingReference: parcel.tracking_reference,
    completedAt, status: parcel.current_parcel_status, paymentStatus: parcel.payment_status,
  });
}

type StoredState = Omit<InMemoryDb, 'active_sessions' | 'revoked_jtis' | 'idempotency_cache'> & {
  active_sessions: [string, string][];
  revoked_jtis: string[];
  idempotency_cache: [string, { status: number; body: unknown }][];
};

function serialize(state: InMemoryDb): StoredState {
  return {
    ...state,
    active_sessions: [...state.active_sessions],
    revoked_jtis: [...state.revoked_jtis],
    idempotency_cache: [...state.idempotency_cache],
  };
}

export async function withDatabase<T>(operation: () => Promise<T> | T, write = false): Promise<T> {
  const connectionString = process.env.PCMS_DATABASE_URL;
  if (!connectionString || requestDatabase.getStore()) return operation();
  pool ??= new Pool({ connectionString, max: 2, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (write) await client.query('SELECT pg_advisory_xact_lock(52760154)');
    const existing = await client.query<{ payload: StoredState }>('SELECT payload FROM pcms_private.state WHERE id = 1');
    const seed = () => {
      const initial = serialize(initDb());
      return { ...initial, users: process.env.DEMO_USER_PASSWORD ? initial.users.filter(user => user.assigned_role === 'SYS_ADMIN') : [],
        parcels: [], otp_records: [], _parcelSeq: 0 };
    };
    const stored = existing.rows[0]?.payload ?? seed();
    const state: InMemoryDb = {
      ...stored,
      active_sessions: new Map(stored.active_sessions),
      revoked_jtis: new Set(stored.revoked_jtis),
      idempotency_cache: new Map(stored.idempotency_cache),
    };
    const result = await requestDatabase.run(state, operation);
    if (write && !(result instanceof Response && result.status >= 500 && result.status !== 502)) {
      await client.query(
        'INSERT INTO pcms_private.state (id, payload) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload',
        [JSON.stringify(serialize(state))]
      );
    }
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function databaseRoute<Args extends unknown[], Result>(
  handler: (...args: Args) => Promise<Result> | Result,
  write = false
) {
  return (...args: Args) => withDatabase(async () => {
    const request = args[0];
    if (!(request instanceof Request)) return handler(...args);
    const header = request.headers.get('authorization');
    if (!header?.startsWith('Bearer ')) return handler(...args);
    const { verifyAccessToken } = await import('./auth');
    const user = await verifyAccessToken(header.slice(7).trim());
    const tenantId = user && db.users.find(entry => entry.user_id === user.userId)?.tenant_id;
    if (!tenantId) return handler(...args);
    const existing = db.tenant_operations?.[tenantId];
    const operational = existing ?? operationalDefaults();
    if (!existing && write) (db.tenant_operations ??= {})[tenantId] = operational;
    return tenantOperation.run(operational, () => handler(...args));
  }, write);
}

// ============================================================================
// SEQUENCE GENERATORS
// ============================================================================

export function nextTrackingRef(): string {
  const state = requestDatabase.getStore() ?? initDb();
  const highest = Math.max(state._parcelSeq, ...Object.values(state.tenant_operations ?? {}).map(tenant => tenant._parcelSeq));
  state._parcelSeq = highest + 1;
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `PLT-${dateStr}-${String(state._parcelSeq).padStart(5, '0')}`;
}

export function nextReceiptNumber(branchCode: string): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const seq = db.payment_transactions.length + 1;
  return `RCP-${branchCode.split('-')[0]}-${dateStr}-${seq}`;
}

export function nextReleaseReceiptNumber(branchCode: string): string {
  db._releaseSeq++;
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `REL-${branchCode.split('-')[0]}-${dateStr}-${String(db._releaseSeq).padStart(4, '0')}`;
}

export function nextManifestNumber(originCode: string, destCode: string): string {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const oCode = originCode.split('-')[0] || originCode;
  const dCode = destCode.split('-')[0] || destCode;
  const prefix = `MAN-${dateStr}-${oCode}-${dCode}`;
  const count = db.manifests.filter(m => m.manifest_number.startsWith(prefix)).length + 1;
  return `${prefix}-${String(count).padStart(2, '0')}`;
}

export function nextAuditId(): number {
  db._auditSeq++;
  return db._auditSeq;
}

export function nextCustodyEventId(): number {
  db._custodySeq++;
  return db._custodySeq;
}

// ============================================================================
// BRANCH ISOLATION & AUDIT HELPERS
// ============================================================================

export function canAccessParcel(parcel: DbParcel, userBranchId: string, role: UserRole): boolean {
  if (role === 'SYS_ADMIN' || role === 'HO_ADMIN') return true;
  return (
    parcel.origin_branch_id === userBranchId ||
    parcel.destination_branch_id === userBranchId ||
    parcel.current_custody_branch_id === userBranchId
  );
}

export function canAccessManifest(manifest: DbManifest, userBranchId: string, role: UserRole): boolean {
  if (role === 'SYS_ADMIN' || role === 'HO_ADMIN') return true;
  return manifest.origin_branch_id === userBranchId || manifest.destination_branch_id === userBranchId;
}

export function logCustodyEvent(params: {
  parcel_id: string;
  previous_status?: ParcelStatus;
  new_status: ParcelStatus;
  transition_rule_id: string;
  previous_custody_holder?: string;
  new_custody_holder: string;
  branch_id: string;
  acting_user_id: string;
  acting_role: UserRole;
  sub_location_code?: string;
  related_entity_id?: string;
  justification_text?: string;
}): DbCustodyEvent {
  const evt: DbCustodyEvent = {
    event_id: nextCustodyEventId(),
    ...params,
    timestamp_utc: new Date().toISOString()
  };
  db.custody_events.push(evt);
  return evt;
}

export function logAudit(params: {
  acting_user_id: string;
  acting_role: UserRole;
  branch_id: string;
  event_name: string;
  entity_type: string;
  entity_id: string;
  override_type?: string;
  justification_text?: string;
  details_jsonb?: Record<string, unknown>;
}): DbAuditLog {
  const entry: DbAuditLog = {
    audit_id: nextAuditId(),
    timestamp_utc: new Date().toISOString(),
    ...params
  };
  db.audit_logs.push(entry);
  return entry;
}
