export const directoryRoles = ['DRIVER', 'BRANCH_MGR', 'COUNTER_CLERK', 'DISPATCH_CLERK', 'RECEIVING_CLERK', 'COLLECTION_CLERK'] as const;
export type DirectoryRole = typeof directoryRoles[number];

export interface DriverRecord {
  id: string;
  tenantId?: string;
  name: string;
  phone: string;
  branchId: string;
  license: string;
  vehicle: string;
  enabled: boolean;
}
