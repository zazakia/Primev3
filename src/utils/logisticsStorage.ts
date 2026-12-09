/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DeliveryTruck, DeliveryTrip, StockTransferManifest, SupplierPrincipal } from '../types/logistics';
import { BranchId } from '../types/branchesAndRoles';
import { SalesOrder } from '../types/salesOrder';

const TRUCKS_STORAGE_KEY = 'pcmc_delivery_trucks_v1';
const TRIPS_STORAGE_KEY = 'pcmc_delivery_trips_v1';
const TRANSFERS_STORAGE_KEY = 'pcmc_stock_transfers_v1';

// Empty defaults — populated from live Firestore operational records

// Initial Suppliers Master (Splash Corporation & others)
export const SUPPLIERS_MASTER: SupplierPrincipal[] = [
  {
    id: 'supp-splash',
    code: 'SPLASH',
    name: 'Splash Corporation',
    category: 'Personal Care & Cosmetics',
    paymentTerms: '60 Days Net',
    contactEmail: 'orders.mindanao@splashcorp.com',
    contactPhone: '+63 (2) 8857-5800',
    brandList: ['Maxi-Peel', 'SkinWhite', 'Kolours', 'Hygienix'],
  },
  {
    id: 'supp-pcmc-nutrition',
    code: 'PCMC-NUT',
    name: 'Prime Choice Nutrition Brands',
    category: 'Fitness & Supplements',
    paymentTerms: '30 Days Net',
    contactEmail: 'wholesale@primechoicemarketing.ph',
    contactPhone: '+63 82 221 8900',
    brandList: ['Pure Whey Isolate', 'Micronized Creatine', 'BCAA Hydrate'],
  },
];

let inMemoryTrucks: DeliveryTruck[] = [];
let inMemoryTrips: DeliveryTrip[] = [];
let inMemoryTransfers: StockTransferManifest[] = [];

export function getStoredTrucks(): DeliveryTruck[] {
  if (typeof window === 'undefined') return inMemoryTrucks;
  try {
    const raw = localStorage.getItem(TRUCKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredTrucks(trucks: DeliveryTruck[]): void {
  inMemoryTrucks = trucks;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TRUCKS_STORAGE_KEY, JSON.stringify(trucks));
  } catch (e) {
    console.error('Failed to save trucks:', e);
  }
}

export function getStoredTrips(): DeliveryTrip[] {
  if (typeof window === 'undefined') return inMemoryTrips;
  try {
    const raw = localStorage.getItem(TRIPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredTrips(trips: DeliveryTrip[]): void {
  inMemoryTrips = trips;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TRIPS_STORAGE_KEY, JSON.stringify(trips));
  } catch (e) {
    console.error('Failed to save trips:', e);
  }
}

export function getStoredTransfers(): StockTransferManifest[] {
  if (typeof window === 'undefined') return inMemoryTransfers;
  try {
    const raw = localStorage.getItem(TRANSFERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredTransfers(transfers: StockTransferManifest[]): void {
  inMemoryTransfers = transfers;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TRANSFERS_STORAGE_KEY, JSON.stringify(transfers));
  } catch (e) {
    console.error('Failed to save transfers:', e);
  }
}

/**
 * Creates a new trip and groups approved sales orders into delivery stops.
 */
export function createDeliveryTrip(
  branchId: BranchId,
  truck: DeliveryTruck,
  orders: SalesOrder[],
  departureDate: string,
  tripsOverride?: DeliveryTrip[]
): DeliveryTrip {
  const currentTrips = tripsOverride ?? getStoredTrips();
  const tripNumber = `TRIP-${branchId === 'davao_main' ? 'DVO' : 'GES'}-${new Date().getFullYear()}-${String(currentTrips.length + 1).padStart(3, '0')}`;

  const stops = orders.map((o, idx) => ({
    id: `stop-${Date.now()}-${idx + 1}`,
    stopNumber: idx + 1,
    salesOrderId: o.id,
    orderNumber: o.orderNumber,
    clientCompany: o.clientCompany,
    clientName: o.clientName,
    deliveryAddress: `${o.deliveryAddress}, ${o.city}`,
    city: o.city,
    expectedAmount: o.totalAmount,
    paymentTerms: o.paymentTerms,
    status: 'pending' as const,
  }));

  const totalAmount = orders.reduce((sum, o) => sum + o.totalAmount, 0);

  const newTrip: DeliveryTrip = {
    id: `trip-${Date.now()}`,
    tripNumber,
    branchId,
    truckId: truck.id,
    truckPlate: truck.plateNumber,
    truckModel: truck.model,
    driverName: truck.driverName,
    helperName: truck.helperName,
    departureDate,
    status: 'planned',
    stops,
    totalCargoWeightKg: orders.length * 250,
    totalInvoiceAmount: totalAmount,
    totalCollectedCash: 0,
    totalCollectedChecks: 0,
    isTripSettled: false,
    createdAt: new Date().toISOString(),
  };

  if (!tripsOverride) {
    saveStoredTrips([newTrip, ...currentTrips]);
  }
  return newTrip;
}

/**
 * Records mobile driver Proof of Delivery (POD) capture with signature and payment collection.
 */
export function recordProofOfDelivery(
  tripId: string,
  stopId: string,
  signerName: string,
  paymentType: 'check' | 'cash' | 'credit_term',
  collectedAmount = 0,
  checkNumber?: string,
  bankName?: string,
  tripsOverride?: DeliveryTrip[]
): DeliveryTrip {
  const trips = tripsOverride ?? getStoredTrips();
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) throw new Error(`Trip ${tripId} not found`);

  const updatedStops = trip.stops.map((s) => {
    if (s.id === stopId) {
      return {
        ...s,
        status: 'delivered' as const,
        deliveredAt: new Date().toISOString(),
        podSignature: signerName,
        collectedPaymentType: paymentType,
        collectedAmount,
        collectedCheckNumber: checkNumber,
        collectedBankName: bankName,
        podNotes: `Driver recorded POD. Signature by ${signerName}.`,
      };
    }
    return s;
  });

  const totalCash = updatedStops
    .filter((s) => s.collectedPaymentType === 'cash')
    .reduce((sum, s) => sum + (s.collectedAmount || 0), 0);

  const totalChecks = updatedStops
    .filter((s) => s.collectedPaymentType === 'check')
    .reduce((sum, s) => sum + (s.collectedAmount || 0), 0);

  const allDelivered = updatedStops.every((s) => s.status === 'delivered');

  const updatedTrip: DeliveryTrip = {
    ...trip,
    stops: updatedStops,
    status: allDelivered ? 'delivered' : 'in_transit',
    totalCollectedCash: totalCash,
    totalCollectedChecks: totalChecks,
  };

  if (!tripsOverride) {
    saveStoredTrips(trips.map((t) => (t.id === updatedTrip.id ? updatedTrip : t)));
  }
  return updatedTrip;
}

/**
 * Reconciles and settles a completed trip upon truck return.
 */
export function settleCompletedTrip(
  tripId: string,
  settledBy: string,
  tripsOverride?: DeliveryTrip[]
): DeliveryTrip {
  const trips = tripsOverride ?? getStoredTrips();
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) throw new Error(`Trip ${tripId} not found`);

  const updated: DeliveryTrip = {
    ...trip,
    status: 'settled',
    isTripSettled: true,
    settledAt: new Date().toISOString(),
    settledBy,
  };

  if (!tripsOverride) {
    saveStoredTrips(trips.map((t) => (t.id === updated.id ? updated : t)));
  }
  return updated;
}
