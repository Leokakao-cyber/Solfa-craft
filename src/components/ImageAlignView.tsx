import { useRef, useState } from 'react';
import {
  ScanLine,
  Upload,
  ChevronLeft,
  ChevronRight,
  Trash2,
  ArrowRight,
  Check,
  Download,
  Cpu,
  FileText,
  Mic,
  Scale,
  Plus,
} from 'lucide-react';
import type {
  BalanceReviewItem,
  MultiPageScanResponse,
  PageAlignmentEntry,
  Song,
} from '../types/song';
import {
  MUSICAL_KEYS,
  SONG_STYLES,
  createId,
  hydrateSong,
  readFileAsBase64,
} from '../lib/musicUtils';
import { StaffNotationViewer } from './StaffNotationViewer';
import { scanImagesOffline, type OfflineScanProgress } from '../lib/offlineImageScanner';

type QueuedKind = 'image' | 'pdf' | 'text';

interface QueuedPage {
  id: string;
  kind: QueuedKind;
  file: File;
  previewUrl: string | null;
}

interface ImageAlignViewProps {
  currentSong: Song;
  onUseSong: (song: Song) => void;
  onAppendSections: (song: Song) => void;
  onReplaceCurrentSong: (song: Song) => void;
  onExportSong: (song: Song) => void;
  onOpenVoiceScan: () => void;
}

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const MAX_FILES = 10;

