import { Branch, User } from '@/types';

export const BRANCHES: Branch[] = [
  {
    id: 'b-lus-01',
    code: 'LUS-CENTRAL',
    name: 'Lusaka Central Main Hub',
    city: 'Lusaka',
    isHub: true,
    phone: '+260 211 250001'
  },
  {
    id: 'b-kwe-01',
    code: 'KWE-MAIN',
    name: 'Kitwe Copperbelt Depot',
    city: 'Kitwe',
    isHub: true,
    phone: '+260 212 220002'
  },
  {
    id: 'b-ndl-01',
    code: 'NDL-DEPOT',
    name: 'Ndola Commercial Depot',
    city: 'Ndola',
    isHub: false,
    phone: '+260 212 610003'
  },
  {
    id: 'b-lvn-01',
    code: 'LVN-SOUTH',
    name: 'Livingstone Southern Hub',
    city: 'Livingstone',
    isHub: false,
    phone: '+260 213 320004'
  },
  {
    id: 'b-chp-01',
    code: 'CHP-EAST',
    name: 'Chipata Eastern Depot',
    city: 'Chipata',
    isHub: false,
    phone: '+260 216 220005'
  }
];

export const DEMO_USERS: User[] = [
  {
    id: 'u-grace',
    employeeNumber: 'EMP-0012',
    username: 'grace.mwamba',
    fullName: 'Grace Mwamba',
    role: 'COUNTER_CLERK',
    homeBranchId: 'b-lus-01',
    mobilePhone: '+260 971 112233'
  },
  {
    id: 'u-joseph',
    employeeNumber: 'EMP-0004',
    username: 'joseph.banda',
    fullName: 'Joseph Banda',
    role: 'BRANCH_MGR',
    homeBranchId: 'b-lus-01',
    mobilePhone: '+260 966 223344'
  },
  {
    id: 'u-chimwemwe',
    employeeNumber: 'EMP-0021',
    username: 'chimwemwe.phiri',
    fullName: 'Chimwemwe Phiri',
    role: 'DISPATCH_CLERK',
    homeBranchId: 'b-lus-01',
    mobilePhone: '+260 977 334455'
  },
  {
    id: 'u-natasha',
    employeeNumber: 'EMP-0019',
    username: 'natasha.siame',
    fullName: 'Natasha Siame',
    role: 'COLLECTION_CLERK',
    homeBranchId: 'b-kwe-01',
    mobilePhone: '+260 955 445566'
  },
  {
    id: 'u-admin',
    employeeNumber: 'EMP-0001',
    username: 'admin.banda',
    fullName: 'Executive Administrator',
    role: 'SYS_ADMIN',
    homeBranchId: 'b-lus-01',
    mobilePhone: '+260 977 000111'
  }
];
