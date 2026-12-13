import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  Camera,
  CreditCard,
  Sparkles,
  Loader2,
  AlertCircle,
  RefreshCw,
  Building2,
  Check,
  Calendar,
  DollarSign,
  FileText,
  User,
} from 'lucide-react';
import { ExtractedCheckData, BankCheckRecord } from '../types/check';
import { DocumentViewer } from './DocumentViewer';
import { CameraCaptureModal } from './CameraCaptureModal';
import { rasterizeSvgToPngDataUrl, compressDocumentPreviewForFirestore } from '../utils/imageCompression';
import { numberToWordsPHP } from '../utils/checkStorage';
import { recordAiAuditLogInFirestore } from '../services/firestoreErpService';

interface SplitScreenCheckScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCheckEncoded: (recordData: Omit<BankCheckRecord, 'id' | 'createdAt' | 'updatedAt'>) => void;
  preferredChain?: string;
}

type CheckScanStep = 'source_picker' | 'analyzing' | 'split_verification';

export const SplitScreenCheckScanModal: React.FC<SplitScreenCheckScanModalProps> = ({
  isOpen,
  onClose,
  onCheckEncoded,
  preferredChain,
}) => {
  const [step, setStep] = useState<CheckScanStep>('source_picker');
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [documentDataUrl, setDocumentDataUrl] = useState<string>('');
  const [documentMimeType, setDocumentMimeType] = useState<string>('image/jpeg');
  const [documentFileName, setDocumentFileName] = useState<string>('');
  const [documentFileSize, setDocumentFileSize] = useState<number | undefined>(undefined);
  const [extractedData, setExtractedData] = useState<ExtractedCheckData | null>(null);
  const [formData, setFormData] = useState<ExtractedCheckData | null>(null);
  const [scanningError, setScanningError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const resetModal = () => {
    setStep('source_picker');
    setDocumentDataUrl('');
    setDocumentFileName('');
    setDocumentFileSize(undefined);
    setExtractedData(null);
    setFormData(null);
    setScanningError(null);
    setErrors({});
  };

  const handleClose = () => {
    resetModal();
    onClose();
  };

  const processCheckWithGemini = async (
    dataUrl: string,
    mimeType: string,
    fileName: string,
    fileSize?: number
  ) => {
    setDocumentDataUrl(dataUrl);
    setDocumentMimeType(mimeType);
    setDocumentFileName(fileName);
    setDocumentFileSize(fileSize);
    setScanningError(null);
    setStep('analyzing');

    try {
      const response = await fetch('/api/scan-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileBase64: dataUrl,
          mimeType: mimeType,
          fileName: fileName,
          scanType: 'check',
          preferredChain,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        const errMsg = result.error || 'Failed to extract check details with AI.';
        void recordAiAuditLogInFirestore({
          task: 'scan_check',
          providerId: result.providerId || 'gateway',
          modelUsed: result.modelUsed || preferredChain || 'default',
          fileName,
          confidenceScore: 0,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          costUsd: 0,
          costPhp: 0,
          latencyMs: 0,
          status: 'error',
          errorMessage: errMsg,
        });
        throw new Error(errMsg);
      }

      const data: ExtractedCheckData = result.data;
      void recordAiAuditLogInFirestore({
        task: 'scan_check',
        providerId: result.providerId || 'gemini',
        modelUsed: result.modelUsed || 'gemini-4-hydrogen',
        fileName,
        confidenceScore: Number(data?.confidenceScore || 90),
        promptTokens: result.usage?.promptTokens || 0,
        completionTokens: result.usage?.completionTokens || 0,
        totalTokens: result.usage?.totalTokens || 0,
        costUsd: result.usage?.costUsd || 0,
        costPhp: result.usage?.costPhp || 0,
        latencyMs: result.latencyMs || 0,
        status: 'success',
      });
      setExtractedData(data);
      setFormData({
        bankName: data.bankName || 'Metropolitan Bank and Trust Company (Metrobank)',
        branch: data.branch || '',
        checkNumber: data.checkNumber || '',
        accountNumber: data.accountNumber || '',
        checkDate: data.checkDate || new Date().toISOString().slice(0, 10),
        payee: data.payee || '',
        amount: Number(data.amount) || 0,
        amountInWords: data.amountInWords || (data.amount ? numberToWordsPHP(Number(data.amount)) : ''),
        issuerName: data.issuerName || '',
        remarks: data.remarks || '',
        confidenceScore: data.confidenceScore,
        summary: data.summary || '',
      });
      setStep('split_verification');
    } catch (err: any) {
      console.error('Check scan error:', err);
      setScanningError(err.message || 'Error occurred while contacting Gemini OCR service.');
      setStep('source_picker');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      let resultStr = reader.result as string;
      let mime = file.type || 'image/jpeg';
      let name = file.name;

      if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
        resultStr = await rasterizeSvgToPngDataUrl(resultStr);
        mime = 'image/png';
        name = file.name.replace(/\.svg$/i, '.png');
      }

      processCheckWithGemini(resultStr, mime, name, file.size);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      let resultStr = reader.result as string;
      let mime = file.type || 'image/jpeg';
      let name = file.name;

      if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
        resultStr = await rasterizeSvgToPngDataUrl(resultStr);
        mime = 'image/png';
        name = file.name.replace(/\.svg$/i, '.png');
      }

      processCheckWithGemini(resultStr, mime, name, file.size);
    };
    reader.readAsDataURL(file);
  };

  const handleCameraCapture = (imageDataUrl: string) => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    processCheckWithGemini(
      imageDataUrl,
      'image/jpeg',
      `check_camera_scan_${timestamp}.jpg`,
      Math.round((imageDataUrl.length * 3) / 4)
    );
  };

  const handleFormChange = (field: keyof ExtractedCheckData, value: any) => {
    if (!formData) return;
    const next = { ...formData, [field]: value };

    // Auto-update amount in words if amount changes
    if (field === 'amount') {
      const num = parseFloat(value) || 0;
      next.amountInWords = numberToWordsPHP(num);
    }

    setFormData(next);
    if (errors[field]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[field];
        return copy;
      });
    }
  };

  const handleFinalSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData) return;

    const newErrors: { [key: string]: string } = {};
    if (!formData.checkNumber.trim()) newErrors.checkNumber = 'Check number is required';
    if (!formData.payee.trim()) newErrors.payee = 'Payee name is required';
    if (!formData.amount || Number(formData.amount) <= 0) newErrors.amount = 'Valid amount is required';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    const compressedPreview = await compressDocumentPreviewForFirestore(documentDataUrl, documentMimeType);

    onCheckEncoded({
      bankName: formData.bankName,
      branch: formData.branch,
      checkNumber: formData.checkNumber.trim(),
      accountNumber: formData.accountNumber.trim(),
      checkDate: formData.checkDate,
      payee: formData.payee.trim(),
      amount: Number(formData.amount),
      amountInWords: formData.amountInWords,
      issuerName: formData.issuerName.trim(),
      status: 'undeposited',
      remarks: formData.remarks,
      confidenceScore: formData.confidenceScore,
      sourceDocument: {
        fileName: documentFileName,
        fileType: documentMimeType,
        fileSize: documentFileSize,
        previewDataUrl: compressedPreview,
        scannedAt: new Date().toISOString(),
      },
    });

    handleClose();
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-slate-950/75 backdrop-blur-sm animate-fadeIn">
        <div
          className={`bg-white rounded-2xl w-full flex flex-col border border-slate-200 shadow-2xl transition-all ${
            step === 'split_verification' ? 'max-w-[1560px] h-[92vh]' : 'max-w-3xl max-h-[90vh]'
          } overflow-hidden`}
        >
          {/* Top Bar */}
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/70 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-blue-900/10 text-blue-900 flex items-center justify-center font-bold">
                <CreditCard className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display font-semibold text-base text-slate-900 flex items-center gap-2">
                  <span>Bank Check Capture &amp; OCR</span>
                  {step === 'split_verification' && (
                    <span className="text-xs text-blue-800 font-medium">Split-Screen Review</span>
                  )}
                </h2>
                <p className="text-xs text-slate-500">
                  {step === 'split_verification'
                    ? 'Verify check number, amount, payee, and drawee bank before adding to check ledger.'
                    : 'Scan or photograph commercial bank checks (Metrobank, BDO, BPI, etc.) for automated intake.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {step === 'split_verification' && (
                <button
                  type="button"
                  onClick={() => setStep('source_picker')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Scan Another Check
                </button>
              )}
              <button
                type="button"
                onClick={handleClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Modal Content Area */}
          <div className="flex-1 overflow-y-auto">
            {/* STEP 1: SOURCE PICKER */}
            {step === 'source_picker' && (
              <div className="p-6 md:p-8 space-y-6">
                {scanningError && (
                  <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-3">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-rose-800">Check Scan Issue</p>
                      <p>{scanningError}</p>
                    </div>
                  </div>
                )}

                {/* Upload & Camera Tiles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* File Upload Dropzone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`p-8 border-2 border-dashed rounded-xl cursor-pointer flex flex-col items-center justify-center text-center transition-all ${
                      isDraggingFile
                        ? 'border-blue-500 bg-blue-50/50 scale-[1.01]'
                        : 'border-slate-300 hover:border-blue-500 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-900 flex items-center justify-center mb-3">
                      <Upload className="w-6 h-6" />
                    </div>
                    <h3 className="font-display font-semibold text-sm text-slate-900 mb-1">
                      Upload Bank Check Image
                    </h3>
                    <p className="text-xs text-slate-500 mb-3 max-w-[220px]">
                      Upload photos, scans, or PDFs of bank checks
                    </p>
                    <span className="px-3 py-1.5 text-xs font-semibold text-blue-900 bg-blue-50 rounded-lg">
                      Browse Files
                    </span>
                  </div>

                  {/* Camera Scanner */}
                  <div
                    onClick={() => setIsCameraOpen(true)}
                    className="p-8 border-2 border-dashed border-slate-300 hover:border-emerald-500 hover:bg-emerald-50/30 rounded-xl cursor-pointer flex flex-col items-center justify-center text-center transition-all"
                  >
                    <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3">
                      <Camera className="w-6 h-6" />
                    </div>
                    <h3 className="font-display font-semibold text-sm text-slate-900 mb-1">
                      Live Check Camera Scanner
                    </h3>
                    <p className="text-xs text-slate-500 mb-3 max-w-[220px]">
                      Snap a photo of the check using your device camera
                    </p>
                    <span className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 rounded-lg">
                      Open Camera
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: ANALYZING SPINNER */}
            {step === 'analyzing' && (
              <div className="p-12 sm:p-20 flex flex-col items-center justify-center text-center">
                <div className="relative mb-6">
                  <div className="w-16 h-16 rounded-full bg-blue-50 flex items-center justify-center text-blue-900 animate-pulse">
                    <Sparkles className="w-8 h-8" />
                  </div>
                  <Loader2 className="w-20 h-20 text-blue-900 animate-spin absolute -top-2 -left-2" />
                </div>

                <h3 className="font-display font-semibold text-lg text-slate-900 mb-2">
                  Gemini OCR Analyzing Bank Check...
                </h3>
                <p className="text-xs text-slate-500 max-w-md mb-6 leading-relaxed">
                  Extracting drawee bank, branch, check number, payee, numerical amounts, and PCHC
                  MICR code lines...
                </p>

                <div className="max-w-xs w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                  <div className="bg-blue-900 h-full w-2/3 animate-[pulse_1.5s_ease-in-out_infinite]" />
                </div>
              </div>
            )}

            {/* STEP 3: SPLIT-SCREEN VERIFICATION */}
            {step === 'split_verification' && formData && (
              <div className="p-4 sm:p-6 h-full">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6 h-full min-h-[550px]">
                  {/* Left Side: Check Image Viewer */}
                  <div className="h-[460px] lg:h-full">
                    <DocumentViewer
                      dataUrl={documentDataUrl}
                      mimeType={documentMimeType}
                      fileName={documentFileName}
                      fileSize={documentFileSize}
                    />
                  </div>

                  {/* Right Side: Check Extraction Form */}
                  <div className="h-[520px] lg:h-full">
                    <form
                      onSubmit={handleFinalSave}
                      className="flex flex-col h-full bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm"
                    >
                      {/* Top Bar */}
                      <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-display font-semibold text-slate-900 text-base">
                              Verify Bank Check Details
                            </h3>
                            <span className="text-xs text-blue-900 font-semibold bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                              AI Extracted
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Cross-reference against the check image on the left.
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs text-slate-500">OCR Confidence</div>
                          <div className="text-sm font-bold font-mono text-emerald-600">
                            {formData.confidenceScore != null ? `${formData.confidenceScore}%` : '—'}
                          </div>
                        </div>
                      </div>

                      {/* Scrollable Form Fields */}
                      <div className="flex-1 overflow-y-auto p-6 space-y-4">
                        {/* Bank Name & Branch */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1">
                              Issuing Bank <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={formData.bankName}
                              onChange={(e) => handleFormChange('bankName', e.target.value)}
                              placeholder="e.g. Metrobank, BDO, BPI"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1">
                              Bank Branch
                            </label>
                            <input
                              type="text"
                              value={formData.branch}
                              onChange={(e) => handleFormChange('branch', e.target.value)}
                              placeholder="e.g. Makati Main Branch"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Check Number & Date */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1">
                              Check Number <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={formData.checkNumber}
                              onChange={(e) => handleFormChange('checkNumber', e.target.value)}
                              placeholder="e.g. 0004928104"
                              className={`w-full px-3 py-2 text-sm border font-mono rounded-lg focus:outline-none ${
                                errors.checkNumber
                                  ? 'border-rose-400 focus:border-rose-500'
                                  : 'border-slate-300 focus:border-blue-900'
                              }`}
                            />
                            {errors.checkNumber && (
                              <p className="text-xs text-rose-500 mt-1">{errors.checkNumber}</p>
                            )}
                          </div>

                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1">
                              Check Date
                            </label>
                            <input
                              type="text"
                              value={formData.checkDate}
                              onChange={(e) => handleFormChange('checkDate', e.target.value)}
                              placeholder="YYYY-MM-DD"
                              className="w-full px-3 py-2 text-sm border border-slate-300 font-mono rounded-lg focus:border-blue-900 focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Amount in Numbers & Words */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1">
                              Amount (PHP ₱) <span className="text-rose-500">*</span>
                            </label>
                            <div className="relative">
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-slate-400">
                                ₱
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                required
                                value={formData.amount}
                                onChange={(e) => handleFormChange('amount', e.target.value)}
                                placeholder="0.00"
                                className="w-full pl-8 pr-3 py-2 text-sm border border-slate-300 font-mono font-bold rounded-lg focus:border-blue-900 focus:outline-none"
                              />
                            </div>
                            {errors.amount && (
                              <p className="text-xs text-rose-500 mt-1">{errors.amount}</p>
                            )}
                          </div>

                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1">
                              Account Number (Drawer)
                            </label>
                            <input
                              type="text"
                              value={formData.accountNumber}
                              onChange={(e) => handleFormChange('accountNumber', e.target.value)}
                              placeholder="e.g. 007-3-00754821-9"
                              className="w-full px-3 py-2 text-sm border border-slate-300 font-mono rounded-lg focus:border-blue-900 focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Amount in Words */}
                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1">
                            Amount in Words (Pesos)
                          </label>
                          <input
                            type="text"
                            value={formData.amountInWords}
                            onChange={(e) => handleFormChange('amountInWords', e.target.value)}
                            placeholder="e.g. One Hundred Eighty-Five Thousand Four Hundred Fifty Pesos Only"
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
                          />
                        </div>

                        {/* Payee */}
                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1">
                            Pay to the Order of (Payee) <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={formData.payee}
                            onChange={(e) => handleFormChange('payee', e.target.value)}
                            placeholder="e.g. ACME INDUSTRIAL HARDWARE CORP."
                            className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none ${
                              errors.payee
                                ? 'border-rose-400 focus:border-rose-500'
                                : 'border-slate-300 focus:border-blue-900'
                            }`}
                          />
                          {errors.payee && (
                            <p className="text-xs text-rose-500 mt-1">{errors.payee}</p>
                          )}
                        </div>

                        {/* Drawer / Issuer Name */}
                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1">
                            Drawer / Account Holder / Signatory
                          </label>
                          <input
                            type="text"
                            value={formData.issuerName}
                            onChange={(e) => handleFormChange('issuerName', e.target.value)}
                            placeholder="e.g. PACIFIC LOGISTICS & CARGO CORP."
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none"
                          />
                        </div>

                        {/* Remarks / Memo */}
                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1">
                            Memo / Remarks
                          </label>
                          <textarea
                            rows={2}
                            value={formData.remarks}
                            onChange={(e) => handleFormChange('remarks', e.target.value)}
                            placeholder="Invoice reference, PO number, or purpose of payment..."
                            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-blue-900 focus:outline-none resize-none"
                          />
                        </div>
                      </div>

                      {/* Footer Actions */}
                      <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => setStep('source_picker')}
                          className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
                        >
                          Cancel
                        </button>

                        <button
                          type="submit"
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 active:bg-blue-950 rounded-lg shadow-sm transition-colors"
                        >
                          <Check className="w-4 h-4" />
                          Encode &amp; Add to Check Ledger
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Camera Scanner */}
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={handleCameraCapture}
      />
    </>
  );
};
