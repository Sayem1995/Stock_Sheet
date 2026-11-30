import { FileSpreadsheet, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ParsedSheetResult, ParsedWorkbookResult } from '../types/inventory';
import { parseOrderListCsv } from '../utils/inventory';
import {
  inferDepartmentFromFilename,
  parseExcelWorkbook,
  parseMultipleCsvFiles,
} from '../utils/workbook';

interface ImportCsvModalProps {
  open: boolean;
  departments: string[];
  activeDepartment: string;
  onClose: () => void;
  onImport: (
    parsed: ParsedSheetResult,
    mode: 'replace_all' | 'replace_tab' | 'merge',
    targetDepartment?: string
  ) => void;
}

export function ImportCsvModal({
  open,
  departments,
  activeDepartment,
  onClose,
  onImport,
}: ImportCsvModalProps) {
  const [csvText, setCsvText] = useState('');
  const [workbookResult, setWorkbookResult] = useState<ParsedWorkbookResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [targetDept, setTargetDept] = useState(
    activeDepartment !== 'ALL' ? activeDepartment : departments[0] ?? 'VAPES'
  );
  const [mode, setMode] = useState<'replace_all' | 'replace_tab' | 'merge'>('merge');
  const [error, setError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setTargetDept(activeDepartment !== 'ALL' ? activeDepartment : departments[0] ?? 'VAPES');
  }, [open, activeDepartment, departments]);

  const csvPreview = useMemo(() => {
    if (workbookResult || !csvText.trim()) return null;
    return parseOrderListCsv(csvText, undefined, targetDept);
  }, [csvText, targetDept, workbookResult]);

  if (!open) return null;

  const isMultiTabWorkbook = Boolean(workbookResult);

  const readFileAsArrayBuffer = (file: File): Promise<ArrayBuffer> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsArrayBuffer(file);
    });

  const processSelectedFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setError('');
    setFileName(files.length === 1 ? files[0].name : `${files.length} sheet files selected`);

    try {
      // Multi-file upload: parse all selected CSV/Excel files together into categorized tabs without duplicates
      if (files.length > 1) {
        const csvEntries: Array<{ name: string; content: string }> = [];
        for (const file of files) {
          const buffer = await readFileAsArrayBuffer(file);
          const bytes = new Uint8Array(buffer);
          const lower = file.name.toLowerCase();
          const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
          const isOle = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
          if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods') || isZip || isOle) {
            const parsedWb = parseExcelWorkbook(buffer, undefined, departments);
            if (parsedWb.items.length > 0) {
              setWorkbookResult(parsedWb);
              setCsvText('');
              setMode('merge');
              return;
            }
          } else {
            csvEntries.push({
              name: file.name,
              content: new TextDecoder('utf-8').decode(bytes),
            });
          }
        }

        const parsedMulti = parseMultipleCsvFiles(csvEntries, departments, targetDept);
        if (parsedMulti.items.length === 0) {
          setError('No product rows were found inside the selected files.');
          setWorkbookResult(null);
          return;
        }
        setWorkbookResult(parsedMulti);
        setCsvText('');
        setMode('merge');
        return;
      }

      // Single file upload
      const file = files[0];
      const buffer = await readFileAsArrayBuffer(file);
      const bytes = new Uint8Array(buffer);
      const lower = file.name.toLowerCase();
      const isSpreadsheetByExt =
        lower.endsWith('.xlsx') ||
        lower.endsWith('.xls') ||
        lower.endsWith('.xlsm') ||
        lower.endsWith('.xlsb') ||
        lower.endsWith('.ods');
      const isZipBinary = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
      const isOleBinary = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;

      if (isSpreadsheetByExt || isZipBinary || isOleBinary) {
        const parsed = parseExcelWorkbook(buffer, undefined, departments);
        if (parsed.items.length === 0) {
          setError('No product rows were found inside this Excel workbook.');
          setWorkbookResult(null);
          return;
        }
        setWorkbookResult(parsed);
        setCsvText('');
        setMode('merge');
        return;
      }

      const content = new TextDecoder('utf-8').decode(bytes);
      const inferredDept = inferDepartmentFromFilename(file.name, departments);
      if (inferredDept && departments.includes(inferredDept)) {
        setTargetDept(inferredDept);
      }
      setWorkbookResult(null);
      setCsvText(content);
      setMode('merge');
    } catch {
      setError('Could not read the selected file(s). Please choose valid Excel (.xlsx / .xls) or CSV (.csv) files.');
      setWorkbookResult(null);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    void processSelectedFiles(e.target.files);
  };

  const handleDrop = (e: React.DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    void processSelectedFiles(e.dataTransfer.files);
  };

  const handleConfirm = () => {
    if (workbookResult) {
      onImport(workbookResult, mode === 'merge' ? 'merge' : 'replace_all');
      resetAndClose();
      return;
    }

    if (!csvText.trim()) {
      setError('Upload an Excel (.xlsx) workbook, choose a CSV file, or paste CSV rows below.');
      return;
    }

    const parsed = parseOrderListCsv(csvText, undefined, targetDept);
    if (parsed.items.length === 0) {
      setError('No valid product rows were detected in this CSV.');
      return;
    }

    onImport(parsed, mode, targetDept);
    resetAndClose();
  };

  const resetAndClose = () => {
    setCsvText('');
    setWorkbookResult(null);
    setFileName('');
    setError('');
    setIsDragging(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/35 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="ios-glass-modal rounded-t-3xl sm:rounded-3xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-white/65 flex items-center justify-between">
          <div>
            <h2 id="import-modal-title" className="text-base font-bold text-slate-900">
              Import Excel Workbook or CSV
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Download your Google Sheet as <span className="font-mono">.xlsx</span> to import all tabs at once, or upload a single tab <span className="font-mono">.csv</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close import dialog"
            className="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white/70 rounded-xl"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          <div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`w-full py-5 px-4 border border-dashed rounded-xl transition-colors flex flex-col items-center justify-center gap-1.5 text-center ${
                isDragging
                  ? 'border-teal-500 bg-teal-50/70'
                  : 'border-slate-300 bg-white/60 hover:bg-white/85'
              }`}
            >
              {fileName ? (
                <>
                  <FileSpreadsheet className="w-5 h-5 text-teal-700" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-900">{fileName}</span>
                  <span className="text-xs text-slate-500">Click or drop an Excel workbook or multiple CSV tab files</span>
                </>
              ) : (
                <>
                  <Upload className="w-5 h-5 text-slate-500" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-800">
                    Choose or Drop Excel (.xlsx) or Multiple CSV Tabs
                  </span>
                  <span className="text-xs text-slate-500">
                    Automatically maps categories & subcategories and skips duplicate products
                  </span>
                </>
              )}
            </button>
          </div>

          {workbookResult ? (
            <div className="border border-teal-200 bg-teal-50/60 rounded-xl p-3.5 space-y-2">
              <div className="text-xs font-semibold text-teal-900 font-mono tabular-nums">
                {workbookResult.tabs.length} categories · {workbookResult.items.length} unique products
                {workbookResult.duplicatesMerged > 0 ? ` · ${workbookResult.duplicatesMerged} duplicates merged` : ''}
              </div>
              <ul className="space-y-1 max-h-36 overflow-y-auto text-xs text-teal-900/90 font-mono tabular-nums">
                {workbookResult.tabs.map((t) => (
                  <li key={t.department} className="flex items-center justify-between gap-2">
                    <span className="truncate font-sans font-medium">{t.department}</span>
                    <span className="shrink-0">
                      {t.brandCount} sub · {t.skuCount} items
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="import-target-dept" className="block text-xs font-semibold text-slate-700 mb-1">
                  Target Department Tab (for single-tab CSV)
                </label>
                <select
                  id="import-target-dept"
                  value={targetDept}
                  onChange={(e) => setTargetDept(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white text-slate-900 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                >
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="csv-paste-area" className="block text-xs font-semibold text-slate-700 mb-1">
                  Or Paste CSV Content
                </label>
                <textarea
                  id="csv-paste-area"
                  rows={4}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    setError('');
                  }}
                  placeholder="Paste CSV rows for the selected department tab..."
                  className="w-full px-3 py-2 font-mono text-xs border border-slate-300 rounded-md text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600"
                />
              </div>

              {csvPreview && csvPreview.items.length > 0 && (
                <div className="px-3.5 py-2.5 bg-teal-50/70 border border-teal-200 rounded-md text-xs text-teal-900 font-mono tabular-nums">
                  Detected {csvPreview.items.length} SKUs across {csvPreview.brands.length} categories for{' '}
                  <span className="font-sans font-semibold">{targetDept}</span>
                </div>
              )}
            </>
          )}

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            {isMultiTabWorkbook ? (
              <>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'merge'}
                    onChange={() => setMode('merge')}
                    className="accent-teal-700"
                  />
                  <span>Add to categories & subcategories (skip duplicates)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'replace_all'}
                    onChange={() => setMode('replace_all')}
                    className="accent-teal-700"
                  />
                  <span>Replace entire catalog (no duplicates)</span>
                </label>
              </>
            ) : (
              <>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'merge'}
                    onChange={() => setMode('merge')}
                    className="accent-teal-700"
                  />
                  <span>Add to {targetDept} (skip duplicates)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === 'replace_tab'}
                    onChange={() => setMode('replace_tab')}
                    className="accent-teal-700"
                  />
                  <span>Replace {targetDept} only</span>
                </label>
              </>
            )}
          </div>

          {error && (
            <p role="alert" className="text-xs text-red-700">
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={resetAndClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors"
            >
              {isMultiTabWorkbook ? `Import All ${workbookResult?.tabs.length} Tabs` : 'Import Sheet'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
