import { useState } from 'react';
import { X, ArrowRight, ArrowLeft, Check } from 'lucide-react';
import type { ScriptPurpose, ScriptSetupConfig, SectionKind } from '../types/song';
import {
  ALL_INSTRUMENTS,
  SCRIPT_PURPOSES,
  getPurposeMeta,
  getTempoMarking,
} from '../lib/solfaRules';
import { MUSICAL_KEYS, SONG_STYLES, TIME_SIGNATURES, TIME_SIGNATURE_LABELS } from '../lib/musicUtils';

interface ScriptSetupModalProps {
  onClose: () => void;
  onCreateScript: (config: ScriptSetupConfig) => void;
}

const DEFAULT_SECTION_OPTIONS: SectionKind[] = [
  'Intro',
  'Verse',
  'Pre-Chorus',
  'Chorus',
  'Bridge',
  'Outro',
];

export function ScriptSetupModal({ onClose, onCreateScript }: ScriptSetupModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [purpose, setPurpose] = useState<ScriptPurpose>('choir-satb');

  const initialMeta = getPurposeMeta('choir-satb');
  const [title, setTitle] = useState('');
  const [composer, setComposer] = useState('');
  const [key, setKey] = useState('C');
  const [timeSignature, setTimeSignature] = useState(initialMeta.defaultTime);
  const [tempo, setTempo] = useState(initialMeta.defaultTempo);
  const [style, setStyle] = useState(initialMeta.defaultStyle);
  const [meterLabel, setMeterLabel] = useState('');
  const [instruments, setInstruments] = useState<string[]>(initialMeta.defaultInstruments);
  const [sections, setSections] = useState<SectionKind[]>(['Verse', 'Chorus']);

  const handleSelectPurpose = (nextPurpose: ScriptPurpose) => {
    const meta = getPurposeMeta(nextPurpose);
    setPurpose(nextPurpose);
    setTimeSignature(meta.defaultTime);
    setTempo(meta.defaultTempo);
    setStyle(meta.defaultStyle);
    setInstruments(meta.defaultInstruments);
    if (nextPurpose === 'hymn') {
      setSections(['Verse', 'Chorus']);
      setMeterLabel('8.7.8.7');
    } else if (nextPurpose === 'instrumental') {
      setSections(['Intro', 'Verse', 'Chorus', 'Outro']);
      setMeterLabel('');
    } else {
      setMeterLabel('');
    }
  };

  const toggleInstrument = (name: string) => {
    setInstruments((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]
    );
  };

  const toggleSection = (kind: SectionKind) => {
    setSections((prev) =>
      prev.includes(kind) ? prev.filter((item) => item !== kind) : [...prev, kind]
    );
  };

  const handleSubmit = () => {
    onCreateScript({
      title: title.trim() || 'Untitled Script',
      composer: composer.trim() || 'Original Draft',
      purpose,
      key,
      timeSignature,
      tempo: Math.max(40, Math.min(220, Number(tempo) || 80)),
      style,
      meterLabel: meterLabel.trim() || undefined,
      instruments: instruments.length > 0 ? instruments : getPurposeMeta(purpose).defaultInstruments,
      sectionTypes: sections.length > 0 ? sections : ['Verse', 'Chorus'],
    });
  };

  const currentMeta = getPurposeMeta(purpose);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px] no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-wizard-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white border border-stone-200 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-6 py-5 shrink-0">
          <div>
            <p className="text-xs font-medium text-blue-700 mb-1">
              Step {step} of 2 · New Music Script
            </p>
            <h2 id="setup-wizard-title" className="font-display text-2xl font-semibold text-[#141416]">
              {step === 1
                ? 'What is this script for?'
                : `Configure your ${currentMeta.shortLabel} sheet`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {step === 1 ? (
            <div className="space-y-4">
              <p className="text-sm text-stone-600">
                Tell SolfaCraft who will sing or play this piece so we can prepare the right notation rows, voices, and checking rules for you.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SCRIPT_PURPOSES.map((item) => {
                  const selected = purpose === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectPurpose(item.id)}
                      className={`text-left rounded-lg border p-4 transition-colors cursor-pointer space-y-1.5 ${
                        selected
                          ? 'border-blue-700 bg-blue-50/50'
                          : 'border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-base font-semibold text-[#141416]">
                          {item.title}
                        </span>
                        {selected && <Check className="w-4 h-4 text-blue-700 shrink-0" />}
                      </div>
                      <p className="text-xs text-stone-600 leading-relaxed">{item.description}</p>
                      <p className="text-[11px] text-stone-500 pt-0.5">
                        Includes: {item.defaultInstruments.slice(0, 4).join(', ')}
                        {item.defaultInstruments.length > 4 ? '…' : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-stone-600">Song Title</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Peace in the Morning"
                    className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-stone-600">Composer / Arranger</span>
                  <input
                    type="text"
                    value={composer}
                    onChange={(e) => setComposer(e.target.value)}
                    placeholder="Your name"
                    className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-stone-600">Doh is (Key)</span>
                  <select
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {MUSICAL_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-stone-600">Time Signature</span>
                  <select
                    value={timeSignature}
                    onChange={(e) => setTimeSignature(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {TIME_SIGNATURES.map((ts) => (
                      <option key={ts} value={ts}>
                        {TIME_SIGNATURE_LABELS[ts] || ts}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-stone-600">Tempo (BPM)</span>
                  <input
                    type="number"
                    min={40}
                    max={220}
                    value={tempo}
                    onChange={(e) => setTempo(Number(e.target.value) || 80)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-sm tabular-nums text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-stone-600">Style</span>
                  <select
                    value={style}
                    onChange={(e) => setStyle(e.target.value)}
                    className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {SONG_STYLES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500">
                <span>Tempo feel: {getTempoMarking(tempo)}</span>
                {purpose === 'hymn' && (
                  <label className="inline-flex items-center gap-2 ml-auto">
                    <span>Hymn Meter:</span>
                    <input
                      type="text"
                      value={meterLabel}
                      onChange={(e) => setMeterLabel(e.target.value)}
                      placeholder="e.g. 8.7.8.7 D"
                      className="w-28 rounded border border-stone-200 px-2 py-1 text-xs text-[#141416]"
                    />
                  </label>
                )}
              </div>

              {/* Voices & Instruments */}
              <div className="space-y-2 border-t border-stone-200 pt-4">
                <span className="text-xs font-semibold tracking-wide text-stone-600 uppercase">
                  Voices &amp; Instruments on this Sheet
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_INSTRUMENTS.map((inst) => {
                    const active = instruments.includes(inst);
                    return (
                      <button
                        key={inst}
                        type="button"
                        onClick={() => toggleInstrument(inst)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {inst}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Starting Sections */}
              <div className="space-y-2 border-t border-stone-200 pt-4">
                <span className="text-xs font-semibold tracking-wide text-stone-600 uppercase">
                  Starting Sections
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {DEFAULT_SECTION_OPTIONS.map((kind) => {
                    const active = sections.includes(kind);
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => toggleSection(kind)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'border-[#141416] bg-[#141416] text-white'
                            : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {kind}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-6 py-4 shrink-0">
          {step === 2 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-sm text-stone-600 hover:text-[#141416] cursor-pointer"
            >
              Cancel
            </button>
          )}

          {step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] cursor-pointer"
            >
              Next: Setup Sheet
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 cursor-pointer"
            >
              Prepare My Sheet
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
