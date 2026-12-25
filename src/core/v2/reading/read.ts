// Reading v2: text PDF → every page; scanned PDF → OCR of up to MAX_OCR_PAGES pages;
// photo → OCR. The cloud reader is used only when on-device reading was not good enough
// AND the caller allows it; otherwise the read is refused with cloud_consent_required and
// nothing leaves the device.
import { ServiceError } from '../../../contract/types';
import { lookupProduct } from '../../drugref/lookup';
import { extractInCloud, type CloudCandidate } from '../../reading/cloud';
import { normalizeIngredientName } from '../../rules/normalize';
import type { OcrLineInfo } from '../rules/verify';
import { readAsBrand } from '../rules/composition';
import { enhanceImageBlob } from './enhance';
import { parsedFromHandwriting } from './handwriting';
import { createTesseractEngineV2, type OcrEngineV2, type OcrPage } from './ocr';
import { findStrengths, parsePages, recognisedSomething, WARNING_DOSE_UNREAD, type ParsedDocument, type ParsedLine } from './parse';
import { readPdfPages, renderPdfPage, type PdfPages } from './pdf';

export const MAX_OCR_PAGES = 4;
export const MIN_TEXT_LENGTH = 20;
export const MIN_CONFIDENCE = 0.6;

export interface ReadingDepsV2 {
  pdfPages(file: Blob): Promise<PdfPages>;
  renderPdfPage(file: Blob, page: number): Promise<Blob>;
  /** Engines in order of preference; the next one is tried when one fails. */
  engines(): Promise<OcrEngineV2[]>;
  /** One image to the cloud reader, with its page when it came from a PDF. Only called with consent. */
  cloud(image: Blob, page?: number): Promise<CloudCandidate>;
  /**
   * A cleaner copy of a photo for a second read (enhance.ts): straightened, evened out, enlarged.
   * On this device only. Absent or null: the first read is the only one.
   */
  enhance?(image: Blob): Promise<Blob | null>;
}

export function defaultReadingDepsV2(fetcher?: typeof fetch): ReadingDepsV2 {
  let engines: Promise<OcrEngineV2[]> | null = null;
  return {
    pdfPages: (file) => readPdfPages(file),
    renderPdfPage: (file, page) => renderPdfPage(file, page),
    // Tesseract.js only: all its files are served by this app (see ocr.ts). PaddleOCR.js would fetch
    // its models from another company's server; it stays in the developer benchmark.
    engines: () => (engines ??= Promise.resolve([createTesseractEngineV2()])),
    cloud: async (image, page) => extractInCloud(image, fetcher, page),
    enhance: (image) => enhanceImageBlob(image).catch(() => null),
  };
}

export interface ReadResult {
  engine: 'pdf_text' | 'on_device' | 'cloud';
  source: 'pdf_text' | 'ocr' | 'cloud';
  parsed: ParsedDocument;
  ocrLines: OcrLineInfo[];
  pageCount: number | null;
  pagesRead: number | null;
  /** Pages of a PDF with no text of their own, read as images. */
  ocrPages: number[];
  confidence: number;
}

async function kindOf(file: Blob): Promise<'pdf' | 'image' | null> {
  const type = file.type.toLowerCase();
  if (type === 'application/pdf') return 'pdf';
  if (type.startsWith('image/')) return 'image';
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return 'pdf';
  if ((head[0] === 0xff && head[1] === 0xd8) || (head[0] === 0x89 && head[1] === 0x50)) return 'image';
  return null;
}

async function recognize(image: Blob, engines: OcrEngineV2[]): Promise<OcrPage> {
  for (const engine of engines) {
    try {
      return await engine.recognize(image);
    } catch (error) {
      console.warn(`CareVault: on-device OCR (${engine.name}) failed`, error);
    }
  }
  // No engine could run (its files not loaded yet while offline, an old browser). The cloud reader can
  // still be offered, so this counts as an unreadable image, not a crash.
  return { text: '', confidence: 0, lines: [] };
}

const visibleLength = (text: string) => text.replace(/\s/g, '').length;

