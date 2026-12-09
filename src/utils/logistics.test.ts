import test from 'node:test';
import assert from 'node:assert';
import { 
  createDeliveryTrip, 
  recordProofOfDelivery, 
  settleCompletedTrip,
  getStoredTrucks,
  getStoredTransfers 
} from './logisticsStorage';
import { SalesOrder } from '../types/salesOrder';
import { DeliveryTruck } from '../types/logistics';

test('Delivery trip planning groups approved sales orders and computes cargo payload', () => {
  const truck: DeliveryTruck = {
    id: 'trk-test-1',
    plateNumber: 'LAF-8821',
    model: 'Isuzu Elf NPR 4.5T',
    maxWeightKg: 4500,
    maxVolumeCbm: 18,
    assignedBranch: 'davao_main',
    driverName: 'Danilo P. Morales',
    helperName: 'Arnel Santos',
    status: 'available',
  };

  const sampleOrders: SalesOrder[] = [
    {
      id: 'ord-log-1',
      orderNumber: 'SO-PCMC-2026-0101',
      clientPoNumber: 'PO-SM-884920',
      clientCompany: 'SM Supermalls Procurement Group',
      clientName: 'Beatriz Villar',
      clientEmail: 'b.villar@smsupermalls.com.ph',
      clientPhone: '+63 2 8876 1111',
      deliveryAddress: 'SM Mall of Asia Central Warehouse',
      city: 'Pasay City',
      stateOrProvince: 'Metro Manila',
      orderDate: '2026-11-10',
      paymentTerms: 'Check Upon Delivery (Metrobank)',
      status: 'approved',
      lineItems: [],
      subtotal: 179000,
      vatRate: 0.12,
      taxAmount: 21480,
      discountAmount: 0,
      totalAmount: 200480,
      encodedAt: '2026-11-10T08:00:00Z',
      createdAt: '2026-11-10T08:00:00Z',
      updatedAt: '2026-11-10T08:00:00Z',
    },
    {
      id: 'ord-log-2',
      orderNumber: 'SO-PCMC-2026-0102',
      clientPoNumber: 'RRH-PO-2026-4921',
      clientCompany: 'Robinsons Retail Holdings, Inc.',
      clientName: 'Eduardo Tan',
      clientEmail: 'eduardo.tan@robinsonsretail.com.ph',
      clientPhone: '+63 2 8635 0751',
      deliveryAddress: 'Robinsons Logistics Depot',
      city: 'Pasig City',
      stateOrProvince: 'Metro Manila',
      orderDate: '2026-11-10',
      paymentTerms: '30 Days Net',
      status: 'approved',
      lineItems: [],
      subtotal: 154000,
      vatRate: 0.12,
      taxAmount: 18480,
      discountAmount: 0,
      totalAmount: 172480,
      encodedAt: '2026-11-10T08:00:00Z',
      createdAt: '2026-11-10T08:00:00Z',
      updatedAt: '2026-11-10T08:00:00Z',
    },
  ];

  const trip = createDeliveryTrip('davao_main', truck, sampleOrders, '2026-11-10');

  assert.strictEqual(trip.branchId, 'davao_main');
  assert.strictEqual(trip.truckPlate, 'LAF-8821');
  assert.strictEqual(trip.stops.length, 2);
  assert.strictEqual(trip.totalInvoiceAmount, 372960);
  assert.strictEqual(trip.status, 'planned');
  assert.strictEqual(trip.stops[0].clientCompany, 'SM Supermalls Procurement Group');
  assert.strictEqual(trip.stops[1].clientCompany, 'Robinsons Retail Holdings, Inc.');
});

