/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { DeliveryTruck, DeliveryTrip, DeliveryStop, StockTransferManifest } from '../types/logistics';
import { BranchId, BRANCHES, UserRole } from '../types/branchesAndRoles';
import { SalesOrder, SalesOrderStatus } from '../types/salesOrder';
import { 
  recordProofOfDelivery, 
  settleCompletedTrip, 
  SUPPLIERS_MASTER,
  createDeliveryTrip
} from '../utils/logisticsStorage';
import { 
  Truck, 
  MapPin, 
  CheckCircle2, 
  Signature, 
  Navigation, 
  Layers, 
  Plus, 
  Building2, 
  PackageCheck
} from 'lucide-react';

interface LogisticsDispatchViewProps {
  trips: DeliveryTrip[];
  trucks: DeliveryTruck[];
  transfers: StockTransferManifest[];
  salesOrders: SalesOrder[];
  currentBranch: BranchId;
  currentRole: UserRole;
  currentUserName: string;
  onSaveTrip: (trip: DeliveryTrip, isNew: boolean) => Promise<void> | void;
  onAddTruck: (truck: DeliveryTruck) => Promise<void> | void;
  onSaveTransfer: (transfer: StockTransferManifest, isNew: boolean) => Promise<void> | void;
  onOrderStatusUpdate: (orderId: string, status: SalesOrderStatus) => void;
  onToast: (msg: string) => void;
}