function detectFileKind(file: File): QueuedKind | null {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(name)) {
    return 'image';
  }
  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return 'pdf';
  }
  if (
    mime === 'text/plain' ||
    mime === 'text/markdown' ||
    mime === 'text/x-markdown' ||
    /\.(txt|md|markdown)$/.test(name)
  ) {
    return 'text';
  }
  return null;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ImageAlignView({
  currentSong,
  onUseSong,
  onAppendSections,
  onReplaceCurrentSong,
  onExportSong,
  onOpenVoiceScan,
}: ImageAlignViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [pages, setPages] = useState<QueuedPage[]>([]);
  const [targetStyle, setTargetStyle] = useState(currentSong.style || 'Hymn');
  const [targetKey, setTargetKey] = useState('Auto');
  const [strictVerbatim, setStrictVerbatim] = useState(true);
  const [balanceMode, setBalanceMode] = useState(true);
  const [integrateWithCurrent, setIntegrateWithCurrent] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [isScanning, setIsScanning] = useState(false);
  const [isOfflineScanning, setIsOfflineScanning] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState<OfflineScanProgress | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<{
    song: Song;
    pageOrder: PageAlignmentEntry[];
    alignmentNotes: string[];
    completenessCheck: string;
    balanceReview: BalanceReviewItem[];
    mergedIntoCurrent: boolean;
  } | null>(null);
  const [previewTranspose, setPreviewTranspose] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const imagePages = pages.filter((p) => p.kind === 'image');
  const hasPdfOrText = pages.some((p) => p.kind === 'pdf' || p.kind === 'text');

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMessage(null);

    const valid: Array<{ file: File; kind: QueuedKind }> = [];
    const rejected: string[] = [];

    for (const file of Array.from(fileList)) {
      if (file.size === 0) {
        rejected.push(`${file.name} (file is empty / 0 bytes)`);
        continue;
      }
      const kind = detectFileKind(file);
      if (!kind) {
        rejected.push(`${file.name} (unsupported type)`);
        continue;
      }
      if (kind === 'pdf' && file.size > MAX_PDF_BYTES) {
        rejected.push(`${file.name} (PDF exceeds 15 MB limit)`);
        continue;
      }
      valid.push({ file, kind });
    }

    if (valid.length === 0) {
      setErrorMessage(
        rejected.length > 0
          ? `Could not add: ${rejected.join(', ')}. Supported formats: PDF, TXT, MD, PNG, JPG, WebP, or GIF.`
          : 'Please choose PDF documents, text scripts (.txt, .md), or song sheet images (PNG, JPG, WebP).'
      );
      return;
    }

    const remaining = Math.max(0, MAX_FILES - pages.length);
    if (remaining === 0) {
      setErrorMessage(`You can upload up to ${MAX_FILES} files or pages per scan.`);
      return;
    }

    const nextItems: QueuedPage[] = valid.slice(0, remaining).map(({ file, kind }) => ({
      id: createId('pg'),
      kind,
      file,
      previewUrl: kind === 'image' ? URL.createObjectURL(file) : null,
    }));

    setPages((prev) => [...prev, ...nextItems]);

    if (rejected.length > 0) {
      setErrorMessage(`Skipped: ${rejected.join(', ')}.`);
    }
  };

  const movePage = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const removePage = (id: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const clearAllPages = () => {
    pages.forEach((p) => {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    });
    setPages([]);
    setScanResult(null);
    setErrorMessage(null);
    setEngineNote(null);
  };

  const handleScanAndAlign = async () => {
    if (pages.length === 0) {
      setErrorMessage('Upload at least one PDF, script file, or song sheet image first.');
      return;
    }

    setErrorMessage(null);
    setEngineNote(null);
    setScanResult(null);
    setIsScanning(true);

    try {
      const encoded = await Promise.all(
        pages.map(async (page) => {
          if (page.kind === 'text') {
            return {
              kind: 'text' as const,
              textContent: await page.file.text(),
              mimeType: page.file.type || 'text/plain',
              filename: page.file.name,
            };
          }
          if (page.kind === 'pdf') {
            return {
              kind: 'pdf' as const,
              base64: await readFileAsBase64(page.file),
              mimeType: 'application/pdf',
              filename: page.file.name,
            };
          }
          return {
            kind: 'image' as const,
            base64: await readFileAsBase64(page.file),
            mimeType: page.file.type || 'image/jpeg',
            filename: page.file.name,
          };
        })
      );

      const response = await fetch('/api/songs/scan-pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: encoded,
          targetStyle,
          targetKey,
          strictVerbatim,
          balanceMode,
          existingSong: integrateWithCurrent
            ? {
                title: currentSong.title,
                composer: currentSong.composer,
                key: currentSong.key,
                timeSignature: currentSong.timeSignature,
                tempo: currentSong.tempo,
                style: currentSong.style,
                purpose: currentSong.purpose,
                instruments: currentSong.instruments,
                sections: currentSong.sections,
              }
            : undefined,
        }),
      });

      const data = (await response.json()) as MultiPageScanResponse & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'Could not scan and balance those uploaded files.');
      }

      const hydrated = hydrateSong(data.song, 'scan');
      setScanResult({
        song: hydrated,
        pageOrder: Array.isArray(data.pageOrder) ? data.pageOrder : [],
        alignmentNotes: Array.isArray(data.alignmentNotes) ? data.alignmentNotes : [],
        completenessCheck:
          data.completenessCheck ||
          'All readable lines across your uploaded files were translated and aligned.',
        balanceReview: Array.isArray(data.balanceReview) ? data.balanceReview : [],
        mergedIntoCurrent: integrateWithCurrent,
      });

      if (data.usedFallback && data.engineUsed) {
        setEngineNote(
          `Translated and balanced via backup model (${data.engineUsed}) because the primary model was busy.`
        );
      } else if (data.engineUsed) {
        setEngineNote(`Translated and balanced online with ${data.engineUsed}.`);
      }
      setPreviewTranspose(0);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Something went wrong while analyzing your files.'
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleOfflineScan = async () => {
    if (imagePages.length === 0) {
      setErrorMessage(
        'Offline OCR reads image files (PNG, JPG, WebP). For PDFs or text scripts, click Translate & Balance Online.'
      );
      return;
    }

    setErrorMessage(null);
    setEngineNote(null);
    setScanResult(null);
    setIsOfflineScanning(true);
    setOfflineProgress({
      pageIndex: 1,
      totalPages: imagePages.length,
      percent: 0,
      status: 'Starting on-device OCR...',
    });

    try {
      const data = await scanImagesOffline(
        imagePages.map((p) => p.file),
        { targetStyle, targetKey },
        setOfflineProgress
      );
      const hydrated = hydrateSong(data.song, 'scan');
      setScanResult({
        song: hydrated,
        pageOrder: data.pageOrder,
        alignmentNotes: data.alignmentNotes,
        completenessCheck: data.completenessCheck,
        balanceReview: [],
        mergedIntoCurrent: false,
      });
      setEngineNote(
        hasPdfOrText
          ? `Read ${imagePages.length} image page(s) offline. Upload PDFs/scripts with Translate & Balance Online for full multi-format balancing.`
          : 'Scanned directly in your browser (Offline OCR — zero online AI needed).'
      );
      setPreviewTranspose(0);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Offline OCR could not read those images.'
      );
    } finally {
      setIsOfflineScanning(false);
      setOfflineProgress(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Split Editorial Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-center space-y-3 py-2">
          <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#141416] text-balance">
            Upload PDFs, images, or scripts — translate and balance every note
          </h1>
          <p className="text-sm md:text-base text-stone-600 leading-relaxed max-w-2xl">
            Send your written PDF documents, text scripts, or sheet photos — or switch to Voice Scan to record live. Online AI translates everything into unified Tonic Sol-fa, chords, SATB parts, and Staff Notation, checks mistakes by weighing what you meant to write, and balances them smoothly into your song.
          </p>
          <div className="pt-1 flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={onOpenVoiceScan}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5 text-blue-700" />
              Have a voice recording? Open Voice Scan
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 relative rounded-xl overflow-hidden border border-stone-200 min-h-[180px] bg-stone-200">
          {!heroImgFailed ? (
            <img
              src="/src/assets/images/studio_manuscript_desk_1798471863999.jpg"
              alt="Handwritten musical manuscript and aligned sheet music on a desk"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-stone-200 to-stone-300 text-stone-600 p-6">
              <ScanLine className="w-8 h-8 mb-2" />
              <span className="text-xs font-medium">PDF, Image &amp; Script Import</span>
            </div>
          )}
        </div>
      </section>

      {/* Upload & Queue Workspace */}
      <section className="rounded-xl border border-stone-200 bg-white p-6 md:p-8 space-y-6">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
            isDragging
              ? 'border-blue-600 bg-blue-50/50'
              : 'border-stone-300 bg-stone-50/60 hover:bg-stone-50'
          }`}
        >
          <Upload className="w-7 h-7 mx-auto text-stone-500 mb-3" />
          <p className="text-sm font-medium text-[#141416]">
            Drop PDF documents, song images, or script files here (up to {MAX_FILES} items)
          </p>
          <p className="text-xs text-stone-500 mt-1">
            Supports PDF songbooks/sheets (up to 15 MB each), PNG, JPG, WebP, GIF, and TXT/MD scripts
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] transition-colors cursor-pointer"
            >
              Choose PDF, Images, or Scripts
            </button>
            {pages.length > 0 && (
              <button
                type="button"
                onClick={clearAllPages}
                className="px-3.5 py-2 text-sm font-medium rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                Clear All ({pages.length})
              </button>
            )}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/*,application/pdf,.pdf,.txt,.md,.markdown"
            multiple
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Uploaded Files Grid */}
        {pages.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
                Queued Files ({pages.length})
              </h2>
              <span className="text-xs text-stone-500">
                Order is automatically verified during translation
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {pages.map((page, idx) => (
                <div
                  key={page.id}
                  className="rounded-lg border border-stone-200 bg-white overflow-hidden flex flex-col"
                >
                  {page.kind === 'image' && page.previewUrl ? (
                    <div className="aspect-[3/4] bg-stone-100 overflow-hidden">
                      <img
                        src={page.previewUrl}
                        alt={`Uploaded song page ${idx + 1}: ${page.file.name}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[3/4] bg-stone-50 p-3 flex flex-col items-center justify-center text-center gap-2">
                      <div className="w-11 h-11 rounded-lg border border-stone-200 bg-white flex items-center justify-center">
                        <FileText
                          className={`w-5 h-5 ${
                            page.kind === 'pdf' ? 'text-red-600' : 'text-blue-700'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                        {page.kind === 'pdf' ? 'PDF Document' : 'Text Script'}
                      </span>
                      <p className="text-xs font-medium text-[#141416] line-clamp-2 break-all px-1">
                        {page.file.name}
                      </p>
                      <span className="text-[11px] text-stone-400 tabular-nums">
                        {formatFileSize(page.file.size)}
                      </span>
                    </div>
                  )}
                  <div className="p-2 flex items-center justify-between gap-1 border-t border-stone-200">
                    <span className="text-xs font-medium text-stone-700 tabular-nums truncate">
                      #{idx + 1} {page.kind === 'pdf' ? 'PDF' : page.kind === 'text' ? 'TXT' : 'IMG'}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePage(idx, -1)}
                        aria-label={`Move file ${idx + 1} earlier`}
                        className="w-6 h-6 inline-flex items-center justify-center rounded text-stone-500 hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => movePage(idx, 1)}
                        aria-label={`Move file ${idx + 1} later`}
                        className="w-6 h-6 inline-flex items-center justify-center rounded text-stone-500 hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removePage(page.id)}
                        aria-label={`Remove file ${idx + 1}`}
                        className="w-6 h-6 inline-flex items-center justify-center rounded text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Style, Balancing & Merge Controls */}
        <div className="space-y-4 border-t border-stone-200 pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-600">Unified Output Style</span>
              <select
                value={targetStyle}
                onChange={(e) => setTargetStyle(e.target.value)}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {SONG_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-600">Unified Key</span>
              <select
                value={targetKey}
                onChange={(e) => setTargetKey(e.target.value)}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="Auto">
                  {integrateWithCurrent
                    ? `Match open song (Key of ${currentSong.key})`
                    : 'Detect key automatically'}
                </option>
                {MUSICAL_KEYS.map((k) => (
                  <option key={k} value={k}>
                    Key of {k}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-stone-200 bg-stone-50 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={strictVerbatim}
                onChange={(e) => setStrictVerbatim(e.target.checked)}
                className="accent-blue-700 w-4 h-4 mt-0.5 shrink-0"
              />
              <span>
                <strong className="font-medium text-[#141416] block">Keep every line verbatim</strong>
                Do not skip repeats, verses, chords, or markings.
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-stone-200 bg-stone-50 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={balanceMode}
                onChange={(e) => setBalanceMode(e.target.checked)}
                className="accent-blue-700 w-4 h-4 mt-0.5 shrink-0"
              />
              <span>
                <strong className="font-medium text-[#141416] block">Weigh &amp; balance mistakes</strong>
                Spot rough notes or rhythm slips, judge what you meant, and log balanced fixes.
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-stone-200 bg-stone-50 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={integrateWithCurrent}
                onChange={(e) => setIntegrateWithCurrent(e.target.checked)}
                className="accent-blue-700 w-4 h-4 mt-0.5 shrink-0"
              />
              <span>
                <strong className="font-medium text-[#141416] block truncate">
                  Combine with &ldquo;{currentSong.title}&rdquo;
                </strong>
                Translate and balance these files directly inside your open script.
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-stone-500">
            {hasPdfOrText
              ? 'PDFs and scripts use online AI with automatic backup failover.'
              : 'Images can be scanned online (full AI balancing) or offline with built-in OCR.'}
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            {imagePages.length > 0 && (
              <button
                type="button"
                onClick={handleOfflineScan}
                disabled={isScanning || isOfflineScanning}
                title="Read image text directly on your device using built-in OCR (no Gemini wait)"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Cpu className="w-4 h-4 text-blue-700" />
                {isOfflineScanning
                  ? `OCR Page ${offlineProgress?.pageIndex || 1}/${imagePages.length} (${offlineProgress?.percent || 0}%)`
                  : hasPdfOrText
                  ? `OCR ${imagePages.length} Image${imagePages.length === 1 ? '' : 's'} Offline`
                  : 'Scan Offline (OCR)'}
              </button>
            )}
            <button
              type="button"
              onClick={handleScanAndAlign}
              disabled={pages.length === 0 || isScanning || isOfflineScanning}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Scale className="w-4 h-4" />
              {isScanning
                ? `Translating & Balancing ${pages.length} File${pages.length === 1 ? '' : 's'}...`
                : integrateWithCurrent
                ? 'Translate & Balance into Open Song'
                : 'Translate, Align & Balance'}
            </button>
          </div>
        </div>

        {isOfflineScanning && offlineProgress && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-stone-600">
              <span>{offlineProgress.status}</span>
              <span className="tabular-nums font-medium">{offlineProgress.percent}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-stone-200 overflow-hidden">
              <div
                className="h-full bg-blue-700 transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, offlineProgress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex flex-wrap items-center justify-between gap-3">
            <span>{errorMessage}</span>
            {imagePages.length > 0 && !isOfflineScanning && (
              <button
                type="button"
                onClick={handleOfflineScan}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white border border-red-200 text-red-900 hover:bg-red-100/60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Cpu className="w-3.5 h-3.5" />
                Switch Images to Offline OCR
              </button>
            )}
          </div>
        )}

        {engineNote && !errorMessage && (
          <p className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded-md px-3.5 py-2">
            {engineNote}
          </p>
        )}
      </section>

      {/* Aligned & Balanced Result */}
      {scanResult && (
        <section className="rounded-xl border border-stone-200 bg-white p-6 md:p-8 space-y-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
            <div>
              <h2 className="font-display text-2xl md:text-3xl font-semibold text-[#141416]">
                {scanResult.song.title}
              </h2>
              <p className="mt-1 text-xs text-stone-500 tabular-nums">
                Key of {scanResult.song.key} · {scanResult.song.timeSignature} ·{' '}
                {scanResult.song.tempo} BPM · {scanResult.song.style}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onExportSong(scanResult.song)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export PDF / Word
              </button>
              {scanResult.mergedIntoCurrent ? (
                <>
                  <button
                    type="button"
                    onClick={() => onUseSong(scanResult.song)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Save as New Song
                  </button>
                  <button
                    type="button"
                    onClick={() => onReplaceCurrentSong(scanResult.song)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Apply to &ldquo;{currentSong.title}&rdquo;
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onAppendSections(scanResult.song)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add into &ldquo;{currentSong.title}&rdquo;
                  </button>
                  <button
                    type="button"
                    onClick={() => onUseSong(scanResult.song)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Open as New Song
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Completeness & Page Mapping */}
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{scanResult.completenessCheck}</span>
            </div>

            {scanResult.balanceReview.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <Scale className="w-4 h-4 text-blue-700" />
                  <h3 className="text-xs font-semibold tracking-wider text-stone-600 uppercase">
                    Error Review &amp; Balance Report ({scanResult.balanceReview.length})
                  </h3>
                </div>
                <div className="overflow-x-auto rounded-lg border border-stone-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-stone-50 border-b border-stone-200 text-stone-600">
                      <tr>
                        <th className="py-2.5 px-3.5 font-medium whitespace-nowrap">Where</th>
                        <th className="py-2.5 px-3.5 font-medium">Issue Found</th>
                        <th className="py-2.5 px-3.5 font-medium">Writer&apos;s Intent</th>
                        <th className="py-2.5 px-3.5 font-medium">Balanced Fix</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {scanResult.balanceReview.map((item, idx) => (
                        <tr key={idx} className="align-top">
                          <td className="py-2.5 px-3.5 font-medium text-[#141416] whitespace-nowrap">
                            {item.location}
                          </td>
                          <td className="py-2.5 px-3.5 text-amber-900 bg-amber-50/40">
                            {item.originalIssue}
                          </td>
                          <td className="py-2.5 px-3.5 text-stone-600">{item.intendedMeaning}</td>
                          <td className="py-2.5 px-3.5 text-emerald-900 bg-emerald-50/30 font-medium">
                            {item.balancedFix}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {scanResult.pageOrder.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-stone-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-50 border-b border-stone-200 text-stone-600">
                    <tr>
                      <th className="py-2.5 px-3.5 font-medium">Final Order</th>
                      <th className="py-2.5 px-3.5 font-medium">Source Upload</th>
                      <th className="py-2.5 px-3.5 font-medium">Section</th>
                      <th className="py-2.5 px-3.5 font-medium">Recovered Content</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {[...scanResult.pageOrder]
                      .sort((a, b) => a.detectedOrder - b.detectedOrder)
                      .map((entry, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 px-3.5 tabular-nums font-medium text-[#141416]">
                            Position {entry.detectedOrder}
                          </td>
                          <td className="py-2.5 px-3.5 tabular-nums text-stone-600">
                            Item #{entry.uploadedIndex}
                          </td>
                          <td className="py-2.5 px-3.5 text-blue-800 font-medium">{entry.label}</td>
                          <td className="py-2.5 px-3.5 text-stone-600">{entry.extractedSummary}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {scanResult.alignmentNotes.length > 0 && (
              <ul className="text-xs text-stone-600 list-disc list-inside space-y-1">
                {scanResult.alignmentNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-3 border-t border-stone-200 pt-6">
            <h3 className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
              Unified Staff Notation
            </h3>
            <StaffNotationViewer
              abc={scanResult.song.abc}
              baseKey={scanResult.song.key}
              transpose={previewTranspose}
              onTransposeChange={setPreviewTranspose}
              song={scanResult.song}
              compact
            />
          </div>

          <div className="space-y-5 border-t border-stone-200 pt-6">
            <h3 className="text-xs font-semibold tracking-wider text-stone-500 uppercase">
              Unified Tonic Sol-fa &amp; Lyrics
            </h3>
            {scanResult.song.sections.map((sec) => (
              <div key={sec.id} className="space-y-2.5">
                <h4 className="font-display text-lg font-semibold text-blue-800">{sec.label}</h4>
                <div className="space-y-3">
                  {sec.lines.map((ln) => (
                    <div key={ln.id} className="space-y-0.5 overflow-x-auto">
                      {ln.chords.trim() && (
                        <pre className="font-mono text-xs font-semibold text-stone-500 whitespace-pre">
                          {ln.chords}
                        </pre>
                      )}
                      {ln.solfa.trim() && (
                        <pre className="font-mono text-sm font-medium text-blue-700 whitespace-pre">
                          {ln.solfa}
                        </pre>
                      )}
                      {ln.parts && (ln.parts.S || ln.parts.A || ln.parts.T || ln.parts.B) && (
                        <div className="font-mono text-xs text-stone-600 space-y-0.5 pl-2 border-l-2 border-stone-200">
                          {ln.parts.S && <div>S: {ln.parts.S}</div>}
                          {ln.parts.A && <div>A: {ln.parts.A}</div>}
                          {ln.parts.T && <div>T: {ln.parts.T}</div>}
                          {ln.parts.B && <div>B: {ln.parts.B}</div>}
                        </div>
                      )}
                      {ln.lyrics.trim() && (
                        <p className="font-display text-base text-[#141416]">{ln.lyrics}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
