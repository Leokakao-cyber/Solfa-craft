import { useEffect } from 'react';
import {
  X,
  ClipboardCheck,
  Wand2,
  Sparkles,
  Users,
  Undo2,
  Plus,
  Download,
  FilePlus2,
  SlidersHorizontal,
  Grid2x2,
  Eye,
  PencilLine,
} from 'lucide-react';
import type {
  AppView,
  NotationDisplayMode,
  PlaybackStyle,
  SectionKind,
} from '../types/song';
import type { EnsembleLayers } from '../lib/solfaToAbc';
import { PWAInstallButton } from './PWAInstallButton';

export const DRAWER_SECTION_KINDS: SectionKind[] = [
  'Intro',
  'Verse',
  'Pre-Chorus',
  'Chorus',
  'Bridge',
  'Refrain',
  'Tag',
  'Outro',
];

export interface StudioMenuSnapshot {
  displayMode: NotationDisplayMode;
  solfaPosition: 'above' | 'below';
  isEditingScore: boolean;
  showSolfaPad: boolean;
  showSongSettings: boolean;
  showChecker: boolean;
  showRefineDrawer: boolean;
  showSatbRows: boolean;
  issueCount: number;
  undoCount: number;
  isArranging: boolean;
  isRefining: boolean;
  ensembleLayers: EnsembleLayers;
  pianoStyle: PlaybackStyle;
}

export interface StudioMenuActions {
  setDisplayMode: (mode: NotationDisplayMode) => void;
  setSolfaPosition: (pos: 'above' | 'below') => void;
  toggleEditingScore: () => void;
  toggleSolfaPad: () => void;
  toggleSongSettings: () => void;
  toggleChecker: () => void;
  toggleRefineDrawer: () => void;
  enableSatbMode: () => void;
  undo: () => void;
  arrangePlayback: () => void;
  toggleLayer: (key: keyof EnsembleLayers) => void;
  setPianoStyle: (style: PlaybackStyle) => void;
  addSection: (kind: SectionKind) => void;
}

interface AppDrawerProps {
  open: boolean;
  onClose: () => void;
  view: AppView;
  onSelectView: (next: AppView) => void;
  onNewScript: () => void;
  onExportScore: () => void;
  studioSnapshot: StudioMenuSnapshot | null;
  studioActions: StudioMenuActions | null;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'voice', label: 'Voice Scan' },
  { id: 'scan', label: 'Scan & PDF' },
  { id: 'songbook', label: 'Songbook' },
];

