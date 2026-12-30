import { memo, useEffect, useRef, useState } from 'react';
import abcjs, { type CreateSynthInstance, type TuneObject } from 'abcjs';
import { Play, Square, Minus, Plus, RotateCcw } from 'lucide-react';
import type { Song } from '../types/song';
import { transposeKeyName } from '../lib/musicUtils';
import {
  DEFAULT_ENSEMBLE_LAYERS,
  playKeyReferenceChord,
  playSongOffline,
  type EnsembleLayers,
  type PlaybackHandle,
  type PlaybackProgress,
} from '../lib/solfaToAbc';

interface StaffNotationViewerProps {
  abc: string;
  baseKey: string;
  transpose: number;
  song?: Song;
  layers?: EnsembleLayers;
  onLayersChange?: (next: EnsembleLayers) => void;
  onTransposeChange?: (next: number) => void;
  showControls?: boolean;
  compact?: boolean;
}

export const StaffNotationViewer = memo(function StaffNotationViewer({
  abc,
  baseKey,
  transpose,
  song,
  layers,
  onLayersChange,
  onTransposeChange,
  showControls = true,
  compact = false,
}: StaffNotationViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const visualObjRef = useRef<TuneObject | null>(null);
  const synthRef = useRef<CreateSynthInstance | null>(null);
  const offlineHandleRef = useRef<PlaybackHandle | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const playbackTimerRef = useRef<number | null>(null);

  const [renderError, setRenderError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [liveProgress, setLiveProgress] = useState<PlaybackProgress | null>(null);
  const [localLayers, setLocalLayers] = useState<EnsembleLayers>(DEFAULT_ENSEMBLE_LAYERS);

  const activeLayers = layers ?? localLayers;
  const setLayer = (key: keyof EnsembleLayers) => {
    stopAllAudio();
    const next = { ...activeLayers, [key]: !activeLayers[key] };
    if (onLayersChange) {
      onLayersChange(next);
    } else {
      setLocalLayers(next);
    }
  };

  const displayKey = transposeKeyName(baseKey, transpose);

  const isPlayingRef = useRef(false);
  const renderTimerRef = useRef<number | null>(null);
  const hasRenderedOnceRef = useRef(false);
  const lastLayoutKeyRef = useRef(`${transpose}|${compact}`);

  const stopAllAudio = () => {
    if (playbackTimerRef.current !== null) {
      window.clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    if (synthRef.current) {
      try {
        synthRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
    if (offlineHandleRef.current) {
      offlineHandleRef.current.stop();
      offlineHandleRef.current = null;
    }
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      setLiveProgress(null);
    }
  };

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const layoutKey = `${transpose}|${compact}`;
    const immediate = !hasRenderedOnceRef.current || lastLayoutKeyRef.current !== layoutKey;
    lastLayoutKeyRef.current = layoutKey;

    const runRender = () => {
      if (isPlayingRef.current) {
        stopAllAudio();
      }
      try {
        setRenderError(null);
        const rendered = abcjs.renderAbc(el, abc, {
          responsive: 'resize',
          add_classes: true,
          visualTranspose: transpose,
          staffwidth: compact ? 680 : 820,
          scale: compact ? 1.0 : 1.12,
          paddingtop: 16,
          paddingbottom: 16,
          paddingleft: 12,
          paddingright: 12,
          format: {
            titlefont: 'Fraunces 22 bold',
            composerfont: 'Plus Jakarta Sans 13',
            vocalfont: 'Plus Jakarta Sans 13',
            annotationfont: 'IBM Plex Mono 13 bold',
            gchordfont: 'IBM Plex Mono 13 bold',
            partsfont: 'Fraunces 15 bold',
            voicefont: 'Plus Jakarta Sans 13 bold',
          },
        });
        visualObjRef.current = rendered?.[0] ?? null;
        hasRenderedOnceRef.current = true;
      } catch {
        visualObjRef.current = null;
        setRenderError('Staff notation could not be engraved from the current ABC text. Check barlines or click Polish.');
      }
    };

    if (renderTimerRef.current !== null) {
      window.clearTimeout(renderTimerRef.current);
      renderTimerRef.current = null;
    }

    if (immediate) {
      runRender();
    } else {
      renderTimerRef.current = window.setTimeout(runRender, 140);
    }

    return () => {
      if (renderTimerRef.current !== null) {
        window.clearTimeout(renderTimerRef.current);
        renderTimerRef.current = null;
      }
    };
  }, [abc, transpose, compact]);

  useEffect(() => {
    return () => {
      stopAllAudio();
      if (audioCtxRef.current) {
        try {
          void audioCtxRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handleTranspose = (next: number) => {
    if (!onTransposeChange) return;
    stopAllAudio();
    onTransposeChange(next);
    playKeyReferenceChord(transposeKeyName(baseKey, next));
  };

  const startEnsemblePlayback = () => {
    if (!song) return false;
    setAudioError(null);
    if (!activeLayers.vocals && !activeLayers.piano && !activeLayers.strings) {
      setAudioError('Turn on at least one sound layer (Vocals, Piano, or Strings) to play.');
      return true;
    }
    setIsPlaying(true);
    offlineHandleRef.current = playSongOffline(
      song,
      transpose,
      () => {
        offlineHandleRef.current = null;
        setIsPlaying(false);
        setLiveProgress(null);
      },
      activeLayers,
      song.arrangement,
      setLiveProgress
    );
    return true;
  };

  const handleTogglePlay = async () => {
    setAudioError(null);
    if (isPlaying) {
      stopAllAudio();
      return;
    }

    // Play full ensemble (Vocals/SATB + Piano + Strings) instantaneously when song data is present
    if (song) {
      startEnsemblePlayback();
      return;
    }

    const visualObj = visualObjRef.current;
    if (!visualObj) {
      setAudioError('No valid notation is available to play right now.');
      return;
    }

    if (!abcjs.synth.supportsAudio()) {
      setAudioError('Your browser does not support Web Audio playback.');
      return;
    }

    try {
      setIsLoadingAudio(true);
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        await audioCtxRef.current.resume();
      }

      const midiBuffer = new abcjs.synth.CreateSynth();
      synthRef.current = midiBuffer;
      await midiBuffer.init({
        audioContext: audioCtxRef.current,
        visualObj,
        options: {
          chordsOff: false,
          midiTranspose: transpose,
        },
      });
      const primed = await midiBuffer.prime();
      setIsPlaying(true);
      midiBuffer.start();

      const durationMs = Math.max(1500, Math.ceil((primed?.duration || 8) * 1000) + 300);
      playbackTimerRef.current = window.setTimeout(() => {
        setIsPlaying(false);
      }, durationMs);
    } catch {
      setAudioError('Playback needs an audio sample connection right now. You can still hear the key chord when transposing and export the score.');
      setIsPlaying(false);
    } finally {
      setIsLoadingAudio(false);
    }
  };

  return (
    <div className="space-y-3">
      {showControls && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-3 no-print">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={isLoadingAudio}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPlaying
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#141416] text-white hover:bg-[#27272A]'
              }`}
            >
              {isPlaying ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {isLoadingAudio ? 'Preparing Audio...' : song ? 'Play All' : 'Play Melody'}
                </>
              )}
            </button>

            {song && (
              <div className="flex items-center gap-1" role="group" aria-label="Ensemble sound layers">
                {(
                  [
                    { key: 'vocals', label: 'Vocals' },
                    { key: 'piano', label: 'Piano' },
                    { key: 'strings', label: 'Strings' },
                  ] as const
                ).map((item) => {
                  const enabled = activeLayers[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setLayer(item.key)}
                      aria-pressed={enabled}
                      className={`px-3 py-1.5 text-sm font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                        enabled
                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                          : 'border-stone-300 bg-white text-stone-600 hover:text-[#141416]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => playKeyReferenceChord(displayKey)}
              className="text-sm font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
              title="Hear tonic chord for this key"
            >
              Doh is {displayKey}
            </button>
            {transpose !== 0 && (
              <span className="text-sm text-stone-700 tabular-nums whitespace-nowrap">
                ({transpose > 0 ? `+${transpose}` : transpose})
              </span>
            )}
          </div>

          {onTransposeChange && (
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-stone-700 mr-1 whitespace-nowrap">Transpose</span>
              <button
                type="button"
                aria-label="Transpose down one semitone"
                onClick={() => handleTranspose(Math.max(-12, transpose - 1))}
                className="w-9 h-9 inline-flex items-center justify-center rounded-md border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 transition-colors cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-9 text-center text-sm font-mono font-medium tabular-nums text-[#141416]">
                {transpose > 0 ? `+${transpose}` : transpose}
              </span>
              <button
                type="button"
                aria-label="Transpose up one semitone"
                onClick={() => handleTranspose(Math.min(12, transpose + 1))}
                className="w-9 h-9 inline-flex items-center justify-center rounded-md border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
              {transpose !== 0 && (
                <button
                  type="button"
                  aria-label="Reset transposition"
                  onClick={() => handleTranspose(0)}
                  className="ml-1 w-9 h-9 inline-flex items-center justify-center rounded-md text-stone-700 hover:text-[#141416] hover:bg-stone-100 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {liveProgress && isPlaying && (
        <div
          className="flex items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-sm text-blue-950 no-print"
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-blue-600 animate-pulse" aria-hidden="true" />
            <span className="font-medium">{liveProgress.label}</span>
            <span className="text-blue-800 tabular-nums">
              Bar {liveProgress.barNumber} / {liveProgress.totalBars}
            </span>
          </div>
          <span className="font-mono font-semibold text-blue-800">{liveProgress.noteText || '·'}</span>
        </div>
      )}

      {audioError && (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3.5 py-2.5 no-print">
          {audioError}
        </p>
      )}

      {renderError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {renderError}
        </div>
      ) : (
        <div
          ref={containerRef}
          className="staff-score-container w-full overflow-x-auto bg-white"
        />
      )}
    </div>
  );
});
