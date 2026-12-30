import { useState } from 'react';
import { X, FileText, FileDown, Music2, Printer, Check } from 'lucide-react';
import type { Song } from '../types/song';
import {
  exportSongToAbc,
  exportSongToDocx,
  exportSongToPdf,
  exportSongToText,
  type PdfHeaderStyle,
  type PdfLayoutMode,
  type PdfOrientation,
  type PdfPartFilter,
} from '../lib/exportScore';
import { transposeKeyName } from '../lib/musicUtils';
import { compileSongToAbc } from '../lib/solfaToAbc';

interface ExportModalProps {
  song: Song;
  transpose: number;
  onClose: () => void;
}

export function ExportModal({ song, transpose, onClose }: ExportModalProps) {
  const [busyFormat, setBusyFormat] = useState<'pdf' | 'docx' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasSatbParts = song.sections.some((sec) =>
    sec.lines.some(
      (ln) =>
        Boolean(ln.parts?.S?.trim()) ||
        Boolean(ln.parts?.A?.trim()) ||
        Boolean(ln.parts?.T?.trim()) ||
        Boolean(ln.parts?.B?.trim())
    )
  );
  const [includeSatbStaves, setIncludeSatbStaves] = useState(hasSatbParts);
  const [solfaOnStaff, setSolfaOnStaff] = useState<'above' | 'below' | 'none'>('above');
  const [orientation, setOrientation] = useState<PdfOrientation>('portrait');
  const [headerStyle, setHeaderStyle] = useState<PdfHeaderStyle>('classic');
  const [customHeader, setCustomHeader] = useState('');
  const [layoutMode, setLayoutMode] = useState<PdfLayoutMode>('combined');
  const [partFilter, setPartFilter] = useState<PdfPartFilter>('all');

  const availableParts = (['S', 'A', 'T', 'B'] as const).filter((k) =>
    song.sections.some((sec) => sec.lines.some((ln) => Boolean(ln.parts?.[k]?.trim())))
  );

  const displayedKey = transposeKeyName(song.key, transpose);

  const buildExportSong = (forAbcFile = false): Song => {
    const hasSolfaContent = song.sections.some((sec) =>
      sec.lines.some(
        (ln) =>
          Boolean(ln.solfa?.trim()) ||
          Boolean(ln.parts?.S?.trim()) ||
          Boolean(ln.parts?.A?.trim()) ||
          Boolean(ln.parts?.T?.trim()) ||
          Boolean(ln.parts?.B?.trim())
      )
    );
    if (!hasSolfaContent) return song;
    return {
      ...song,
      abc: compileSongToAbc(song, {
        semitoneOffset: forAbcFile ? transpose : 0,
        multiVoiceSatb: includeSatbStaves && hasSatbParts,
        solfaPosition: solfaOnStaff,
      }),
    };
  };

  const handleExportPdf = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyFormat('pdf');
    try {
      await exportSongToPdf(song, transpose, {
        orientation,
        headerStyle,
        customHeader,
        layoutMode,
        partFilter,
        solfaPosition: solfaOnStaff,
        includeSatbStaves: includeSatbStaves && hasSatbParts,
      });
      const orientLabel = orientation === 'landscape' ? 'Landscape' : 'Portrait';
      const partLabel =
        partFilter === 'all'
          ? 'full score'
          : `${partFilter === 'S' ? 'Soprano' : partFilter === 'A' ? 'Alto' : partFilter === 'T' ? 'Tenor' : 'Bass'} booklet`;
      setStatusMessage(`PDF downloaded (${orientLabel} A4, ${partLabel}).`);
    } catch {
      setErrorMessage('Could not generate the PDF file. Please try Print Sheet as an alternative.');
    } finally {
      setBusyFormat(null);
    }
  };

  const handleExportDocx = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyFormat('docx');
    try {
      await exportSongToDocx(buildExportSong(false), transpose);
      setStatusMessage(
        includeSatbStaves && hasSatbParts
          ? 'Word document (.docx) downloaded with 4-part SATB staves and editable lyrics.'
          : 'Word document (.docx) downloaded with notation snapshot and editable lyrics.'
      );
    } catch {
      setErrorMessage('Could not generate the Word document. Please try again.');
    } finally {
      setBusyFormat(null);
    }
  };

  const handleExportAbc = () => {
    setErrorMessage(null);
    exportSongToAbc(buildExportSong(true));
    setStatusMessage('ABC notation file (.abc) downloaded.');
  };

  const handleExportText = () => {
    setErrorMessage(null);
    exportSongToText(song);
    setStatusMessage('Rehearsal text & Sol-fa file (.txt) downloaded.');
  };

  const handlePrint = () => {
    onClose();
    window.setTimeout(() => window.print(), 150);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px] no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-xl bg-white border border-stone-200 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-5">
          <div>
            <h2 id="export-modal-title" className="font-display text-2xl font-semibold text-[#141416]">
              Export Score
            </h2>
            <p className="mt-1 text-sm text-stone-700">
              {song.title} · Key of {displayedKey} · {song.timeSignature} · {song.tempo} BPM
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-stone-600 hover:bg-stone-100 hover:text-stone-900 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-stone-800">Paper</span>
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-stone-200/70">
                  {(
                    [
                      { id: 'portrait', label: 'Portrait' },
                      { id: 'landscape', label: 'Landscape' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOrientation(opt.id)}
                      className={`py-1.5 text-sm font-medium rounded transition-colors cursor-pointer ${
                        orientation === opt.id
                          ? 'bg-white text-[#141416] shadow-xs'
                          : 'text-stone-700 hover:text-[#141416]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-stone-800">Header style</span>
                <select
                  aria-label="Header style"
                  value={headerStyle}
                  onChange={(e) => setHeaderStyle(e.target.value as PdfHeaderStyle)}
                  className="w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                >
                  <option value="classic">Classic Choir</option>
                  <option value="service">Church / Service Banner</option>
                  <option value="minimal">Modern Minimal</option>
                </select>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-sm font-medium text-stone-800">
                Custom header text <span className="font-normal text-stone-600">(optional)</span>
              </span>
              <input
                type="text"
                value={customHeader}
                onChange={(e) => setCustomHeader(e.target.value)}
                placeholder="e.g. Grace Choir · Sunday Service"
                className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-stone-800">PDF layout</span>
                <select
                  aria-label="PDF layout"
                  value={layoutMode}
                  onChange={(e) => setLayoutMode(e.target.value as PdfLayoutMode)}
                  className="w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                >
                  <option value="combined">Staff + Sol-fa &amp; Lyrics</option>
                  <option value="staff-only">Staff Only (with Sol-fa)</option>
                  <option value="solfa-only">Sol-fa &amp; Lyrics Only</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-stone-800">Sol-fa on staff notes</span>
                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-stone-200/70">
                  {(
                    [
                      { id: 'above', label: 'Above' },
                      { id: 'below', label: 'Below' },
                      { id: 'none', label: 'Off' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSolfaOnStaff(opt.id)}
                      className={`py-1.5 text-sm font-medium rounded transition-colors cursor-pointer ${
                        solfaOnStaff === opt.id
                          ? 'bg-white text-[#141416] shadow-xs'
                          : 'text-stone-700 hover:text-[#141416]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {hasSatbParts && (
              <div className="pt-1 space-y-2.5 border-t border-stone-200">
                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-stone-800">Score or part booklet</span>
                  <select
                    aria-label="Score or part booklet"
                    value={partFilter}
                    onChange={(e) => setPartFilter(e.target.value as PdfPartFilter)}
                    className="w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                  >
                    <option value="all">Full SATB Score (all parts)</option>
                    {availableParts.includes('S') && <option value="S">Soprano Booklet Only</option>}
                    {availableParts.includes('A') && <option value="A">Alto Booklet Only</option>}
                    {availableParts.includes('T') && <option value="T">Tenor Booklet Only</option>}
                    {availableParts.includes('B') && <option value="B">Bass Booklet Only</option>}
                  </select>
                </div>

                {partFilter === 'all' && (
                  <label className="flex items-center gap-2.5 text-sm text-stone-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSatbStaves}
                      onChange={(e) => setIncludeSatbStaves(e.target.checked)}
                      className="accent-blue-700 w-4 h-4"
                    />
                    <span>Give each SATB part its own labeled staff</span>
                  </label>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={busyFormat !== null}
            className="w-full flex items-center justify-between gap-4 rounded-lg border border-stone-200 bg-white px-4 py-3.5 text-left hover:border-blue-600 hover:bg-blue-50/40 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <FileDown className="w-5 h-5 text-blue-700 shrink-0" />
              <div>
                <div className="text-base font-semibold text-[#141416]">PDF Sheet Music (.pdf)</div>
                <div className="text-sm text-stone-700">
                  Print-ready layout with Staff Notation, chords, Tonic Sol-fa, and lyrics
                </div>
              </div>
            </div>
            <span className="text-sm font-medium text-blue-700 whitespace-nowrap shrink-0">
              {busyFormat === 'pdf' ? 'Building...' : 'Download'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportDocx}
            disabled={busyFormat !== null}
            className="w-full flex items-center justify-between gap-4 rounded-lg border border-stone-200 bg-white px-4 py-3.5 text-left hover:border-blue-600 hover:bg-blue-50/40 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <FileText className="w-5 h-5 text-blue-700 shrink-0" />
              <div>
                <div className="text-base font-semibold text-[#141416]">Word Document (.docx)</div>
                <div className="text-sm text-stone-700">
                  Editable lyrics, aligned monospace Sol-fa, and embedded staff image
                </div>
              </div>
            </div>
            <span className="text-sm font-medium text-blue-700 whitespace-nowrap shrink-0">
              {busyFormat === 'docx' ? 'Building...' : 'Download'}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={handleExportAbc}
              className="flex items-center justify-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Music2 className="w-4 h-4 text-stone-600" />
              ABC File (.abc)
            </button>
            <button
              type="button"
              onClick={handleExportText}
              className="flex items-center justify-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4 text-stone-600" />
              Lyrics &amp; Sol-fa (.txt)
            </button>
          </div>

          <button
            type="button"
            onClick={handlePrint}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#141416] text-white px-4 py-2.5 text-sm font-medium hover:bg-[#27272A] transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Direct Sheet
          </button>

          {statusMessage && (
            <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-900">
              <Check className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-800">
              {errorMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
