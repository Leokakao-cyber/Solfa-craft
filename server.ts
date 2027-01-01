import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { analyzeAudioWithGame, type GameAnalysisResult } from './gameExtractor.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

// Shared Gemini client for text, multimodal image/audio analysis, and structured JSON output
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client for gemini-3.5-transcribe audio transcription
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/m4a',
  'audio/ogg',
  'audio/aac',
  'audio/flac',
  'audio/aiff',
  'audio/opus',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/tiff',
  'image/heic',
  'image/heif',
]);

const ALLOWED_DOC_MIMES = new Set(['application/pdf']);

const ALLOWED_TEXT_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
]);

function normalizeMime(mime: string | undefined, fallback: string): string {
  if (!mime || typeof mime !== 'string') return fallback;
  return mime.split(';')[0].trim().toLowerCase();
}

function decodeBase64Clean(raw: string): Buffer | null {
  const withoutPrefix = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  const cleaned = withoutPrefix.replace(/\s+/g, '');
  if (!cleaned || cleaned.length < 16) return null;
  try {
    const buf = Buffer.from(cleaned, 'base64');
    return buf.length >= 12 ? buf : null;
  } catch {
    return null;
  }
}

function canonicalizeAudioMime(mime: string | undefined, buf: Buffer): string {
  // Sniff magic bytes first so Gemini always receives the true container MIME type
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    return 'audio/wav';
  }
  if (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'OggS') return 'audio/ogg';
  if (buf.length >= 4 && buf.toString('ascii', 0, 4) === 'fLaC') return 'audio/flac';
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'audio/webm';
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'FORM' && (buf.toString('ascii', 8, 12) === 'AIFF' || buf.toString('ascii', 8, 12) === 'AIFC')) {
    return 'audio/aiff';
  }
  if (buf.length >= 3 && buf.toString('ascii', 0, 3) === 'ID3') return 'audio/mpeg';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (buf.length >= 8 && buf.toString('ascii', 4, 8) === 'ftyp') return 'audio/m4a';

  const base = normalizeMime(mime, 'audio/webm');
  if (base === 'audio/mp3' || base === 'audio/mpeg') return 'audio/mpeg';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/x-m4a' || base === 'audio/mp4') return 'audio/m4a';
  if (base === 'audio/x-flac') return 'audio/flac';
  if (base === 'audio/x-aac') return 'audio/aac';
  if (base === 'audio/x-aiff') return 'audio/aiff';
  return base;
}

function sniffAndValidateImage(
  rawBase64: string,
  declaredMime: string | undefined,
  label: string
): { base64: string; mimeType: string } | { error: string } {
  const buf = decodeBase64Clean(rawBase64);
  if (!buf) {
    return { error: `Image "${label}" appears empty or corrupted. Please re-upload it.` };
  }

  let detected: string | null = null;
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    detected = 'image/png';
  } else if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    detected = 'image/jpeg';
  } else if (
    buf.length >= 6 &&
    (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')
  ) {
    detected = 'image/gif';
  } else if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    detected = 'image/webp';
  } else if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) {
    detected = 'image/bmp';
  } else if (
    buf.length >= 4 &&
    ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a))
  ) {
    detected = 'image/tiff';
  } else if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12).toLowerCase();
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx') {
      detected = 'image/heic';
    } else if (brand === 'mif1' || brand === 'msf1' || brand === 'heif') {
      detected = 'image/heif';
    }
  }

  let mimeType = detected || normalizeMime(declaredMime, 'image/jpeg');
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return {
      error: `Image "${label}" is in an unsupported or corrupted format (${mimeType}). Please upload a valid PNG, JPG, WebP, or GIF image.`,
    };
  }
  if (!detected) {
    const head = buf.toString('utf8', 0, Math.min(buf.length, 64)).trim().toLowerCase();
    if (head.startsWith('<html') || head.startsWith('<!doctype') || head.startsWith('<?xml')) {
      return {
        error: `Image "${label}" appears to be a webpage or XML file rather than a real image. Please upload a PNG, JPG, or WebP file.`,
      };
    }
  }

  return { base64: buf.toString('base64'), mimeType };
}

function sniffAndValidatePdf(
  rawBase64: string,
  label: string
): { base64: string; mimeType: 'application/pdf' } | { error: string } {
  const buf = decodeBase64Clean(rawBase64);
  if (!buf) {
    return { error: `PDF "${label}" appears empty or corrupted. Please try another PDF.` };
  }

  // Some PDF exporters emit a UTF-8 BOM or leading newlines before %PDF-
  const headerWindow = buf.subarray(0, Math.min(buf.length, 1024));
  const pdfIdx = headerWindow.indexOf(Buffer.from('%PDF-'));
  if (pdfIdx === -1) {
    return {
      error: `"${label}" is not a valid PDF document (missing %PDF header). Please re-save it as a standard PDF or upload clear screenshots of the pages.`,
    };
  }

  const normalizedBuf = pdfIdx > 0 ? buf.subarray(pdfIdx) : buf;
  // Detect encrypted/password-protected PDFs cleanly before sending to Gemini
  const tailProbe = normalizedBuf.toString('latin1', Math.max(0, normalizedBuf.length - 65536));
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(tailProbe)) {
    return {
      error: `PDF "${label}" is password-protected or encrypted. Please remove the password or upload screenshots of its pages instead.`,
    };
  }

  return { base64: normalizedBuf.toString('base64'), mimeType: 'application/pdf' };
}

function isTransientOverloadError(err: unknown): boolean {
  const anyErr = err as { status?: number; code?: number; message?: string } | null;
  const status = Number(anyErr?.status || anyErr?.code);
  const msg = String(anyErr?.message || '').toLowerCase();
  if (status === 503 || status === 502 || status === 504 || status === 500 || status === 429) {
    return true;
  }
  return (
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('resource_exhausted') ||
    msg.includes('deadline') ||
    msg.includes('timeout') ||
    msg.includes('temporarily')
  );
}

type FallbackModelSpec = {
  model: string;
  thinkingLevel: 'minimal' | 'low';
  label: string;
};

