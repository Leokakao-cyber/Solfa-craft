import abcjs from 'abcjs';
import { jsPDF } from 'jspdf';
import {
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  BorderStyle,
} from 'docx';
import type { Song } from '../types/song';
import {
  sanitizeFilename,
  songToPlainText,
  transposeKeyName,
  triggerDownload,
} from './musicUtils';

async function renderAbcToPng(
  abc: string,
  transposeSemitones: number,
  targetWidthPx = 1100
): Promise<{ dataUrl: string; bytes: Uint8Array; width: number; height: number } | null> {
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.width = `${targetWidthPx}px`;
  container.style.background = '#ffffff';
  document.body.appendChild(container);

  try {
    abcjs.renderAbc(container, abc, {
      staffwidth: targetWidthPx - 40,
      scale: 1.05,
      visualTranspose: transposeSemitones,
      paddingtop: 12,
      paddingbottom: 12,
      paddingleft: 16,
      paddingright: 16,
      add_classes: true,
    });

    const svgEl = container.querySelector('svg');
    if (!svgEl) return null;

    const bbox = svgEl.getBoundingClientRect();
    const width = Math.max(400, Math.ceil(Number(svgEl.getAttribute('width')) || bbox.width || targetWidthPx));
    const height = Math.max(120, Math.ceil(Number(svgEl.getAttribute('height')) || bbox.height || 240));

    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svgEl.setAttribute('width', String(width));
    svgEl.setAttribute('height', String(height));
    svgEl.style.backgroundColor = '#ffffff';

    const serialized = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to rasterize sheet music SVG.'));
        image.src = url;
      });

      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1];
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      return { dataUrl, bytes, width, height };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  } finally {
    document.body.removeChild(container);
  }
}

