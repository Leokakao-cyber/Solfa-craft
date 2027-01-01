import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as ort from 'onnxruntime-node';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GAME_MODEL_DIR = path.join(__dirname, 'models', 'game-int8');
const HF_BASE_URL = 'https://huggingface.co/NewComer00/GAME-quant/resolve/main/models/int8_dq/';
const REQUIRED_FILES = ['config.json', 'encoder.onnx', 'segmenter.onnx', 'estimator.onnx'];

const SAMPLE_RATE = 44100;
const TIMESTEP_SEC = 0.01;
const MAX_DURATION_SEC = 92;
const USER_MAX_DURATION_SEC = 90;
const CHUNK_SEC = 20;
const CHUNK_OVERLAP_SEC = 1.0;

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY_NAMES_MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY_NAMES_MINOR = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
const KRUMHANSL_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KRUMHANSL_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const MAJOR_SCALE_OFFSETS = new Set([0, 2, 4, 5, 7, 9, 11]);
const MINOR_SCALE_OFFSETS = new Set([0, 2, 3, 5, 7, 8, 10, 11]);
const SOLFA_UP_MAJOR = ['d', 'de', 'r', 're', 'm', 'f', 'fe', 's', 'se', 'l', 'le', 't'];
const SOLFA_DOWN_MAJOR = ['d', 'ra', 'r', 'ma', 'm', 'f', 'ba', 's', 'la', 'l', 'ta', 't'];
const SOLFA_MINOR_DOH = ['d', 'ra', 'r', 'ma', 'm', 'f', 'ba', 's', 'la', 'l', 'ta', 't'];

const KEY_TO_ROOT_PC: Record<string, { pc: number; minor: boolean }> = {
  C: { pc: 0, minor: false }, Db: { pc: 1, minor: false }, 'C#': { pc: 1, minor: false },
  D: { pc: 2, minor: false }, Eb: { pc: 3, minor: false }, 'D#': { pc: 3, minor: false },
  E: { pc: 4, minor: false }, F: { pc: 5, minor: false }, Gb: { pc: 6, minor: false },
  'F#': { pc: 6, minor: false }, G: { pc: 7, minor: false }, Ab: { pc: 8, minor: false },
  'G#': { pc: 8, minor: false }, A: { pc: 9, minor: false }, Bb: { pc: 10, minor: false },
  'A#': { pc: 10, minor: false }, B: { pc: 11, minor: false },
  Cm: { pc: 0, minor: true }, 'C#m': { pc: 1, minor: true }, Dbm: { pc: 1, minor: true },
  Dm: { pc: 2, minor: true }, Ebm: { pc: 3, minor: true }, Em: { pc: 4, minor: true },
  Fm: { pc: 5, minor: true }, 'F#m': { pc: 6, minor: true }, Gm: { pc: 7, minor: true },
  'G#m': { pc: 8, minor: true }, Am: { pc: 9, minor: true }, Bbm: { pc: 10, minor: true },
  Bm: { pc: 11, minor: true },
};

export interface GameNoteEvent {
  startSec: number;
  endSec: number;
  durationSec: number;
  midiFloat: number;
  midi: number;
  centsOffset: number;
  noteName: string;
}

export interface GameAnalysisResult {
  notes: GameNoteEvent[];
  detectedKey: string;
  mode: 'Major' | 'Minor';
  keyConfidencePct: number;
  tempoBpm: number;
  tuningAccuracyPct: number;
  avgCentsOffset: number;
  repeatedNoteCount: number;
  chromaticNotes: string[];
  endingSolfa: string;
  endingIsChromatic: boolean;
  solfaSequence: string;
  promptSummary: string;
  processingMs: number;
  durationSec: number;
  model: 'GAME-INT8 (openvpi/GAME)';
}

interface GameSessions {
  encoder: ort.InferenceSession;
  segmenter: ort.InferenceSession;
  estimator: ort.InferenceSession;
}

let cachedSessionsPromise: Promise<GameSessions> | null = null;

