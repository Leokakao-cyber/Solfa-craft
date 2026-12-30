import { useState } from 'react';
import { Info, Volume2, VolumeX, X } from 'lucide-react';
import { getKeyChords } from '../lib/solfaRules';
import { playSolfaNote } from '../lib/solfaToAbc';

interface SolfaPaletteProps {
  currentKey: string;
  instruments: string[];
  targetLabel: string;
  onInsert: (token: string) => void;
}

type PaletteTab = 'notes' | 'bars' | 'accidentals' | 'chords' | 'dynamics' | 'instruments';

const MIDDLE_NOTES = ['d', 'r', 'm', 'f', 's', 'l', 't'];
const HIGH_NOTES = ["d'", "r'", "m'", "f'", "s'", "l'", "t'"];
const LOW_NOTES = ['d,', 'r,', 'm,', 'f,', 's,', 'l,', 't,'];

const BAR_SYMBOLS = [
  { label: '|', value: ' | ' },
  { label: '||', value: ' ||' },
  { label: '|:', value: '|: ' },
  { label: ':|', value: ' :|' },
  { label: ':', value: ' : ' },
  { label: '.', value: '.' },
  { label: ',', value: ' , ' },
  { label: '-', value: '- ' },
  { label: '0', value: '0 ' },
  { label: '~', value: '~ ' },
];

const CHROMATICS: Array<{ note: string; meaning: string }> = [
  { note: 'de', meaning: '♯d' },
  { note: 'ra', meaning: '♭r' },
  { note: 're', meaning: '♯r' },
  { note: 'ma', meaning: '♭m' },
  { note: 'fe', meaning: '♯f' },
  { note: 'ba', meaning: '♭s' },
  { note: 'se', meaning: '♯s' },
  { note: 'la', meaning: '♭l' },
  { note: 'le', meaning: '♯l' },
  { note: 'ta', meaning: '♭t' },
];

const CHROMATIC_OCTAVES = ["ma'", "fe'", "se'", "ta'", 'ma,', 'fe,', 'se,', 'la,', 'le,', 'ta,'];

const DYNAMICS = ['p', 'mp', 'mf', 'f', 'ff', 'cresc.', 'dim.', 'rit.', 'Fine', 'D.C. al Fine'];

