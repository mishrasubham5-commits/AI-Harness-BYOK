import path from 'path';
import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import { deletePrivateObject, putPrivateObject } from '../storage/objectStore.ts';

export type SupportedFileType = 'pdf' | 'docx' | 'txt';

export interface ExtractedSection {
  label: string;
  text: string;
}

export interface ExtractionResult {
  fileType: SupportedFileType;
  pageCount: number;
  sections: ExtractedSection[];
  storedPath: string;
}

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB per file

export function detectFileType(originalName: string, mimeType: string, buffer: Buffer): SupportedFileType | null {
  const ext = path.extname(originalName).toLowerCase();

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const head = buffer.subarray(0, Math.min(buffer.length, 1024));
    if (!head.includes('%PDF-')) {
      return null;
    }
    return 'pdf';
  }

  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      return null;
    }
    return 'docx';
  }

  if (ext === '.txt' || mimeType === 'text/plain') {
    if (buffer.subarray(0, 4096).includes(0)) {
      return null;
    }
    return 'txt';
  }

  return null;
}

async function extractScannedPdfWithGemini(geminiApiKey: string, buffer: Buffer): Promise<string> {
  const ai = new GoogleGenAI({
    apiKey: geminiApiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const candidateModels = ['gemini-4-hydrogen', 'gemini-2.5-flash'];
  let lastError: unknown = null;

  for (const modelId of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model: modelId,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: buffer.toString('base64'),
              },
            },
            {
              text: 'Extract all readable text, headings, tables, and key details from this PDF document verbatim. Preserve logical page or section breaks.',
            },
          ],
        },
      });
      const text = (response.text ?? '').trim();
      if (text) return text;
    } catch (err) {
      lastError = err;
    }
  }

  if (lastError instanceof Error) {
    throw lastError;
  }
  return '';
}

export async function saveAndExtractDocument(params: {
  uid: string;
  docId: string;
  originalName: string;
  mimeType: string;
  buffer: Buffer;
  geminiApiKey?: string | null;
}): Promise<ExtractionResult> {
  const { uid, docId, originalName, mimeType, buffer, geminiApiKey } = params;

  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('File exceeds the 20 MB upload limit.');
  }

  const fileType = detectFileType(originalName, mimeType, buffer);
  if (!fileType) {
    throw new Error('Unsupported or invalid file. Only PDF, DOCX, and TXT files (up to 20 MB) are accepted.');
  }

  const objectKey = `${docId}.${fileType}`;
  const storedRef = await putPrivateObject({
    uid,
    objectKey,
    buffer,
    contentType: mimeType || 'application/octet-stream',
  });

  try {
    if (fileType === 'pdf') {
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        const textResult = await parser.getText();
        let pages = (textResult.pages ?? [])
          .map((page) => ({
            label: `p. ${page.num}`,
            text: (page.text ?? '').replace(/\s+/g, ' ').trim(),
          }))
          .filter((p) => p.text.length > 0);

        if (pages.length === 0 && typeof textResult.text === 'string') {
          const fallbackText = textResult.text.replace(/\s+/g, ' ').trim();
          if (fallbackText.length > 0) {
            pages = [{ label: 'p. 1', text: fallbackText }];
          }
        }

        const totalChars = pages.reduce((sum, p) => sum + p.text.length, 0);
        if (totalChars < 1) {
          if (geminiApiKey && buffer.length <= 15 * 1024 * 1024) {
            const extractedText = await extractScannedPdfWithGemini(geminiApiKey, buffer);
            if (extractedText.length > 0) {
              return {
                fileType: 'pdf',
                pageCount: textResult.total || 1,
                sections: [{ label: 'PDF Content', text: extractedText }],
                storedPath: storedRef.storageKey,
              };
            }
          }
          throw new Error(
            'This PDF has no selectable text (image/scanned PDF). Connect a Google Gemini API key to extract text from scanned PDFs, or upload a text-based PDF.'
          );
        }

        return {
          fileType: 'pdf',
          pageCount: textResult.total || pages.length,
          sections: pages,
          storedPath: storedRef.storageKey,
        };
      } finally {
        await parser.destroy().catch(() => undefined);
      }
    }

    if (fileType === 'docx') {
      const result = await mammoth.extractRawText({ buffer });
      const rawText = (result.value ?? '').trim();
      if (rawText.length < 1) {
        throw new Error('The DOCX file contains no extractable text.');
      }

      const paragraphs = rawText
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);

      const sections: ExtractedSection[] = [];
      let currentChunk = '';
      let sectionIdx = 1;
      for (const para of paragraphs) {
        if ((currentChunk + '\n\n' + para).length > 2400 && currentChunk) {
          sections.push({ label: `Section ${sectionIdx++}`, text: currentChunk.trim() });
          currentChunk = para;
        } else {
          currentChunk = currentChunk ? `${currentChunk}\n\n${para}` : para;
        }
      }
      if (currentChunk.trim()) {
        sections.push({ label: `Section ${sectionIdx}`, text: currentChunk.trim() });
      }

      return {
        fileType: 'docx',
        pageCount: Math.max(1, sections.length),
        sections,
        storedPath: storedRef.storageKey,
      };
    }

    // TXT
    const text = buffer.toString('utf8').trim();
    if (text.length < 1) {
      throw new Error('The TXT file contains no text.');
    }

    const lines = text.split(/\r?\n/);
    const sections: ExtractedSection[] = [];
    const linesPerSection = 45;
    for (let i = 0; i < lines.length; i += linesPerSection) {
      const slice = lines.slice(i, i + linesPerSection).join('\n').trim();
      if (slice) {
        const startLine = i + 1;
        const endLine = Math.min(i + linesPerSection, lines.length);
        sections.push({ label: `Lines ${startLine}-${endLine}`, text: slice });
      }
    }

    return {
      fileType: 'txt',
      pageCount: Math.max(1, sections.length),
      sections,
      storedPath: storedRef.storageKey,
    };
  } catch (err) {
    await deletePrivateObject(uid, objectKey).catch(() => undefined);
    throw err;
  }
}

export async function deleteStoredUploadFile(uid: string, docId: string): Promise<void> {
  const extensions: SupportedFileType[] = ['pdf', 'docx', 'txt'];
  for (const ext of extensions) {
    await deletePrivateObject(uid, `${docId}.${ext}`).catch(() => undefined);
  }
}