export async function exportSongToPdf(song: Song, transposeSemitones = 0): Promise<void> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 48;
  const usableWidth = pageWidth - marginX * 2;
  const displayedKey = transposeKeyName(song.key, transposeSemitones);

  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 52;
    }
  };

  // Title Header
  doc.setFont('times', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(20, 20, 22);
  doc.text(song.title || 'Untitled Song', marginX, y);
  y += 20;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(92, 92, 102);
  const metaLine = [
    song.composer || 'Original Draft',
    `Doh is ${displayedKey}`,
    song.timeSignature,
    `${song.tempo} BPM`,
    song.style,
    song.meterLabel || '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  doc.text(metaLine, marginX, y);
  y += 14;

  if (song.instruments && song.instruments.length > 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 120);
    doc.text(`Voices / Instruments: ${song.instruments.join(', ')}`, marginX, y);
    y += 12;
  }

  doc.setDrawColor(214, 214, 218);
  doc.setLineWidth(0.75);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 20;

  // Staff Notation Snapshot
  const png = await renderAbcToPng(song.abc, transposeSemitones, 980);
  if (png) {
    const drawWidth = usableWidth;
    const drawHeight = (png.height / png.width) * drawWidth;
    if (drawHeight <= pageHeight - 160) {
      ensureSpace(drawHeight + 24);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 90);
      doc.text('STAFF NOTATION', marginX, y);
      y += 8;
      doc.addImage(png.dataUrl, 'PNG', marginX, y, drawWidth, drawHeight);
      y += drawHeight + 22;
    } else {
      const maxH = pageHeight - y - 70;
      const fitScale = Math.min(usableWidth / png.width, Math.max(200, maxH) / png.height);
      const fitW = png.width * fitScale;
      const fitH = png.height * fitScale;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 90);
      doc.text('STAFF NOTATION', marginX, y);
      y += 8;
      doc.addImage(png.dataUrl, 'PNG', marginX + (usableWidth - fitW) / 2, y, fitW, fitH);
      y += fitH + 22;
    }
  }

  // Tonic Sol-fa, SATB & Lyrics Sections
  if (song.sections.length > 0) {
    ensureSpace(36);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 90);
    doc.text('TONIC SOL-FA & LYRICS', marginX, y);
    y += 14;

    for (const section of song.sections) {
      ensureSpace(44);
      doc.setFont('times', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(29, 78, 216);
      doc.text(section.label, marginX, y);
      y += 16;

      for (const line of section.lines) {
        ensureSpace(48);
        if (line.chords.trim()) {
          doc.setFont('courier', 'bold');
          doc.setFontSize(9);
          doc.setTextColor(120, 120, 130);
          doc.text(line.chords, marginX, y);
          y += 11;
        }
        const hasSatb = Boolean(
          line.parts?.S?.trim() ||
            line.parts?.A?.trim() ||
            line.parts?.T?.trim() ||
            line.parts?.B?.trim()
        );
        if (hasSatb) {
          (['S', 'A', 'T', 'B'] as const).forEach((partKey) => {
            const val = line.parts?.[partKey];
            if (val?.trim()) {
              ensureSpace(13);
              doc.setFont('courier', 'bold');
              doc.setFontSize(9);
              doc.setTextColor(60, 60, 72);
              doc.text(`${partKey}:`, marginX, y);
              doc.setFont('courier', 'normal');
              doc.setTextColor(29, 78, 216);
              const wrappedPart = doc.splitTextToSize(val, usableWidth - 22);
              doc.text(wrappedPart, marginX + 22, y);
              y += wrappedPart.length * 11.5;
            }
          });
        } else if (line.solfa.trim()) {
          doc.setFont('courier', 'normal');
          doc.setFontSize(9.5);
          doc.setTextColor(29, 78, 216);
          const solfaLines = doc.splitTextToSize(line.solfa, usableWidth);
          doc.text(solfaLines, marginX, y);
          y += solfaLines.length * 12;
        }
        if (line.parts?.inst?.trim()) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(8.5);
          doc.setTextColor(95, 95, 108);
          doc.text(`Inst: ${line.parts.inst.trim()}`, marginX, y);
          y += 11;
        }
        if (line.lyrics.trim()) {
          doc.setFont('times', 'normal');
          doc.setFontSize(11.5);
          doc.setTextColor(20, 20, 22);
          const lyricLines = doc.splitTextToSize(line.lyrics, usableWidth);
          doc.text(lyricLines, marginX, y);
          y += lyricLines.length * 14;
        }
        if (line.note?.trim()) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(8.5);
          doc.setTextColor(115, 115, 126);
          const noteLines = doc.splitTextToSize(line.note, usableWidth);
          doc.text(noteLines, marginX, y);
          y += noteLines.length * 11;
        }
        y += 8;
      }
      y += 6;
    }
  }

  // Musical Notes
  if (song.musicalNotes?.trim()) {
    ensureSpace(46);
    doc.setDrawColor(230, 230, 234);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 90);
    doc.text('PERFORMANCE & PUNCTUATION NOTES', marginX, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(55, 55, 65);
    const wrapped = doc.splitTextToSize(song.musicalNotes.trim(), usableWidth);
    doc.text(wrapped, marginX, y);
  }

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 150);
    doc.text(
      `SolfaCraft · ${song.title || 'Untitled'} · Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 24,
      { align: 'center' }
    );
  }

  doc.save(`${sanitizeFilename(song.title)}.pdf`);
}

export async function exportSongToDocx(song: Song, transposeSemitones = 0): Promise<void> {
  const displayedKey = transposeKeyName(song.key, transposeSemitones);
  const children: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: song.title || 'Untitled Song',
          bold: true,
          size: 40,
          font: 'Georgia',
          color: '141416',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: song.instruments?.length ? 60 : 200 },
      border: song.instruments?.length
        ? undefined
        : {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D4D4D8' },
          },
      children: [
        new TextRun({
          text: [
            song.composer || 'Original Draft',
            `Doh is ${displayedKey}`,
            song.timeSignature,
            `${song.tempo} BPM`,
            song.style,
            song.meterLabel || '',
          ]
            .filter(Boolean)
            .join('  ·  '),
          size: 20,
          font: 'Calibri',
          color: '5C5C66',
        }),
      ],
    }),
  ];

  if (song.instruments && song.instruments.length > 0) {
    children.push(
      new Paragraph({
        spacing: { after: 200 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D4D4D8' },
        },
        children: [
          new TextRun({
            text: `Voices / Instruments: ${song.instruments.join(', ')}`,
            italics: true,
            size: 19,
            font: 'Calibri',
            color: '666672',
          }),
        ],
      })
    );
  }

  // Embed rendered Staff Notation PNG inside the Word doc
  const png = await renderAbcToPng(song.abc, transposeSemitones, 980);
  if (png) {
    const docImgWidth = 540;
    const docImgHeight = Math.round((png.height / png.width) * docImgWidth);
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 80 },
        children: [
          new TextRun({
            text: 'Staff Notation',
            bold: true,
            size: 20,
            color: '52525B',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 220 },
        children: [
          new ImageRun({
            data: png.bytes,
            transformation: { width: docImgWidth, height: docImgHeight },
            type: 'png',
          }),
        ],
      })
    );
  }

  // Tonic Sol-fa, SATB & Lyrics
  for (const section of song.sections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 220, after: 100 },
        children: [
          new TextRun({
            text: section.label,
            bold: true,
            size: 26,
            font: 'Georgia',
            color: '1D4ED8',
          }),
        ],
      })
    );

    for (const line of section.lines) {
      if (line.chords.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 60, after: 10 },
            children: [
              new TextRun({
                text: line.chords,
                bold: true,
                size: 18,
                font: 'Courier New',
                color: '71717A',
              }),
            ],
          })
        );
      }
      const hasSatb = Boolean(
        line.parts?.S?.trim() ||
          line.parts?.A?.trim() ||
          line.parts?.T?.trim() ||
          line.parts?.B?.trim()
      );
      if (hasSatb) {
        (['S', 'A', 'T', 'B'] as const).forEach((partKey) => {
          const val = line.parts?.[partKey];
          if (val?.trim()) {
            children.push(
              new Paragraph({
                spacing: { before: 8, after: 8 },
                children: [
                  new TextRun({
                    text: `${partKey}:  `,
                    bold: true,
                    size: 19,
                    font: 'Courier New',
                    color: '3F3F46',
                  }),
                  new TextRun({
                    text: val,
                    size: 19,
                    font: 'Courier New',
                    color: '1D4ED8',
                  }),
                ],
              })
            );
          }
        });
      } else if (line.solfa.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 10, after: 10 },
            children: [
              new TextRun({
                text: line.solfa,
                size: 20,
                font: 'Courier New',
                color: '1D4ED8',
              }),
            ],
          })
        );
      }
      if (line.parts?.inst?.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 8, after: 10 },
            children: [
              new TextRun({
                text: `Inst: ${line.parts.inst.trim()}`,
                italics: true,
                size: 18,
                font: 'Calibri',
                color: '666672',
              }),
            ],
          })
        );
      }
      if (line.lyrics.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 10, after: line.note?.trim() ? 20 : 120 },
            children: [
              new TextRun({
                text: line.lyrics,
                size: 24,
                font: 'Georgia',
                color: '141416',
              }),
            ],
          })
        );
      }
      if (line.note?.trim()) {
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: line.note,
                italics: true,
                size: 18,
                font: 'Calibri',
                color: '71717A',
              }),
            ],
          })
        );
      }
    }
  }

  if (song.musicalNotes?.trim()) {
    children.push(
      new Paragraph({
        spacing: { before: 240, after: 80 },
        border: {
          top: { style: BorderStyle.SINGLE, size: 6, color: 'E4E4E7' },
        },
        children: [
          new TextRun({
            text: 'Performance & Punctuation Notes',
            bold: true,
            size: 20,
            color: '52525B',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: song.musicalNotes.trim(),
            size: 20,
            font: 'Calibri',
            color: '3F3F46',
          }),
        ],
      })
    );
  }

  // Raw ABC reference at bottom
  children.push(
    new Paragraph({
      spacing: { before: 240, after: 60 },
      children: [
        new TextRun({
          text: 'ABC Notation Source',
          bold: true,
          size: 18,
          color: '71717A',
          font: 'Calibri',
        }),
      ],
    })
  );
  for (const abcLine of song.abc.split('\n')) {
    children.push(
      new Paragraph({
        spacing: { before: 0, after: 20 },
        children: [
          new TextRun({
            text: abcLine,
            size: 17,
            font: 'Courier New',
            color: '52525B',
          }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${sanitizeFilename(song.title)}.docx`);
}

export function exportSongToAbc(song: Song): void {
  const blob = new Blob([song.abc], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(song.title)}.abc`);
}

export function exportSongToText(song: Song): void {
  const blob = new Blob([songToPlainText(song)], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(song.title)}.txt`);
}