const TEXT_AND_MEDIA_FALLBACK_CHAIN: FallbackModelSpec[] = [
  { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', label: 'Gemini 3.5 Flash Lite' },
  { model: 'gemini-4-hydrogen', thinkingLevel: 'low', label: 'Gemini 4 Hydrogen' },
  { model: 'gemini-helium', thinkingLevel: 'low', label: 'Gemini Helium' },
];

// Direct multimodal voice chain led by Gemini 3.5 Flash Lite (low thinking) for faithful audio-to-Sol-fa listening
const VOICE_PITCH_MODEL_CHAIN: FallbackModelSpec[] = [
  { model: 'gemini-3.5-flash-lite', thinkingLevel: 'low', label: 'Gemini 3.5 Flash Lite' },
  { model: 'gemini-helium', thinkingLevel: 'low', label: 'Gemini Helium' },
  { model: 'gemini-4-hydrogen', thinkingLevel: 'low', label: 'Gemini 4 Hydrogen' },
];

const SERVER_KEY_ROOT: Record<string, { pc: number; minor: boolean }> = {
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
const SERVER_PITCH_PC: Record<string, number> = {
  c: 0, 'c#': 1, db: 1, d: 2, 'd#': 3, eb: 3, e: 4, f: 5, 'f#': 6, gb: 6,
  g: 7, 'g#': 8, ab: 8, a: 9, 'a#': 10, bb: 10, b: 11,
};
const SERVER_SOLFA_MAJ = ['d', 'de', 'r', 're', 'm', 'f', 'fe', 's', 'se', 'l', 'ta', 't'];
const SERVER_SOLFA_MIN = ['d', 'ra', 'r', 'ma', 'm', 'f', 'ba', 's', 'la', 'l', 'ta', 't'];
const SERVER_SPELLED_MAP: Record<string, string> = {
  do: 'd', doh: 'd', ray: 'r', mi: 'm', fa: 'f', fah: 'f', so: 's', soh: 's', sol: 's', lah: 'l', ti: 't', si: 't',
};

function serverSanitizeSolfa(raw: unknown, key: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const info = SERVER_KEY_ROOT[key] || { pc: 0, minor: false };
  const table = info.minor ? SERVER_SOLFA_MIN : SERVER_SOLFA_MAJ;
  const hasLetterPitchContext = /\b[ABCEG]([#b♯♭]?[0-9]?)\b|\b[DF][#b♯♭0-9]+\b/.test(raw);
  return raw
    .split(/(\s+|\||:|~)/)
    .map((piece) => {
      if (!piece || /^(\s+|\|+|:+|\|:|:\||~)$/.test(piece)) return piece;
      return piece
        .split(/(\.)/)
        .map((tok) => {
          if (!tok || tok === '.' || tok === '-' || tok === '0') return tok;
          const m = tok.replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-Za-z#b0-9]+)([',]*)$/);
          if (!m) return tok;
          const core = m[1];
          const oct = m[2] || '';
          const lower = core.toLowerCase();
          if (SERVER_SPELLED_MAP[lower]) return `${SERVER_SPELLED_MAP[lower]}${oct}`;
          if (
            /^[ABCEG]$/.test(core) ||
            (hasLetterPitchContext && /^[DF]$/.test(core)) ||
            /^[A-Ga-g][#b][0-9]?$/.test(core) ||
            /^[A-Ga-g][0-9]$/.test(core)
          ) {
            const nameOnly = lower.replace(/[0-9]/g, '');
            const pc = SERVER_PITCH_PC[nameOnly];
            if (pc !== undefined) return `${table[(pc - info.pc + 12) % 12]}${oct}`;
          }
          if (/^(d|de|ra|r|re|ma|m|f|fe|ba|s|se|la|l|le|ta|t)$/.test(lower)) return `${lower}${oct}`;
          return tok;
        })
        .join('');
    })
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Tracks temporary 429 quota / 503 overload cooldowns per model so we never keep hammering
// a model whose Free Tier daily quota is already exhausted.
const modelCooldownUntil = new Map<string, number>();

function isRateLimitError(err: unknown): boolean {
  const anyErr = err as { status?: number; code?: number; message?: string } | null;
  const status = Number(anyErr?.status || anyErr?.code);
  const msg = String(anyErr?.message || '').toLowerCase();
  return (
    status === 429 ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted')
  );
}

function parseRetryDelayMs(err: unknown): number {
  const anyErr = err as { message?: string } | null;
  const msg = String(anyErr?.message || '');
  const retryMatch = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (retryMatch && (retryMatch[1] || retryMatch[2] || retryMatch[3])) {
    const hours = Number(retryMatch[1] || 0);
    const minutes = Number(retryMatch[2] || 0);
    const seconds = Number(retryMatch[3] || 0);
    const totalMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
    if (totalMs > 0) {
      return Math.min(totalMs, 24 * 60 * 60 * 1000);
    }
  }
  if (/per day|daily/i.test(msg)) {
    return 6 * 60 * 60 * 1000;
  }
  return isRateLimitError(err) ? 60 * 1000 : 15 * 1000;
}

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

async function createInteractionWithFallback(
  params: Omit<Parameters<typeof ai.interactions.create>[0], 'model' | 'generation_config'> & {
    stream?: false;
  },
  customChain: FallbackModelSpec[] = TEXT_AND_MEDIA_FALLBACK_CHAIN,
  perModelTimeoutMs = 24000
): Promise<{
  interaction: { output_text?: string };
  usedModel: string;
  usedLabel: string;
  usedFallback: boolean;
}> {
  let lastError: unknown = null;
  const available = customChain.filter((spec) => !isModelCoolingDown(spec.model));

  if (available.length === 0) {
    const soonestMs = Math.min(
      ...customChain.map((spec) => modelCooldownUntil.get(spec.model) || Date.now() + 60_000)
    );
    const waitMin = Math.max(1, Math.ceil((soonestMs - Date.now()) / 60_000));
    const quotaErr = new Error(
      `All online AI models have temporarily reached their rate limit (next retry window in ~${waitMin} min). You can use the built-in Offline button right below, or upgrade your API key tier in Settings > Secrets.`
    ) as Error & { status?: number };
    quotaErr.status = 429;
    throw quotaErr;
  }

  for (let i = 0; i < available.length; i++) {
    const spec = available[i];
    const isPrimary = spec.model === customChain[0].model;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    try {
      const requestPromise = ai.interactions.create({
        ...params,
        model: spec.model,
        generation_config: {
          thinking_level: spec.thinkingLevel,
        },
        stream: false,
      }) as Promise<{ output_text?: string }>;

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          const timeoutErr = new Error(
            `AI model "${spec.model}" timed out after ${Math.round(perModelTimeoutMs / 1000)}s.`
          ) as Error & { status?: number };
          timeoutErr.status = 504;
          reject(timeoutErr);
        }, perModelTimeoutMs);
      });

      const interaction = await Promise.race([requestPromise, timeoutPromise]);
      if (timeoutHandle) clearTimeout(timeoutHandle);

      if (!isPrimary) {
        console.info(`AI request served by backup model: ${spec.model}`);
      }
      return {
        interaction,
        usedModel: spec.model,
        usedLabel: spec.label,
        usedFallback: !isPrimary,
      };
    } catch (err) {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      lastError = err;
      const transient = isTransientOverloadError(err);
      const anyErr = err as { status?: number; message?: string };
      const msg = String(anyErr?.message || err);

      if (transient) {
        const cooldownMs = anyErr?.status === 504 ? 20 * 1000 : parseRetryDelayMs(err);
        modelCooldownUntil.set(spec.model, Date.now() + cooldownMs);
        console.info(
          `AI model "${spec.model}" unavailable (${anyErr?.status || 'busy'}); cooling down for ${Math.ceil(cooldownMs / 1000)}s and failing over.`
        );
      } else {
        console.warn(
          `AI model "${spec.model}" rejected request (${anyErr?.status || 'err'}): ${msg.slice(0, 140)}`
        );
        if (
          msg.includes('API_KEY_INVALID') ||
          msg.includes('PERMISSION_DENIED') ||
          anyErr?.status === 400 ||
          anyErr?.status === 403
        ) {
          throw err;
        }
      }

      if (i < available.length - 1 && !isRateLimitError(err)) {
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
    }
  }

  throw lastError || new Error('All AI models are temporarily busy. Please try again or use Offline Mode.');
}

function getApiErrorInfo(err: unknown): { status: number; message: string } {
  const anyErr = err as { status?: number; code?: number; message?: string } | null;
  const rawMessage = anyErr?.message || 'An unexpected error occurred while processing with AI.';
  const statusCandidate = Number(anyErr?.status || anyErr?.code);

  if (
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('PERMISSION_DENIED') ||
    statusCandidate === 403
  ) {
    return {
      status: 403,
      message:
        'Please check that your GEMINI_API_KEY is configured properly in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || statusCandidate === 429) {
    return {
      status: 429,
      message:
        'Online AI quota is temporarily reached across available models. Use the built-in Offline button right below immediately, retry later, or upgrade your API key tier in Settings > Secrets.',
    };
  }
  if (statusCandidate === 503 || /high demand|overloaded|unavailable/i.test(rawMessage)) {
    return {
      status: 503,
      message:
        'All online AI models are temporarily experiencing high demand. Use the Offline Transcribe / Offline OCR button right below for instant on-device results, or retry shortly.',
    };
  }
  if (statusCandidate === 400 && /empty|corrupted|malformed|unable to process input/i.test(rawMessage)) {
    return {
      status: 400,
      message:
        'The uploaded recording, PDF, or image could not be read (empty, corrupted, or unsupported encoding). Try re-recording for at least 2 seconds, exporting the file again as PNG/JPG/standard PDF, or using Offline mode.',
    };
  }
  if (statusCandidate >= 400 && statusCandidate < 600) {
    return { status: statusCandidate, message: rawMessage };
  }
  return { status: 500, message: rawMessage };
}

function parseJsonResponse<T>(text: string | undefined, context: string): T {
  const cleaned = (text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!cleaned) {
    throw new Error(`The engine returned an empty response while ${context}.`);
  }
  return JSON.parse(cleaned) as T;
}

const SONG_OBJECT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Concise, natural song title.' },
    composer: { type: 'string', description: 'Composer or songwriter name if known, else Original Draft.' },
    key: { type: 'string', description: 'Musical key signature, e.g. C, G, F, D, Eb, Am, Em.' },
    timeSignature: { type: 'string', description: 'Time signature such as 4/4, 3/4, 6/8, 12/8, 9/8, 2/4, 2/2, 5/4, or 7/8.' },
    tempo: { type: 'integer', description: 'Tempo in BPM (typically 55 to 160).' },
    style: { type: 'string', description: 'Musical genre/style, e.g. Nigerian Gospel, Highlife, Afro-Praise, Afrobeat, Juju, Alujo, Makossa, Hymn, Gospel, Ballad, Folk, Pop, Choir (SATB).' },
    mood: { type: 'string', description: 'Brief mood descriptor (e.g. Reflective, Uplifting).' },
    purpose: {
      type: 'string',
      enum: ['choir-satb', 'solo', 'duet-trio', 'worship-band', 'instrumental', 'hymn'],
      description: 'Intended script format.',
    },
    instruments: {
      type: 'array',
      items: { type: 'string' },
      description: 'Recommended or specified voices and instruments.',
    },
    musicalNotes: {
      type: 'string',
      description: 'Practical performance, punctuation, breathing, and arrangement guidance.',
    },
    abc: {
      type: 'string',
      description:
        'Complete, strictly valid ABC notation v2.1 starting with X:1, T:, M:, L:1/8, Q:1/4=<tempo>, K:<key>, followed by playable melody measures with optional chord symbols in double quotes like "C" and aligned w: lyric lines directly under the melody notes.',
    },
    sections: {
      type: 'array',
      description: 'Ordered song sections containing aligned chords, Tonic Sol-fa, optional SATB parts, and punctuated lyrics.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Outro', 'Refrain', 'Tag'],
          },
          label: { type: 'string', description: 'Display heading such as Verse 1 or Chorus.' },
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                chords: {
                  type: 'string',
                  description: 'Chord symbols spaced to sit above beats, e.g. "C          G          Am         F".',
                },
                solfa: {
                  type: 'string',
                  description:
                    'Accurate Tonic Sol-fa using standard notation: d r m f s l t (upper octave d\', r\'; lower octave s,, l,; sustains -; beat separators : ; barlines | ; double barline || ; half beats . ; chromatic notes like fe, ta, se). Align visually with the lyric syllables.',
                },
                lyrics: {
                  type: 'string',
                  description: 'Properly punctuated, well-cased lyric line matching the sol-fa phrasing.',
                },
                note: {
                  type: 'string',
                  description: 'Optional brief note about punctuation pause, breath mark, or dynamic inflection.',
                },
                parts: {
                  type: 'object',
                  properties: {
                    S: { type: 'string', description: 'Soprano Tonic Sol-fa line (for choir/SATB/hymn).' },
                    A: { type: 'string', description: 'Alto Tonic Sol-fa line (for choir/SATB/hymn).' },
                    T: { type: 'string', description: 'Tenor Tonic Sol-fa line (for choir/SATB/hymn).' },
                    B: { type: 'string', description: 'Bass Tonic Sol-fa line (for choir/SATB/hymn).' },
                    inst: { type: 'string', description: 'Optional instrument cue note.' },
                  },
                },
              },
              required: ['chords', 'solfa', 'lyrics'],
            },
          },
        },
        required: ['type', 'label', 'lines'],
      },
    },
  },
  required: ['title', 'composer', 'key', 'timeSignature', 'tempo', 'style', 'abc', 'sections'],
};

