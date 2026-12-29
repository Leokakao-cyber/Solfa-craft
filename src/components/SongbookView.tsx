import { useMemo, useState } from 'react';
import { Search, Plus, Copy, Trash2, Download, ArrowUpRight } from 'lucide-react';
import type { Song } from '../types/song';
import { MUSICAL_KEYS } from '../lib/musicUtils';
import { getPurposeMeta } from '../lib/solfaRules';

interface SongbookViewProps {
  songs: Song[];
  activeSongId: string;
  onOpenSong: (songId: string) => void;
  onDuplicateSong: (songId: string) => void;
  onDeleteSong: (songId: string) => void;
  onExportSong: (songId: string) => void;
  onCreateBlank: () => void;
}

const SOURCE_LABELS: Record<Song['source'], string> = {
  manual: 'Written',
  voice: 'Voice Scan',
  scan: 'Image Align',
  sample: 'Sample Score',
};

export function SongbookView({
  songs,
  activeSongId,
  onOpenSong,
  onDuplicateSong,
  onDeleteSong,
  onExportSong,
  onCreateBlank,
}: SongbookViewProps) {
  const [query, setQuery] = useState('');
  const [keyFilter, setKeyFilter] = useState('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return songs.filter((song) => {
      if (keyFilter !== 'All' && song.key !== keyFilter) return false;
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        song.composer.toLowerCase().includes(q) ||
        song.style.toLowerCase().includes(q) ||
        song.sections.some((sec) =>
          sec.lines.some((ln) => ln.lyrics.toLowerCase().includes(q))
        )
      );
    });
  }, [songs, query, keyFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#141416]">
            Songbook
          </h1>
          <p className="mt-1.5 text-sm text-stone-600 max-w-xl">
            Every script you compose, sing, or scan is saved automatically on this device and ready to export as PDF, Word, or ABC sheet music.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateBlank}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Script
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title, lyric line, or style..."
            className="w-full rounded-lg border border-stone-200 bg-white pl-9 pr-3.5 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <select
          aria-label="Filter by musical key"
          value={keyFilter}
          onChange={(e) => setKeyFilter(e.target.value)}
          className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          <option value="All">All Keys</option>
          {MUSICAL_KEYS.map((k) => (
            <option key={k} value={k}>
              Doh is {k}
            </option>
          ))}
        </select>

        <span className="text-xs text-stone-500 tabular-nums ml-auto">
          {filtered.length} {filtered.length === 1 ? 'script' : 'scripts'}
        </span>
      </div>

      {/* Song Rows */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white p-12 text-center space-y-2">
          <p className="font-display text-xl text-[#141416]">No matching scripts found</p>
          <p className="text-sm text-stone-500">
            Try clearing your search filter or start a new tailored script.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-stone-200 bg-white divide-y divide-stone-200 overflow-hidden">
          {filtered.map((song) => {
            const isActive = song.id === activeSongId;
            const purposeMeta = getPurposeMeta(song.purpose);
            const firstLyric =
              song.sections.find((s) => s.lines.some((l) => l.lyrics.trim()))?.lines.find((l) =>
                l.lyrics.trim()
              )?.lyrics || '';

            return (
              <div
                key={song.id}
                className={`p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${
                  isActive ? 'bg-blue-50/40' : 'hover:bg-stone-50/80'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenSong(song.id)}
                      className="font-display text-xl font-semibold text-[#141416] hover:text-blue-700 transition-colors text-left cursor-pointer"
                    >
                      {song.title || 'Untitled Song'}
                    </button>
                    {isActive && (
                      <span className="text-xs font-medium text-blue-700">Open in Studio</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-stone-500 tabular-nums">
                    <span>{purposeMeta.shortLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{SOURCE_LABELS[song.source]}</span>
                    <span aria-hidden="true">·</span>
                    <span>Doh is {song.key}</span>
                    <span aria-hidden="true">·</span>
                    <span>{song.timeSignature}</span>
                    <span aria-hidden="true">·</span>
                    <span>{song.tempo} BPM</span>
                    <span aria-hidden="true">·</span>
                    <span>{song.style}</span>
                    <span aria-hidden="true">·</span>
                    <span>{song.sections.length} {song.sections.length === 1 ? 'section' : 'sections'}</span>
                  </div>
                  {firstLyric && (
                    <p className="text-sm text-stone-600 truncate max-w-2xl">{firstLyric}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenSong(song.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 bg-white text-[#141416] hover:border-blue-600 hover:text-blue-700 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Open
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onExportSong(song.id)}
                    aria-label={`Export ${song.title}`}
                    title="Export Score"
                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-stone-500 hover:text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateSong(song.id)}
                    aria-label={`Duplicate ${song.title}`}
                    title="Duplicate"
                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>

                  {confirmDeleteId === song.id ? (
                    <div className="flex items-center gap-1 ml-1">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSong(song.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 text-xs text-stone-600 hover:text-stone-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(song.id)}
                      aria-label={`Delete ${song.title}`}
                      title="Delete"
                      className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
