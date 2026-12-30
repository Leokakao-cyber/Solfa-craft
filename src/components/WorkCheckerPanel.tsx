import { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Info,
  XCircle,
  Sparkles,
  BookOpen,
  Wand2,
} from 'lucide-react';
import type { RuleIssue, RuleSeverity } from '../lib/solfaRules';

interface WorkCheckerPanelProps {
  issues: RuleIssue[];
  timeSignature: string;
  onAutoTidy: () => void;
  onDeepCheck: () => void;
  isRefining: boolean;
  onClose: () => void;
}

const SEVERITY_ICON: Record<RuleSeverity, typeof AlertTriangle> = {
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const SEVERITY_COLOR: Record<RuleSeverity, string> = {
  error: 'text-red-700',
  warning: 'text-amber-700',
  info: 'text-blue-700',
};

export function WorkCheckerPanel({
  issues,
  timeSignature,
  onAutoTidy,
  onDeepCheck,
  isRefining,
  onClose,
}: WorkCheckerPanelProps) {
  const [tab, setTab] = useState<'checks' | 'rules'>('checks');

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return (
    <div className="rounded-xl border border-stone-200 bg-white overflow-hidden no-print">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3.5 bg-stone-50">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-stone-200/70">
          <button
            type="button"
            onClick={() => setTab('checks')}
            className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              tab === 'checks' ? 'bg-white text-[#141416] shadow-xs' : 'text-stone-600'
            }`}
          >
            Check My Work ({issues.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              tab === 'rules' ? 'bg-white text-[#141416] shadow-xs' : 'text-stone-600'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Sol-fa Rules Guide
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="text-xs text-stone-500 hover:text-[#141416] cursor-pointer"
        >
          Close
        </button>
      </div>

      {tab === 'checks' ? (
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-stone-600">
              Checking barlines ({timeSignature}), Tonic Sol-fa symbols, lyric punctuation, and SATB singing ranges.
              {issues.length > 0 && (
                <span className="ml-2 text-stone-500 tabular-nums">
                  {errorCount} error{errorCount === 1 ? '' : 's'} · {warningCount} warning
                  {warningCount === 1 ? '' : 's'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onAutoTidy}
                title="Fixes barlines, double barlines, colons, half-beat dots, chords, and lyric punctuation instantaneously"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                Instant Tidy Bars &amp; Punctuation
              </button>
              <button
                type="button"
                onClick={onDeepCheck}
                disabled={isRefining}
                title="Instantly tidies bars & punctuation first, then runs a fast AI check for phrasing, harmony, and Staff polish"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                {isRefining ? 'Polishing with AI...' : 'Deep AI Check'}
              </button>
            </div>
          </div>

          {issues.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-900">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Your script looks clean — barlines, Sol-fa syllables, ranges, and punctuation pass every check.</span>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 rounded-lg border border-stone-200 max-h-64 overflow-y-auto">
              {issues.map((issue) => {
                const Icon = SEVERITY_ICON[issue.severity];
                const canAutoFix =
                  issue.category === 'Barlines' || issue.category === 'Punctuation';
                return (
                  <div
                    key={issue.id}
                    className="px-4 py-3 flex items-start justify-between gap-3 text-sm"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${SEVERITY_COLOR[issue.severity]}`} />
                      <div className="min-w-0">
                        <span className="font-semibold text-[#141416]">
                          {issue.sectionLabel}, Line {issue.lineNumber}
                        </span>
                        <span className="mx-1.5 text-stone-500">·</span>
                        <span className="text-stone-700">{issue.category}</span>
                        <p className="text-stone-800 mt-0.5">{issue.message}</p>
                      </div>
                    </div>
                    {canAutoFix && (
                      <button
                        type="button"
                        onClick={onAutoTidy}
                        className="shrink-0 px-3 py-1.5 text-sm font-medium rounded border border-stone-300 bg-stone-50 text-blue-700 hover:bg-blue-50 hover:border-blue-300 transition-colors cursor-pointer"
                      >
                        Fix Now
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-stone-800">
          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-[#141416]">Tonic Sol-fa Punctuation Rules</h4>
            <ul className="space-y-1.5 leading-relaxed">
              <li>
                <span className="font-mono font-semibold text-blue-800">|</span> — Barline separating full measures;{' '}
                <span className="font-mono font-semibold text-blue-800">||</span> closes a section or song.
              </li>
              <li>
                <span className="font-mono font-semibold text-blue-800">:</span> — Separates full beats inside a bar (4/4 has 3 colons = 4 beats).
              </li>
              <li>
                <span className="font-mono font-semibold text-blue-800">.</span> — Divides a beat into two half-beats (e.g. <span className="font-mono">d.r</span>).
              </li>
              <li>
                <span className="font-mono font-semibold text-blue-800">,</span> — Divides a beat into quarters; trailing comma marks a lower octave (<span className="font-mono">s, l, t,</span>).
              </li>
              <li>
                <span className="font-mono font-semibold text-blue-800">&apos;</span> — Marks upper octave notes (<span className="font-mono">d&apos; r&apos; m&apos;</span>).
              </li>
              <li>
                <span className="font-mono font-semibold text-blue-800">-</span> — Continues / holds the previous note;{' '}
                <span className="font-mono font-semibold text-blue-800">0</span> or blank means a rest.
              </li>
            </ul>
          </div>

          <div className="space-y-3">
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
                <tr>
                  <td className="py-1.5 px-3 font-semibold">S (Soprano)</td>
                  <td className="py-1.5 px-3 font-mono text-blue-800">d – l&apos;</td>
                  <td className="py-1.5 px-3 text-stone-500">Main melody / upper line</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-semibold">A (Alto)</td>
                  <td className="py-1.5 px-3 font-mono text-blue-800">s, – r&apos;</td>
                  <td className="py-1.5 px-3 text-stone-500">Inner warmth / thirds</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-semibold">T (Tenor)</td>
                  <td className="py-1.5 px-3 font-mono text-blue-800">d, – l</td>
                  <td className="py-1.5 px-3 text-stone-500">High harmony support</td>
                </tr>
                <tr>
                  <td className="py-1.5 px-3 font-semibold">B (Bass)</td>
                  <td className="py-1.5 px-3 font-mono text-blue-800">f,, – r</td>
                  <td className="py-1.5 px-3 text-stone-500">Chord root &amp; foundation</td>
                </tr>
              </tbody>
            </table>

            <div className="pt-2 space-y-1.5">
              <h5 className="text-sm font-semibold text-[#141416]">Nigerian &amp; Compound Song Timings</h5>
              <ul className="space-y-1 text-sm leading-relaxed text-stone-700">
                <li><strong className="text-stone-800">12/8</strong> — Nigerian worship &amp; Highlife swing (4×3 or 6×2).</li>
                <li><strong className="text-stone-800">6/8</strong> — Praise, Alujo &amp; hymns (2×3 or 3×2 hemiola).</li>
                <li><strong className="text-stone-800">9/8</strong> — Triple compound Afro-praise (3×3).</li>
                <li><strong className="text-stone-800">4/4 &amp; 2/2</strong> — Afrobeat, Highlife, Juju &amp; fast praise.</li>
                <li><strong className="text-stone-800">7/8 &amp; 5/4</strong> — Syncopated Afro-fusion (2+2+3 / 3+2).</li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