const SYSTEM_MUSIC_ENGINE = `You are a master choral arranger, lyric editor, Tonic Sol-fa transcriber, and sheet music engraver.
Your job is to listen to recordings, read song sheet images, or refine typed lyrics with genuine musical wisdom:
1. Punctuation & Poetic Wisdom: Apply accurate, natural punctuation (commas at breath pauses, periods at resolved cadences, semicolons for connected thoughts, exclamation or question marks for vocal inflection, em-dashes for holds or turns) so lyrics read smoothly and match how a singer naturally breathes and phrases.
2. Strict Tonic Sol-fa Accuracy (PURE Curwen ONLY — NEVER write C, D, E, F, G, A, B letter note names inside solfa!):
   - Diatonic scale degrees: d r m f s l t (upper octave d' r' m' ; lower octave s, l, t,)
   - Full chromatic & minor degrees — use whenever sung: de (#d), ra (b r), re (#r), ma (b m), fe (#f), ba (b s), se (#s), la (b l), le (#l), ta (b t)
   - NEVER write chord symbols (like C, Dm, G7, Am) or pitch letter names (like C4, D, E, G) inside the solfa or parts.{S,A,T,B} fields! Put chords ONLY inside the chords field.
   - Repeated syllables MUST remain separate notes: if a singer sings "Hal-le-lu-jah" on the same note, write "d : d : d : d" (NOT "d - - -").
   - Barlines: | (and final ||), Beat colons: : , Half-beat dot: . , Quarter-beat comma: , , Sustained note: - , Rest: 0
   - If the song purpose is choir-satb, duet-trio, or hymn, populate lines[].parts (S, A, T, and B) with comfortable singable harmony parts!
3. ABC Notation Validity (Strict):
   - Always start with:
     X:1
     T:<Title>
     C:<Composer>
     M:<timeSignature>
     L:1/8
     Q:1/4=<tempo>
     K:<key>
   - Use standard ABC pitches (C D E F G A B c d e f g a b c') in the specified key.
   - Use barlines | that add up accurately to the meter M:.
   - Include tasteful chord symbols in quotes (e.g. "C"C2 E2 G2 E2 |) and aligned lyric lines starting with w: underneath each music line.
   - Never output markdown fences or explanatory prose inside the abc field.
4. Preserve the user's original words, intent, and soul. Never invent filler verses that contradict what the user sang or uploaded.`;

function ensureKeyInEnvironment(): string | null {
  if (!process.env.GEMINI_API_KEY) {
    return 'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.';
  }
  return null;
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));

