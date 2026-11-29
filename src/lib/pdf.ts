import { MAX_INPUT_LENGTH } from '../redaction';

export const MAX_PDF_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export type PdfErrorCode = 'FILE_TOO_LARGE' | 'INVALID_PDF' | 'NO_TEXT_LAYER' | 'TEXT_TOO_LONG';

export class PdfExtractionError extends Error {
  readonly code: PdfErrorCode;

  constructor(code: PdfErrorCode, message: string) {
    super(message);
    this.name = 'PdfExtractionError';
    this.code = code;
  }
}

/**
 * Lazily loads pdfjs-dist and its locally bundled worker, then extracts
 * selectable text from a PDF in the browser. Rejects scanned image-only PDFs.
 */
export async function extractTextFromPdf(file: File): Promise<string> {
  if (file.size > MAX_PDF_FILE_BYTES) {
    throw new PdfExtractionError(
      'FILE_TOO_LARGE',
      `PDF exceeds the ${String(MAX_PDF_FILE_BYTES / (1024 * 1024))} MB file size limit.`,
    );
  }

  let data: ArrayBuffer;
  try {
    data = await file.arrayBuffer();
  } catch {
    throw new PdfExtractionError('INVALID_PDF', 'Could not read the selected PDF file.');
  }

  const [{ getDocument, GlobalWorkerOptions }, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  GlobalWorkerOptions.workerSrc = workerModule.default;

  const pages: string[] = [];
  try {
    const loadingTask = getDocument({ data: new Uint8Array(data) });
    const pdf = await loadingTask.promise;

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const lineParts: string[] = [];
      for (const item of content.items) {
        if ('str' in item && typeof item.str === 'string') {
          lineParts.push(item.str);
        }
      }
      const pageText = lineParts.join(' ').replace(/\s+/g, ' ').trim();
      if (pageText.length > 0) {
        pages.push(pageText);
      }
    }
  } catch (err) {
    if (err instanceof PdfExtractionError) {
      throw err;
    }
    throw new PdfExtractionError(
      'INVALID_PDF',
      'Could not parse this PDF. Please verify it is a valid, unencrypted PDF.',
    );
  }

  const combined = pages.join('\n\n').trim();
  if (combined.length === 0) {
    throw new PdfExtractionError(
      'NO_TEXT_LAYER',
      'This PDF contains no selectable text layer (it appears to be a scanned image). Scanned PDFs / OCR are not supported yet.',
    );
  }

  if (combined.length > MAX_INPUT_LENGTH) {
    throw new PdfExtractionError(
      'TEXT_TOO_LONG',
      `Extracted PDF text (${String(combined.length)} chars) exceeds the ${String(MAX_INPUT_LENGTH)}-character limit.`,
    );
  }

  return combined;
}
