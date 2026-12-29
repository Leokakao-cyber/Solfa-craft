import type { ScriptPurpose, Song, SongLine, SongSection } from '../types/song';
import { createId } from './musicUtils';
import { compileSongToAbc } from './solfaToAbc';

const KEY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const MAJOR_SCALE_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
const SOLFA_BY_SEMITONE = [
  'd',
  'de',
  'r',
  'ma',
  'm',
  'f',
  'fe',
  's',
  'se',
  'l',
  'ta',
  't',
];

const KEY_TO_ROOT_PC: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
  Am: 0,
  Em: 7,
  Dm: 2,
  Gm: 7,
  Cm: 0,
};

interface DetectedNote {
  midi: number | null; // null = rest
  durationSec: number;
}

/**
 * Lightweight normalized autocorrelation pitch detector running 100% offline in browser.
 * Returns fundamental frequency in Hz, or null when silent / unvoiced.
 */
function detectPitchHz(buffer: Float32Array, sampleRate: number): number | null {
  let rms = 0;
  for (let i = 0; i < buffer.length; i++) {
    rms += buffer[i] * buffer[i];
  }
  rms = Math.sqrt(rms / buffer.length);
  if (rms < 0.014) return null;

  const minFreq = 85; // ~F2
  const maxFreq = 1050; // ~C6
  const minLag = Math.floor(sampleRate / maxFreq);
  const maxLag = Math.min(buffer.length - 1, Math.floor(sampleRate / minFreq));

  let bestLag = -1;
  let bestCorr = 0;
  let zeroLag = 0;
  for (let i = 0; i < buffer.length; i++) {
    zeroLag += buffer[i] * buffer[i];
  }
  if (zeroLag <= 0) return null;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const limit = buffer.length - lag;
    for (let i = 0; i < limit; i++) {
      corr += buffer[i] * buffer[i + lag];
    }
    const normCorr = corr / zeroLag;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestLag = lag;
    }
  }

  if (bestLag === -1 || bestCorr < 0.38) return null;
  return sampleRate / bestLag;
}