// Basic response hardening headers (safe inside AI Studio preview iframe)
app.use((_req: Request, res: Response, next: express.NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Zero-dependency sliding-window rate limiter (protects Gemini quota & server CPU/RAM)
type RateBucket = { timestamps: number[] };
function createRateLimiter(opts: {
  windowMs: number;
  maxPerIp: number;
  maxGlobal: number;
  label: string;
}) {
  const buckets = new Map<string, RateBucket>();
  let globalTimestamps: number[] = [];

  const cleanup = setInterval(() => {
    const cutoff = Date.now() - opts.windowMs;
    for (const [ip, bucket] of buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
      if (bucket.timestamps.length === 0) buckets.delete(ip);
    }
    globalTimestamps = globalTimestamps.filter((t) => t > cutoff);
  }, Math.max(30_000, Math.min(opts.windowMs, 120_000)));
  if (typeof cleanup.unref === 'function') cleanup.unref();

  return (req: Request, res: Response, next: express.NextFunction) => {
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const ip = rawIp.slice(0, 64);

    globalTimestamps = globalTimestamps.filter((t) => t > cutoff);
    if (globalTimestamps.length >= opts.maxGlobal) {
      const retrySec = Math.max(5, Math.ceil((globalTimestamps[0] + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `The server is handling a lot of ${opts.label} requests right now. Please wait ${retrySec} seconds and try again.`,
      });
      return;
    }

    const bucket = buckets.get(ip) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
    if (bucket.timestamps.length >= opts.maxPerIp) {
      const retrySec = Math.max(5, Math.ceil((bucket.timestamps[0] + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Too many ${opts.label} requests from your device. Please wait ${retrySec} seconds and try again.`,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(ip, bucket);
    globalTimestamps.push(now);
    next();
  };
}

const voiceRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxPerIp: 10,
  maxGlobal: 40,
  label: 'voice & note scan',
});
const voiceHourlyLimit = createRateLimiter({
  windowMs: 60 * 60_000,
  maxPerIp: 80,
  maxGlobal: 300,
  label: 'hourly voice transcription',
});
const scanRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxPerIp: 6,
  maxGlobal: 25,
  label: 'document scan',
});
const aiStudioRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxPerIp: 15,
  maxGlobal: 60,
  label: 'AI studio',
});

// Concurrency cap on GAME ONNX inference so parallel uploads cannot spike RAM/CPU
const MAX_CONCURRENT_GAME = 2;
let activeGameJobs = 0;

async function runGameWithGuard(
  audioBuf: Buffer,
  mimeType: string,
  preferredKey?: string
): Promise<GameAnalysisResult> {
  if (activeGameJobs >= MAX_CONCURRENT_GAME) {
    const busyErr = new Error(
      'GAME note analyzer is busy with another recording right now. Please wait a few seconds and try again.'
    ) as Error & { status?: number };
    busyErr.status = 503;
    throw busyErr;
  }
  activeGameJobs += 1;
  try {
    return await analyzeAudioWithGame(audioBuf, mimeType, preferredKey);
  } finally {
    activeGameJobs = Math.max(0, activeGameJobs - 1);
  }
}

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    engine: 'GAME-INT8 (openvpi/GAME)',
    activeGameJobs,
    maxConcurrentGame: MAX_CONCURRENT_GAME,
  });
});

// 1. Voice Scan: Single fast multimodal pass (audio -> transcript + punctuation + Sol-fa + Staff)
app.post('/api/songs/transcribe-voice', voiceRateLimit, voiceHourlyLimit, async (req: Request, res: Response) => {
  const keyError = ensureKeyInEnvironment();
  if (keyError) {
    res.status(403).json({ error: keyError });
    return;
  }

  try {
    const {
      audioBase64,
      mimeType,
      mode,
      preferredKey,
      timeSignature,
      style,
      lyricsHint,
      purpose,
      pitchFingerprint,
    } = req.body ?? {};

    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 32) {
      res.status(400).json({ error: 'Please record or upload a valid audio clip first.' });
      return;
    }

    const decodedBuf = decodeBase64Clean(audioBase64);
    if (!decodedBuf || decodedBuf.length < 128) {
      res.status(400).json({
        error: 'The audio clip is empty or too short. Please record for at least 1–2 seconds or upload a valid audio file.',
      });
      return;
    }

    const cleanMime = canonicalizeAudioMime(mimeType, decodedBuf);
    if (!ALLOWED_AUDIO_MIMES.has(cleanMime)) {
      res.status(400).json({ error: `Unsupported audio format: ${cleanMime}. Please upload WAV, MP3, M4A, OGG, FLAC, AAC, or WebM.` });
      return;
    }
    const cleanBase64 = decodedBuf.toString('base64');

    const captureMode: 'sing' | 'speak' | 'hum' =
      mode === 'speak' || mode === 'hum' ? mode : 'sing';

    // Run OpenVPI GAME (INT8 ONNX) server-side to measure exact singing note boundaries,
    // repeated same-pitch notes, chromatic/minor inflections, and exact final ending note!
    let gameResult: GameAnalysisResult | null = null;
    let gameErrorMessage: string | null = null;
    if (captureMode !== 'speak') {
      try {
        gameResult = await runGameWithGuard(decodedBuf, cleanMime, preferredKey);
        console.info(
          `GAME extracted ${gameResult.notes.length} notes (${gameResult.detectedKey} ${gameResult.mode}, ending=${gameResult.endingSolfa}) in ${gameResult.processingMs}ms`
        );
      } catch (gameErr) {
        const msg = gameErr instanceof Error ? gameErr.message : String(gameErr);
        gameErrorMessage = msg;
        if (/over 90 seconds/i.test(msg)) {
          res.status(400).json({ error: msg, engine: 'GAME', fallbackUsed: false });
          return;
        }
        console.warn('GAME note extraction failed:', msg);
      }
    }

    const fpBlock = gameResult
      ? gameResult.promptSummary
      : pitchFingerprint && typeof pitchFingerprint === 'object'
      ? [
          'REFERENCE ACOUSTIC HINT (measured from the waveform — use ONLY as a gentle cross-check for tempo and ending pitch, trust your own musical ear first!):',
          `- Rough Tempo: ~${pitchFingerprint.tempoBpm || 80} BPM`,
          pitchFingerprint.detectedKey
            ? `- Rough Key Center: ${pitchFingerprint.detectedKey} (${pitchFingerprint.mode || 'Major'})`
            : '',
          pitchFingerprint.endingNote
            ? `- Final Sung Note Hint: ${pitchFingerprint.endingNote}`
            : '',
          pitchFingerprint.chromaticNotes?.length
            ? `- Possible Chromatic/Minor bends heard: ${pitchFingerprint.chromaticNotes.join(', ')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '';

    const userPrompt = [
      `Capture mode: ${
        captureMode === 'hum'
          ? 'Melody humming/singing without lyrics — listen carefully with your musical ear and transcribe the exact sung melodic contour into PURE Tonic Sol-fa (never letter notes!) with matching chords.'
          : captureMode === 'speak'
          ? 'Spoken lyrics/poem — transcribe accurately verbatim into rawTranscript, apply natural poetic punctuation, infer a fitting singable melody and chord progression, and write PURE Tonic Sol-fa.'
          : 'Sung vocal melody and lyrics — listen closely from the very first syllable to the very last note. Put the EXACT words heard into rawTranscript, match EVERY lyric phrase/syllable directly to its true sung Tonic Sol-fa melody, and place clean chords strictly inside the chords field.'
      }`,
      fpBlock,
      'CRITICAL ANTI-MEMORIZATION RULE: Even if you recognize the words from a famous hymn or gospel song, DO NOT write the standard memorized melody or ending from memory! Transcribe strictly what THIS singer actually sang in this recording — if they twist a note or end on a minor/chromatic note (such as de, ra, ma, la, ta, or se), keep THAT exact ending instead of resolving it to major d.',
      'CRITICAL PURE SOL-FA & CHORD SEPARATION RULE: Never write C, D, E, F, G, A, B letter notes or chord names inside ANY solfa or parts field. Put chords (like C, G, Eb, Ebm, Bbm, F) strictly in the chords field (which sits at the TOP above the staff). Use ONLY pure Curwen Tonic Sol-fa (d, r, m, f, s, l, t) in solfa — adding minor/chromatic notes (de, ra, re, ma, fe, ba, se, la, le, ta) ONLY where the singer genuinely bends/sings them! Keep repeated syllables on the same pitch as separate notes (e.g. "Hal-le-lu-jah" = d : d : d : d).',
      'Be accurate and complete from start to finish (do not skip the ending of 30-45s recordings). Do NOT write an abc field — the studio engraves staff notation directly from sections.',
      purpose === 'choir-satb'
        ? 'Purpose is Choir (SATB): include harmonious S, A, T, and B Tonic Sol-fa parts inside every line\'s parts object.'
        : '',
      lyricsHint ? `Songwriter hint/notes:\n${String(lyricsHint).slice(0, 1200)}` : '',
      preferredKey && preferredKey !== 'Auto' ? `Target Key: ${preferredKey}` : 'Key: Choose the true key matching the singing (prefer standard Major Doh keys unless the melody clearly lives in a minor key).',
      timeSignature && timeSignature !== 'Auto'
        ? `Target Time Signature: ${timeSignature}`
        : 'Time Signature: Choose the natural meter (including Nigerian compound meters like 6/8, 12/8, 9/8, 2/2, 7/8, or 4/4, 3/4).',
      style ? `Musical Style: ${style}` : '',
      'If the recording is silent or has no clear words/notes, do not invent lyrics — report that clearly in rawTranscript and phrasingNotes.',
      'Return strictly matching JSON with rawTranscript, song, pitchCheck, and phrasingNotes (2-4 short bullets).',
    ]
      .filter(Boolean)
      .join('\n\n');

    // Slim voice schema omits redundant abc (compiled instantly client-side) to cut latency by ~55%!
    const voiceSongSchema = {
      type: 'object',
      properties: {
        ...SONG_OBJECT_SCHEMA.properties,
      },
      required: ['title', 'composer', 'key', 'timeSignature', 'tempo', 'style', 'sections'],
    };
    delete (voiceSongSchema.properties as Record<string, unknown>).abc;

    // Fast 18s per-model timeout failover so a stalled model NEVER hangs the user!
    const { interaction, usedLabel, usedFallback } = await createInteractionWithFallback(
      {
        system_instruction: SYSTEM_MUSIC_ENGINE,
        input: [
          {
            type: 'audio',
            data: cleanBase64,
            mime_type: cleanMime,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              rawTranscript: { type: 'string' },
              phrasingNotes: { type: 'array', items: { type: 'string' } },
              pitchCheck: {
                type: 'object',
                properties: {
                  detectedKey: { type: 'string' },
                  mode: { type: 'string', enum: ['Major', 'Minor'] },
                  keyFeedback: { type: 'string' },
                  harmonyNotes: { type: 'string' },
                },
                required: ['detectedKey', 'mode', 'keyFeedback'],
              },
              song: voiceSongSchema,
            },
            required: ['rawTranscript', 'phrasingNotes', 'song'],
          },
        },
        store: false,
      },
      VOICE_PITCH_MODEL_CHAIN,
      32000
    );

    const parsed = parseJsonResponse<{
      rawTranscript: string;
      phrasingNotes: string[];
      pitchCheck?: { detectedKey?: string; mode?: 'Major' | 'Minor'; keyFeedback?: string; harmonyNotes?: string };
      song: Record<string, unknown>;
    }>(interaction.output_text, 'analyzing the voice recording');

    // Guarantee EVERY Sol-fa line & SATB part returned by online AI is pure Curwen Sol-fa (no stray C/D/E letters!)
    const songObj = parsed.song as {
      key?: string;
      sections?: Array<{
        lines?: Array<{
          solfa?: string;
          parts?: { S?: string; A?: string; T?: string; B?: string; inst?: string };
        }>;
      }>;
    };
    const songKey = typeof songObj?.key === 'string' && songObj.key.trim() ? songObj.key.trim() : 'C';
    if (Array.isArray(songObj?.sections)) {
      for (const sec of songObj.sections) {
        if (!Array.isArray(sec?.lines)) continue;
        for (const ln of sec.lines) {
          if (typeof ln.solfa === 'string') ln.solfa = serverSanitizeSolfa(ln.solfa, songKey);
          if (ln.parts && typeof ln.parts === 'object') {
            if (typeof ln.parts.S === 'string') ln.parts.S = serverSanitizeSolfa(ln.parts.S, songKey);
            if (typeof ln.parts.A === 'string') ln.parts.A = serverSanitizeSolfa(ln.parts.A, songKey);
            if (typeof ln.parts.T === 'string') ln.parts.T = serverSanitizeSolfa(ln.parts.T, songKey);
            if (typeof ln.parts.B === 'string') ln.parts.B = serverSanitizeSolfa(ln.parts.B, songKey);
          }
        }
      }
    }

    const extraNotes = Array.isArray(parsed.phrasingNotes) ? [...parsed.phrasingNotes] : [];
    if (parsed.pitchCheck?.keyFeedback && !extraNotes.includes(parsed.pitchCheck.keyFeedback)) {
      extraNotes.unshift(parsed.pitchCheck.keyFeedback);
    }
    if (parsed.pitchCheck?.harmonyNotes) {
      extraNotes.push(parsed.pitchCheck.harmonyNotes);
    }

    if (gameResult) {
      extraNotes.unshift(
        `GAME measured ${gameResult.notes.length} vocal note${gameResult.notes.length === 1 ? '' : 's'} (${gameResult.detectedKey} ${gameResult.mode}, ~${gameResult.tempoBpm} BPM) · ending note: ${gameResult.endingSolfa}${gameResult.endingIsChromatic ? ' (minor/chromatic ending preserved)' : ''}.`
      );
    }

    if (gameErrorMessage && captureMode !== 'speak') {
      extraNotes.unshift(
        `Notice: GAME note measurement did not complete (${gameErrorMessage}). Lyrics and Sol-fa below came from Gemini listening directly (fallback disclosed).`
      );
    }

    res.json({
      rawTranscript: parsed.rawTranscript || '',
      phrasingNotes: extraNotes,
      pitchCheck: parsed.pitchCheck,
      song: parsed.song,
      engineUsed: gameResult ? `GAME + ${usedLabel}` : `${usedLabel} (GAME unavailable)`,
      engine: gameResult ? 'GAME' : 'Gemini',
      usedFallback,
      gameFallbackReason: gameErrorMessage || undefined,
      gameAnalysis: gameResult
        ? {
            detectedKey: gameResult.detectedKey,
            mode: gameResult.mode,
            keyConfidencePct: gameResult.keyConfidencePct,
            tempoBpm: gameResult.tempoBpm,
            tuningAccuracyPct: gameResult.tuningAccuracyPct,
            avgCentsOffset: gameResult.avgCentsOffset,
            noteCount: gameResult.notes.length,
            repeatedNoteCount: gameResult.repeatedNoteCount,
            chromaticNotes: gameResult.chromaticNotes,
            endingSolfa: gameResult.endingSolfa,
            endingIsChromatic: gameResult.endingIsChromatic,
            processingMs: gameResult.processingMs,
            model: gameResult.model,
          }
        : undefined,
    });
  } catch (err) {
    const info = getApiErrorInfo(err);
    res.status(info.status).json({ error: info.message });
  }
});

// 1a. Dedicated OpenVPI GAME Pitch & Note Endpoint (strictly NO hidden fallback)
async function handleGamePitchNotes(req: Request, res: Response) {
  try {
    const { audioBase64, mimeType, preferredKey } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 32) {
      res.status(400).json({ error: 'Please record or upload a valid audio clip first.', engine: 'GAME', fallbackUsed: false });
      return;
    }
    const decodedBuf = decodeBase64Clean(audioBase64);
    if (!decodedBuf || decodedBuf.length < 128) {
      res.status(400).json({ error: 'The audio clip is empty or too short.', engine: 'GAME', fallbackUsed: false });
      return;
    }
    if (decodedBuf.length > 18 * 1024 * 1024) {
      res.status(413).json({
        error: 'Audio file is too large (max 18 MB). Please trim it to 90 seconds or shorter.',
        engine: 'GAME',
        fallbackUsed: false,
      });
      return;
    }
    const cleanMime = canonicalizeAudioMime(mimeType, decodedBuf);
    if (!ALLOWED_AUDIO_MIMES.has(cleanMime)) {
      res.status(400).json({ error: `Unsupported audio format: ${cleanMime}.`, engine: 'GAME', fallbackUsed: false });
      return;
    }
    const result = await runGameWithGuard(decodedBuf, cleanMime, preferredKey);
    res.json({
      engine: 'GAME',
      fallbackUsed: false,
      ...result,
    });
  } catch (err) {
    const anyErr = err as { status?: number; message?: string };
    const message = anyErr?.message || 'GAME note measurement failed.';
    const status =
      anyErr?.status ||
      (/over 90 seconds/i.test(message) ? 400 : /did not detect clear sung notes/i.test(message) ? 422 : 500);
    res.status(status).json({ error: message, engine: 'GAME', fallbackUsed: false });
  }
}

app.post('/api/songs/pitch-notes', voiceRateLimit, voiceHourlyLimit, handleGamePitchNotes);
app.post('/api/songs/game-scan', voiceRateLimit, voiceHourlyLimit, handleGamePitchNotes);

// 1b. Fast Verbatim Speech Recognition Endpoint (dedicated gemini-3.5-transcribe)
app.post('/api/songs/quick-transcribe', voiceRateLimit, voiceHourlyLimit, async (req: Request, res: Response) => {
  const keyError = ensureKeyInEnvironment();
  if (keyError) {
    res.status(403).json({ error: keyError });
    return;
  }

  try {
    const { audioBase64, mimeType } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Audio clip is required.' });
      return;
    }
    const decodedBuf = decodeBase64Clean(audioBase64);
    if (!decodedBuf || decodedBuf.length < 128) {
      res.status(400).json({ error: 'The audio clip is empty or too short.' });
      return;
    }
    const cleanMime = canonicalizeAudioMime(mimeType, decodedBuf);
    if (!ALLOWED_AUDIO_MIMES.has(cleanMime)) {
      res.status(400).json({ error: `Unsupported audio format: ${cleanMime}.` });
      return;
    }
    const cleanBase64 = decodedBuf.toString('base64');
    if (!isModelCoolingDown('gemini-3.5-transcribe')) {
      try {
        const transcription = await audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            { type: 'audio', data: cleanBase64, mime_type: cleanMime },
            { type: 'text', text: 'Transcribe all spoken or sung words verbatim with line breaks at pauses.' },
          ],
          store: false,
        });
        res.json({ text: (transcription.output_text || '').trim(), engineUsed: 'Gemini 3.5 Transcribe' });
        return;
      } catch (primaryErr) {
        if (!isTransientOverloadError(primaryErr)) throw primaryErr;
        modelCooldownUntil.set('gemini-3.5-transcribe', Date.now() + parseRetryDelayMs(primaryErr));
        console.info('gemini-3.5-transcribe temporarily busy; failing over to backup transcription model.');
      }
    }
    const { interaction, usedLabel } = await createInteractionWithFallback({
      input: [
        { type: 'audio', data: cleanBase64, mime_type: cleanMime },
        { type: 'text', text: 'Transcribe all spoken or sung words verbatim with line breaks at pauses. Output only the transcript.' },
      ],
      store: false,
    });
    res.json({ text: (interaction.output_text || '').trim(), engineUsed: usedLabel });
  } catch (err) {
    const info = getApiErrorInfo(err);
    res.status(info.status).json({ error: info.message });
  }
});

// 2. Multi-Page PDF, Script Document & Image Scan, Alignment, and Mistake Balancing
app.post('/api/songs/scan-pages', scanRateLimit, async (req: Request, res: Response) => {
  const keyError = ensureKeyInEnvironment();
  if (keyError) {
    res.status(403).json({ error: keyError });
    return;
  }

  try {
    const {
      files,
      images,
      targetStyle,
      targetKey,
      strictVerbatim,
      existingSong,
      balanceMode,
    } = req.body ?? {};

    const incomingItems: Array<{
      kind?: 'image' | 'pdf' | 'text';
      base64?: string;
      textContent?: string;
      mimeType?: string;
      filename?: string;
    }> = Array.isArray(files) && files.length > 0 ? files : Array.isArray(images) ? images : [];

    if (incomingItems.length === 0) {
      res.status(400).json({ error: 'Please upload at least one PDF, script document, or song sheet image to scan.' });
      return;
    }
    if (incomingItems.length > 10) {
      res.status(400).json({ error: 'You can scan and align up to 10 files/pages at a time.' });
      return;
    }

    const inputBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    let validItemCount = 0;

    for (let idx = 0; idx < incomingItems.length; idx++) {
      const item = incomingItems[idx];
      const name = item?.filename || `page-${idx + 1}`;
      const mimeFromBody = normalizeMime(item?.mimeType, '');
      const isTextItem =
        item?.kind === 'text' ||
        ALLOWED_TEXT_MIMES.has(mimeFromBody) ||
        /\.(txt|md|markdown)$/i.test(name);
      const isPdfItem =
        item?.kind === 'pdf' ||
        ALLOWED_DOC_MIMES.has(mimeFromBody) ||
        /\.pdf$/i.test(name);

      if (isTextItem) {
        const textBody = typeof item?.textContent === 'string' ? item.textContent.trim() : '';
        if (!textBody) continue;
        validItemCount++;
        inputBlocks.push({
          type: 'text',
          text: `Uploaded Script Document #${idx + 1} (${name}):\n"""\n${textBody.slice(0, 30000)}\n"""`,
        });
        continue;
      }

      if (!item?.base64 || typeof item.base64 !== 'string') continue;

      if (isPdfItem) {
        const validatedPdf = sniffAndValidatePdf(item.base64, name);
        if ('error' in validatedPdf) {
          res.status(400).json({ error: validatedPdf.error });
          return;
        }
        validItemCount++;
        inputBlocks.push({
          type: 'text',
          text: `Uploaded PDF Document #${idx + 1} (${name}) — read EVERY page of this PDF completely.`,
        });
        inputBlocks.push({
          type: 'document',
          mime_type: validatedPdf.mimeType,
          data: validatedPdf.base64,
        });
        continue;
      }

      const validatedImg = sniffAndValidateImage(item.base64, item?.mimeType, name);
      if ('error' in validatedImg) {
        res.status(400).json({ error: validatedImg.error });
        return;
      }
      validItemCount++;
      inputBlocks.push({
        type: 'text',
        text: `Uploaded Page Image #${idx + 1} (${name})`,
      });
      inputBlocks.push({
        type: 'image',
        mime_type: validatedImg.mimeType,
        data: validatedImg.base64,
      });
    }

    if (validItemCount === 0) {
      res.status(400).json({ error: 'No readable PDF, script text, or image files were found in your upload.' });
      return;
    }

    const shouldMergeWithExisting = Boolean(
      existingSong && typeof existingSong === 'object' && Array.isArray(existingSong.sections)
    );
    const shouldBalance = balanceMode !== false;

    const existingSongBlock = shouldMergeWithExisting
      ? `\n\nEXISTING OPEN SCRIPT TO INTEGRATE & BALANCE WITH:\n${JSON.stringify({
          title: existingSong.title,
          composer: existingSong.composer,
          key: existingSong.key,
          timeSignature: existingSong.timeSignature,
          tempo: existingSong.tempo,
          style: existingSong.style,
          purpose: existingSong.purpose,
          instruments: existingSong.instruments,
          sections: existingSong.sections,
        }).slice(0, 18000)}`
      : '';

    inputBlocks.push({
      type: 'text',
      text: [
        `Read and scan ALL ${validItemCount} uploaded file(s) (PDF documents, script text, and/or images) — including every page inside each PDF — and translate/convert everything into ONE unified, perfectly aligned SolfaCraft song score.`,
        strictVerbatim !== false
          ? 'STRICT COMPLETENESS RULE: Do NOT omit, skip, shorten, or summarize any word, line, repeat, verse, chorus, bridge, chord, sol-fa syllable, SATB part, or staff phrase visible in any page or PDF.'
          : 'Merge cleanly while harmonizing duplicate markers.',
        shouldMergeWithExisting
          ? 'MERGE INTO EXISTING SCRIPT RULE: Blend and place the newly translated material smoothly inside/alongside the writer\'s EXISTING OPEN SCRIPT below. Preserve the writer\'s existing verses, chords, and intent while unifying the key, meter, style, section naming, and flow between the old script and the uploaded file(s).'
          : '',
        shouldBalance
          ? [
              'MISTAKE WEIGHING & BALANCING RULE (CRITICAL):',
              '- Carefully inspect BOTH the uploaded document(s)/images' + (shouldMergeWithExisting ? ' and the writer\'s existing open script' : '') + ' for errors or rough spots.',
              '- Look for beat count mismatches, missing or extra barlines, awkward punctuation/breath pauses, mismatched chords or wrong key accidentals, octave/vocal range slips, spelling typos, omitted repeated notes (e.g. "so, so mi, mi" must keep every repeated note), or inconsistent Sol-fa rhythm marks.',
              '- At each mistake spot, pause and WEIGH what the writer was musically and lyrically trying to achieve, then apply the most natural, balanced fix that keeps their soul and intention intact.',
              '- Log EVERY meaningful fix in `balanceReview` with: `location` (e.g. "Verse 1, Line 2" or "PDF p.2, Chorus"), `originalIssue` (what looked off), `intendedMeaning` (what the writer appeared to be aiming for), and `balancedFix` (how you balanced/fixed it).',
            ].join('\n')
          : 'Return an empty `balanceReview` array only if no edits were needed.',
        targetStyle ? `Unified Output Style: ${targetStyle}` : 'Unify everything into a single consistent manuscript style.',
        targetKey && targetKey !== 'Auto'
          ? `Transpose / unify all notation into Key of ${targetKey}.`
          : shouldMergeWithExisting && existingSong.key
          ? `Keep the unified score in the existing script's key (${existingSong.key}) unless the uploaded material clearly establishes a better shared key (explain any key change in balanceReview/alignmentNotes).`
          : 'Detect the primary key from the uploaded pages and keep the entire merged score in that unified key.',
        'If pages or documents are out of order, place them in the TRUE logical song order in `song.sections` and explain the mapping in `pageOrder`.',
        'If SATB choir parts appear anywhere (or if the existing script uses SATB/choir), preserve and harmonize S, A, T, B inside each line\'s parts object.',
        'Ensure every section has natural punctuation, accurate Tonic Sol-fa (strict Curwen symbols with |, :, ., ,, -, 0), aligned chords, and strictly valid playable ABC Staff Notation with aligned w: lyrics matching the merged song.',
        existingSongBlock,
      ]
        .filter(Boolean)
        .join('\n\n'),
    });

    const { interaction, usedLabel, usedFallback } = await createInteractionWithFallback({
      system_instruction: SYSTEM_MUSIC_ENGINE,
      input: inputBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            pageOrder: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  uploadedIndex: { type: 'integer', description: '1-based index from uploaded order.' },
                  detectedOrder: { type: 'integer', description: '1-based position in final aligned song.' },
                  label: { type: 'string', description: 'Short section/page summary label.' },
                  extractedSummary: { type: 'string', description: 'What lines/music were recovered from this page or PDF.' },
                },
                required: ['uploadedIndex', 'detectedOrder', 'label', 'extractedSummary'],
              },
            },
            alignmentNotes: {
              type: 'array',
              items: { type: 'string' },
              description: 'Notes about how style, punctuation, keys, or page order were harmonized.',
            },
            completenessCheck: {
              type: 'string',
              description: 'Plain-language confirmation that every readable line across all uploaded PDFs, scripts, and images was included.',
            },
            balanceReview: {
              type: 'array',
              description: 'Every error or rough spot found, what the writer was trying to do there, and how it was weighed and balanced.',
              items: {
                type: 'object',
                properties: {
                  location: { type: 'string', description: 'Exact spot, e.g. Verse 1, Line 2 or PDF p.2 Chorus.' },
                  originalIssue: { type: 'string', description: 'The mistake, mismatch, or rough spot noticed.' },
                  intendedMeaning: { type: 'string', description: 'What the writer was trying to do musically or lyrically at that spot.' },
                  balancedFix: { type: 'string', description: 'The balanced fix applied to honor their intent.' },
                },
                required: ['location', 'originalIssue', 'intendedMeaning', 'balancedFix'],
              },
            },
            song: SONG_OBJECT_SCHEMA,
          },
          required: ['pageOrder', 'alignmentNotes', 'completenessCheck', 'balanceReview', 'song'],
        },
      },
      store: false,
    });

    const parsed = parseJsonResponse<{
      pageOrder: Array<Record<string, unknown>>;
      alignmentNotes: string[];
      completenessCheck: string;
      balanceReview?: Array<Record<string, unknown>>;
      song: Record<string, unknown>;
    }>(interaction.output_text, 'scanning, translating, and balancing the uploaded song files');

    res.json({
      ...parsed,
      balanceReview: Array.isArray(parsed.balanceReview) ? parsed.balanceReview : [],
      engineUsed: usedLabel,
      usedFallback,
    });
  } catch (err) {
    const info = getApiErrorInfo(err);
    res.status(info.status).json({ error: info.message });
  }
});