/** On-device reading was not good enough to use. */
export function needsCloud(parsed: ParsedDocument, confidence: number): boolean {
  if (visibleLength(parsed.text) < MIN_TEXT_LENGTH) return true;
  if (confidence < MIN_CONFIDENCE) return true;
  const namesMedicines = parsed.kind === 'prescription' || parsed.kind === 'other';
  return namesMedicines && !recognisedSomething(parsed.lines);
}

/** The amount in a product name whose ingredient is not known, so it can be checked too. */
function printedIn(productName: string, ingredients: readonly { name: string }[]): ParsedLine['printedStrength'] {
  if (ingredients.some((i) => !readAsBrand(i.name, productName))) return null;
  const s = findStrengths(productName)[0];
  return s ? { raw: s.raw, value: s.value, unit: s.unit } : null;
}

/** The cloud reader's answer, as parsed lines. Every value from it is checked by the user. */
export function parsedFromCloud(candidate: CloudCandidate): ParsedDocument {
  if (candidate.handwriting) return parsedFromHandwriting(candidate.handwriting, candidate.rawText);
  const lines: ParsedLine[] = candidate.lines.map((line) => {
    // An instruction with no number a day and no schedule is a dose that was not read: kept, said,
    // and asked about. "When needed" has no number a day and is not that.
    const asNeeded = /\b(?:sos|prn|as needed|when needed|if needed|as required)\b/i.test(line.instruction);
    const unread = line.dosesPerDay === null && !line.schedule && !asNeeded && line.instruction.trim() ? line.instruction.trim() : null;
    return {
    page: 1,
    sourceText: line.productName,
    productName: line.productName,
    // A brand name the model put down as an ingredient is not one.
    ingredients: line.ingredients.filter((i) => !readAsBrand(i.name, line.productName)).map((i) => ({
      name: normalizeIngredientName(i.name),
      nameRaw: i.name,
      strength: i.strength,
      unit: i.unit,
      strengthRaw: `${i.strength} ${i.unit}`,
      unclear: false,
      fromReference: false,
    })),
    form: line.form,
    dosesPerDay: line.dosesPerDay,
    instruction: line.instruction,
    schedule: line.schedule ?? null,
    printedStrength: printedIn(line.productName, line.ingredients),
    doseRaw: unread,
    scheduleUnclear: false,
    ...(unread ? { doseUnread: true } : {}),
    warnings: unread ? [...line.warnings, WARNING_DOSE_UNREAD(unread)] : line.warnings,
    reference: lookupProduct(line.productName)?.entry ?? null,
    };
  });
  return {
    kind: candidate.documentType === 'prescription' || candidate.documentType === 'lab_report' || candidate.documentType === 'test' || candidate.documentType === 'discharge_summary' ? candidate.documentType : 'other',
    clinicalDate: candidate.documentDate,
    dateRaw: candidate.documentDate,
    dateUnclear: false,
    prescriberName: candidate.prescriberName,
    lines,
    text: candidate.rawText,
  };
}

export interface ReadOptions {
  allowCloud: boolean;
  /** The image the person prepared and agreed to send; sent instead of the original. */
  cloudImage?: Blob;
  /** The cloud reader could not be used: what this device read is returned, even when poor. */
  deviceOnly?: boolean;
}