function freqToMidi(freq: number): number {
  return Math.round(69 + 12 * Math.log2(freq / 440));
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function guessMajorKeyFromPitchClasses(midis: number[]): { key: string; rootPc: number } {
  if (midis.length === 0) return { key: 'C', rootPc: 0 };
  const hist = new Array(12).fill(0);
  midis.forEach((m) => {
    hist[((m % 12) + 12) % 12] += 1;
  });

  // Favor the final note and frequent scale degrees
  const finalPc = ((midis[midis.length - 1] % 12) + 12) % 12;
  let bestPc = 0;
  let bestScore = -1;

  for (let tonic = 0; tonic < 12; tonic++) {
    let score = 0;
    MAJOR_SCALE_OFFSETS.forEach((off, deg) => {
      const pc = (tonic + off) % 12;
      const weight = deg === 0 ? 1.5 : deg === 4 ? 1.25 : 1.0;
      score += hist[pc] * weight;
    });
    if (finalPc === tonic) score += 2.2;
    if (score > bestScore) {
      bestScore = score;
      bestPc = tonic;
    }
  }

  return { key: KEY_NAMES[bestPc] || 'C', rootPc: bestPc };
}

function midiToSolfaToken(midi: number, rootMidi: number): string {
  const diff = midi - rootMidi;
  const octave = Math.floor(diff / 12);
  const pc = ((diff % 12) + 12) % 12;
  const base = SOLFA_BY_SEMITONE[pc] || 'd';
  if (octave > 0) return `${base}${"'".repeat(Math.min(2, octave))}`;
  if (octave < 0) return `${base}${','.repeat(Math.min(2, Math.abs(octave)))}`;
  return base;
}

function chooseBalancedRootMidi(midis: number[], rootPc: number): number {
  if (midis.length === 0) return 60 + rootPc;
  const avg = midis.reduce((s, m) => s + m, 0) / midis.length;
  // Find octave of rootPc closest to average sung pitch
  let best = 48 + rootPc;
  let bestDist = Infinity;
  for (let base = 36 + rootPc; base <= 72 + rootPc; base += 12) {
    const dist = Math.abs(base + 4 - avg);
    if (dist < bestDist) {
      bestDist = dist;
      best = base;
    }
  }
  return best;
}

function buildDiatonicChordForBar(tokens: string[], key: string): string {
  const cleanKey = key.replace(/m$/, '');
  const rootPc = KEY_TO_ROOT_PC[cleanKey] ?? 0;
  const chordName = (offset: number, minor = false) =>
    `${KEY_NAMES[(rootPc + offset) % 12]}${minor ? 'm' : ''}`;

  const first = tokens.find((t) => t !== '0' && t !== '-');
  if (!first) return chordName(0);
  const core = first.replace(/[',~]/g, '');
  if (core === 'f' || core === 'l') return chordName(5); // IV
  if (core === 'r' || core === 't') return chordName(7); // V
  if (core === 's') return chordName(7); // V
  return chordName(0); // I
}

export interface OfflineTranscribeOptions {
  preferredKey: string;
  timeSignature: string;
  style: string;
  purpose: ScriptPurpose;
  lyricsHint?: string;
}

export interface OfflineTranscribeResult {
  rawTranscript: string;
  phrasingNotes: string[];
  song: Song;
}

/**
 * Decodes ANY audio Blob/File completely offline in the browser using Web Audio API,
 * detects pitches and rests via autocorrelation, maps them to Tonic Sol-fa + Staff (ABC),
 * and optionally aligns user-typed/spoken lyrics.
 */
export async function transcribeAudioOffline(
  audioBlob: Blob,
  options: OfflineTranscribeOptions
): Promise<OfflineTranscribeResult> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Your browser does not support offline Web Audio decoding.');
  }

  const arrayBuffer = await audioBlob.arrayBuffer();
  const ctx = new AudioCtx();
  let audioBuffer: AudioBuffer;
  try {
    audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    await ctx.close().catch(() => {});
    throw new Error('Could not decode this audio format offline. Try WAV, MP3, M4A, or a fresh recording.');
  }
  await ctx.close().catch(() => {});

  const channel = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const maxSeconds = Math.min(audioBuffer.duration, 120);
  const totalSamples = Math.min(channel.length, Math.floor(maxSeconds * sampleRate));

  const windowSize = 2048;
  const hopSize = Math.floor(sampleRate * 0.045); // ~45ms frames
  const frameMidis: Array<number | null> = [];

  for (let start = 0; start + windowSize <= totalSamples; start += hopSize) {
    const slice = channel.subarray(start, start + windowSize);
    const hz = detectPitchHz(slice, sampleRate);
    frameMidis.push(hz ? freqToMidi(hz) : null);
  }

  // Smooth single-frame glitches with a tiny 3-frame median filter
  const smoothed: Array<number | null> = frameMidis.map((m, idx) => {
    if (idx === 0 || idx === frameMidis.length - 1) return m;
    const prev = frameMidis[idx - 1];
    const next = frameMidis[idx + 1];
    if (prev !== null && next !== null && prev === next) return prev;
    if (m !== null && prev === null && next === null) return null;
    if (m !== null && prev !== null && next !== null) {
      return Math.round(medianOf([prev, m, next]));
    }
    return m;
  });

  // Segment consecutive identical pitches (keeping genuine rests & re-articulations)
  const rawNotes: DetectedNote[] = [];
  const frameSec = hopSize / sampleRate;
  let curMidi: number | null = smoothed[0] ?? null;
  let curFrames = 1;

  for (let i = 1; i < smoothed.length; i++) {
    const m = smoothed[i];
    if (m === curMidi) {
      curFrames += 1;
    } else {
      const dur = curFrames * frameSec;
      if (dur >= 0.085) {
        rawNotes.push({ midi: curMidi, durationSec: dur });
      }
      curMidi = m;
      curFrames = 1;
    }
  }
  if (curFrames * frameSec >= 0.085) {
    rawNotes.push({ midi: curMidi, durationSec: curFrames * frameSec });
  }

  // Trim leading/trailing silence
  while (rawNotes.length > 0 && rawNotes[0].midi === null) rawNotes.shift();
  while (rawNotes.length > 0 && rawNotes[rawNotes.length - 1].midi === null) rawNotes.pop();

  const voicedNotes = rawNotes.filter((n) => n.midi !== null);
  if (voicedNotes.length === 0) {
    throw new Error('No clear vocal melody or musical pitch was detected offline. Try singing closer to the microphone or using a clearer recording.');
  }

  const voicedMidis = voicedNotes.map((n) => n.midi as number);
  const guessed = guessMajorKeyFromPitchClasses(voicedMidis);
  const chosenKey =
    options.preferredKey && options.preferredKey !== 'Auto' ? options.preferredKey : guessed.key;
  const rootPc = KEY_TO_ROOT_PC[chosenKey] ?? guessed.rootPc;
  const rootMidi = chooseBalancedRootMidi(voicedMidis, rootPc);

  // Estimate comfortable beat duration from median note length
  const medianNoteDur = medianOf(voicedNotes.map((n) => n.durationSec));
  const beatSec = Math.max(0.35, Math.min(0.95, medianNoteDur * 1.4));
  const tempo = Math.max(55, Math.min(148, Math.round(60 / beatSec)));

  const timeSig =
    options.timeSignature && options.timeSignature !== 'Auto' ? options.timeSignature : '4/4';
  const [numStr] = timeSig.split('/');
  const beatsPerBar = Math.max(2, Math.min(6, Number(numStr) || 4));

  // Quantize each note into beat slots (`:` beats, `.` half-beats, `-` holds, `0` rests)
  const slots: string[] = [];
  rawNotes.slice(0, 64).forEach((note) => {
    const units = Math.max(1, Math.min(4, Math.round(note.durationSec / beatSec)));
    if (note.midi === null) {
      if (note.durationSec >= beatSec * 0.45) {
        slots.push('0');
      }
      return;
    }
    const token = midiToSolfaToken(note.midi, rootMidi);
    slots.push(token);
    for (let u = 1; u < units; u++) {
      slots.push('-');
    }
  });

  if (slots.length === 0) {
    slots.push('d', 'r', 'm', 'f');
  }

  // Group slots into bars matching timeSignature
  const bars: string[][] = [];
  for (let i = 0; i < slots.length; i += beatsPerBar) {
    const slice = slots.slice(i, i + beatsPerBar);
    while (slice.length < beatsPerBar) slice.push('0');
    bars.push(slice);
  }

  // Group bars into 2-bar (or 4-bar) readable lines aligned with optional lyric lines
  const hintLyrics = (options.lyricsHint || '')
    .split(/\n+|(?<=[.!?])\s+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const lines: SongLine[] = [];
  const barsPerLine = beatsPerBar >= 4 ? 2 : 4;
  for (let b = 0; b < bars.length; b += barsPerLine) {
    const group = bars.slice(b, b + barsPerLine);
    const isLast = b + barsPerLine >= bars.length;
    const solfaText = `| ${group.map((bar) => bar.join(' : ')).join(' | ')} ${isLast ? '||' : '|'}`;
    const chordText = group.map((bar) => buildDiatonicChordForBar(bar, chosenKey)).join('        ');
    const lyricIdx = Math.floor(b / barsPerLine);
    const lyricLine = hintLyrics[lyricIdx] || '';

    lines.push({
      id: createId('ln'),
      chords: chordText,
      solfa: solfaText,
      lyrics: lyricLine,
      parts:
        options.purpose === 'choir-satb' || options.purpose === 'hymn'
          ? {
              S: solfaText,
              A: '',
              T: '',
              B: '',
              inst: '',
            }
          : undefined,
    });
  }

  const now = new Date().toISOString();
  const sections: SongSection[] = [
    {
      id: createId('sec'),
      type: 'Verse',
      label: 'Verse 1',
      lines,
    },
  ];

  const song: Song = {
    id: createId('song'),
    title: hintLyrics[0]?.slice(0, 36) || 'Offline Melody Take',
    composer: 'Original Draft',
    key: chosenKey,
    timeSignature: timeSig,
    tempo,
    style: options.style || 'Gospel',
    purpose: options.purpose || 'solo',
    instruments:
      options.purpose === 'choir-satb' || options.purpose === 'hymn'
        ? ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano / Keys', 'Strings']
        : ['Lead Vocal', 'Piano / Keys', 'Strings'],
    musicalNotes: 'Transcribed directly in your browser using offline pitch detection (no online AI needed). Review and adjust holds, words, or harmony in Studio.',
    rawTranscript: options.lyricsHint?.trim() || '',
    abc: '',
    sections,
    source: 'voice',
    createdAt: now,
    updatedAt: now,
  };

  song.abc = compileSongToAbc(song);

  return {
    rawTranscript:
      options.lyricsHint?.trim() ||
      'Offline melody pitch scan completed (type or paste lyrics in the box above or inside Studio to align words with these notes).',
    phrasingNotes: [
      `Detected ${voicedNotes.length} melodic notes offline across ${bars.length} bar${bars.length === 1 ? '' : 's'} at ~${tempo} BPM.`,
      `Estimated key: ${chosenKey} (Doh = ${chosenKey}). You can change the Target Key anytime and re-scan.`,
      'Offline mode captures pitch contour accurately — click Open in Studio to fine-tune words, chords, or SATB harmony.',
    ],
    song,
  };
}