// 3. Fast Deep AI Check: Polish & Notate existing song in Studio (preserves purpose, instruments & SATB parts)
app.post('/api/songs/refine', aiStudioRateLimit, async (req: Request, res: Response) => {
  const keyError = ensureKeyInEnvironment();
  if (keyError) {
    res.status(403).json({ error: keyError });
    return;
  }

  try {
    const { song, instructions } = req.body ?? {};
    if (!song || !Array.isArray(song.sections)) {
      res.status(400).json({ error: 'Valid song data is required to refine.' });
      return;
    }

    // Strip redundant verbose fields to cut latency significantly; the Studio rebuilds ABC cleanly from sections
    const compactSong = {
      title: song.title,
      composer: song.composer,
      key: song.key,
      timeSignature: song.timeSignature,
      tempo: song.tempo,
      style: song.style,
      purpose: song.purpose,
      instruments: song.instruments,
      meterLabel: song.meterLabel,
      mood: song.mood,
      sections: song.sections,
    };

    const prompt = [
      'Run a fast, accurate musical & lyric edit on this song draft:',
      '- Fix punctuation, capitalization, and breath pauses on every lyric line.',
      '- Check and balance Tonic Sol-fa barlines (| and final ||), beat colons (:), half-beat dots (.), quarter-beat commas (,), and repeated notes (never drop repeated notes like "so, so mi, mi").',
      '- Preserve the writer\'s words, purpose, and instruments. If purpose is choir-satb, duet-trio, or hymn, check/keep comfortable S, A, T, B ranges.',
      '- Align chord symbols cleanly above bars.',
      '- Output a clean, valid ABC Staff Notation score matching the key, meter, tempo, melody, chords, and aligned w: lyrics.',
      '- Keep changesSummary to 2–5 short, plain-language bullets.',
      instructions ? `Specific songwriter request: ${String(instructions).slice(0, 800)}` : '',
      `Song JSON:\n${JSON.stringify(compactSong)}`,
    ]
      .filter(Boolean)
      .join('\n');

    const { interaction, usedLabel, usedFallback } = await createInteractionWithFallback({
      system_instruction: SYSTEM_MUSIC_ENGINE,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            changesSummary: {
              type: 'array',
              items: { type: 'string' },
              description: '2-5 short plain-language bullets summarizing fixes made.',
            },
            song: SONG_OBJECT_SCHEMA,
          },
          required: ['changesSummary', 'song'],
        },
      },
      store: false,
    });

    const parsed = parseJsonResponse<{
      changesSummary: string[];
      song: Record<string, unknown>;
    }>(interaction.output_text, 'refining the song');

    res.json({ ...parsed, engineUsed: usedLabel, usedFallback });
  } catch (err) {
    const info = getApiErrorInfo(err);
    res.status(info.status).json({ error: info.message });
  }
});