export function AppDrawer({
  open,
  onClose,
  view,
  onSelectView,
  onNewScript,
  onExportScore,
  studioSnapshot,
  studioActions,
}: AppDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const runAndClose = (fn: () => void) => {
    fn();
    onClose();
  };

  if (!open) return null;

  const onStudio = view === 'studio' && studioSnapshot && studioActions;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Workspace menu"
    >
      <div
        className="absolute inset-0 bg-[#141416]/30 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 h-full w-full max-w-[320px] bg-[#F6F6F4] border-l border-stone-200 flex flex-col shadow-xl">
        <div className="h-16 px-5 border-b border-stone-200 flex items-center justify-between shrink-0">
          <span className="font-display text-lg font-semibold tracking-tight text-[#141416]">
            Menu
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-stone-600 hover:bg-stone-200/70 hover:text-[#141416] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* Primary Navigation */}
          <section className="space-y-1.5">
            <h2 className="text-sm font-semibold text-stone-700 px-2 pb-1">Pages</h2>
            <nav aria-label="Menu navigation" className="space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => runAndClose(() => onSelectView(item.id))}
                    className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#141416] text-white'
                        : 'text-stone-800 hover:bg-stone-200/70 hover:text-[#141416]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </section>

          {/* Script Actions */}
          <section className="border-t border-stone-200 pt-5 space-y-1">
            <h2 className="text-sm font-semibold text-stone-700 px-2 pb-1">Script</h2>
            <button
              type="button"
              onClick={() => runAndClose(onNewScript)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-stone-800 hover:bg-stone-200/70 transition-colors cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4 text-stone-600 shrink-0" />
              New Script
            </button>
            <button
              type="button"
              onClick={() => runAndClose(onExportScore)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-stone-800 hover:bg-stone-200/70 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-stone-600 shrink-0" />
              Export Score
            </button>
            {onStudio && studioSnapshot.undoCount > 0 && (
              <button
                type="button"
                onClick={() => runAndClose(studioActions.undo)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-stone-800 hover:bg-stone-200/70 transition-colors cursor-pointer"
              >
                <Undo2 className="w-4 h-4 text-stone-600 shrink-0" />
                Undo Last Change
              </button>
            )}
          </section>

          {/* Studio Tools */}
          {onStudio && (
            <>
              <section className="border-t border-stone-200 pt-5 space-y-2.5">
                <h2 className="text-sm font-semibold text-stone-700 px-2">Studio Tools</h2>

                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-stone-200/70">
                  {(
                    [
                      { id: 'solfa', label: 'Write' },
                      { id: 'staff', label: 'Staff' },
                      { id: 'dual', label: 'Dual' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => studioActions.setDisplayMode(mode.id)}
                      className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        studioSnapshot.displayMode === mode.id
                          ? 'bg-white text-[#141416] shadow-xs'
                          : 'text-stone-700 hover:text-[#141416]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {studioSnapshot.displayMode === 'dual' && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-sm text-stone-700 px-1">Sol-fa on staff</span>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-stone-200/70">
                      {(
                        [
                          { id: 'above', label: 'Above Notes' },
                          { id: 'below', label: 'Below Notes' },
                        ] as const
                      ).map((pos) => (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={() => studioActions.setSolfaPosition(pos.id)}
                          className={`py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            studioSnapshot.solfaPosition === pos.id
                              ? 'bg-white text-[#141416] shadow-xs'
                              : 'text-stone-700 hover:text-[#141416]'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-0.5 pt-1">
                  <button
                    type="button"
                    onClick={() => runAndClose(studioActions.toggleEditingScore)}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-stone-800 hover:bg-stone-200/70 transition-colors cursor-pointer"
                  >
                    {studioSnapshot.isEditingScore ? (
                      <Eye className="w-4 h-4 text-stone-500 shrink-0" />
                    ) : (
                      <PencilLine className="w-4 h-4 text-stone-500 shrink-0" />
                    )}
                    {studioSnapshot.isEditingScore ? 'Preview Clean Sheet' : 'Edit Lines'}
                  </button>

                  <button
                    type="button"
                    onClick={() => runAndClose(studioActions.toggleSongSettings)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                      studioSnapshot.showSongSettings
                        ? 'bg-stone-200/80 text-[#141416] font-medium'
                        : 'text-stone-800 hover:bg-stone-200/70'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <SlidersHorizontal className="w-4 h-4 text-stone-500 shrink-0" />
                      Key, Time &amp; Instruments
                    </span>
                    <span className="text-sm text-stone-700 font-medium">
                      {studioSnapshot.showSongSettings ? 'Shown' : 'Hidden'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => runAndClose(studioActions.toggleSolfaPad)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                      studioSnapshot.showSolfaPad
                        ? 'bg-stone-200/80 text-[#141416] font-medium'
                        : 'text-stone-800 hover:bg-stone-200/70'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Grid2x2 className="w-4 h-4 text-stone-600 shrink-0" />
                      Sol-fa Keypad
                    </span>
                    <span className="text-sm text-stone-700 font-medium">
                      {studioSnapshot.showSolfaPad ? 'On' : 'Off'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => runAndClose(studioActions.toggleChecker)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                      studioSnapshot.showChecker
                        ? 'bg-stone-200/80 text-[#141416] font-medium'
                        : 'text-stone-800 hover:bg-stone-200/70'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <ClipboardCheck className="w-4 h-4 text-stone-600 shrink-0" />
                      Check Work &amp; Rules
                    </span>
                    {studioSnapshot.issueCount > 0 && (
                      <span className="text-sm font-semibold tabular-nums text-stone-800">
                        {studioSnapshot.issueCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => runAndClose(studioActions.toggleRefineDrawer)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                      studioSnapshot.showRefineDrawer
                        ? 'bg-blue-50 text-blue-800 font-medium'
                        : 'text-stone-800 hover:bg-stone-200/70'
                    }`}
                  >
                    <Wand2 className="w-4 h-4 text-blue-700 shrink-0" />
                    Polish &amp; Refine
                  </button>

                  <button
                    type="button"
                    disabled={studioSnapshot.isArranging || studioSnapshot.isRefining}
                    onClick={() => runAndClose(studioActions.arrangePlayback)}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-stone-800 hover:bg-stone-200/70 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-blue-700 shrink-0" />
                    {studioSnapshot.isArranging ? 'Arranging...' : 'AI Arrange'}
                  </button>

                  {!studioSnapshot.showSatbRows && (
                    <button
                      type="button"
                      onClick={() => runAndClose(studioActions.enableSatbMode)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-stone-800 hover:bg-stone-200/70 transition-colors cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-blue-700 shrink-0" />
                      Switch to SATB Mode
                    </button>
                  )}
                </div>
              </section>

              {/* Playback Mix & Feel */}
              <section className="border-t border-stone-200 pt-5 space-y-3">
                <h2 className="text-sm font-semibold text-stone-700 px-2">Playback Sound</h2>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { key: 'vocals', label: 'Vocals' },
                      { key: 'piano', label: 'Piano' },
                      { key: 'strings', label: 'Strings' },
                    ] as const
                  ).map((item) => {
                    const active = studioSnapshot.ensembleLayers[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => studioActions.toggleLayer(item.key)}
                        aria-pressed={active}
                        className={`py-2 text-sm font-medium rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-700 bg-blue-50 text-blue-800'
                            : 'border-stone-300 bg-white text-stone-700 hover:text-[#141416]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <label className="block space-y-1">
                  <span className="text-sm text-stone-700 px-1">Piano feel</span>
                  <select
                    value={studioSnapshot.pianoStyle}
                    onChange={(e) =>
                      studioActions.setPianoStyle(e.target.value as PlaybackStyle)
                    }
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                  >
                    <option value="ballad">Ballad</option>
                    <option value="rhythmic">Rhythmic</option>
                    <option value="highlife">Highlife (NG)</option>
                    <option value="afro-gospel">Afro-Gospel</option>
                    <option value="arpeggio">Arpeggio</option>
                    <option value="hymn">Hymn</option>
                  </select>
                </label>
              </section>

              {/* Quick Add Section */}
              <section className="border-t border-stone-200 pt-5 space-y-2">
                <h2 className="text-sm font-semibold text-stone-700 px-2">Add Section</h2>
                <div className="grid grid-cols-2 gap-1.5">
                  {DRAWER_SECTION_KINDS.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => runAndClose(() => studioActions.addSection(kind))}
                      className="inline-flex items-center gap-1.5 px-2.5 py-2 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-stone-600 shrink-0" />
                      {kind}
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>

        <div className="px-5 py-4 border-t border-stone-200 space-y-2.5 shrink-0">
          <PWAInstallButton compact />
          <div className="text-sm font-medium text-stone-700">
            A production of Kakaos©
          </div>
        </div>
      </aside>
    </div>
  );
}
