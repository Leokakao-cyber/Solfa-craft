import type { Song, SongSection } from '../types/song';

export const MUSICAL_KEYS = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
  'Am',
  'Bbm',
  'Bm',
  'Cm',
  'C#m',
  'Dm',
  'Ebm',
  'Em',
  'Fm',
  'F#m',
  'Gm',
  'G#m',
];

export const TIME_SIGNATURES = ['4/4', '3/4', '6/8', '12/8', '9/8', '2/4', '2/2', '5/4', '7/8'];

export const TIME_SIGNATURE_LABELS: Record<string, string> = {
  '4/4': '4/4 — Standard / Praise / Afrobeat / Highlife',
  '3/4': '3/4 — Slow Hymn / Waltz',
  '6/8': '6/8 — Nigerian Praise / Alujo / Hymn (2×3)',
  '12/8': '12/8 — Nigerian Worship / Highlife Swing (4×3)',
  '9/8': '9/8 — Triple Compound / Afro-Praise (3×3)',
  '2/4': '2/4 — Fast Praise / Makossa / March',
  '2/2': '2/2 — Cut Time / Fast Highlife',
  '5/4': '5/4 — Asymmetric Groove (3+2)',
  '7/8': '7/8 — Afro-Fusion (2+2+3)',
};

export const SONG_STYLES = [
  'Nigerian Gospel',
  'Highlife',
  'Afro-Praise',
  'Afrobeat',
  'Juju',
  'Alujo',
  'Makossa',
  'Gospel',
  'Hymn',
  'Choir (SATB)',
  'Worship',
  'Classical',
  'Ballad',
  'Folk',
  'Pop',
  'Acoustic',
];

const SEMITONE_KEYS_MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const SEMITONE_KEYS_MINOR = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

const KEY_TO_INDEX: Record<string, { idx: number; minor: boolean }> = {
  C: { idx: 0, minor: false },
  'C#': { idx: 1, minor: false },
  Db: { idx: 1, minor: false },
  D: { idx: 2, minor: false },
  'D#': { idx: 3, minor: false },
  Eb: { idx: 3, minor: false },
  E: { idx: 4, minor: false },
  F: { idx: 5, minor: false },
  'F#': { idx: 6, minor: false },
  Gb: { idx: 6, minor: false },
  G: { idx: 7, minor: false },
  'G#': { idx: 8, minor: false },
  Ab: { idx: 8, minor: false },
  A: { idx: 9, minor: false },
  'A#': { idx: 10, minor: false },
  Bb: { idx: 10, minor: false },
  B: { idx: 11, minor: false },
  Cm: { idx: 0, minor: true },
  'C#m': { idx: 1, minor: true },
  Dbm: { idx: 1, minor: true },
  Dm: { idx: 2, minor: true },
  'D#m': { idx: 3, minor: true },
  Ebm: { idx: 3, minor: true },
  Em: { idx: 4, minor: true },
  Fm: { idx: 5, minor: true },
  'F#m': { idx: 6, minor: true },
  Gbm: { idx: 6, minor: true },
  Gm: { idx: 7, minor: true },
  'G#m': { idx: 8, minor: true },
  Abm: { idx: 8, minor: true },
  Am: { idx: 9, minor: true },
  'A#m': { idx: 10, minor: true },
  Bbm: { idx: 10, minor: true },
  Bm: { idx: 11, minor: true },
};

export function transposeKeyName(baseKey: string, semitones: number): string {
  const clean = (baseKey || 'C').trim();
  const match = KEY_TO_INDEX[clean];
  if (!match) return clean;
  const nextIdx = (match.idx + semitones + 120) % 12;
  return match.minor ? SEMITONE_KEYS_MINOR[nextIdx] : SEMITONE_KEYS_MAJOR[nextIdx];
}

