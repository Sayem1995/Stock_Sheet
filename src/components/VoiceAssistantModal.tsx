import {
  AlertCircle,
  ArrowRight,
  Check,
  ClipboardList,
  Loader2,
  Mic,
  MicOff,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InventoryItem } from '../types/inventory';
import { getDepartmentTheme } from '../utils/departmentTheme';

export interface VoiceMatchedOrderItem {
  itemId: string;
  fullName: string;
  flavor: string;
  department: string;
  subcategory: string;
  quantity: number;
}

export interface VoiceApplyResult {
  addedUnits: number;
  matchedCount: number;
  items: Array<VoiceMatchedOrderItem & { newOrderQty: number }>;
  undo: () => void;
}

interface VoiceAssistantModalProps {
  open: boolean;
  catalogItems: InventoryItem[];
  onClose: () => void;
  onApplyOrderMatches: (items: VoiceMatchedOrderItem[]) => VoiceApplyResult;
  onJumpToCategory: (department: string, subcategory?: string) => void;
  onOpenOrderList: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const VOICE_EXAMPLES = [
  'Add 3 Cali 20K Baja Blast',
  'Order 2 Backwoods',
  'Search Frozen',
];

export function VoiceAssistantModal({
  open,
  catalogItems,
  onClose,
  onApplyOrderMatches,
  onJumpToCategory,
  onOpenOrderList,
}: VoiceAssistantModalProps) {
  const [apiConfigured, setApiConfigured] = useState<boolean | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [autoAdd, setAutoAdd] = useState(true);
  const [error, setError] = useState('');
  const [assistantMessage, setAssistantMessage] = useState('');
  const [unmatchedTerms, setUnmatchedTerms] = useState<string[]>([]);
  const [selectableMatches, setSelectableMatches] = useState<VoiceMatchedOrderItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [addedFromPickerIds, setAddedFromPickerIds] = useState<Set<string>>(new Set());
  const [lastApplied, setLastApplied] = useState<VoiceApplyResult | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const finalTranscriptRef = useRef('');
  const shouldParseOnEndRef = useRef(false);

  const speechSupported = Boolean(getSpeechRecognitionCtor());

  const catalogPayload = useMemo(
    () =>
      catalogItems.map((item) => ({
        id: item.id,
        fullName: item.fullName,
        flavor: item.flavor,
        department: item.department,
        brand: item.brand,
      })),
    [catalogItems]
  );

  const catalogById = useMemo(
    () => new Map(catalogItems.map((item) => [item.id, item])),
    [catalogItems]
  );

  // Check whether server-side DEEPSEEK_API_KEY is configured whenever modal opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch('/api/voice-assistant/status')
      .then((res) => (res.ok ? res.json() : { configured: false }))
      .then((data: { configured?: boolean }) => {
        if (!cancelled) {
          setApiConfigured(Boolean(data.configured));
        }
      })
      .catch(() => {
        if (!cancelled) setApiConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Clean up speech recognition on close/unmount
  useEffect(() => {
    if (open) return;
    if (recognitionRef.current) {
      shouldParseOnEndRef.current = false;
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  }, [open]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        shouldParseOnEndRef.current = false;
        if (recognitionRef.current) {
          try {
            recognitionRef.current.stop();
          } catch {
            // Ignore stop errors
          }
        }
        setIsListening(false);
        setInterimText('');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const normalizeVerifiedList = useCallback(
    (rawList: VoiceMatchedOrderItem[] | undefined): VoiceMatchedOrderItem[] => {
      if (!Array.isArray(rawList)) return [];
      const seen = new Set<string>();
      const out: VoiceMatchedOrderItem[] = [];
      for (const m of rawList) {
        if (!m || seen.has(m.itemId)) continue;
        const existing = catalogById.get(m.itemId);
        if (!existing) continue;
        seen.add(existing.id);
        out.push({
          itemId: existing.id,
          fullName: existing.fullName,
          flavor: existing.flavor,
          department: existing.department,
          subcategory: existing.brand,
          quantity: Math.max(1, Math.min(9999, Math.floor(m.quantity || 1))),
        });
      }
      return out;
    },
    [catalogById]
  );

  const searchCatalogWithDeepSeek = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean) {
        setError('Speak or type a product name to search your catalog.');
        return;
      }

      setIsProcessing(true);
      setError('');
      setAssistantMessage('');
      setUnmatchedTerms([]);
      setSelectableMatches([]);
      setSelectedIds(new Set());
      setAddedFromPickerIds(new Set());
      setLastApplied(null);

      try {
        const res = await fetch('/api/voice-assistant/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: clean,
            catalog: catalogPayload,
          }),
        });

        const data = (await res.json()) as {
          exactMatches?: VoiceMatchedOrderItem[];
          suggestions?: VoiceMatchedOrderItem[];
          unmatched?: string[];
          assistantMessage?: string;
          error?: string;
          message?: string;
        };

        if (!res.ok) {
          if (data.error === 'DEEPSEEK_NOT_CONFIGURED') {
            setApiConfigured(false);
          }
          setError(data.message || 'Could not search your catalog right now.');
          return;
        }

        // Strict client-side guard: ONLY accept real existing catalog itemIds
        const verifiedExact = normalizeVerifiedList(data.exactMatches);
        const verifiedSuggestions = normalizeVerifiedList(data.suggestions).filter(
          (s) => !verifiedExact.some((e) => e.itemId === s.itemId)
        );
        const unmatched = Array.isArray(data.unmatched) ? data.unmatched : [];

        setApiConfigured(true);
        setAssistantMessage(data.assistantMessage ?? '');
        setUnmatchedTerms(unmatched);

        if (verifiedExact.length === 0 && verifiedSuggestions.length === 0) {
          if (unmatched.length === 0) {
            setError(
              'No matching product was found in your list. Voice AI cannot create new products.'
            );
          }
          return;
        }

        if (verifiedExact.length > 0 && autoAdd) {
          // Clear exact match(es) -> add straight to Order List immediately
          const applied = onApplyOrderMatches(verifiedExact);
          setLastApplied(applied);
          // Also display any partial/similar matches below in case they want to add more
          if (verifiedSuggestions.length > 0) {
            setSelectableMatches(verifiedSuggestions);
          }
        } else {
          // Multiple or partial matches (or autoAdd OFF) -> show all at the bottom to select
          const combined = [...verifiedExact, ...verifiedSuggestions];
          setSelectableMatches(combined);
          if (verifiedExact.length > 0) {
            setSelectedIds(new Set(verifiedExact.map((item) => item.itemId)));
          }
        }
      } catch {
        setError('Could not reach the voice assistant server. Please try again.');
      } finally {
        setIsProcessing(false);
      }
    },
    [autoAdd, catalogPayload, normalizeVerifiedList, onApplyOrderMatches]
  );

  const stopListening = useCallback((triggerParse: boolean) => {
    shouldParseOnEndRef.current = triggerParse;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    setIsListening(false);
  }, []);

  const startListening = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Voice recognition is not supported in this browser. Type your product below instead.');
      return;
    }

    setError('');
    setAssistantMessage('');
    setUnmatchedTerms([]);
    setSelectableMatches([]);
    setSelectedIds(new Set());
    setAddedFromPickerIds(new Set());
    setLastApplied(null);
    setTranscript('');
    setInterimText('');
    finalTranscriptRef.current = '';
    shouldParseOnEndRef.current = true;

    try {
      const recognition = new Ctor();
      recognition.lang = 'en-US';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript ?? '';
          if (event.results[i].isFinal) {
            finalChunk += piece;
          } else {
            interimChunk += piece;
          }
        }
        if (finalChunk) {
          finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalChunk}`.trim();
          setTranscript(finalTranscriptRef.current);
        }
        setInterimText(interimChunk.trim());
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        shouldParseOnEndRef.current = false;
        setIsListening(false);
        setInterimText('');
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setError('Microphone access was blocked. Allow microphone permission or type the product below.');
        } else if (event.error === 'no-speech') {
          setError('No speech detected. Tap the microphone and speak clearly.');
        } else if (event.error !== 'aborted') {
          setError('Voice capture stopped unexpectedly. Try again or type below.');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimText('');
        recognitionRef.current = null;
        const captured = finalTranscriptRef.current.trim();
        if (shouldParseOnEndRef.current && captured) {
          void searchCatalogWithDeepSeek(captured);
        }
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setError('Could not start microphone capture. Try typing the product name below.');
    }
  };

  const handleToggleSelect = (itemId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const handleUpdateSelectableQty = (itemId: string, nextQty: number) => {
    const safe = Math.max(1, Math.min(9999, Math.floor(nextQty || 1)));
    setSelectableMatches((prev) =>
      prev.map((item) => (item.itemId === itemId ? { ...item, quantity: safe } : item))
    );
  };

  const handleQuickAddSingleMatch = (item: VoiceMatchedOrderItem) => {
    const applied = onApplyOrderMatches([item]);
    setLastApplied(applied);
    setAddedFromPickerIds((prev) => new Set(prev).add(item.itemId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(item.itemId);
      return next;
    });
  };

  const handleAddSelectedMatches = () => {
    const chosen = selectableMatches.filter((m) => selectedIds.has(m.itemId));
    if (chosen.length === 0) return;
    const applied = onApplyOrderMatches(chosen);
    setLastApplied(applied);
    setAddedFromPickerIds((prev) => {
      const next = new Set(prev);
      for (const item of chosen) next.add(item.itemId);
      return next;
    });
    setSelectedIds(new Set());
  };

  const handleClose = () => {
    stopListening(false);
    setError('');
    setInterimText('');
    onClose();
  };

  if (!open) return null;

  const displayedSpeech = [transcript, interimText].filter(Boolean).join(' ').trim();
  const selectedCount = selectedIds.size;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/35 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-assistant-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="ios-glass-modal rounded-t-3xl sm:rounded-3xl w-full max-w-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/70 flex items-center justify-between gap-3 shrink-0 bg-gradient-to-r from-indigo-50/75 via-fuchsia-50/60 to-sky-50/75">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-gradient-to-br from-indigo-500 via-fuchsia-500 to-sky-500 text-white flex items-center justify-center shadow-sm ring-1 ring-white/60 shrink-0">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="voice-assistant-title" className="text-base font-bold text-slate-900 truncate">
                Voice AI Assistant
              </h2>
              <p className="text-xs text-slate-600 truncate">
                Search existing products by voice &amp; add to Order List
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close voice assistant"
            className="w-9 h-9 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-white/70 rounded-xl shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Setup notice if DEEPSEEK_API_KEY has not yet been added in AI Studio Secrets */}
          {apiConfigured === false && (
            <div
              role="status"
              className="rounded-2xl border border-amber-200/90 bg-amber-50/85 px-3.5 py-2.5 text-xs text-amber-950 space-y-1"
            >
              <p className="font-semibold">DeepSeek API key needed</p>
              <p className="text-amber-900/90 leading-relaxed">
                Add <span className="font-mono font-semibold">DEEPSEEK_API_KEY</span> in AI Studio{' '}
                <span className="font-semibold">Settings → Secrets</span> (never paste keys in chat).
                Your key stays securely on the server.
              </p>
            </div>
          )}

          {/* Voice Microphone Orb */}
          <div className="flex flex-col items-center justify-center py-2 text-center">
            <div className="relative flex items-center justify-center">
              {isListening && (
                <>
                  <span
                    className="absolute w-28 h-28 rounded-full bg-fuchsia-400/25 animate-ping"
                    aria-hidden="true"
                  />
                  <span
                    className="absolute w-24 h-24 rounded-full bg-indigo-400/25 animate-pulse"
                    aria-hidden="true"
                  />
                </>
              )}

              <button
                type="button"
                onClick={() => (isListening ? stopListening(true) : startListening())}
                disabled={isProcessing || !speechSupported}
                aria-label={isListening ? 'Stop listening and search catalog' : 'Start voice mode'}
                className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center text-white shadow-xl ring-4 ring-white/80 transition-all duration-200 active:scale-95 disabled:opacity-50 ${
                  isListening
                    ? 'bg-gradient-to-br from-rose-500 via-fuchsia-600 to-indigo-600 scale-105'
                    : 'bg-gradient-to-br from-indigo-500 via-fuchsia-500 to-sky-500 hover:scale-105'
                }`}
              >
                {isProcessing ? (
                  <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
                ) : isListening ? (
                  <Square className="w-7 h-7 fill-white" aria-hidden="true" />
                ) : speechSupported ? (
                  <Mic className="w-8 h-8" aria-hidden="true" />
                ) : (
                  <MicOff className="w-8 h-8" aria-hidden="true" />
                )}
              </button>
            </div>

            <p className="mt-3 text-xs font-semibold text-slate-700">
              {isProcessing
                ? 'Searching your product list with DeepSeek...'
                : isListening
                  ? 'Listening... tap the red button when done'
                  : speechSupported
                    ? 'Tap the mic and say a product or keyword'
                    : 'Browser mic unavailable — type a product name below'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Searches existing catalog items only · never creates new products
            </p>

            {isListening && displayedSpeech && (
              <p className="mt-2 px-3 py-1.5 rounded-xl bg-white/80 border border-white text-xs text-slate-800 max-w-full">
                “{displayedSpeech}”
              </p>
            )}
          </div>

          {/* Editable Transcript / Direct Search Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void searchCatalogWithDeepSeek(transcript);
            }}
            className="space-y-2"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={transcript}
                onChange={(e) => {
                  setTranscript(e.target.value);
                  setError('');
                }}
                placeholder="e.g. Add 3 Cali 20K Baja Blast, or search Frozen / Backwoods"
                aria-label="Voice transcript or product search command"
                className="flex-1 min-w-0 px-3.5 min-h-[42px] text-xs rounded-2xl ios-glass-input text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={isProcessing || !transcript.trim()}
                aria-label="Search catalog and add to Order List"
                className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[42px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 rounded-2xl shadow-sm transition-colors shrink-0"
              >
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Search</span>
              </button>
            </div>

            {/* Auto-add toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoAdd}
                  onChange={(e) => setAutoAdd(e.target.checked)}
                  className="rounded accent-indigo-600 w-3.5 h-3.5"
                />
                <span>Auto-add exact single match to Order List</span>
              </label>
              <span className="text-[11px] text-slate-500">Powered by DeepSeek</span>
            </div>
          </form>

          {/* Example Voice Prompts */}
          {!lastApplied && selectableMatches.length === 0 && unmatchedTerms.length === 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">Try saying:</p>
              <div className="flex flex-wrap gap-1.5">
                {VOICE_EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => {
                      setTranscript(example);
                      setError('');
                    }}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white/70 hover:bg-white border border-white/85 rounded-xl transition-colors"
                  >
                    “{example}”
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-200 bg-rose-50/85 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              {error}
            </div>
          )}

          {/* Unmatched Products Notice (never creates new products) */}
          {unmatchedTerms.length > 0 && (
            <div
              role="status"
              className="rounded-2xl border border-amber-200/90 bg-amber-50/85 p-3 space-y-1.5"
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span>Not found in your product list (not created)</span>
              </div>
              <p className="text-[11px] text-amber-900/90">
                Voice AI only searches and adds existing products to your Order List. It cannot
                generate new products or add items into categories.
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {unmatchedTerms.map((term, i) => (
                  <span
                    key={`${term}-${i}`}
                    className="px-2.5 py-1 rounded-lg bg-white/80 border border-amber-200 text-[11px] font-medium text-amber-950"
                  >
                    “{term}”
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Confirmation Card After Adding to Order List */}
          {lastApplied && (
            <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/80 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                    <span>
                      Added {lastApplied.addedUnits}{' '}
                      {lastApplied.addedUnits === 1 ? 'unit' : 'units'} to Order List
                    </span>
                  </div>
                  {assistantMessage && selectableMatches.length === 0 && (
                    <p className="text-xs text-emerald-900/85">{assistantMessage}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    lastApplied.undo();
                    setLastApplied(null);
                    setAddedFromPickerIds(new Set());
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white/85 hover:bg-white border border-white rounded-xl transition-colors shrink-0"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Undo</span>
                </button>
              </div>

              <div className="space-y-1.5">
                {lastApplied.items.map((item) => {
                  const theme = getDepartmentTheme(item.department);
                  return (
                    <div
                      key={item.itemId}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/85 border border-white"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {item.fullName}{' '}
                          <span className="text-emerald-700 font-bold">+{item.quantity}</span>{' '}
                          <span className="text-slate-500 font-normal">
                            (Order qty: {item.newOrderQty})
                          </span>
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${theme.swatchBg}`}
                            aria-hidden="true"
                          />
                          <span className={`text-[11px] font-semibold truncate ${theme.softText}`}>
                            {item.department}
                          </span>
                          <span className="text-[11px] text-slate-400">/</span>
                          <span className="text-[11px] text-slate-600 truncate">
                            {item.subcategory}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onJumpToCategory(item.department, item.subcategory);
                          handleClose();
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-xl shrink-0 ${theme.softBg} ${theme.softText} hover:opacity-90 transition-opacity`}
                      >
                        <span>View</span>
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  onOpenOrderList();
                  handleClose();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 min-h-[36px] text-xs font-semibold text-emerald-900 bg-white/85 hover:bg-white border border-emerald-200/80 rounded-xl transition-colors"
              >
                <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Order List</span>
              </button>
            </div>
          )}

          {/* Bottom Selectable Matching Products List (for multiple or partial matches) */}
          {selectableMatches.length > 0 && (
            <section
              aria-label="Matching products to select"
              className="rounded-2xl border border-white/85 bg-white/60 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    {lastApplied
                      ? `Related Matches (${selectableMatches.length})`
                      : `Matching Products (${selectableMatches.length})`}
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    {lastApplied
                      ? 'Tap any product below to add it to your Order List too'
                      : 'Select one or more existing products below to add to your Order List'}
                  </p>
                </div>
                {selectableMatches.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedIds.size === selectableMatches.length) {
                        setSelectedIds(new Set());
                      } else {
                        setSelectedIds(new Set(selectableMatches.map((m) => m.itemId)));
                      }
                    }}
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 shrink-0"
                  >
                    {selectedIds.size === selectableMatches.length ? 'Clear all' : 'Select all'}
                  </button>
                )}
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                {selectableMatches.map((item) => {
                  const theme = getDepartmentTheme(item.department);
                  const liveItem = catalogById.get(item.itemId);
                  const isChecked = selectedIds.has(item.itemId);
                  const wasAdded = addedFromPickerIds.has(item.itemId);

                  return (
                    <div
                      key={item.itemId}
                      className={`rounded-xl border p-2.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        isChecked
                          ? 'bg-indigo-50/85 border-indigo-300/90'
                          : 'bg-white/85 border-white/90 hover:bg-white'
                      }`}
                    >
                      <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleSelect(item.itemId)}
                          aria-label={`Select ${item.fullName}`}
                          className="mt-0.5 rounded accent-indigo-600 w-4 h-4 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-slate-900 leading-snug">
                              {item.fullName}
                            </span>
                            {liveItem && liveItem.orderQty > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 text-[10px] font-semibold">
                                In order: {liveItem.orderQty}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${theme.swatchBg}`}
                              aria-hidden="true"
                            />
                            <span className={`text-[11px] font-semibold truncate ${theme.softText}`}>
                              {item.department}
                            </span>
                            <span className="text-[11px] text-slate-400">/</span>
                            <span className="text-[11px] text-slate-600 truncate">
                              {item.subcategory}
                            </span>
                          </div>
                        </div>
                      </label>

                      <div className="flex items-center justify-end gap-1.5 shrink-0">
                        <div className="inline-flex items-center bg-slate-100/90 rounded-lg border border-slate-200/80">
                          <button
                            type="button"
                            onClick={() => handleUpdateSelectableQty(item.itemId, item.quantity - 1)}
                            aria-label={`Decrease quantity for ${item.fullName}`}
                            className="w-7 h-7 inline-flex items-center justify-center text-slate-600 hover:text-slate-900"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            min={1}
                            max={9999}
                            value={item.quantity}
                            onChange={(e) =>
                              handleUpdateSelectableQty(
                                item.itemId,
                                Number.parseInt(e.target.value || '1', 10) || 1
                              )
                            }
                            aria-label={`Quantity for ${item.fullName}`}
                            className="w-10 text-center text-xs font-mono font-semibold text-slate-900 bg-transparent focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateSelectableQty(item.itemId, item.quantity + 1)}
                            aria-label={`Increase quantity for ${item.fullName}`}
                            className="w-7 h-7 inline-flex items-center justify-center text-slate-600 hover:text-slate-900"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleQuickAddSingleMatch(item)}
                          className={`inline-flex items-center gap-1 px-2.5 h-7 text-[11px] font-semibold rounded-lg transition-colors shrink-0 ${
                            wasAdded
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-indigo-600 text-white hover:bg-indigo-700'
                          }`}
                        >
                          {wasAdded ? (
                            <>
                              <Check className="w-3 h-3" aria-hidden="true" />
                              <span>+More</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3" aria-hidden="true" />
                              <span>Add</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {selectedCount > 0 && (
                <button
                  type="button"
                  onClick={handleAddSelectedMatches}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 min-h-[40px] text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm transition-colors"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Add {selectedCount} Selected {selectedCount === 1 ? 'Product' : 'Products'} to
                    Order List
                  </span>
                </button>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