export const LogisticsDispatchView: React.FC<LogisticsDispatchViewProps> = ({
  trips,
  trucks,
  transfers,
  salesOrders,
  currentBranch,
  currentRole: _currentRole,
  currentUserName,
  onSaveTrip,
  onAddTruck,
  onSaveTransfer,
  onOrderStatusUpdate,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<'trips' | 'fleet' | 'transfers' | 'suppliers'>('trips');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(trips[0]?.id || null);
  
  // POD Modal
  const [podStop, setPodStop] = useState<{ tripId: string; stop: DeliveryStop } | null>(null);
  const [podSignerName, setPodSignerName] = useState('');
  const [podPaymentType, setPodPaymentType] = useState<'check' | 'cash' | 'credit_term'>('credit_term');
  const [podCollectedAmount, setPodCollectedAmount] = useState<number>(0);
  const [podCheckNumber, setPodCheckNumber] = useState('');
  const [podBankName] = useState('Metropolitan Bank & Trust Co.');

  // Create Trip Modal
  const [isCreateTripOpen, setIsCreateTripOpen] = useState(false);
  const [selectedTruckId, setSelectedTruckId] = useState('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);

  // Add Truck Modal
  const [isAddTruckOpen, setIsAddTruckOpen] = useState(false);
  const [truckPlate, setTruckPlate] = useState('');
  const [truckModel, setTruckModel] = useState('');
  const [truckMaxWeight, setTruckMaxWeight] = useState<number>(4500);
  const [truckMaxVolume, setTruckMaxVolume] = useState<number>(18);
  const [truckDriverName, setTruckDriverName] = useState('');
  const [truckHelperName, setTruckHelperName] = useState('');

  // New Stock Transfer Modal
  const [isAddTransferOpen, setIsAddTransferOpen] = useState(false);
  const [transferToBranch, setTransferToBranch] = useState<BranchId>(
    currentBranch === 'davao_main' ? 'gensan' : 'davao_main'
  );
  const [transferItemCode, setTransferItemCode] = useState('');
  const [transferDesc, setTransferDesc] = useState('');
  const [transferQty, setTransferQty] = useState<number>(1);
  const [transferUom, setTransferUom] = useState('cases');

  const branchTrips = useMemo(() => {
    return trips.filter((t) => !currentBranch || t.branchId === currentBranch);
  }, [trips, currentBranch]);

  const selectedTrip = trips.find((t) => t.id === selectedTripId) || branchTrips[0] || null;

  const branchTrucks = useMemo(() => {
    return trucks.filter((t) => !currentBranch || t.assignedBranch === currentBranch);
  }, [trucks, currentBranch]);

  const effectiveSelectedTruckId =
    branchTrucks.some((t) => t.id === selectedTruckId)
      ? selectedTruckId
      : branchTrucks[0]?.id || '';

  const handleOpenPod = (tripId: string, stop: DeliveryStop) => {
    setPodStop({ tripId, stop });
    setPodSignerName(stop.clientName);
    const isCod = stop.paymentTerms.toLowerCase().includes('check') || stop.paymentTerms.toLowerCase().includes('cod');
    setPodPaymentType(stop.paymentTerms.toLowerCase().includes('check') ? 'check' : isCod ? 'cash' : 'credit_term');
    setPodCollectedAmount(isCod ? stop.expectedAmount : 0);
    setPodCheckNumber('');
  };

  const handleConfirmPod = async () => {
    if (!podStop || !podSignerName.trim()) return;

    try {
      const updated = recordProofOfDelivery(
        podStop.tripId,
        podStop.stop.id,
        podSignerName.trim(),
        podPaymentType,
        Number(podCollectedAmount) || 0,
        podCheckNumber.trim() || undefined,
        podBankName,
        trips
      );

      await onSaveTrip(updated, false);
      onOrderStatusUpdate(podStop.stop.salesOrderId, 'delivered');

      onToast(`Proof of Delivery recorded for Order "${podStop.stop.orderNumber}"! Status updated to Delivered.`);
      setPodStop(null);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unknown error';
      onToast(`POD error: ${msg}`);
    }
  };

  const handleSettleTrip = async (tripId: string) => {
    try {
      const updated = settleCompletedTrip(
        tripId,
        currentUserName || 'Operations Manager',
        trips
      );
      await onSaveTrip(updated, false);
      onToast(`Trip "${updated.tripNumber}" successfully settled! Cargo and remittances reconciled.`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unknown error';
      onToast(`Settlement error: ${msg}`);
    }
  };

  const handleCreateNewTrip = async () => {
    const truck = branchTrucks.find((t) => t.id === effectiveSelectedTruckId);
    if (!truck || selectedOrderIds.length === 0) {
      onToast('Select a truck and at least one order.');
      return;
    }

    const ordersToDispatch = salesOrders.filter((o) => selectedOrderIds.includes(o.id));
    const newTrip = createDeliveryTrip(
      currentBranch,
      truck,
      ordersToDispatch,
      new Date().toISOString().slice(0, 10),
      trips
    );

    await onSaveTrip(newTrip, true);
    setSelectedTripId(newTrip.id);
    setIsCreateTripOpen(false);
    setSelectedOrderIds([]);
    onToast(`Trip "${newTrip.tripNumber}" planned with ${ordersToDispatch.length} delivery stops!`);
  };

  const handleCreateTruck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!truckPlate.trim() || !truckModel.trim() || !truckDriverName.trim()) return;

    const newTruck: DeliveryTruck = {
      id: `trk-${Date.now()}`,
      plateNumber: truckPlate.trim().toUpperCase(),
      model: truckModel.trim(),
      assignedBranch: currentBranch,
      maxWeightKg: Math.max(500, Number(truckMaxWeight) || 3500),
      maxVolumeCbm: Math.max(1, Number(truckMaxVolume) || 14),
      driverName: truckDriverName.trim(),
      helperName: truckHelperName.trim() || 'Assigned Helper',
      status: 'available',
    };

    await onAddTruck(newTruck);
    setSelectedTruckId(newTruck.id);
    setTruckPlate('');
    setTruckModel('');
    setTruckDriverName('');
    setTruckHelperName('');
    setIsAddTruckOpen(false);
    onToast(`Registered truck "${newTruck.plateNumber}" to ${BRANCHES[currentBranch].name}!`);
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferItemCode.trim() || !transferDesc.trim() || transferToBranch === currentBranch) return;

    const newTransfer: StockTransferManifest = {
      id: `xfer-${Date.now()}`,
      transferNumber: `XFER-${new Date().getFullYear()}-${String(transfers.length + 1).padStart(4, '0')}`,
      fromBranch: currentBranch,
      toBranch: transferToBranch,
      fromWarehouse: BRANCHES[currentBranch].warehouseCode,
      toWarehouse: BRANCHES[transferToBranch].warehouseCode,
      itemCode: transferItemCode.trim().toUpperCase(),
      description: transferDesc.trim(),
      quantity: Math.max(1, Number(transferQty) || 1),
      uom: transferUom.trim() || 'pcs',
      status: 'in_transit',
      dispatchedAt: new Date().toISOString(),
      dispatchedBy: currentUserName || 'Dispatch Coordinator',
    };

    await onSaveTransfer(newTransfer, true);
    setTransferItemCode('');
    setTransferDesc('');
    setTransferQty(1);
    setIsAddTransferOpen(false);
    onToast(`Stock transfer ${newTransfer.transferNumber} dispatched!`);
  };

  const handleMarkTransferReceived = async (transfer: StockTransferManifest) => {
    const updated: StockTransferManifest = {
      ...transfer,
      status: 'received',
      receivedAt: new Date().toISOString(),
      receivedBy: currentUserName || 'Depot Receiver',
    };
    await onSaveTransfer(updated, false);
    onToast(`Transfer ${updated.transferNumber} marked as received at ${BRANCHES[updated.toBranch].name}.`);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-teal-950 to-slate-900 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-12 -translate-y-12 w-80 h-80 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-500/20 text-teal-300 border border-teal-500/30 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5" />
                Module 8: Fleet Logistics, POD &amp; Principals
              </span>
              <span className="text-xs text-slate-400">
                {BRANCHES[currentBranch].name} ({BRANCHES[currentBranch].warehouseCode})
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Logistics, Dispatch &amp; Proof of Delivery (POD)
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Truck fleet management for Davao and General Santos branches. Plan delivery stops, capture mobile driver Proof of Delivery (POD), and reconcile trip settlements.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsAddTruckOpen(true)}
              className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-xl text-xs font-semibold border border-white/15 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Truck</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCreateTripOpen(true)}
              className="px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Plan Delivery Trip</span>
            </button>
          </div>
        </div>

        {/* Fleet KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-white/10">
          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Active Delivery Trips</div>
            <div className="text-xl font-extrabold text-teal-300 mt-0.5">
              {branchTrips.filter((t) => t.status === 'in_transit' || t.status === 'planned').length}
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Assigned Trucks</div>
            <div className="text-xl font-extrabold text-white mt-0.5">
              {branchTrucks.length}
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Inter-Branch Transfers</div>
            <div className="text-xl font-extrabold text-amber-300 mt-0.5">
              {transfers.filter((x) => x.status === 'in_transit').length} In Transit
            </div>
          </div>

          <div className="bg-white/5 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-slate-400 font-medium">Principal Suppliers</div>
            <div className="text-xl font-extrabold text-indigo-300 mt-0.5">
              {SUPPLIERS_MASTER.length} Registered
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('trips')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'trips'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Navigation className="w-4 h-4" />
          <span>Delivery Trips ({branchTrips.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('fleet')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'fleet'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Truck className="w-4 h-4" />
          <span>Truck Fleet Master ({branchTrucks.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('transfers')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'transfers'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Stock Transfers ({transfers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('suppliers')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'suppliers'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Supplier Principals</span>
        </button>
      </div>

      {/* Tab 1: Delivery Trips & Stop Execution */}
      {activeTab === 'trips' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Trip Selector on Left */}
          <div className="lg:col-span-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Active Delivery Routes</h3>
            <div className="space-y-2.5 max-h-[500px] overflow-y-auto">
              {branchTrips.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                  <Navigation className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs text-slate-500">
                    No delivery trips planned yet for {BRANCHES[currentBranch].name}.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsCreateTripOpen(true)}
                    className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Plan Delivery Trip
                  </button>
                </div>
              ) : (
                branchTrips.map((trip) => {
                  const isSelected = selectedTrip?.id === trip.id;
                  return (
                    <button
                      type="button"
                      key={trip.id}
                      onClick={() => setSelectedTripId(trip.id)}
                      className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/50 shadow-xs'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-slate-900">{trip.tripNumber}</span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            trip.status === 'settled'
                              ? 'bg-emerald-100 text-emerald-800'
                              : trip.status === 'delivered'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-teal-100 text-teal-800'
                          }`}
                        >
                          {trip.status.toUpperCase()}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 mt-1 font-medium">
                        Truck: {trip.truckModel} ({trip.truckPlate})
                      </div>
                      <div className="text-xs text-slate-500">
                        Driver: {trip.driverName} • Helper: {trip.helperName}
                      </div>

                      <div className="flex items-center justify-between text-xs mt-3 pt-2 border-t border-slate-100 font-semibold">
                        <span>{trip.stops.length} Stops</span>
                        <span className="text-blue-700">₱{trip.totalInvoiceAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Stop Details & POD Execution on Right */}
          <div className="lg:col-span-7">
            {selectedTrip ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{selectedTrip.tripNumber}</h2>
                    <div className="text-xs text-slate-500">
                      Vehicle: <strong>{selectedTrip.truckPlate}</strong> • {selectedTrip.truckModel}
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
                      {selectedTrip.departureDate}
                    </span>
                  </div>
                </div>

                {/* Stops Manifest */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Delivery Stops &amp; Mobile POD
                  </h4>

                  <div className="space-y-2.5">
                    {selectedTrip.stops.map((stop) => (
                      <div
                        key={stop.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-[11px]">
                              {stop.stopNumber}
                            </span>
                            <span className="font-bold text-slate-900 text-sm">{stop.clientCompany}</span>
                            <span className="text-slate-400">({stop.orderNumber})</span>
                          </div>
                          <div className="text-slate-500 mt-1 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            <span>{stop.deliveryAddress}</span>
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            Expected Payment: <strong>₱{stop.expectedAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong> • ({stop.paymentTerms})
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          {stop.status === 'delivered' ? (
                            <div className="inline-flex items-center gap-1 text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Delivered (POD Signed)</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenPod(selectedTrip.id, stop)}
                              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                            >
                              <Signature className="w-3.5 h-3.5" />
                              <span>Capture POD</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Trip Settlement Button */}
                {!selectedTrip.isTripSettled && (
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                    <div className="text-xs text-slate-500">
                      Reconcile loaded cargo with customer signatures and turned-in checks/cash.
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSettleTrip(selectedTrip.id)}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      Settle &amp; Close Trip
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 text-center py-12 text-slate-400 text-sm">
                Select or plan a delivery trip to view stops and capture Proof of Delivery.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Truck Fleet Master */}
      {activeTab === 'fleet' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">
              Fleet units assigned to <strong>{BRANCHES[currentBranch].name}</strong>
            </p>
            <button
              type="button"
              onClick={() => setIsAddTruckOpen(true)}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register Delivery Truck</span>
            </button>
          </div>

          {branchTrucks.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
              <Truck className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="text-sm font-bold text-slate-800">No trucks registered for {BRANCHES[currentBranch].name}</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Register your branch delivery vehicles with plate numbers, payloads, and assigned drivers to start dispatching orders.
              </p>
              <button
                type="button"
                onClick={() => setIsAddTruckOpen(true)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Add Delivery Truck
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {branchTrucks.map((t) => (
                <div key={t.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-base font-extrabold text-slate-900">{t.plateNumber}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        t.status === 'available'
                          ? 'bg-emerald-100 text-emerald-800'
                          : t.status === 'on_trip'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {t.status.toUpperCase()}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 font-semibold">{t.model}</div>

                  <div className="text-xs text-slate-500 space-y-1 pt-2 border-t border-slate-100">
                    <div>Assigned Branch: <strong>{BRANCHES[t.assignedBranch].name}</strong></div>
                    <div>Driver: <strong>{t.driverName}</strong></div>
                    <div>Helper: <strong>{t.helperName}</strong></div>
                    <div>Max Payload: <strong>{t.maxWeightKg.toLocaleString()} kg</strong> ({t.maxVolumeCbm} CBM)</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Inter-Branch Stock Transfers */}
      {activeTab === 'transfers' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Inter-Branch Warehouse Transfers</h3>
              <p className="text-xs text-slate-500">Stock movements between Davao Central Logistics Hub and GenSan Regional Depot.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTransferToBranch(currentBranch === 'davao_main' ? 'gensan' : 'davao_main');
                setIsAddTransferOpen(true);
              }}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Stock Transfer</span>
            </button>
          </div>

          {transfers.length === 0 ? (
            <div className="p-10 text-center space-y-2 text-xs text-slate-500">
              <Layers className="w-8 h-8 text-slate-300 mx-auto" />
              <p>No inter-branch stock transfers recorded yet.</p>
            </div>
          ) : (
            <div className="overflow-x-auto text-xs">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Transfer #</th>
                    <th className="py-3 px-4">From</th>
                    <th className="py-3 px-4">To</th>
                    <th className="py-3 px-4">Item Code</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4 text-right">Quantity</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {transfers.map((x) => (
                    <tr key={x.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 font-bold text-blue-600">{x.transferNumber}</td>
                      <td className="py-3 px-4 text-slate-700">{BRANCHES[x.fromBranch].name}</td>
                      <td className="py-3 px-4 text-slate-700">{BRANCHES[x.toBranch].name}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{x.itemCode}</td>
                      <td className="py-3 px-4 text-slate-800">{x.description}</td>
                      <td className="py-3 px-4 text-right font-bold text-slate-900">{x.quantity} {x.uom}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            x.status === 'received'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {x.status === 'received' ? 'Received at Depot' : 'In Transit'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {x.status !== 'received' && (
                          <button
                            type="button"
                            onClick={() => handleMarkTransferReceived(x)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
                          >
                            <PackageCheck className="w-3 h-3" />
                            <span>Mark Received</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Supplier Principals */}
      {activeTab === 'suppliers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {SUPPLIERS_MASTER.map((s) => (
            <div key={s.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-base text-slate-900">{s.name}</span>
                <span className="px-2 py-0.5 rounded text-xs bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
                  {s.code}
                </span>
              </div>
              <div className="text-xs text-slate-500">{s.category} • Payment Terms: <strong>{s.paymentTerms}</strong></div>

              <div className="text-xs pt-2 border-t border-slate-100">
                <div className="text-slate-400 font-semibold mb-1">Distributed Brands:</div>
                <div className="flex flex-wrap gap-1.5">
                  {s.brandList.map((b) => (
                    <span key={b} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
                      {b}
                    </span>
                  ))}
                </div>
              </div>

              <div className="text-xs text-slate-500 pt-2 border-t border-slate-100 flex items-center justify-between">
                <span>Contact: {s.contactEmail}</span>
                <span>{s.contactPhone}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: Mobile Proof of Delivery (POD) Capture */}
      {podStop && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Signature className="w-5 h-5 text-blue-600" />
                <span>Mobile Proof of Delivery (POD)</span>
              </h3>
              <button
                type="button"
                onClick={() => setPodStop(null)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs space-y-1">
              <div>Customer: <strong>{podStop.stop.clientCompany}</strong></div>
              <div>Sales Order: <strong>{podStop.stop.orderNumber}</strong></div>
              <div>Expected Total: <strong className="text-blue-700">₱{podStop.stop.expectedAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong></div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Authorized Receiver / Signer Name
              </label>
              <input
                type="text"
                value={podSignerName}
                onChange={(e) => setPodSignerName(e.target.value)}
                placeholder="Receiver full name..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Collection Mode at Delivery
              </label>
              <select
                value={podPaymentType}
                onChange={(e) => setPodPaymentType(e.target.value as 'check' | 'cash' | 'credit_term')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              >
                <option value="credit_term">Credit Terms (Charge to AR)</option>
                <option value="check">Bank Check (Metrobank / BDO)</option>
                <option value="cash">Cash on Delivery (COD)</option>
              </select>
            </div>

            {podPaymentType === 'check' && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Check #</label>
                  <input
                    type="text"
                    value={podCheckNumber}
                    onChange={(e) => setPodCheckNumber(e.target.value)}
                    placeholder="0004928104"
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Collected (₱)</label>
                  <input
                    type="number"
                    value={podCollectedAmount}
                    onChange={(e) => setPodCollectedAmount(Number(e.target.value))}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPodStop(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPod}
                disabled={!podSignerName.trim()}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-xl transition-colors cursor-pointer"
              >
                Confirm POD &amp; Release
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create Delivery Trip */}
      {isCreateTripOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Truck className="w-5 h-5 text-teal-600" />
                <span>Plan New Delivery Trip</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateTripOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Select Delivery Truck</label>
                {branchTrucks.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreateTripOpen(false);
                      setIsAddTruckOpen(true);
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    + Register Truck First
                  </button>
                )}
              </div>
              <select
                value={effectiveSelectedTruckId}
                onChange={(e) => setSelectedTruckId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              >
                {branchTrucks.length === 0 ? (
                  <option value="">No trucks registered for {BRANCHES[currentBranch].name}</option>
                ) : (
                  branchTrucks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.plateNumber} — {t.model} ({t.driverName})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Select Orders to Load</label>
              <div className="max-h-48 overflow-y-auto space-y-1.5 border border-slate-200 p-2 rounded-xl text-xs">
                {salesOrders.length === 0 ? (
                  <p className="text-slate-400 p-3 text-center">No sales orders encoded yet.</p>
                ) : (
                  salesOrders.map((o) => {
                    const isChecked = selectedOrderIds.includes(o.id);
                    return (
                      <label key={o.id} className="flex items-center gap-2 p-2 rounded-lg hover:bg-slate-50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {
                            setSelectedOrderIds((prev) =>
                              prev.includes(o.id) ? prev.filter((id) => id !== o.id) : [...prev, o.id]
                            );
                          }}
                        />
                        <div className="flex-1">
                          <div className="font-bold text-slate-900">{o.orderNumber} ({o.clientCompany})</div>
                          <div className="text-[11px] text-slate-500">{o.deliveryAddress}, {o.city} • ₱{o.totalAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateTripOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateNewTrip}
                disabled={selectedOrderIds.length === 0 || !effectiveSelectedTruckId}
                className="px-4 py-2 text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 rounded-xl cursor-pointer"
              >
                Dispatch Trip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Register Delivery Truck */}
      {isAddTruckOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateTruck} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Truck className="w-5 h-5 text-blue-600" />
                <span>Register Delivery Truck ({BRANCHES[currentBranch].code})</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddTruckOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Plate Number *</label>
                <input
                  type="text"
                  required
                  value={truckPlate}
                  onChange={(e) => setTruckPlate(e.target.value)}
                  placeholder="NAA 4821"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Truck Model *</label>
                <input
                  type="text"
                  required
                  value={truckModel}
                  onChange={(e) => setTruckModel(e.target.value)}
                  placeholder="Isuzu ELF Aluminum Van"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Driver Name *</label>
                <input
                  type="text"
                  required
                  value={truckDriverName}
                  onChange={(e) => setTruckDriverName(e.target.value)}
                  placeholder="Driver full name"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Helper Name</label>
                <input
                  type="text"
                  value={truckHelperName}
                  onChange={(e) => setTruckHelperName(e.target.value)}
                  placeholder="Helper name"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Max Payload (kg)</label>
                <input
                  type="number"
                  min={500}
                  value={truckMaxWeight}
                  onChange={(e) => setTruckMaxWeight(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Max Volume (CBM)</label>
                <input
                  type="number"
                  min={1}
                  value={truckMaxVolume}
                  onChange={(e) => setTruckMaxVolume(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddTruckOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
              >
                Save Truck
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: New Inter-Branch Stock Transfer */}
      {isAddTransferOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateTransfer} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-blue-600" />
                <span>Create Inter-Branch Transfer</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddTransferOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
              Origin Warehouse: <strong>{BRANCHES[currentBranch].name} ({BRANCHES[currentBranch].warehouseCode})</strong>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Destination Branch *</label>
                <select
                  value={transferToBranch}
                  onChange={(e) => setTransferToBranch(e.target.value as BranchId)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                >
                  {(Object.keys(BRANCHES) as BranchId[])
                    .filter((b) => b !== currentBranch)
                    .map((b) => (
                      <option key={b} value={b}>
                        {BRANCHES[b].name} ({BRANCHES[b].warehouseCode})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">SKU / Item Code *</label>
                  <input
                    type="text"
                    required
                    value={transferItemCode}
                    onChange={(e) => setTransferItemCode(e.target.value)}
                    placeholder="PCMC-SKU-101"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Quantity &amp; UOM</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={1}
                      required
                      value={transferQty}
                      onChange={(e) => setTransferQty(Number(e.target.value))}
                      className="w-20 px-2.5 py-2 border border-slate-300 rounded-xl"
                    />
                    <input
                      type="text"
                      value={transferUom}
                      onChange={(e) => setTransferUom(e.target.value)}
                      className="flex-1 px-2.5 py-2 border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Item Description *</label>
                <input
                  type="text"
                  required
                  value={transferDesc}
                  onChange={(e) => setTransferDesc(e.target.value)}
                  placeholder="Product description"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddTransferOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
              >
                Dispatch Transfer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
