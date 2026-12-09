/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { SalesOrder, OrderLineItem, SalesOrderStatus } from '../types/salesOrder';

const SALES_ORDERS_STORAGE_KEY = 'pcmc_sales_orders_v1';

/**
 * Calculates order subtotal, 12% Philippine VAT, discount, and grand total.
 */
export function calculateOrderTotals(
  items: Array<{ quantity: number; unitPrice: number }>,
  discountAmount = 0,
  vatRate = 0.12
): {
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
} {
  const subtotal = items.reduce((sum, item) => {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    return sum + qty * price;
  }, 0);

  const cleanDiscount = Math.min(subtotal, Math.max(0, Number(discountAmount) || 0));
  const taxableBase = Math.max(0, subtotal - cleanDiscount);
  const taxAmount = Math.round(taxableBase * vatRate * 100) / 100;
  const totalAmount = Math.round((taxableBase + taxAmount) * 100) / 100;

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    taxAmount,
    discountAmount: cleanDiscount,
    totalAmount,
  };
}

/**
 * Generates an official sequential order number for Prime Choice Marketing Corporation.
 */
export function generateOrderNumber(existingCount = 0): string {
  const year = new Date().getFullYear();
  const sequence = String(existingCount + 101).padStart(4, '0');
  return `SO-PCMC-${year}-${sequence}`;
}

export function getStoredSalesOrders(): SalesOrder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(SALES_ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((item, idx) => {
        const orderNumber =
          !item.orderNumber || !item.orderNumber.startsWith('SO-PCMC-')
            ? generateOrderNumber(parsed.length - idx)
            : item.orderNumber;
        const branchId =
          item.branchId ||
          (item.city && item.city.toLowerCase().includes('santos') ? 'gensan' : 'davao_main');
        const withholdingTaxRate = item.withholdingTaxRate ?? 0.01;
        const withholdingTaxAmount =
          item.withholdingTaxAmount ?? Math.round(item.totalAmount * withholdingTaxRate * 100) / 100;
        const netReceivableAmount =
          item.netReceivableAmount ??
          Math.round((item.totalAmount - withholdingTaxAmount) * 100) / 100;
        const bir2307Status = item.bir2307Status || 'pending_certificate';

        return {
          ...item,
          orderNumber,
          branchId,
          withholdingTaxRate,
          withholdingTaxAmount,
          netReceivableAmount,
          bir2307Status,
        };
      });
    }
    return [];
  } catch (e) {
    console.error('Failed to read sales orders from storage:', e);
    return [];
  }
}

export function saveStoredSalesOrders(orders: SalesOrder[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SALES_ORDERS_STORAGE_KEY, JSON.stringify(orders));
  } catch (e) {
    console.error('Failed to save sales orders to storage:', e);
  }
}

export function addStoredSalesOrder(order: SalesOrder): SalesOrder {
  const current = getStoredSalesOrders();
  let cleanOrderNumber = order.orderNumber;
  if (!cleanOrderNumber || !cleanOrderNumber.startsWith('SO-PCMC-')) {
    cleanOrderNumber = generateOrderNumber(current.length);
  }
  const cleanOrder: SalesOrder = {
    ...order,
    orderNumber: cleanOrderNumber,
  };
  const next = [cleanOrder, ...current.filter((o) => o.id !== cleanOrder.id)];
  saveStoredSalesOrders(next);
  return cleanOrder;
}

export function updateStoredSalesOrder(
  idOrOrder: string | SalesOrder,
  updates?: Partial<SalesOrder>
): SalesOrder | null {
  const current = getStoredSalesOrders();
  let updatedOrder: SalesOrder | null = null;

  const next = current.map((item) => {
    if (typeof idOrOrder === 'string') {
      if (item.id === idOrOrder) {
        updatedOrder = { ...item, ...updates, updatedAt: new Date().toISOString() };
        return updatedOrder;
      }
    } else {
      if (item.id === idOrOrder.id) {
        updatedOrder = { ...idOrOrder, updatedAt: new Date().toISOString() };
        return updatedOrder;
      }
    }
    return item;
  });

  saveStoredSalesOrders(next);
  return updatedOrder;
}

export function deleteStoredSalesOrder(orderId: string): void {
  const current = getStoredSalesOrders();
  const next = current.filter((o) => o.id !== orderId);
  saveStoredSalesOrders(next);
}

export function exportSalesOrdersCsv(orders: SalesOrder[]): void {
  const headers = [
    'Order Number',
    'Client PO #',
    'Client Company',
    'Contact Name',
    'Email',
    'Phone',
    'Delivery Address',
    'Order Date',
    'Status',
    'Line Items Count',
    'Subtotal (PHP)',
    'VAT (12%)',
    'Grand Total (PHP)',
    'Payment Terms',
  ];

  const escapeCsv = (val: any) => {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = orders.map((o) => [
    escapeCsv(o.orderNumber),
    escapeCsv(o.clientPoNumber || ''),
    escapeCsv(o.clientCompany),
    escapeCsv(o.clientName),
    escapeCsv(o.clientEmail),
    escapeCsv(o.clientPhone),
    escapeCsv(`${o.deliveryAddress}, ${o.city}, ${o.stateOrProvince}`),
    escapeCsv(o.orderDate),
    escapeCsv(o.status),
    escapeCsv(o.lineItems.length),
    escapeCsv(o.subtotal.toFixed(2)),
    escapeCsv(o.taxAmount.toFixed(2)),
    escapeCsv(o.totalAmount.toFixed(2)),
    escapeCsv(o.paymentTerms),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `prime_choice_sales_orders_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportSalesOrdersJson(orders: SalesOrder[]): void {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(orders, null, 2));
  const link = document.createElement('a');
  link.setAttribute('href', dataStr);
  link.setAttribute('download', `prime_choice_sales_orders_${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export const exportSalesOrdersToCSV = exportSalesOrdersCsv;
export const exportSalesOrdersToJSON = exportSalesOrdersJson;