export function createId(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function hydrateSong(
  partial: Omit<Song, 'id' | 'createdAt' | 'updatedAt' | 'source'>,
  source: Song['source']
): Song {
  const now = new Date().toISOString();
  const sections: SongSection[] = Array.isArray(partial.sections)
    ? partial.sections.map((section, sIdx) => ({
        id: (section as SongSection).id || createId(`sec${sIdx}`),
        type: section.type || 'Verse',
        label: section.label || `${section.type || 'Section'} ${sIdx + 1}`,
        lines: Array.isArray(section.lines)
          ? section.lines.map((line, lIdx) => ({
              id: (line as { id?: string }).id || createId(`ln${sIdx}-${lIdx}`),
              chords: typeof line.chords === 'string' ? line.chords : '',
              solfa: typeof line.solfa === 'string' ? line.solfa : '',
              lyrics: typeof line.lyrics === 'string' ? line.lyrics : '',
              note: typeof line.note === 'string' ? line.note : undefined,
              parts: line.parts
                ? {
                    S: typeof line.parts.S === 'string' ? line.parts.S : '',
                    A: typeof line.parts.A === 'string' ? line.parts.A : '',
                    T: typeof line.parts.T === 'string' ? line.parts.T : '',
                    B: typeof line.parts.B === 'string' ? line.parts.B : '',
                    inst: typeof line.parts.inst === 'string' ? line.parts.inst : '',
                  }
                : undefined,
            }))
          : [],
      }))
    : [];

  const rawArr = partial.arrangement;
  const validStyles = ['ballad', 'rhythmic', 'arpeggio', 'hymn', 'highlife', 'afro-gospel'] as const;
  const arrangement =
    rawArr && typeof rawArr === 'object'
      ? {
          pianoStyle: validStyles.includes(rawArr.pianoStyle as (typeof validStyles)[number])
            ? rawArr.pianoStyle
            : 'ballad',
          reverbAmount:
            typeof rawArr.reverbAmount === 'number'
              ? Math.max(0, Math.min(0.45, rawArr.reverbAmount))
              : 0.18,
          stringsWarmth:
            typeof rawArr.stringsWarmth === 'number'
              ? Math.max(0, Math.min(1, rawArr.stringsWarmth))
              : 0.65,
          vocalClarity:
            typeof rawArr.vocalClarity === 'number'
              ? Math.max(0.5, Math.min(1.5, rawArr.vocalClarity))
              : 1.0,
          summary: typeof rawArr.summary === 'string' ? rawArr.summary.trim() : undefined,
        }
      : undefined;

  return {
    id: createId('song'),
    title: partial.title?.trim() || 'Untitled Song',
    composer: partial.composer?.trim() || 'Original Draft',
    key: partial.key?.trim() || 'C',
    timeSignature: partial.timeSignature?.trim() || '4/4',
    tempo: Number(partial.tempo) > 20 && Number(partial.tempo) < 260 ? Number(partial.tempo) : 80,
    style: partial.style?.trim() || 'Ballad',
    mood: partial.mood?.trim() || '',
    purpose: partial.purpose,
    instruments: Array.isArray(partial.instruments) ? partial.instruments : [],
    meterLabel: partial.meterLabel?.trim() || '',
    arrangement,
    musicalNotes: partial.musicalNotes?.trim() || '',
    rawTranscript: partial.rawTranscript?.trim() || '',
    abc: ensureValidAbc(partial.abc, {
      title: partial.title || 'Untitled Song',
      composer: partial.composer || 'Original Draft',
      key: partial.key || 'C',
      timeSignature: partial.timeSignature || '4/4',
      tempo: Number(partial.tempo) || 80,
    }),
    sections,
    source,
    createdAt: now,
    updatedAt: now,
  };
}

export function ensureValidAbc(
  rawAbc: string | undefined,
  meta: { title: string; composer: string; key: string; timeSignature: string; tempo: number }
): string {
  const cleaned = (rawAbc || '')
    .trim()
    .replace(/^```(?:abc)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  if (!cleaned) {
    return [
      'X:1',
      `T:${meta.title}`,
      `C:${meta.composer}`,
      `M:${meta.timeSignature || '4/4'}`,
      'L:1/8',
      `Q:1/4=${meta.tempo || 80}`,
      `K:${meta.key || 'C'}`,
      '|"C"C2 E2 G2 E2 | "F"F2 A2 G4 | "G"G2 F2 E2 D2 | "C"C6 z2 ||',
    ].join('\n');
  }

  const lines = cleaned.split('\n').map((l) => l.trimEnd());
  const hasX = lines.some((l) => /^X:\s*\d+/i.test(l));
  const hasK = lines.some((l) => /^K:/i.test(l));

  if (hasX && hasK) {
    return lines.join('\n');
  }

  const header: string[] = [];
  if (!hasX) header.push('X:1');
  if (!lines.some((l) => /^T:/i.test(l))) header.push(`T:${meta.title}`);
  if (!lines.some((l) => /^C:/i.test(l))) header.push(`C:${meta.composer}`);
  if (!lines.some((l) => /^M:/i.test(l))) header.push(`M:${meta.timeSignature || '4/4'}`);
  if (!lines.some((l) => /^L:/i.test(l))) header.push('L:1/8');
  if (!lines.some((l) => /^Q:/i.test(l))) header.push(`Q:1/4=${meta.tempo || 80}`);
  if (!hasK) header.push(`K:${meta.key || 'C'}`);

  return [...header, ...lines].join('\n');
}

export function songToPlainText(song: Song): string {
  const out: string[] = [];
  out.push(song.title.toUpperCase());
  out.push(
    [
      `Composer: ${song.composer}`,
      `Doh is ${song.key}`,
      `Time: ${song.timeSignature}`,
      `Tempo: ${song.tempo} BPM`,
      `Style: ${song.style}`,
      song.meterLabel ? `Meter: ${song.meterLabel}` : '',
    ]
      .filter(Boolean)
      .join(' | ')
  );
  if (song.instruments && song.instruments.length > 0) {
    out.push(`Voices / Instruments: ${song.instruments.join(', ')}`);
  }
  out.push('');

  for (const section of song.sections) {
    out.push(`[${section.label}]`);
    for (const line of section.lines) {
      if (line.chords.trim()) out.push(`Chords: ${line.chords}`);
      if (line.parts?.S?.trim()) out.push(`S:      ${line.parts.S}`);
      if (line.parts?.A?.trim()) out.push(`A:      ${line.parts.A}`);
      if (line.parts?.T?.trim()) out.push(`T:      ${line.parts.T}`);
      if (line.parts?.B?.trim()) out.push(`B:      ${line.parts.B}`);
      if (line.parts?.inst?.trim()) out.push(`Inst:   ${line.parts.inst}`);
      if (line.solfa.trim()) out.push(`Sol-fa: ${line.solfa}`);
      if (line.lyrics.trim()) out.push(`Lyrics: ${line.lyrics}`);
      out.push('');
    }
  }

  if (song.musicalNotes?.trim()) {
    out.push('Performance & Punctuation Notes:');
    out.push(song.musicalNotes.trim());
    out.push('');
  }

  out.push('ABC Notation:');
  out.push(song.abc);
  return out.join('\n');
}

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function extractCleanBase64(dataUrl: string, errorLabel: string): string {
  const commaIdx = dataUrl.indexOf(',');
  const raw = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned || cleaned.length < 16) {
    throw new Error(`${errorLabel} appears to be empty or incomplete. Please try another file or record again.`);
  }
  return cleaned;
}

export function normalizeAudioMime(mime: string | undefined, filename = ''): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  const ext = filename.toLowerCase();

  if (base === 'audio/mp3' || base === 'audio/mpeg' || ext.endsWith('.mp3')) return 'audio/mpeg';
  if (base === 'audio/x-wav' || base === 'audio/wave' || base === 'audio/wav' || ext.endsWith('.wav')) return 'audio/wav';
  if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/mp4' || ext.endsWith('.m4a')) return 'audio/m4a';
  if (base === 'audio/aac' || base === 'audio/x-aac' || ext.endsWith('.aac')) return 'audio/aac';
  if (base === 'audio/ogg' || ext.endsWith('.ogg') || ext.endsWith('.oga')) return 'audio/ogg';
  if (base === 'audio/flac' || base === 'audio/x-flac' || ext.endsWith('.flac')) return 'audio/flac';
  if (base === 'audio/webm' || ext.endsWith('.webm')) return 'audio/webm';
  if (base === 'audio/aiff' || base === 'audio/x-aiff' || ext.endsWith('.aiff') || ext.endsWith('.aif')) return 'audio/aiff';
  if (base === 'audio/opus' || ext.endsWith('.opus')) return 'audio/opus';

  return base || 'audio/webm';
}

function encodeMonoPcm16Wav(samples: Float32Array, sampleRate: number): Blob {
  const numSamples = samples.length;
  const byteLength = 44 + numSamples * 2;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Decodes a browser audio blob/recording and re-encodes it as a clean 16 kHz mono 16-bit PCM WAV.
 * Prevents Gemini 400 "empty, corrupted, or malformed" errors caused by headerless MediaRecorder WebM/MP4 blobs.
 */
export async function convertAudioBlobToWav16k(
  blob: Blob,
  maxSeconds = 240
): Promise<{ blob: Blob; mimeType: string } | null> {
  if (typeof window === 'undefined' || blob.size < 256) return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') return null;

  const ctx = new AudioCtx();
  try {
    const rawBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
    if (!decoded || decoded.duration < 0.1 || decoded.duration > maxSeconds) {
      return null;
    }

    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frameCount, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const channelData = rendered.getChannelData(0);
    if (!channelData || channelData.length < 160) return null;

    return {
      blob: encodeMonoPcm16Wav(channelData, targetRate),
      mimeType: 'audio/wav',
    };
  } catch {
    return null;
  } finally {
    void ctx.close().catch(() => {});
  }
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size === 0) {
      reject(new Error(`"${file.name}" is empty (0 bytes). Please choose a valid file.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = typeof reader.result === 'string' ? reader.result : '';
        resolve(extractCleanBase64(result, `"${file.name}"`));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(`Could not read file "${file.name}".`));
      }
    };
    reader.onerror = () => reject(new Error(`Could not read file "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (blob.size === 0) {
      reject(new Error('The audio recording is empty. Please record for at least 1–2 seconds and try again.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const result = typeof reader.result === 'string' ? reader.result : '';
        resolve(extractCleanBase64(result, 'The audio recording'));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Could not process audio recording.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not process audio recording.'));
    reader.readAsDataURL(blob);
  });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFilename(title: string): string {
  return (title || 'song-score')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'song-score';
}
