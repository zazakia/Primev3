/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Barcode,
  Camera,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  History,
  Link2,
  Package,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BRANCHES, BranchId } from '../types/branchesAndRoles';
import {
  INVENTORY_TRANSACTION_META,
  InventoryItem,
  InventoryTransaction,
  InventoryTransactionType,
} from '../types/inventory';
import {
  buildStockCardForSku,
  fromCentavos,
  getWarehouseBalance,
} from '../utils/inventoryEngine';
import { lookupInventoryByCode, normalizeBarcodeValue } from '../utils/barcodeLookup';
import { formatPhp } from '../utils/printTransactionForms';

export interface BarcodeScannerModalProps {
  isOpen: boolean;
  mode?: 'lookup' | 'capture_code';
  selectedBranch: BranchId;
  items: InventoryItem[];
  transactions: InventoryTransaction[];
  onClose: () => void;
  onOpenStockCard?: (item: InventoryItem, branchId: BranchId) => void;
  onQuickTransaction?: (item: InventoryItem, txType: InventoryTransactionType) => void;
  onAssignBarcodeToSku?: (item: InventoryItem, barcode: string) => Promise<void>;
  onCreateSkuWithBarcode?: (barcode: string) => void;
  onCodeCaptured?: (code: string) => void;
}

const SUPPORTED_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
  BarcodeFormat.QR_CODE,
];

function createConfiguredReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 180,
    delayBetweenScanSuccess: 900,
  });
}

function playScanBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    window.setTimeout(() => {
      void ctx.close();
    }, 250);
  } catch {
    // Ignore audio context blocks on restricted devices
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  mode = 'lookup',
  selectedBranch,
  items,
  transactions,
  onClose,
  onOpenStockCard,
  onQuickTransaction,
  onAssignBarcodeToSku,
  onCreateSkuWithBarcode,
  onCodeCaptured,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanTimestampRef = useRef<number>(0);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<
    'idle' | 'starting' | 'scanning' | 'paused' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [scanHistory, setScanHistory] = useState<string[]>([]);

  const [manualInput, setManualInput] = useState<string>('');
  const [activeCode, setActiveCode] = useState<string>('');
  const [imageScanNotice, setImageScanNotice] = useState<string | null>(null);
  const [linkSkuId, setLinkSkuId] = useState<string>('');
  const [linkingSaving, setLinkingSaving] = useState<boolean>(false);

  const stopCamera = useCallback(() => {
    try {
      controlsRef.current?.stop();
    } catch {
      // Ignore cleanup errors
    }
    controlsRef.current = null;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleDecodedCode = useCallback(
    (rawText: string, source: 'camera' | 'image' | 'manual') => {
      const cleaned = normalizeBarcodeValue(rawText);
      if (!cleaned) return;

      const now = Date.now();
      if (source === 'camera' && now - lastScanTimestampRef.current < 900) {
        return;
      }
      lastScanTimestampRef.current = now;

      if (soundEnabled && source !== 'manual') {
        playScanBeep();
      }
      if (source === 'camera' && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(55);
        } catch {
          // Ignore vibration restrictions
        }
      }

      if (mode === 'capture_code' && onCodeCaptured) {
        stopCamera();
        onCodeCaptured(cleaned);
        onClose();
        return;
      }

      setActiveCode(cleaned);
      setManualInput(cleaned);
      setImageScanNotice(null);
      setScanHistory((prev) => [cleaned, ...prev.filter((c) => c !== cleaned)].slice(0, 6));

      if (source === 'camera') {
        stopCamera();
        setCameraState('paused');
      }
    },
    [mode, onClose, onCodeCaptured, soundEnabled, stopCamera]
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);
    setImageScanNotice(null);
    setCameraState('starting');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraState('error');
      setCameraError(
        'Live camera access is unavailable in this browser. You can upload a barcode photo or type/scan with a USB scanner below.'
      );
      return;
    }

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = mediaStream;

      // Detect hardware torch capability safely
      const videoTrack = mediaStream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
        const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
          torch?: boolean;
        };
        setTorchSupported(Boolean(caps?.torch));
      }

      if (!videoRef.current) {
        stopCamera();
        return;
      }

      const reader = createConfiguredReader();
      setCameraState('scanning');

      const controls = await reader.decodeFromStream(
        mediaStream,
        videoRef.current,
        (result) => {
          if (result) {
            handleDecodedCode(result.getText(), 'camera');
          }
        }
      );

      controlsRef.current = controls;
    } catch (err: unknown) {
      stopCamera();
      setCameraState('error');
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission was denied. Allow camera access in your browser bar, or use image upload / manual SKU & EAN lookup.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError(
          'No camera device was found on this workstation. Use a USB barcode scanner, upload a barcode photo, or enter the SKU / EAN manually.'
        );
      } else {
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Unable to initialize camera barcode stream.'
        );
      }
    }
  }, [facingMode, handleDecodedCode, stopCamera]);

  // Lifecycle management when modal opens/closes or facing mode changes
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCameraState('idle');
      setCameraError(null);
      setActiveCode('');
      setManualInput('');
      setImageScanNotice(null);
      setLinkSkuId('');
      return;
    }

    void startCamera();

    return () => {
      stopCamera();
    };
  }, [isOpen, facingMode, startCamera, stopCamera]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleImageFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImageScanNotice('Decoding barcode from image...');
    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = createConfiguredReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      if (result?.getText()) {
        handleDecodedCode(result.getText(), 'image');
      } else {
        setImageScanNotice('No readable EAN, UPC, Code-128, or QR barcode detected in that image.');
      }
    } catch {
      setImageScanNotice(
        'Could not detect a clear barcode in that photo. Ensure the barcode bars are sharp, level, and well-lit.'
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedCode(manualInput, 'manual');
  };

  const handleResumeScan = () => {
    setActiveCode('');
    setManualInput('');
    setImageScanNotice(null);
    setLinkSkuId('');
    void startCamera();
  };

  const lookupResult = useMemo(
    () => lookupInventoryByCode(activeCode, items),
    [activeCode, items]
  );

  const matchedItem = lookupResult.exactItem;

  const matchedRecentMovements = useMemo(() => {
    if (!matchedItem) return [];
    return buildStockCardForSku(
      matchedItem.id,
      selectedBranch,
      transactions,
      'newest_first'
    ).slice(0, 3);
  }, [matchedItem, selectedBranch, transactions]);

  const handleAssignBarcode = async () => {
    if (!onAssignBarcodeToSku || !lookupResult.normalizedCode || !linkSkuId) return;
    const targetItem = items.find((i) => i.id === linkSkuId);
    if (!targetItem) return;
    setLinkingSaving(true);
    try {
      await onAssignBarcodeToSku(targetItem, lookupResult.normalizedCode);
      setLinkSkuId('');
    } finally {
      setLinkingSaving(false);
    }
  };

  if (!isOpen) return null;

  const isCaptureOnly = mode === 'capture_code';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Inventory Barcode Scanner"
    >
      <div
        className={`bg-white border border-slate-200 rounded-xl shadow-2xl w-full ${
          isCaptureOnly ? 'max-w-xl' : 'max-w-5xl'
        } max-h-[94vh] flex flex-col overflow-hidden`}
      >
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600/25 border border-blue-400/30 text-blue-300 flex items-center justify-center shrink-0">
              <ScanBarcode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate">
                {isCaptureOnly
                  ? 'Scan Product Barcode (EAN / UPC / Code-128)'
                  : 'Inventory Barcode & SKU Instant Lookup'}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {isCaptureOnly
                  ? 'Point your camera at the product barcode to capture it automatically'
                  : `Supports EAN-13, EAN-8, UPC-A, Code-128, QR & USB scanners · Active Branch: ${BRANCHES[selectedBranch].warehouseCode}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              title={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
              aria-label={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              aria-label="Close barcode scanner"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body Layout */}
        <div
          className={`flex-1 overflow-y-auto grid grid-cols-1 ${
            isCaptureOnly ? '' : 'lg:grid-cols-12'
          }`}
        >
          {/* Left Pane: Camera Viewfinder + Manual / USB Input */}
          <div
            className={`${
              isCaptureOnly ? '' : 'lg:col-span-6 lg:border-r border-slate-200'
            } flex flex-col bg-slate-50`}
          >
            {/* Camera Viewport */}
            <div className="relative aspect-[16/10] bg-slate-950 flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${
                  cameraState === 'scanning' || cameraState === 'starting'
                    ? 'opacity-100'
                    : 'opacity-0 pointer-events-none'
                }`}
              />

              {/* Live Targeting Reticle */}
              {cameraState === 'scanning' && (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-6">
                  <div className="relative w-full max-w-xs h-36 rounded-lg border border-blue-400/50 shadow-[0_0_0_9999px_rgba(2,6,23,0.48)] flex items-center justify-center">
                    <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-blue-400 -mt-0.5 -ml-0.5 rounded-tl" />
                    <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-blue-400 -mt-0.5 -mr-0.5 rounded-tr" />
                    <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-blue-400 -mb-0.5 -ml-0.5 rounded-bl" />
                    <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-blue-400 -mb-0.5 -mr-0.5 rounded-br" />
                    <div className="w-[88%] h-0.5 bg-rose-500/85 shadow-[0_0_8px_rgba(244,63,94,0.85)]" />
                  </div>
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-slate-900/85 text-slate-100 text-[11px] font-medium px-3 py-1 rounded border border-slate-700 whitespace-nowrap">
                    Center EAN / UPC / SKU barcode on the red guide line
                  </div>
                </div>
              )}

              {/* Starting State */}
              {cameraState === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-slate-300 gap-2">
                  <Camera className="w-6 h-6 text-blue-400" />
                  <span className="text-xs font-medium">Opening device camera...</span>
                </div>
              )}

              {/* Paused After Scan State */}
              {cameraState === 'paused' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/95 text-white p-6 text-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-400 flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                      Barcode Captured
                    </div>
                    <div className="font-mono text-base font-bold text-white mt-0.5 break-all">
                      {activeCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleResumeScan}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                  >
                    <ScanBarcode className="w-3.5 h-3.5" />
                    <span>Scan Another Barcode</span>
                  </button>
                </div>
              )}

              {/* Camera Error / Unavailable Fallback */}
              {cameraState === 'error' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-center p-6 max-w-md mx-auto">
                  <div className="w-10 h-10 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center mb-2.5">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-bold text-white">Camera Not Active</div>
                  <p className="text-xs text-slate-300 mt-1 leading-relaxed">{cameraError}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Scan From Photo</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Camera Controls Toolbar */}
            <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                  }
                  disabled={cameraState === 'error'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{facingMode === 'environment' ? 'Rear Cam' : 'Front Cam'}</span>
                </button>

                {torchSupported && (
                  <button
                    type="button"
                    onClick={() => void handleToggleTorch()}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium cursor-pointer ${
                      torchOn
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    {torchOn ? (
                      <FlashlightOff className="w-3.5 h-3.5" />
                    ) : (
                      <Flashlight className="w-3.5 h-3.5" />
                    )}
                    <span>{torchOn ? 'Torch Off' : 'Torch'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageFileUpload(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Decode Photo</span>
                </button>
              </div>
            </div>

            {imageScanNotice && (
              <div className="mx-4 mt-3 px-3 py-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800">
                {imageScanNotice}
              </div>
            )}

            {/* USB Hardware Scanner & Manual SKU / EAN Entry */}
            <div className="p-4 space-y-3">
              <form onSubmit={handleManualSubmit} className="space-y-1.5">
                <label
                  htmlFor="barcode-manual-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-600"
                >
                  USB Scanner / Manual SKU or EAN Lookup
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Barcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="barcode-manual-input"
                      ref={manualInputRef}
                      type="text"
                      value={manualInput}
                      onChange={(e) => setManualInput(e.target.value)}
                      placeholder="Scan with USB reader or type SKU / EAN-13..."
                      className="w-full pl-9 pr-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white shrink-0 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{isCaptureOnly ? 'Use Code' : 'Lookup'}</span>
                  </button>
                </div>
              </form>

              {/* Quick Catalog Sample Barcodes / Recent Scans */}
              {!isCaptureOnly && items.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Quick Catalog Lookup
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {items.slice(0, 4).map((item) => {
                      const code = item.barcode || item.sku;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleDecodedCode(code, 'manual')}
                          className="px-2 py-1 text-[11px] font-mono rounded border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50 text-slate-700 transition-colors cursor-pointer"
                          title={`Lookup ${item.name}`}
                        >
                          {item.sku}
                          {item.barcode ? ` · ${item.barcode}` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!isCaptureOnly && scanHistory.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Recent Scans
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {scanHistory.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => handleDecodedCode(code, 'manual')}
                        className="px-2 py-0.5 text-[11px] font-mono rounded bg-slate-200/70 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Pane: Instant Inventory & Stock Card Lookup Results */}
          {!isCaptureOnly && (
            <div className="lg:col-span-6 p-5 flex flex-col justify-between bg-white min-h-[340px]">
              {!activeCode ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-6 border border-dashed border-slate-200 rounded-xl bg-slate-50/60">
                  <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center mb-3">
                    <Package className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Ready to Scan SKU or EAN Barcode
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed">
                    Hold a product EAN-13 / UPC-A barcode or warehouse SKU label inside the
                    camera frame to inspect real-time Davao &amp; GenSan balances, Moving
                    Average Cost, and open its Perpetual Stock Card instantly.
                  </p>
                </div>
              ) : matchedItem ? (
                <div className="space-y-4">
                  {/* Matched Item Header */}
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold uppercase">
                          <CheckCircle2 className="w-3 h-3" />
                          {lookupResult.matchKind === 'exact_barcode'
                            ? `Matched ${lookupResult.detectedFormatHint}`
                            : 'Matched SKU'}
                        </span>
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {matchedItem.sku}
                        </span>
                        {matchedItem.barcode && (
                          <span className="font-mono text-[11px] text-slate-500">
                            EAN: {matchedItem.barcode}
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-1">
                        {matchedItem.name}
                      </h3>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {matchedItem.category} · UOM: <strong>{matchedItem.uom}</strong> ·
                        Selling Price:{' '}
                        <span className="font-mono tabular-nums font-semibold text-slate-800">
                          {formatPhp(matchedItem.sellingPrice)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Live Dual-Warehouse Balances */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(['davao_main', 'gensan'] as BranchId[]).map((bId) => {
                      const bal = getWarehouseBalance(matchedItem, bId);
                      const isLow =
                        matchedItem.reorderPoint > 0 &&
                        bal.onHandQty <= matchedItem.reorderPoint;
                      const isActive = bId === selectedBranch;
                      return (
                        <div
                          key={bId}
                          className={`rounded-lg border p-3 ${
                            isActive
                              ? 'border-blue-300 bg-blue-50/40'
                              : 'border-slate-200 bg-slate-50/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-800">
                              {BRANCHES[bId].name} ({BRANCHES[bId].warehouseCode})
                            </span>
                            {isLow && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                Low Stock
                              </span>
                            )}
                          </div>
                          <div className="mt-2 flex items-baseline justify-between">
                            <div>
                              <div className="text-[10px] uppercase font-semibold text-slate-500">
                                On-Hand
                              </div>
                              <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900">
                                {bal.onHandQty.toLocaleString('en-PH')} {matchedItem.uom}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[10px] uppercase font-semibold text-slate-500">
                                Moving Avg Cost
                              </div>
                              <div className="text-xs font-bold font-mono tabular-nums text-slate-800">
                                {formatPhp(fromCentavos(bal.movingAvgCostCentavos))}
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-slate-500">
                                Val: {formatPhp(fromCentavos(bal.totalValueCentavos))}
                              </div>
                            </div>
                          </div>
                          {bal.lots.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-slate-200/70 text-[10px] font-mono text-slate-600">
                              {bal.lots.length} active FEFO{' '}
                              {bal.lots.length === 1 ? 'lot' : 'lots'} · Next exp:{' '}
                              <strong>{bal.lots[0].expiryDate}</strong>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Latest 3 Stock Card Movements Preview (Newest on Top) */}
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-800">
                        Latest Stock Card Activity ({BRANCHES[selectedBranch].warehouseCode})
                      </span>
                      <span className="text-[10px] text-slate-500">Newest on top</span>
                    </div>
                    {matchedRecentMovements.length === 0 ? (
                      <div className="p-3 text-xs text-slate-500 text-center">
                        No posted transactions yet in {BRANCHES[selectedBranch].warehouseCode}.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                        {matchedRecentMovements.map((row, idx) => (
                          <div
                            key={`${row.transactionId}_${idx}`}
                            className="px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">
                                {row.documentNumber}{' '}
                                <span className="font-sans font-medium text-slate-600">
                                  · {INVENTORY_TRANSACTION_META[row.transactionType].shortLabel}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {row.transactionDate} · {row.counterpartyOrRef}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div
                                className={`font-bold ${
                                  row.qtyIn > 0 ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {row.qtyIn > 0 ? `+${row.qtyIn}` : `-${row.qtyOut}`}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Bal: {row.runningQty}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Instant Action CTAs */}
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    {onOpenStockCard && (
                      <button
                        type="button"
                        onClick={() => {
                          stopCamera();
                          onOpenStockCard(matchedItem, selectedBranch);
                          onClose();
                        }}
                        className="flex-1 min-w-[170px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-lg bg-blue-700 hover:bg-blue-800 text-white cursor-pointer"
                      >
                        <History className="w-4 h-4" />
                        <span>Open Full Stock Card</span>
                      </button>
                    )}

                    {onQuickTransaction && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            onQuickTransaction(matchedItem, 'receive');
                            onClose();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 cursor-pointer"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                          <span>Receive IN</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            stopCamera();
                            onQuickTransaction(matchedItem, 'sales');
                            onClose();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 cursor-pointer"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5 text-rose-600" />
                          <span>Sales OUT</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                /* Unmatched Code Panel + Link to Existing SKU / Create New SKU */
                <div className="space-y-4">
                  <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-900">
                        No Exact Catalog Match Found
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-amber-200 text-[10px] font-mono font-bold text-amber-800">
                        {lookupResult.detectedFormatHint}
                      </span>
                    </div>
                    <div className="font-mono text-sm font-bold text-slate-900 break-all">
                      {lookupResult.normalizedCode}
                    </div>
                    {lookupResult.isValidCheckDigit === false && (
                      <div className="text-[11px] text-amber-800">
                        Note: Check digit does not match standard GS1 modulo-10 checksum. You
                        can still link it as a custom barcode or rescan.
                      </div>
                    )}
                  </div>

                  {/* Partial Suggestions if any */}
                  {lookupResult.suggestions.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Closest Catalog Matches
                      </div>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                        {lookupResult.suggestions.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleDecodedCode(item.sku, 'manual')}
                            className="w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold font-mono text-slate-900">
                                {item.sku}
                              </div>
                              <div className="text-xs text-slate-600 truncate">{item.name}</div>
                            </div>
                            <span className="text-[11px] font-semibold text-blue-700 shrink-0">
                              Inspect →
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Bind Scanned Barcode to Existing SKU */}
                  {onAssignBarcodeToSku && items.length > 0 && (
                    <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-blue-600" />
                        <span>Bind Barcode to an Existing SKU</span>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          value={linkSkuId}
                          onChange={(e) => setLinkSkuId(e.target.value)}
                          className="flex-1 px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-800"
                        >
                          <option value="">Select SKU to bind this barcode...</option>
                          {items.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.sku} — {item.name}
                              {item.barcode ? ` (Current: ${item.barcode})` : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!linkSkuId || linkingSaving}
                          onClick={() => void handleAssignBarcode()}
                          className="px-3.5 py-2 text-xs font-semibold rounded-md bg-blue-700 hover:bg-blue-800 disabled:bg-slate-400 text-white shrink-0 cursor-pointer"
                        >
                          {linkingSaving ? 'Saving...' : 'Save Barcode'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Create New SKU with Scanned Barcode */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {onCreateSkuWithBarcode && (
                      <button
                        type="button"
                        onClick={() => {
                          stopCamera();
                          onCreateSkuWithBarcode(lookupResult.normalizedCode);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Create New SKU with This Barcode</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleResumeScan}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                    >
                      <ScanBarcode className="w-3.5 h-3.5" />
                      <span>Rescan</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Footer tip */}
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span>Tip: Works with phone cameras, webcams, and USB barcode guns.</span>
                {activeCode && (
                  <button
                    type="button"
                    onClick={handleResumeScan}
                    className="font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Scan Next
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
