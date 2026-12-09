/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BranchId } from './branchesAndRoles';

export type TripStatus =
  | 'planned'
  | 'loading'
  | 'in_transit'
  | 'delivered'
  | 'returned'
  | 'settled';

export interface DeliveryTruck {
  id: string;
  plateNumber: string;
  model: string; // e.g. "Isuzu Elf NPR 4.5T" or "Hino 300 3.0T"
  maxWeightKg: number;
  maxVolumeCbm: number;
  assignedBranch: BranchId;
  driverName: string;
  helperName: string;
  status: 'available' | 'on_trip' | 'maintenance';
}

export interface DeliveryStop {
  id: string;
  stopNumber: number;
  salesOrderId: string;
  orderNumber: string;
  clientCompany: string;
  clientName: string;
  deliveryAddress: string;
  city: string;
  expectedAmount: number;
  paymentTerms: string; // 'COD' | '30 Days Net' | 'Check Upon Delivery (Metrobank)'
  status: 'pending' | 'delivered' | 'failed' | 'rescheduled';
  deliveredAt?: string;
  podSignature?: string; // Signer name
  podNotes?: string;
  collectedPaymentType?: 'check' | 'cash' | 'credit_term';
  collectedAmount?: number;
  collectedCheckNumber?: string;
  collectedBankName?: string;
}

export interface DeliveryTrip {
  id: string;
  tripNumber: string; // e.g. "TRIP-DVO-2026-081"
  branchId: BranchId;
  truckId: string;
  truckPlate: string;
  truckModel: string;
  driverName: string;
  helperName: string;
  departureDate: string;
  status: TripStatus;
  stops: DeliveryStop[];
  totalCargoWeightKg: number;
  totalInvoiceAmount: number;
  totalCollectedCash: number;
  totalCollectedChecks: number;
  isTripSettled: boolean;
  settledAt?: string;
  settledBy?: string;
  notes?: string;
  createdAt: string;
}

export interface StockTransferManifest {
  id: string;
  transferNumber: string; // e.g. "XFER-2026-0041"
  fromBranch: BranchId;
  toBranch: BranchId;
  fromWarehouse: string; // e.g. "WH-DVO-01"
  toWarehouse: string; // e.g. "WH-GES-02"
  itemCode: string;
  description: string;
  quantity: number;
  uom: string;
  status: 'draft' | 'in_transit' | 'received';
  dispatchedAt?: string;
  dispatchedBy?: string;
  receivedAt?: string;
  receivedBy?: string;
  driverName?: string;
  truckPlate?: string;
}

export interface SupplierPrincipal {
  id: string;
  code: string;
  name: string; // e.g. "Splash Corporation" or "Prime Nutrition Brands"
  category: 'Personal Care & Cosmetics' | 'Fitness & Supplements' | 'Marketing Collaterals';
  paymentTerms: string;
  contactEmail: string;
  contactPhone: string;
  brandList: string[];
}