async function ensureModelFiles(): Promise<void> {
  if (!fs.existsSync(GAME_MODEL_DIR)) {
    fs.mkdirSync(GAME_MODEL_DIR, { recursive: true });
  }
  await Promise.all(
    REQUIRED_FILES.map(async (file) => {
      const dest = path.join(GAME_MODEL_DIR, file);
      if (fs.existsSync(dest) && fs.statSync(dest).size > 100) return;
      const res = await fetch(`${HF_BASE_URL}${file}`);
      if (!res.ok) {
        throw new Error(`Could not download GAME model file ${file} (HTTP ${res.status}).`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(dest, buf);
    })
  );
}

async function getGameSessions(): Promise<GameSessions> {
  if (!cachedSessionsPromise) {
    cachedSessionsPromise = (async () => {
      await ensureModelFiles();
      const opts: ort.InferenceSession.SessionOptions = {
        executionProviders: ['cpu'],
        graphOptimizationLevel: 'all',
      };
      const [encoder, segmenter, estimator] = await Promise.all([
        ort.InferenceSession.create(path.join(GAME_MODEL_DIR, 'encoder.onnx'), opts),
        ort.InferenceSession.create(path.join(GAME_MODEL_DIR, 'segmenter.onnx'), opts),
        ort.InferenceSession.create(path.join(GAME_MODEL_DIR, 'estimator.onnx'), opts),
      ]);
      return { encoder, segmenter, estimator };
    })().catch((err) => {
      cachedSessionsPromise = null;
      throw err;
    });
  }
  return cachedSessionsPromise;
}

function mimeToExt(mime: string): string {
  if (mime.includes('wav')) return '.wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
  if (mime.includes('m4a') || mime.includes('mp4')) return '.m4a';
  if (mime.includes('ogg') || mime.includes('opus')) return '.ogg';
  if (mime.includes('flac')) return '.flac';
  if (mime.includes('aac')) return '.aac';
  if (mime.includes('aiff')) return '.aiff';
  return '.webm';
}

/**
 * Decodes any audio buffer (WebM, MP3, M4A, WAV, OGG, FLAC, AAC) to 44.1 kHz mono Float32 PCM using ffmpeg.
 */
async function decodeAudioToFloat32Mono(audioBuf: Buffer, mimeType: string): Promise<Float32Array> {
  const id = `sc-game-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `${id}${mimeToExt(mimeType)}`);
  const tmpOut = path.join(os.tmpdir(), `${id}.f32`);
  try {
    fs.writeFileSync(tmpIn, audioBuf);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        tmpIn,
        '-t',
        String(MAX_DURATION_SEC),
        '-ac',
        '1',
        '-ar',
        String(SAMPLE_RATE),
        '-f',
        'f32le',
        tmpOut,
      ],
      { timeout: 15000 }
    );
    const raw = fs.readFileSync(tmpOut);
    const sampleCount = Math.floor(raw.byteLength / 4);
    if (sampleCount > SAMPLE_RATE * (USER_MAX_DURATION_SEC + 1.2)) {
      throw new Error(
        'Recording is over 90 seconds. Please trim your clip to 90 seconds or shorter and try again.'
      );
    }
    const floatArr = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      floatArr[i] = raw.readFloatLE(i * 4);
    }

    // Gentle peak normalization so soft singing tracks just as cleanly as loud vocals
    let maxAbs = 0;
    for (let i = 0; i < floatArr.length; i++) {
      const a = Math.abs(floatArr[i]);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs > 0.005 && maxAbs < 0.85) {
      const gain = Math.min(4.0, 0.88 / maxAbs);
      for (let i = 0; i < floatArr.length; i++) {
        floatArr[i] = Math.max(-1, Math.min(1, floatArr[i] * gain));
      }
    }
    return floatArr;
  } finally {
    try { fs.unlinkSync(tmpIn); } catch { /* ignore */ }
    try { fs.unlinkSync(tmpOut); } catch { /* ignore */ }
  }
}

async function runGameChunk(
  sessions: GameSessions,
  waveform: Float32Array,
  offsetSec: number,
  nsteps = 4
): Promise<GameNoteEvent[]> {
  const durationSec = waveform.length / SAMPLE_RATE;
  if (durationSec < 0.25) return [];

  const encOut = await sessions.encoder.run({
    waveform: new ort.Tensor('float32', waveform, [1, waveform.length]),
    duration: new ort.Tensor('float32', new Float32Array([durationSec]), [1]),
  });

  const B = encOut.x_seg.dims[0] as number;
  const T = encOut.x_seg.dims[1] as number;
  const lang = new ort.Tensor('int64', BigInt64Array.from([1n]), [1]); // en = 1
  const known = new ort.Tensor('bool', new Uint8Array(B * T), [B, T]);
  let prev: ort.Tensor = known;
  const threshold = new ort.Tensor('float32', new Float32Array([0.22]), []);
  const radius = new ort.Tensor('int64', BigInt64Array.from([2n]), []);

  for (let i = 0; i < nsteps; i++) {
    const tVal = i / nsteps;
    const segOut = await sessions.segmenter.run({
      x_seg: encOut.x_seg,
      language: lang,
      known_boundaries: known,
      prev_boundaries: prev,
      t: new ort.Tensor('float32', new Float32Array([tVal]), [1]),
      maskT: encOut.maskT,
      threshold,
      radius,
    });
    prev = segOut.boundaries;
  }

  const bdData = prev.data as Uint8Array;
  const bdIdx: number[] = [];
  for (let i = 0; i < bdData.length; i++) {
    if (bdData[i]) bdIdx.push(i);
  }
  if (bdIdx.length === 0) return [];

  // GAME estimator creates N = bdCount + 1 intervals: [0, b0], [b0, b1], ..., [bLast, T]
  const N = bdIdx.length + 1;
  const maskN = new ort.Tensor('bool', new Uint8Array(B * N).fill(1), [B, N]);
  const estOut = await sessions.estimator.run({
    x_est: encOut.x_est,
    boundaries: prev,
    maskT: encOut.maskT,
    maskN,
    threshold: new ort.Tensor('float32', new Float32Array([0.22]), []),
  });

  const presence = estOut.presence.data as Uint8Array | number[];
  const scores = estOut.scores.data as Float32Array;

  const events: GameNoteEvent[] = [];
  for (let i = 0; i < N; i++) {
    const isPresent = Number(presence[i]) > 0;
    if (!isPresent) continue;
    const startFrame = i === 0 ? 0 : bdIdx[i - 1];
    const endFrame = i < bdIdx.length ? bdIdx[i] : T;
    const durSec = (endFrame - startFrame) * TIMESTEP_SEC;
    if (durSec < 0.05) continue;

    const midiFloat = Number(scores[i]);
    if (!Number.isFinite(midiFloat) || midiFloat < 36 || midiFloat > 88) continue;
    const midi = Math.round(midiFloat);
    const centsOffset = Math.round((midiFloat - midi) * 100);
    const octave = Math.floor(midi / 12) - 1;
    const noteName = `${NOTE_NAMES[((midi % 12) + 12) % 12]}${octave}`;

    events.push({
      startSec: Number((offsetSec + startFrame * TIMESTEP_SEC).toFixed(2)),
      endSec: Number((offsetSec + endFrame * TIMESTEP_SEC).toFixed(2)),
      durationSec: Number(durSec.toFixed(2)),
      midiFloat: Number(midiFloat.toFixed(2)),
      midi,
      centsOffset,
      noteName,
    });
  }

  return events;
}

function pearsonCorr(x: number[], y: number[]): number {
  const n = x.length;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; }
  const mx = sx / n, my = sy / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx, b = y[i] - my;
    num += a * b; dx += a * a; dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? 0 : num / den;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

function detectBalancedKey(notes: GameNoteEvent[]): {
  key: string;
  rootPc: number;
  mode: 'Major' | 'Minor';
  confidencePct: number;
} {
  const hist = new Array<number>(12).fill(0);
  for (const n of notes) {
    const pc = ((n.midi % 12) + 12) % 12;
    hist[pc] += Math.max(0.08, Math.min(n.durationSec, 1.5));
  }
  const totalWeight = hist.reduce((a, b) => a + b, 0) || 1;
  const firstPc = ((notes[0].midi % 12) + 12) % 12;
  const finalPc = ((notes[notes.length - 1].midi % 12) + 12) % 12;

  let bestScore = -Infinity, secondBest = -Infinity;
  let bestTonic = 0;
  let bestMode: 'Major' | 'Minor' = 'Major';

  for (let tonic = 0; tonic < 12; tonic++) {
    const rotMaj = new Array<number>(12);
    const rotMin = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotMaj[(i + tonic) % 12] = KRUMHANSL_MAJOR[i];
      rotMin[(i + tonic) % 12] = KRUMHANSL_MINOR[i];
    }
    let majScore = pearsonCorr(hist, rotMaj) + 0.08;
    let minScore = pearsonCorr(hist, rotMin);
    if (finalPc === tonic) { majScore += 0.14; minScore += 0.11; }
    if (firstPc === tonic) { majScore += 0.05; minScore += 0.04; }

    const maj3Weight = hist[(tonic + 4) % 12] / totalWeight;
    const min3Weight = hist[(tonic + 3) % 12] / totalWeight;
    if (min3Weight > maj3Weight * 1.45 && min3Weight > 0.06) {
      minScore += 0.07;
    }

    if (majScore > bestScore) {
      secondBest = bestScore; bestScore = majScore; bestTonic = tonic; bestMode = 'Major';
    } else if (majScore > secondBest) secondBest = majScore;

    if (minScore > bestScore) {
      secondBest = bestScore; bestScore = minScore; bestTonic = tonic; bestMode = 'Minor';
    } else if (minScore > secondBest) secondBest = minScore;
  }

  const gap = Math.max(0, bestScore - Math.max(-1, secondBest));
  const confidencePct = Math.round(Math.max(50, Math.min(99, 58 + bestScore * 30 + gap * 42)));
  const key = bestMode === 'Minor' ? KEY_NAMES_MINOR[bestTonic] : KEY_NAMES_MAJOR[bestTonic];
  return { key, rootPc: bestTonic, mode: bestMode, confidencePct };
}

function chooseBalancedRootMidi(midis: number[], rootPc: number): number {
  const avg = medianOf(midis);
  let best = 48 + rootPc;
  let bestDist = Infinity;
  for (let base = 36 + rootPc; base <= 72 + rootPc; base += 12) {
    const dist = Math.abs(base + 4.5 - avg);
    if (dist < bestDist) { bestDist = dist; best = base; }
  }
  return best;
}

function midiToSolfa(
  midi: number,
  rootMidi: number,
  isMinor: boolean,
  prevMidi: number | null
): { token: string; base: string; chromatic: boolean } {
  const diff = midi - rootMidi;
  const semitone = ((diff % 12) + 12) % 12;
  const oct = Math.floor(diff / 12);
  const base = isMinor
    ? SOLFA_MINOR_DOH[semitone]
    : prevMidi === null || midi >= prevMidi
    ? SOLFA_UP_MAJOR[semitone]
    : SOLFA_DOWN_MAJOR[semitone];
  let octSuffix = '';
  if (oct > 0) octSuffix = "'".repeat(Math.min(2, oct));
  else if (oct < 0) octSuffix = ','.repeat(Math.min(2, Math.abs(oct)));
  const scale = isMinor ? MINOR_SCALE_OFFSETS : MAJOR_SCALE_OFFSETS;
  return { token: `${base}${octSuffix}`, base, chromatic: !scale.has(semitone) };
}

/**
 * Full server-side singing note extraction powered by OpenVPI GAME (INT8 ONNX):
 * Decodes ANY audio format via ffmpeg, chunks long 30-180s takes cleanly with overlap,
 * measures exact note boundaries + floating-point MIDI pitches, and maps to pure Tonic Sol-fa.
 */
export async function analyzeAudioWithGame(
  audioBuf: Buffer,
  mimeType: string,
  preferredKey?: string
): Promise<GameAnalysisResult> {
  const t0 = Date.now();
  const [sessions, waveform] = await Promise.all([
    getGameSessions(),
    decodeAudioToFloat32Mono(audioBuf, mimeType),
  ]);

  const totalSec = waveform.length / SAMPLE_RATE;
  let notes: GameNoteEvent[] = [];

  if (totalSec <= CHUNK_SEC + 5) {
    notes = await runGameChunk(sessions, waveform, 0, 6);
  } else {
    const chunkSamples = Math.floor(CHUNK_SEC * SAMPLE_RATE);
    const stepSamples = Math.floor((CHUNK_SEC - CHUNK_OVERLAP_SEC) * SAMPLE_RATE);
    for (let start = 0; start < waveform.length; start += stepSamples) {
      const end = Math.min(waveform.length, start + chunkSamples);
      if (end - start < SAMPLE_RATE * 0.4) break;
      const offsetSec = start / SAMPLE_RATE;
      const chunkNotes = await runGameChunk(sessions, waveform.subarray(start, end), offsetSec, 4);

      const keepFrom = start === 0 ? 0 : offsetSec + CHUNK_OVERLAP_SEC / 2;
      const keepUntil = end === waveform.length ? totalSec + 1 : end / SAMPLE_RATE - CHUNK_OVERLAP_SEC / 2;
      for (const n of chunkNotes) {
        const mid = (n.startSec + n.endSec) / 2;
        if (mid >= keepFrom && mid < keepUntil) {
          notes.push(n);
        }
      }
      if (end >= waveform.length) break;
    }
    notes.sort((a, b) => a.startSec - b.startSec);
  }

  if (notes.length === 0) {
    throw new Error('GAME did not detect clear sung notes in this audio clip.');
  }

  const guessed = detectBalancedKey(notes);
  const chosenKey =
    preferredKey && preferredKey !== 'Auto' ? preferredKey : guessed.key;
  const keyInfo = KEY_TO_ROOT_PC[chosenKey] || { pc: guessed.rootPc, minor: guessed.mode === 'Minor' };
  const isMinor = keyInfo.minor;
  const rootMidi = chooseBalancedRootMidi(notes.map((n) => n.midi), keyInfo.pc);

  // Tempo estimate from inter-onset intervals
  const iois: number[] = [];
  for (let i = 1; i < notes.length; i++) {
    const gap = notes[i].startSec - notes[i - 1].startSec;
    if (gap >= 0.16 && gap <= 1.6) iois.push(gap);
  }
  const baseDur = iois.length >= 3 ? medianOf(iois) : medianOf(notes.map((n) => n.durationSec));
  let beatSec = Math.max(0.2, baseDur || 0.55);
  while (beatSec < 0.34) beatSec *= 2;
  while (beatSec > 0.96) beatSec /= 2;
  const tempoBpm = Math.max(54, Math.min(156, Math.round(60 / beatSec)));

  let totalAbsCents = 0;
  let onPitch = 0;
  let repeatedNoteCount = 0;
  const chromaticSet = new Set<string>();
  const timelineParts: string[] = [];
  const solfaOnly: string[] = [];
  let prevMidi: number | null = null;
  let endingSolfa = 'd';
  let endingIsChromatic = false;

  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const mapped = midiToSolfa(n.midi, rootMidi, isMinor, prevMidi);
    if (prevMidi !== null && n.midi === prevMidi) repeatedNoteCount++;
    if (mapped.chromatic) chromaticSet.add(mapped.base);
    const absCents = Math.abs(n.centsOffset);
    totalAbsCents += absCents;
    if (absCents <= 28) onPitch++;

    solfaOnly.push(mapped.token);
    if (i < 160) {
      const isLast = i === notes.length - 1;
      timelineParts.push(
        `${n.startSec.toFixed(2)}s-${n.endSec.toFixed(2)}s:${mapped.token}${isLast ? '(ENDING)' : ''}`
      );
    }
    endingSolfa = mapped.token;
    endingIsChromatic = mapped.chromatic;
    prevMidi = n.midi;
  }

  const avgCentsOffset = Math.round(totalAbsCents / Math.max(1, notes.length));
  const tuningAccuracyPct = Math.round(Math.max(40, Math.min(100, (onPitch / Math.max(1, notes.length)) * 100)));
  const chromaticNotes = Array.from(chromaticSet);
  const mode: 'Major' | 'Minor' = isMinor ? 'Minor' : 'Major';

  const promptSummary = [
    `GAME NEURAL SINGING NOTE MEASUREMENTS (measured directly from THIS singer's voice waveform by OpenVPI GAME — ${notes.length} exact notes across ${totalSec.toFixed(1)}s):`,
    `- Detected Key Center: ${chosenKey} (${mode}, ${guessed.confidencePct}% match)`,
    `- Measured Tempo: ~${tempoBpm} BPM`,
    `- Repeated same-pitch notes detected: ${repeatedNoteCount}`,
    chromaticNotes.length > 0
      ? `- Genuine Chromatic / Minor Sol-fa notes sung: ${chromaticNotes.join(', ')}`
      : `- Singing is cleanly diatonic in ${chosenKey} (${mode}).`,
    `- EXACT FINAL ENDING NOTE MEASURED: ${endingSolfa}${endingIsChromatic ? ' (MINOR/CHROMATIC ENDING — DO NOT resolve to major d!)' : ''}`,
    `- Full timed Sol-fa sequence (start-end:solfa): ${timelineParts.join(' | ')}`,
    'FOLLOW GAME\'S EXACT MEASURED NOTES ABOVE! Even if you recognize the words from a famous song or hymn, lock the melody, repeated syllables (e.g. d : d : d : d), chromatic bends, and especially the EXACT FINAL ENDING NOTE to what GAME measured from this singer\'s voice.',
  ].join('\n');

  return {
    notes,
    detectedKey: chosenKey,
    mode,
    keyConfidencePct: guessed.confidencePct,
    tempoBpm,
    tuningAccuracyPct,
    avgCentsOffset,
    repeatedNoteCount,
    chromaticNotes,
    endingSolfa,
    endingIsChromatic,
    solfaSequence: solfaOnly.join(' '),
    promptSummary,
    processingMs: Date.now() - t0,
    durationSec: Number(totalSec.toFixed(1)),
    model: 'GAME-INT8 (openvpi/GAME)',
  };
}