export function SolfaPalette({
  currentKey,
  instruments,
  targetLabel,
  onInsert,
}: SolfaPaletteProps) {
  const [tab, setTab] = useState<PaletteTab>('notes');
  const [showHelp, setShowHelp] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const chords = getKeyChords(currentKey);

  const handleNoteTap = (note: string) => {
    if (soundEnabled) {
      playSolfaNote(note, currentKey);
    }
    onInsert(`${note} `);
  };

  const tabs: Array<{ id: PaletteTab; label: string }> = [
    { id: 'notes', label: 'Notes' },
    { id: 'accidentals', label: 'Minor / Chromatic' },
    { id: 'bars', label: 'Bars' },
    { id: 'chords', label: `Chords (${currentKey})` },
    { id: 'dynamics', label: 'Dynamics' },
    { id: 'instruments', label: 'Instruments' },
  ];

  return (
    <>
      <div className="rounded-xl border border-stone-200 bg-white px-4 py-3 space-y-2.5 no-print">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  tab === item.id
                    ? 'bg-stone-100 text-[#141416]'
                    : 'text-stone-700 hover:text-[#141416]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              aria-label={soundEnabled ? 'Mute pitch pipe' : 'Enable pitch pipe'}
              title={soundEnabled ? 'Pitch pipe on (click to mute)' : 'Pitch pipe muted (click to turn on)'}
              className={`w-7 h-7 inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer ${
                soundEnabled
                  ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                  : 'border-stone-300 bg-white text-stone-700 hover:text-[#141416]'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowHelp(true)}
              aria-label="Open notation symbol guide"
              title="Symbol guide & meanings"
              className="w-7 h-7 inline-flex items-center justify-center rounded-full border border-stone-200 text-stone-600 hover:text-blue-700 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {tab === 'notes' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {MIDDLE_NOTES.map((n) => (
              <button
                key={n}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleNoteTap(n)}
                className="min-w-[38px] h-9 px-2 rounded-md border border-stone-200 bg-stone-50 font-mono text-sm font-semibold text-blue-800 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
              >
                {n}
              </button>
            ))}
            <span className="h-5 w-px bg-stone-200 mx-1" aria-hidden="true" />
            {HIGH_NOTES.map((n) => (
              <button
                key={n}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleNoteTap(n)}
                className="min-w-[36px] h-9 px-2 rounded-md border border-stone-300 bg-white font-mono text-sm font-medium text-stone-900 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
              >
                {n}
              </button>
            ))}
            <span className="h-5 w-px bg-stone-200 mx-1" aria-hidden="true" />
            {LOW_NOTES.map((n) => (
              <button
                key={n}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleNoteTap(n)}
                className="min-w-[36px] h-9 px-2 rounded-md border border-stone-300 bg-white font-mono text-sm font-medium text-stone-800 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
              >
                {n}
              </button>
            ))}
          </div>
        )}

        {tab === 'bars' && (
          <div className="flex flex-wrap gap-1.5">
            {BAR_SYMBOLS.map((sym) => (
              <button
                key={sym.label}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onInsert(sym.value)}
                className="min-w-[42px] h-9 px-3 rounded-md border border-stone-200 bg-stone-50 font-mono text-sm font-semibold text-blue-800 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
              >
                {sym.label}
              </button>
            ))}
          </div>
        )}

        {tab === 'accidentals' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {CHROMATICS.map((ch) => (
                <button
                  key={ch.note}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleNoteTap(ch.note)}
                  title={`${ch.note} (${ch.meaning})`}
                  className="h-10 px-3 rounded-md border border-stone-200 bg-stone-50 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer inline-flex items-baseline gap-1.5"
                >
                  <span className="font-mono text-sm font-bold text-blue-800">{ch.note}</span>
                  <span className="text-xs font-medium text-stone-600">{ch.meaning}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-stone-100">
              <span className="text-xs font-medium text-stone-600 mr-1">Octaves:</span>
              {CHROMATIC_OCTAVES.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleNoteTap(ch)}
                  className="min-w-[42px] h-9 px-2.5 rounded-md border border-stone-300 bg-white font-mono text-sm font-semibold text-stone-900 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'chords' && (
          <div className="flex flex-wrap gap-1.5">
            {chords.map((chord) => (
              <button
                key={chord}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onInsert(`${chord}   `)}
                className="min-w-[48px] h-9 px-3 rounded-md border border-stone-200 bg-stone-50 font-mono text-xs font-semibold text-[#141416] hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
              >
                {chord}
              </button>
            ))}
          </div>
        )}

        {tab === 'dynamics' && (
          <div className="flex flex-wrap gap-1.5">
            {DYNAMICS.map((dyn) => (
              <button
                key={dyn}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onInsert(`${dyn === 'f' ? '(f)' : dyn} `)}
                className="h-9 px-3 rounded-md border border-stone-200 bg-stone-50 font-display italic text-sm font-semibold text-[#141416] hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
              >
                {dyn}
              </button>
            ))}
          </div>
        )}

        {tab === 'instruments' && (
          <div className="flex flex-wrap gap-1.5">
            {(instruments.length > 0
              ? instruments
              : ['Soprano', 'Alto', 'Tenor', 'Bass', 'Lead Vocal', 'Piano / Keys', 'Strings', 'Guitar', 'Violin', 'Drums']
            ).map((inst) => (
              <button
                key={inst}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onInsert(`${inst}: `)}
                className="h-8 px-3 rounded-md border border-stone-200 bg-stone-50 text-xs font-medium text-stone-800 hover:border-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
              >
                {inst}
              </button>
            ))}
          </div>
        )}

        <p className="text-sm text-stone-700">
          Target: {targetLabel}
        </p>
      </div>

      {/* Clean Help / Info Modal opened by the circular (i) button */}
      {showHelp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px] no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="solfa-help-title"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-xl bg-white border border-stone-200 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-stone-200 px-6 py-4">
              <h3 id="solfa-help-title" className="font-display text-xl font-semibold text-[#141416]">
                Sol-fa Pad Symbol Guide
              </h3>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                aria-label="Close help guide"
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-xs text-stone-700">
              <section className="space-y-2">
                <h4 className="text-sm font-semibold text-[#141416]">Bars, Beats &amp; Rhythm</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">|</span> Barline &amp; strong stress (beat 1)</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">||</span> Double barline (end of section or song)</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">|: :|</span> Repeat start and end signs</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">:</span> Full-beat divider (beat 3 medium stress in 4/4)</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">.</span> Half-beat divider (e.g. d.r = two half-beats)</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">,</span> Quarter-beat (d,r or d , r) · Low octave (s,)</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">-</span> Hold / sustain previous note &amp; chord</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">0</span> Rest / complete silence for that beat slot</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">~</span> Breath mark / audible vocal &amp; band pause</div>
                  <div><span className="font-mono font-semibold text-blue-800 w-10 inline-block">&apos;</span> Upper octave (e.g. d&apos;, r&apos;, m&apos;)</div>
                </div>
              </section>

              <section className="space-y-2 border-t border-stone-200 pt-4">
                <h4 className="text-sm font-semibold text-[#141416]">Sharp &amp; Flat Chromatics</h4>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div><span className="font-mono font-semibold text-blue-800">de</span> = ♯Doh</div>
                  <div><span className="font-mono font-semibold text-blue-800">ra</span> = ♭Re</div>
                  <div><span className="font-mono font-semibold text-blue-800">re</span> = ♯Re</div>
                  <div><span className="font-mono font-semibold text-blue-800">ma</span> = ♭Mi</div>
                  <div><span className="font-mono font-semibold text-blue-800">fe</span> = ♯Fa</div>
                  <div><span className="font-mono font-semibold text-blue-800">ba</span> = ♭Soh</div>
                  <div><span className="font-mono font-semibold text-blue-800">se</span> = ♯Soh</div>
                  <div><span className="font-mono font-semibold text-blue-800">la</span> = ♭Lah</div>
                  <div><span className="font-mono font-semibold text-blue-800">le</span> = ♯Lah</div>
                  <div><span className="font-mono font-semibold text-blue-800">ta</span> = ♭Ti</div>
                </div>
              </section>

              <section className="space-y-2 border-t border-stone-200 pt-4">
                <h4 className="text-sm font-semibold text-[#141416]">Dynamics &amp; Expression</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div><strong className="font-display italic">p</strong> — Soft</div>
                  <div><strong className="font-display italic">mp</strong> — Medium soft</div>
                  <div><strong className="font-display italic">mf</strong> — Medium loud</div>
                  <div><strong className="font-display italic">f</strong> — Loud</div>
                  <div><strong className="font-display italic">ff</strong> — Very loud</div>
                  <div><strong className="font-display italic">cresc.</strong> — Gradually louder</div>
                  <div><strong className="font-display italic">dim.</strong> — Gradually softer</div>
                  <div><strong className="font-display italic">rit.</strong> — Gradually slower</div>
                  <div><strong className="font-display italic">Fine / D.C.</strong> — End / repeat from start</div>
                </div>
              </section>

              <section className="space-y-2 border-t border-stone-200 pt-4">
                <h4 className="text-sm font-semibold text-[#141416]">Comfortable SATB Choir Ranges</h4>
                <table className="w-full text-left border border-stone-200 rounded-md overflow-hidden">
                  <thead className="bg-stone-50 border-b border-stone-200 text-stone-600">
                    <tr>
                      <th className="py-1.5 px-3 font-medium">Part</th>
                      <th className="py-1.5 px-3 font-medium">Sol-fa Range</th>
                      <th className="py-1.5 px-3 font-medium">Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    <tr><td className="py-1.5 px-3 font-semibold">S (Soprano)</td><td className="py-1.5 px-3 font-mono text-blue-800">d – l&apos;</td><td className="py-1.5 px-3 text-stone-500">Melody / highest voice</td></tr>
                    <tr><td className="py-1.5 px-3 font-semibold">A (Alto)</td><td className="py-1.5 px-3 font-mono text-blue-800">s, – r&apos;</td><td className="py-1.5 px-3 text-stone-500">Inner harmony</td></tr>
                    <tr><td className="py-1.5 px-3 font-semibold">T (Tenor)</td><td className="py-1.5 px-3 font-mono text-blue-800">d, – l</td><td className="py-1.5 px-3 text-stone-500">Upper male harmony</td></tr>
                    <tr><td className="py-1.5 px-3 font-semibold">B (Bass)</td><td className="py-1.5 px-3 font-mono text-blue-800">f,, – r</td><td className="py-1.5 px-3 text-stone-500">Chord root &amp; foundation</td></tr>
                  </tbody>
                </table>
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
