import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Upload,
  Wand2,
  ArrowRight,
  Plus,
  Volume2,
  Trash2,
  Cpu,
} from 'lucide-react';
import type {
  PitchAnalysisSummary,
  ScriptPurpose,
  Song,
  VoiceTranscriptionResponse,
} from '../types/song';
import {
  MUSICAL_KEYS,
  SONG_STYLES,
  TIME_SIGNATURES,
  TIME_SIGNATURE_LABELS,
  blobToBase64,
  convertAudioBlobToWav16k,
  formatDuration,
  hydrateSong,
  normalizeAudioMime,
} from '../lib/musicUtils';
import { StaffNotationViewer } from './StaffNotationViewer';
import { compileSongToAbc } from '../lib/solfaToAbc';
import {
  analyzeAudioPitchOffline,
  sanitizeSolfaLineToCurwen,
  transcribeAudioOffline,
} from '../lib/offlineTranscriber';

interface VoiceScanViewProps {
  currentSongTitle: string;
  onUseSong: (song: Song) => void;
  onAppendSections: (song: Song) => void;
}

type CaptureMode = 'sing' | 'speak' | 'hum';

export function VoiceScanView({
  currentSongTitle,
  onUseSong,
  onAppendSections,
}: VoiceScanViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [mode, setMode] = useState<CaptureMode>('sing');
  const [preferredKey, setPreferredKey] = useState('Auto');
  const [timeSignature, setTimeSignature] = useState('Auto');
  const [style, setStyle] = useState('Gospel');
  const [purpose, setPurpose] = useState<ScriptPurpose>('solo');
  const [lyricsHint, setLyricsHint] = useState('');

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioName, setAudioName] = useState<string>('');
  const [audioMime, setAudioMime] = useState<string>('audio/webm');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isOfflineAnalyzing, setIsOfflineAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [result, setResult] = useState<{
    rawTranscript: string;
    phrasingNotes: string[];
    pitchAnalysis?: PitchAnalysisSummary;
    song: Song;
  } | null>(null);
  const [previewTranspose, setPreviewTranspose] = useState(0);
  // Default Sol-fa BELOW staff so chords stay cleanly at the TOP and pure Sol-fa stays down below
  const [staffSolfaPos, setStaffSolfaPos] = useState<'above' | 'below'>('below');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordSecondsRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanupRecordingHandles = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupRecordingHandles();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const drawIdleWaveform = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = '#d6d3d1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();
  };

  useEffect(() => {
    if (!isRecording) {
      drawIdleWaveform();
    }
  }, [isRecording]);

  const startRecording = async () => {
    setErrorMessage(null);
    setResult(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMessage(
        'Live microphone recording is not available in this browser. You can upload an audio file instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 32000,
      };
      if (supportedType) {
        recorderOptions.mimeType = supportedType;
      }
      const recorder = new MediaRecorder(stream, recorderOptions);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = normalizeAudioMime(recorder.mimeType || supportedType || 'audio/webm');
        const blob = new Blob(chunksRef.current, { type: mime });
        cleanupRecordingHandles();
        setIsRecording(false);
        if (blob.size < 256) {
          setErrorMessage(
            'The recording was empty or too short. Please hold recording for at least 1–2 seconds and try again.'
          );
          return;
        }
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioBlob(blob);
        setAudioMime(mime);
        setAudioName(`Voice take (${formatDuration(recordSecondsRef.current)})`);
        setAudioUrl(URL.createObjectURL(blob));
      };

      recorder.start(200);
      setIsRecording(true);
      recordSecondsRef.current = 0;
      setRecordSeconds(0);

      timerRef.current = window.setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
      }, 1000);

      // Live Web Audio level bars visualizer
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const draw = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const c = canvas.getContext('2d');
        if (!c) return;
        analyser.getByteFrequencyData(dataArray);
        const { width, height } = canvas;
        c.clearRect(0, 0, width, height);

        const bars = 42;
        const barWidth = Math.max(3, Math.floor(width / bars) - 4);
        const step = Math.max(1, Math.floor(dataArray.length / bars));

        for (let i = 0; i < bars; i++) {
          const val = dataArray[i * step] / 255;
          const barH = Math.max(4, Math.round(val * (height - 12)));
          const x = i * (barWidth + 4) + 2;
          const y = (height - barH) / 2;
          c.fillStyle = val > 0.45 ? '#1D4ED8' : '#94A3B8';
          c.beginPath();
          c.roundRect(x, y, barWidth, barH, 2);
          c.fill();
        }
        rafRef.current = requestAnimationFrame(draw);
      };
      draw();
    } catch {
      cleanupRecordingHandles();
      setIsRecording(false);
      setErrorMessage(
        'Microphone access was denied or unavailable. Please allow microphone permissions or upload a voice recording file.'
      );
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      cleanupRecordingHandles();
      setIsRecording(false);
    }
  };

  const handleUploadFile = (file: File | null) => {
    if (!file) return;
    if (file.size === 0) {
      setErrorMessage(`"${file.name}" is empty (0 bytes). Please choose a valid audio file.`);
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setErrorMessage('That audio file is larger than 20 MB. Please trim it or upload a shorter clip.');
      return;
    }
    setErrorMessage(null);
    setResult(null);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(file);
    setAudioMime(normalizeAudioMime(file.type, file.name));
    setAudioName(file.name);
    setAudioUrl(URL.createObjectURL(file));
  };

  const handleClearAudio = () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(null);
    setAudioUrl(null);
    setAudioName('');
    setRecordSeconds(0);
    setResult(null);
  };

  const handleAnalyzeAudio = async () => {
    if (!audioBlob) {
      setErrorMessage('Record your voice or upload an audio file first.');
      return;
    }

    setErrorMessage(null);
    setEngineNote(null);
    setIsAnalyzing(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 75000);

    try {
      // Gather a compact acoustic hint (rough key, tempo, ending pitch) so Gemini has extra grounding
      // while listening directly to your full voice recording with its own musical ear.
      let measuredAnalysis: PitchAnalysisSummary | undefined;
      let pitchFingerprint: Record<string, unknown> | undefined;
      try {
        const dsp = await analyzeAudioPitchOffline(audioBlob, {
          preferredKey,
          timeSignature,
        });
        const events = dsp.pitchAnalysis.noteEvents;
        const lastEv = events.length > 0 ? events[events.length - 1] : undefined;
        measuredAnalysis = { ...dsp.pitchAnalysis, source: 'hybrid-online' };
        pitchFingerprint = {
          detectedKey: dsp.pitchAnalysis.detectedKey,
          mode: dsp.pitchAnalysis.mode,
          tempoBpm: dsp.pitchAnalysis.tempoBpm,
          endingNote: lastEv ? lastEv.solfa : undefined,
          chromaticNotes: dsp.pitchAnalysis.chromaticNotes,
        };
      } catch {
        // Proceed with raw audio directly if clip is speech-only or very soft
      }

      // Skip WAV inflation for already-compact MP3/M4A/OGG uploads;
      // only convert browser WebM/raw captures to 16 kHz mono WAV so headers are always valid.
      const normalizedMime = normalizeAudioMime(audioMime, audioName);
      const isAlreadyCompact =
        ['audio/mpeg', 'audio/mp3', 'audio/m4a', 'audio/aac', 'audio/ogg', 'audio/flac'].includes(
          normalizedMime
        ) && audioBlob.size <= 5 * 1024 * 1024;
      const normalizedWav = isAlreadyCompact ? null : await convertAudioBlobToWav16k(audioBlob);
      const payloadBlob = normalizedWav?.blob || audioBlob;
      const payloadMime = normalizedWav?.mimeType || normalizedMime;
      const base64 = await blobToBase64(payloadBlob);

      const response = await fetch('/api/songs/transcribe-voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: payloadMime,
          mode,
          preferredKey,
          timeSignature,
          style,
          purpose,
          lyricsHint: lyricsHint.trim() || undefined,
          pitchFingerprint,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          `The server returned an unexpected response (${response.status}).`
        );
      }

      const data = (await response.json()) as VoiceTranscriptionResponse & {
        error?: string;
        engineUsed?: string;
        usedFallback?: boolean;
        pitchCheck?: {
          detectedKey?: string;
          mode?: 'Major' | 'Minor';
          keyFeedback?: string;
        };
        gameAnalysis?: {
          detectedKey: string;
          mode: 'Major' | 'Minor';
          keyConfidencePct: number;
          tempoBpm: number;
          tuningAccuracyPct: number;
          avgCentsOffset: number;
          noteCount: number;
          repeatedNoteCount: number;
          chromaticNotes: string[];
          endingSolfa: string;
          endingIsChromatic: boolean;
          processingMs: number;
          model: string;
        };
      };
      if (!response.ok) {
        throw new Error(data.error || 'Voice transcription could not be completed.');
      }

      const hydrated = hydrateSong(
        {
          ...data.song,
          rawTranscript: data.rawTranscript,
        },
        'voice'
      );

      // Final client-side pure Curwen Sol-fa guard & instant local ABC staff engraving
      // (Chords on TOP, pure Sol-fa cleanly BELOW the staff by default)
      const sanitizedSong: Song = {
        ...hydrated,
        sections: hydrated.sections.map((sec) => ({
          ...sec,
          lines: sec.lines.map((ln) => ({
            ...ln,
            solfa: sanitizeSolfaLineToCurwen(ln.solfa, hydrated.key),
            parts: ln.parts
              ? {
                  ...ln.parts,
                  S: ln.parts.S ? sanitizeSolfaLineToCurwen(ln.parts.S, hydrated.key) : '',
                  A: ln.parts.A ? sanitizeSolfaLineToCurwen(ln.parts.A, hydrated.key) : '',
                  T: ln.parts.T ? sanitizeSolfaLineToCurwen(ln.parts.T, hydrated.key) : '',
                  B: ln.parts.B ? sanitizeSolfaLineToCurwen(ln.parts.B, hydrated.key) : '',
                }
              : undefined,
          })),
        })),
      };
      sanitizedSong.abc = compileSongToAbc(sanitizedSong, {
        solfaPosition: staffSolfaPos,
        multiVoiceSatb: purpose === 'choir-satb' || purpose === 'hymn',
      });

      const mergedPitch: PitchAnalysisSummary | undefined = data.gameAnalysis
        ? {
            detectedKey: data.gameAnalysis.detectedKey || sanitizedSong.key,
            mode: data.gameAnalysis.mode,
            keyConfidencePct: data.gameAnalysis.keyConfidencePct,
            tempoBpm: data.gameAnalysis.tempoBpm || sanitizedSong.tempo,
            tuningAccuracyPct: data.gameAnalysis.tuningAccuracyPct,
            avgCentsOffset: data.gameAnalysis.avgCentsOffset,
            noteCount: data.gameAnalysis.noteCount,
            repeatedNoteCount: data.gameAnalysis.repeatedNoteCount,
            chromaticNotes: data.gameAnalysis.chromaticNotes,
            keyFeedback:
              data.pitchCheck?.keyFeedback ||
              `GAME measured ${data.gameAnalysis.noteCount} notes in ${data.gameAnalysis.detectedKey} (${data.gameAnalysis.mode}) · final note: ${data.gameAnalysis.endingSolfa}${
                data.gameAnalysis.endingIsChromatic ? ' (minor/chromatic ending kept)' : ''
              }.`,
            driftNotes: measuredAnalysis?.driftNotes || [],
            noteEvents: measuredAnalysis?.noteEvents || [],
            source: 'hybrid-online',
          }
        : measuredAnalysis
        ? {
            ...measuredAnalysis,
            detectedKey: data.pitchCheck?.detectedKey || sanitizedSong.key || measuredAnalysis.detectedKey,
            mode:
              data.pitchCheck?.mode ||
              (sanitizedSong.key.endsWith('m') ? 'Minor' : measuredAnalysis.mode),
            keyFeedback: data.pitchCheck?.keyFeedback || measuredAnalysis.keyFeedback,
          }
        : undefined;

      setResult({
        rawTranscript: data.rawTranscript,
        phrasingNotes: Array.isArray(data.phrasingNotes) ? data.phrasingNotes : [],
        pitchAnalysis: mergedPitch,
        song: sanitizedSong,
      });
      if (data.engineUsed) {
        setEngineNote(
          data.gameAnalysis
            ? `Measured with OpenVPI GAME (${data.gameAnalysis.noteCount} notes, ending: ${data.gameAnalysis.endingSolfa}) + ${data.engineUsed.replace(/^GAME \+ /, '')}. Chords on top, pure Sol-fa below.`
            : `Transcribed directly with ${data.engineUsed}${data.usedFallback ? ' (backup)' : ''}. Chords sit at the top; pure Sol-fa sits below the staff.`
        );
      }
      setPreviewTranspose(0);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMessage(
          'Online transcription took too long. Please try again, or use Offline Pitch Scan manually below.'
        );
      } else if (err instanceof TypeError && /fetch/i.test(err.message)) {
        setErrorMessage(
          'Could not reach the online transcription service. You can retry or tap Offline Pitch Scan below.'
        );
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Could not analyze the audio recording.'
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsAnalyzing(false);
    }
  };

  const handleOfflineAnalyze = async () => {
    if (!audioBlob) {
      setErrorMessage('Record your voice or upload an audio file first.');
      return;
    }
    setErrorMessage(null);
    setEngineNote(null);
    setIsOfflineAnalyzing(true);
    try {
      const offline = await transcribeAudioOffline(audioBlob, {
        preferredKey,
        timeSignature,
        style,
        purpose,
        lyricsHint,
      });
      offline.song.abc = compileSongToAbc(offline.song, {
        solfaPosition: staffSolfaPos,
        multiVoiceSatb: purpose === 'choir-satb' || purpose === 'hymn',
      });
      setResult(offline);
      setEngineNote('Transcribed directly on your device (Offline Pitch Scan backup).');
      setPreviewTranspose(0);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Offline pitch detection could not read this audio clip.'
      );
    } finally {
      setIsOfflineAnalyzing(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Split Editorial Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-center space-y-3 py-2">
          <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#141416] text-balance">
            Sing, hum, or speak your song idea
          </h1>
          <p className="text-sm md:text-base text-stone-600 leading-relaxed max-w-2xl">
            SolfaCraft listens to your voice, recognizes every word and melodic contour, places punctuation where natural breaths and cadences belong, and writes out aligned Tonic Sol-fa and Staff Notation.
          </p>
        </div>

        <div className="lg:col-span-5 relative rounded-xl overflow-hidden border border-stone-200 min-h-[180px] bg-stone-200">
          {!heroImgFailed ? (
            <img
              src="/src/assets/images/vocal_studio_mic_1798471863639.jpg"
              alt="Studio condenser microphone in a quiet songwriting room"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-stone-200 to-stone-300 text-stone-600 p-6">
              <Mic className="w-8 h-8 mb-2" />
              <span className="text-xs font-medium">Vocal Capture Room</span>
            </div>
          )}
        </div>
      </section>

      {/* Recording & Settings Card */}
      <section className="rounded-xl border border-stone-200 bg-white p-6 md:p-8 space-y-6">
        {/* Capture Mode Segmented Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-5">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-stone-100">
            {(
              [
                { id: 'sing', label: 'Sing Melody & Lyrics' },
                { id: 'speak', label: 'Speak Lyrics' },
                { id: 'hum', label: 'Hum Melody Only' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === item.id
                    ? 'bg-white text-[#141416] shadow-xs'
                    : 'text-stone-600 hover:text-[#141416]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-stone-500">
            Supports MP3, WAV, M4A, WEBM, and OGG
          </span>
        </div>

        {/* Live Waveform & Controls */}
        <div className="space-y-5">
          <div className="rounded-lg border border-stone-200 bg-stone-50 px-4 py-5 flex flex-col items-center gap-4">
            <canvas
              ref={canvasRef}
              width={640}
              height={76}
              className="w-full max-w-2xl h-[76px]"
            />

            <div className="flex flex-wrap items-center justify-center gap-3">
              {!isRecording ? (
                <button
                  type="button"
                  onClick={startRecording}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Mic className="w-4 h-4" />
                  Start Recording
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-4 h-4 fill-current" />
                  Stop Recording · <span className="tabular-nums">{formatDuration(recordSeconds)}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isRecording}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Upload Audio File
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  handleUploadFile(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
            </div>

            {audioUrl && !isRecording && (
              <div className="w-full max-w-2xl flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white px-4 py-3">
                <Volume2 className="w-4 h-4 text-blue-700 shrink-0" />
                <div className="flex-1 min-w-[200px]">
                  <p className="text-xs font-medium text-stone-700 mb-1 truncate">{audioName}</p>
                  <audio controls src={audioUrl} className="w-full h-8" />
                </div>
                <button
                  type="button"
                  onClick={handleClearAudio}
                  aria-label="Clear audio clip"
                  className="w-8 h-8 inline-flex items-center justify-center rounded-md text-stone-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Musical Target Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-600">Arrangement</span>
              <select
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as ScriptPurpose)}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="solo">Solo / Lead Sheet</option>
                <option value="choir-satb">Choir (SATB)</option>
                <option value="hymn">Hymn</option>
                <option value="duet-trio">Duet / Trio</option>
                <option value="worship-band">Worship Band</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-600">Target Key</span>
              <select
                value={preferredKey}
                onChange={(e) => setPreferredKey(e.target.value)}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="Auto">Auto-detect key</option>
                {MUSICAL_KEYS.map((k) => (
                  <option key={k} value={k}>
                    Key of {k}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-600">Time Signature</span>
              <select
                value={timeSignature}
                onChange={(e) => setTimeSignature(e.target.value)}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="Auto">Auto-detect meter</option>
                {TIME_SIGNATURES.map((ts) => (
                  <option key={ts} value={ts}>
                    {TIME_SIGNATURE_LABELS[ts] || ts}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-stone-600">Musical Style</span>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {SONG_STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-stone-600">
              Optional context (language, dialect, or tricky words)
            </span>
            <input
              type="text"
              value={lyricsHint}
              onChange={(e) => setLyricsHint(e.target.value)}
              placeholder="e.g. 'Slow worship chorus', names, or non-English phrases to spell accurately"
              className="w-full rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </label>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={handleOfflineAnalyze}
              disabled={!audioBlob || isAnalyzing || isOfflineAnalyzing || isRecording}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              title="Detect sung/hummed notes straight inside your browser with zero online AI wait"
            >
              <Cpu className="w-4 h-4 text-blue-700" />
              {isOfflineAnalyzing ? 'Scanning Pitch Offline...' : 'Offline Pitch Scan'}
            </button>
            <button
              type="button"
              onClick={handleAnalyzeAudio}
              disabled={!audioBlob || isAnalyzing || isOfflineAnalyzing || isRecording}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="w-4 h-4" />
              {isAnalyzing ? 'Transcribing & Notating...' : 'Transcribe to Sol-fa & Staff'}
            </button>
          </div>
        </div>

        {errorMessage && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex flex-wrap items-center justify-between gap-3">
            <span>{errorMessage}</span>
            {audioBlob && !isOfflineAnalyzing && (
              <button
                type="button"
                onClick={handleOfflineAnalyze}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white border border-red-200 text-red-900 hover:bg-red-100/60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Cpu className="w-3.5 h-3.5" />
                Run Offline Pitch Scan
              </button>
            )}
          </div>
        )}

        {engineNote && !errorMessage && (
          <p className="text-sm text-stone-700 bg-stone-50 border border-stone-200 rounded-md px-3.5 py-2">
            {engineNote}
          </p>
        )}
      </section>

      {/* Transcription & Notation Result */}
      {result && (
        <section className="rounded-xl border border-stone-200 bg-white p-6 md:p-8 space-y-7">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
            <div>
              <h2 className="font-display text-2xl md:text-3xl font-semibold text-[#141416]">
                {result.song.title}
              </h2>
              <p className="mt-1 text-xs text-stone-500 tabular-nums">
                Key of {result.song.key} · {result.song.timeSignature} · {result.song.tempo} BPM ·{' '}
                {result.song.style}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onAppendSections(result.song)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Append to &ldquo;{currentSongTitle}&rdquo;
              </button>
              <button
                type="button"
                onClick={() => onUseSong(result.song)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                Open in Studio
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {result.pitchAnalysis && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#141416]">
                  Key, Pitch &amp; Tuning Check
                </h3>
                <span className="text-xs font-semibold text-blue-800">
                  {result.pitchAnalysis.source === 'hybrid-online'
                    ? 'OpenVPI GAME + Gemini 3.5 Flash Lite'
                    : 'Offline YIN Pitch Engine'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-md bg-white border border-stone-200 px-3 py-2">
                  <div className="text-xs text-stone-600">Current Key (Doh)</div>
                  <div className="text-lg font-bold text-[#141416]">
                    {result.pitchAnalysis.detectedKey}{' '}
                    <span className="text-sm font-medium text-stone-700">
                      {result.pitchAnalysis.mode}
                    </span>
                  </div>
                </div>
                <div className="rounded-md bg-white border border-stone-200 px-3 py-2">
                  <div className="text-xs text-stone-600">Tuning Accuracy</div>
                  <div className="text-lg font-bold text-blue-800 tabular-nums">
                    {result.pitchAnalysis.tuningAccuracyPct}%
                  </div>
                </div>
                <div className="rounded-md bg-white border border-stone-200 px-3 py-2">
                  <div className="text-xs text-stone-600">Tempo</div>
                  <div className="text-lg font-bold text-[#141416] tabular-nums">
                    {result.pitchAnalysis.tempoBpm} BPM
                  </div>
                </div>
                <div className="rounded-md bg-white border border-stone-200 px-3 py-2">
                  <div className="text-xs text-stone-600">Notes Detected</div>
                  <div className="text-lg font-bold text-[#141416] tabular-nums">
                    {result.pitchAnalysis.noteCount}
                    {result.pitchAnalysis.repeatedNoteCount > 0 && (
                      <span className="ml-1.5 text-xs font-medium text-stone-600">
                        ({result.pitchAnalysis.repeatedNoteCount} repeated)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <p className="text-sm text-stone-800">{result.pitchAnalysis.keyFeedback}</p>

              {(result.pitchAnalysis.chromaticNotes.length > 0 ||
                result.pitchAnalysis.driftNotes.length > 0) && (
                <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-sm text-stone-800 pt-1 border-t border-blue-100">
                  {result.pitchAnalysis.chromaticNotes.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#141416]">Minor / Chromatic: </span>
                      <span className="font-mono font-bold text-blue-800">
                        {result.pitchAnalysis.chromaticNotes.join(', ')}
                      </span>
                    </div>
                  )}
                  {result.pitchAnalysis.driftNotes.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#141416]">Pitch drift check: </span>
                      <span className="font-mono text-stone-700">
                        {result.pitchAnalysis.driftNotes.join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold tracking-wide text-stone-800 uppercase">
                Recognized Voice Transcript
              </h3>
              <p className="rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm text-stone-800 whitespace-pre-wrap leading-relaxed min-h-[100px]">
                {result.rawTranscript || 'Melodic take (no spoken lyrics detected).'}
              </p>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold tracking-wide text-stone-800 uppercase">
                Pitch, Timing &amp; Phrasing Notes
              </h3>
              <ul className="rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm text-stone-800 space-y-1.5 list-disc list-inside min-h-[100px]">
                {result.phrasingNotes.length > 0 ? (
                  result.phrasingNotes.map((n, idx) => <li key={idx}>{n}</li>)
                ) : (
                  <li>Phrasing, barlines, and punctuation were aligned to natural vocal pauses.</li>
                )}
              </ul>
            </div>
          </div>

          <div className="space-y-3 border-t border-stone-200 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold tracking-wide text-stone-800 uppercase">
                Engraved Staff Notation (Chords on Top · Sol-fa Below)
              </h3>
              <div className="inline-flex rounded-md border border-stone-200 bg-stone-50 p-0.5">
                {(['above', 'below'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => {
                      setStaffSolfaPos(pos);
                      setResult((prev) =>
                        prev
                          ? {
                              ...prev,
                              song: {
                                ...prev.song,
                                abc: compileSongToAbc(prev.song, {
                                  solfaPosition: pos,
                                  multiVoiceSatb:
                                    prev.song.purpose === 'choir-satb' ||
                                    prev.song.purpose === 'hymn',
                                }),
                              },
                            }
                          : prev
                      );
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      staffSolfaPos === pos
                        ? 'bg-white text-[#141416] shadow-xs'
                        : 'text-stone-700 hover:text-[#141416]'
                    }`}
                  >
                    Sol-fa {pos === 'above' ? 'Above' : 'Below'}
                  </button>
                ))}
              </div>
            </div>
            <StaffNotationViewer
              abc={result.song.abc}
              baseKey={result.song.key}
              transpose={previewTranspose}
              onTransposeChange={setPreviewTranspose}
              song={result.song}
              compact
            />
          </div>

          <div className="space-y-5 border-t border-stone-200 pt-6">
            <h3 className="text-sm font-semibold tracking-wide text-stone-800 uppercase">
              Pure Tonic Sol-fa, Chords &amp; Lyrics
            </h3>
            {result.song.sections.map((sec) => (
              <div key={sec.id} className="space-y-2.5">
                <h4 className="font-display text-xl font-semibold text-blue-800">{sec.label}</h4>
                <div className="space-y-4">
                  {sec.lines.map((ln) => (
                    <div
                      key={ln.id}
                      className="space-y-1 rounded-lg border border-stone-200 bg-stone-50/70 px-4 py-3 overflow-x-auto"
                    >
                      {ln.chords.trim() && (
                        <div className="flex items-baseline gap-3">
                          <span className="w-16 shrink-0 text-xs font-semibold uppercase tracking-wide text-stone-600">
                            Chords
                          </span>
                          <pre className="font-mono text-sm font-semibold text-stone-800 whitespace-pre">
                            {ln.chords}
                          </pre>
                        </div>
                      )}
                      {ln.solfa.trim() && (
                        <div className="flex items-baseline gap-3">
                          <span className="w-16 shrink-0 text-xs font-semibold uppercase tracking-wide text-blue-800">
                            Sol-fa
                          </span>
                          <pre className="font-mono text-base font-bold text-blue-800 whitespace-pre">
                            {ln.solfa}
                          </pre>
                        </div>
                      )}
                      {ln.lyrics.trim() && (
                        <div className="flex items-baseline gap-3 pt-0.5">
                          <span className="w-16 shrink-0 text-xs font-semibold uppercase tracking-wide text-stone-600">
                            Lyrics
                          </span>
                          <p className="font-display text-lg text-[#141416]">{ln.lyrics}</p>
                        </div>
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