// 4. Generate Song Score from Raw Lyrics
app.post('/api/songs/generate-notation', aiStudioRateLimit, async (req: Request, res: Response) => {
  const keyError = ensureKeyInEnvironment();
  if (keyError) {
    res.status(403).json({ error: keyError });
    return;
  }

  try {
    const { lyrics, title, key, timeSignature, tempo, style, purpose, instruments } = req.body ?? {};
    if (!lyrics || typeof lyrics !== 'string' || !lyrics.trim()) {
      res.status(400).json({ error: 'Please paste or type your lyrics first.' });
      return;
    }

    const prompt = [
      `Convert these raw lyrics into a complete, well-punctuated song in both Tonic Sol-fa and Staff Notation (ABC).`,
      title ? `Title: ${String(title).slice(0, 120)}` : '',
      purpose ? `Purpose: ${String(purpose)}` : '',
      Array.isArray(instruments) && instruments.length > 0
        ? `Instruments / Voices: ${instruments.join(', ')}`
        : '',
      purpose === 'choir-satb' || purpose === 'hymn'
        ? 'Populate S, A, T, B Tonic Sol-fa harmony parts inside every line\'s parts object.'
        : '',
      key && key !== 'Auto' ? `Key: ${key}` : '',
      timeSignature && timeSignature !== 'Auto' ? `Time Signature: ${timeSignature}` : '',
      tempo ? `Tempo BPM: ${Number(tempo)}` : '',
      style ? `Style: ${String(style).slice(0, 60)}` : '',
      `Raw Lyrics:\n"""\n${lyrics.slice(0, 8000)}\n"""`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const { interaction, usedLabel } = await createInteractionWithFallback({
      system_instruction: SYSTEM_MUSIC_ENGINE,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            song: SONG_OBJECT_SCHEMA,
          },
          required: ['song'],
        },
      },
      store: false,
    });

    const parsed = parseJsonResponse<{ song: Record<string, unknown> }>(
      interaction.output_text,
      'generating notation from lyrics'
    );

    res.json({ ...parsed, engineUsed: usedLabel });
  } catch (err) {
    const info = getApiErrorInfo(err);
    res.status(info.status).json({ error: info.message });
  }
});

