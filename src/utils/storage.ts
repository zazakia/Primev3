import { CustomerRecord } from '../types/customer';

const STORAGE_KEY = 'docuencode_customers_v1';

export function getStoredCustomers(): CustomerRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to read customers from localStorage:', e);
    return [];
  }
}

export function saveStoredCustomers(customers: CustomerRecord[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(customers));
  } catch (e) {
    console.error('Failed to save customers to localStorage:', e);
  }
}

export function addStoredCustomer(data: Omit<CustomerRecord, 'id' | 'createdAt' | 'updatedAt'>): CustomerRecord {
  const customers = getStoredCustomers();
  const newRecord: CustomerRecord = {
    ...data,
    id: 'cust_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const updated = [newRecord, ...customers];
  saveStoredCustomers(updated);
  return newRecord;
}

export function updateStoredCustomer(id: string, updates: Partial<CustomerRecord>): CustomerRecord | null {
  const customers = getStoredCustomers();
  let updatedRecord: CustomerRecord | null = null;
  const nextList = customers.map((c) => {
    if (c.id === id) {
      updatedRecord = {
        ...c,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      return updatedRecord;
    }
    return c;
  });

  if (updatedRecord) {
    saveStoredCustomers(nextList);
  }
  return updatedRecord;
}

export function deleteStoredCustomer(id: string): void {
  const customers = getStoredCustomers();
  const nextList = customers.filter((c) => c.id !== id);
  saveStoredCustomers(nextList);
}

export function exportCustomersCsv(customers: CustomerRecord[]): void {
  const headers = [
    'Customer ID',
    'Full Name',
    'Email',
    'Phone',
    'Street Address',
    'City',
    'State/Province',
    'Postal Code',
    'ID Type',
    'ID Number',
    'Date of Birth',
    'Confidence Score',
    'Document Summary',
    'Notes',
    'Encoded Date',
  ];

  const escapeCsv = (val: any) => {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = customers.map((c) => [
    escapeCsv(c.id),
    escapeCsv(c.fullName),
    escapeCsv(c.email),
    escapeCsv(c.phone),
    escapeCsv(c.streetAddress),
    escapeCsv(c.city),
    escapeCsv(c.stateOrProvince),
    escapeCsv(c.postalCode),
    escapeCsv(c.idType),
    escapeCsv(c.idNumber),
    escapeCsv(c.dateOfBirth || ''),
    escapeCsv(c.confidenceScore || ''),
    escapeCsv(c.documentSummary || ''),
    escapeCsv(c.notes || ''),
    escapeCsv(c.createdAt),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `customer_records_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportCustomersJson(customers: CustomerRecord[]): void {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(customers, null, 2));
  const link = document.createElement('a');
  link.setAttribute('href', dataStr);
  link.setAttribute('download', `customer_records_${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