export async function readFile(file: Blob, opts: ReadOptions, deps: ReadingDepsV2): Promise<ReadResult> {
  const kind = await kindOf(file);
  if (kind === null || file.size === 0) throw new ServiceError('unsupported_file', 'Please choose a photo or a PDF.');
  // A photo the person prepared and agreed to send: the device already found it too hard to read,
  // so it goes straight to the cloud reader.
  if (kind === 'image' && opts.allowCloud && opts.cloudImage) {
    const fromCloud = parsedFromCloud(await deps.cloud(opts.cloudImage));
    return { engine: 'cloud', source: 'cloud', parsed: fromCloud, ocrLines: [], ocrPages: [], pageCount: 1, pagesRead: 1, confidence: 1 };
  }

  let pageCount: number | null = 1;
  let pagesRead: number | null = 1;
  let parsed: ParsedDocument;
  let ocrLines: OcrLineInfo[] = [];
  const ocrPages: number[] = [];
  let confidence = 1;
  let source: ReadResult['source'] = 'ocr';
  let firstImage: Blob | null = kind === 'image' ? file : null;

  if (kind === 'pdf') {
    const pdf = await deps.pdfPages(file);
    pageCount = pdf.pageCount;
    if (visibleLength(pdf.pages.join('')) >= MIN_TEXT_LENGTH) {
      source = 'pdf_text';
      // A page without text of its own may be a scan: it is read as an image, and when that gives
      // nothing the count says it was not read.
      const texts = [...pdf.pages];
      const empty = texts.flatMap((text, i) => (visibleLength(text) === 0 ? [i + 1] : []));
      const engines = empty.length > 0 ? await deps.engines().catch(() => []) : [];
      for (const n of empty.slice(0, MAX_OCR_PAGES)) {
        const result = engines.length > 0 ? await recognize(await deps.renderPdfPage(file, n), engines) : null;
        if (!result || visibleLength(result.text) === 0) continue;
        texts[n - 1] = result.text;
        ocrPages.push(n);
        ocrLines.push(...result.lines.map((l) => ({ ...l, page: n })));
      }
      pagesRead = pdf.pageCount - (empty.length - ocrPages.length);
      parsed = parsePages(texts.map((text, i) => ({ page: i + 1, text })));
    } else {
      // A scanned PDF: OCR the first pages and say how many were read.
      pagesRead = Math.min(pdf.pageCount, MAX_OCR_PAGES);
      const engines = await deps.engines();
      const pages: { page: number; text: string }[] = [];
      const confidences: number[] = [];
      for (let n = 1; n <= pagesRead; n += 1) {
        const image = await deps.renderPdfPage(file, n);
        if (n === 1) firstImage = image;
        const result = await recognize(image, engines);
        pages.push({ page: n, text: result.text });
        confidences.push(result.confidence);
        ocrLines.push(...result.lines.map((l) => ({ ...l, page: n })));
      }
      // A page that gave no text was looked at, not read.
      if (pages.some((p) => visibleLength(p.text) > 0)) pagesRead = pages.filter((p) => visibleLength(p.text) > 0).length;
      confidence = confidences.length ? Math.min(...confidences) : 0;
      parsed = parsePages(pages);
    }
  } else {
    const engines = await deps.engines();
    let result = await recognize(file, engines);
    parsed = parsePages([{ page: 1, text: result.text }]);
    // A second read of a cleaned-up copy (enhance.ts). The better read is kept: the one the gate
    // accepts, or when both or neither are, the one read with more confidence. Nothing leaves the device.
    if (deps.enhance) {
      const cleaner = await deps.enhance(file).catch(() => null);
      const second = cleaner ? await recognize(cleaner, engines) : null;
      if (second) {
        const secondParsed = parsePages([{ page: 1, text: second.text }]);
        const firstOk = !needsCloud(parsed, result.confidence);
        const secondOk = !needsCloud(secondParsed, second.confidence);
        if ((secondOk && !firstOk) || (secondOk === firstOk && second.confidence > result.confidence)) {
          result = second;
          parsed = secondParsed;
        }
      }
    }
    confidence = result.confidence;
    ocrLines = result.lines.map((l) => ({ ...l, page: 1 }));
  }

  if (source === 'pdf_text' || !needsCloud(parsed, confidence) || (opts.deviceOnly && !opts.allowCloud)) {
    return { engine: source === 'pdf_text' ? 'pdf_text' : 'on_device', source, parsed, ocrLines, ocrPages, pageCount, pagesRead, confidence };
  }
  if (!opts.allowCloud) {
    throw new ServiceError('cloud_consent_required', 'This could not be read well enough on the device.');
  }
  // The image sent is the one the person prepared and saw; otherwise the photo itself, or the
  // first page of a scanned PDF.
  const sent = opts.cloudImage ?? firstImage ?? await deps.renderPdfPage(file, 1);
  const fromCloud = parsedFromCloud(kind === 'pdf' ? await deps.cloud(sent, 1) : await deps.cloud(sent));
  return { engine: 'cloud', source: 'cloud', parsed: fromCloud, ocrLines: [], ocrPages: [], pageCount, pagesRead: 1, confidence: 1 };
}