// 6. AI Playback Arranger: Clarifies Sol-fa rhythm/phrasing (ensuring zero skipped notes or stuck sustains),
//    fills missing tasteful chords, and returns optimal studio sound engine settings for Play All
app.post('/api/songs/arrange-playback', aiStudioRateLimit, async (req: Request, res: Response) => {
  const keyError = ensureKeyInEnvironment();
  if (keyError) {
    res.status(403).json({ error: keyError });
    return;
  }

  try {
    const { song } = req.body ?? {};
    if (!song || typeof song !== 'object') {
      res.status(400).json({ error: 'Please provide a song to arrange.' });
      return;
    }

    const prompt = [
      `Prepare this song for crystal-clear full-ensemble playback (Vocals/SATB + Piano + Strings).`,
      `CRITICAL RULES:`,
      `1. Preserve EVERY SINGLE NOTE and repeated note the user wrote (for example, if they wrote "so, so mi, mi, fa, re, mi, do, re, re", convert cleanly to standard single-letter Tonic Sol-fa keeping every repeated note distinct: e.g. "| s.s : m.m : f.r : m.d | r : r : - : 0 |", NEVER omitting or merging repeated notes!).`,
      `2. Follow strict Curwen Tonic Sol-fa rhythm rules:`,
      `   - "|" = barline (strong beat 1 stress), "||" = final barline`,
      `   - ":" = full beat divider matching M: time signature`,
      `   - "." = half-beat divider (e.g. s.s, m.m, d.r)`,
      `   - "," = quarter-beat divider between notes (use spaces "d , r" or inline "d,r"; trailing "s," ONLY for lower octave!)`,
      `   - "-" = intentional hold/sustain ONLY where the phrase truly sustains`,
      `   - "0" = rest/silence`,
      `   - "~" = natural vocal breath pause at commas/semicolons/line ends`,
      `   - Dynamics: use pp, p, mp, mf, (f) (never bare "f" because bare "f" is the note Fa!), cresc., dim., rit.`,
      `3. Keep all lyrics intact and well-punctuated. Add tasteful chords in the song's key above every bar where chords are empty or sparse so Piano and Strings accompany cleanly.`,
      `4. Choose the best studio arrangement settings: pianoStyle ("ballad", "rhythmic", "highlife", "afro-gospel", "arpeggio", or "hymn"), reverbAmount (0.10 to 0.30), stringsWarmth (0.45 to 0.90), and vocalClarity (0.75 to 1.0).`,
      `Current Song JSON:\n${JSON.stringify(song).slice(0, 18000)}`,
    ].join('\n');

    const { interaction, usedLabel } = await createInteractionWithFallback({
      system_instruction: SYSTEM_MUSIC_ENGINE,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            song: SONG_OBJECT_SCHEMA,
            arrangement: {
              type: 'object',
              properties: {
                pianoStyle: {
                  type: 'string',
                  enum: ['ballad', 'rhythmic', 'highlife', 'afro-gospel', 'arpeggio', 'hymn'],
                },
                reverbAmount: { type: 'number' },
                stringsWarmth: { type: 'number' },
                vocalClarity: { type: 'number' },
                summary: { type: 'string' },
              },
              required: ['pianoStyle', 'reverbAmount', 'stringsWarmth', 'vocalClarity', 'summary'],
            },
            notes: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['song', 'arrangement', 'notes'],
        },
      },
      store: false,
    });

    const parsed = parseJsonResponse<{
      song: Record<string, unknown>;
      arrangement: {
        pianoStyle: 'ballad' | 'rhythmic' | 'highlife' | 'afro-gospel' | 'arpeggio' | 'hymn';
        reverbAmount: number;
        stringsWarmth: number;
        vocalClarity: number;
        summary: string;
      };
      notes: string[];
    }>(interaction.output_text, 'arranging playback sound');

    res.json({ ...parsed, engineUsed: usedLabel });
  } catch (err) {
    const info = getApiErrorInfo(err);
    res.status(info.status).json({ error: info.message });
  }
});

// Express JSON/payload error handler so clients always receive valid JSON instead of dropped/HTML errors
app.use((err: { status?: number; type?: string; message?: string }, _req: Request, res: Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({
      error: 'The uploaded audio or image files are too large. Try a shorter clip or fewer high-resolution images.',
    });
    return;
  }
  res.status(err?.status || 500).json({
    error: err?.message || 'Unexpected server error occurred.',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SolfaCraft server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