test('Mobile Proof of Delivery (POD) records receiver signature and COD check collection', () => {
  const truck: DeliveryTruck = {
    id: 'trk-test-2',
    plateNumber: 'MAA-4920',
    model: 'Hino 300 3.0T',
    maxWeightKg: 3000,
    maxVolumeCbm: 14,
    assignedBranch: 'davao_main',
    driverName: 'Rodolfo V. Cruz',
    helperName: 'Joel Fernandez',
    status: 'available',
  };

  const sampleOrder: SalesOrder = {
    id: 'ord-pod-test',
    orderNumber: 'SO-PCMC-2026-0103',
    clientPoNumber: 'PO-URC-77401',
    clientCompany: 'Universal Robina Corporation',
    clientName: 'Clarissa Mendez',
    clientEmail: 'c.mendez@urc.com.ph',
    clientPhone: '+63 2 8559 8888',
    deliveryAddress: 'URC Commercial Depot',
    city: 'General Santos City',
    stateOrProvince: 'South Cotabato',
    orderDate: '2026-11-10',
    paymentTerms: 'Check Upon Delivery (Metrobank)',
    status: 'approved',
    lineItems: [],
    subtotal: 100000,
    vatRate: 0.12,
    taxAmount: 12000,
    discountAmount: 0,
    totalAmount: 112000,
    encodedAt: '2026-11-10T08:00:00Z',
    createdAt: '2026-11-10T08:00:00Z',
    updatedAt: '2026-11-10T08:00:00Z',
  };

  const trip = createDeliveryTrip('gensan', truck, [sampleOrder], '2026-11-10');
  const stopId = trip.stops[0].id;

  // Record POD with customer signature and collected Metrobank check
  const updatedTrip = recordProofOfDelivery(
    trip.id,
    stopId,
    'Clarissa Mendez (Logistics Head)',
    'check',
    112000,
    '0009182310',
    'Metropolitan Bank & Trust Co.'
  );

  assert.strictEqual(updatedTrip.status, 'delivered');
  assert.strictEqual(updatedTrip.stops[0].status, 'delivered');
  assert.strictEqual(updatedTrip.stops[0].podSignature, 'Clarissa Mendez (Logistics Head)');
  assert.strictEqual(updatedTrip.stops[0].collectedPaymentType, 'check');
  assert.strictEqual(updatedTrip.stops[0].collectedAmount, 112000);
  assert.strictEqual(updatedTrip.totalCollectedChecks, 112000);
});

test('Trip settlement reconciles cargo delivered and checks turned in to cashier', () => {
  const truck: DeliveryTruck = {
    id: 'trk-test-3',
    plateNumber: 'LBB-3912',
    model: 'Mitsubishi Canter',
    maxWeightKg: 3500,
    maxVolumeCbm: 15,
    assignedBranch: 'gensan',
    driverName: 'Elias B. Gomez',
    helperName: 'Mark Dizon',
    status: 'available',
  };

  const order: SalesOrder = {
    id: 'ord-settle-1',
    orderNumber: 'SO-PCMC-2026-0107',
    clientCompany: 'South Cotabato Gym Inc',
    clientName: 'Antonio Silva',
    clientEmail: 'asilva@scgym.ph',
    clientPhone: '+63 83 552 1100',
    deliveryAddress: 'Santiago Blvd',
    city: 'General Santos City',
    stateOrProvince: 'South Cotabato',
    orderDate: '2026-11-10',
    paymentTerms: 'COD',
    status: 'approved',
    lineItems: [],
    subtotal: 50000,
    vatRate: 0.12,
    taxAmount: 6000,
    discountAmount: 0,
    totalAmount: 56000,
    encodedAt: '2026-11-10T08:00:00Z',
    createdAt: '2026-11-10T08:00:00Z',
    updatedAt: '2026-11-10T08:00:00Z',
  };

  const trip = createDeliveryTrip('gensan', truck, [order], '2026-11-10');
  const settled = settleCompletedTrip(trip.id, 'Operations Manager (Roberto Tan)');

  assert.strictEqual(settled.status, 'settled');
  assert.strictEqual(settled.isTripSettled, true);
  assert.strictEqual(settled.settledBy, 'Operations Manager (Roberto Tan)');
});
