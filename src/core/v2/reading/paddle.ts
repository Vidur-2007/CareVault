// PaddleOCR.js, for the developer benchmark (src/core/reading/dev) only. It fetches its models from
// another company's server, so the app must not import this file: the build would then ship it.
import { linesFromPaddle, type OcrEngineV2, type PaddleItem } from './ocr';

export function createPaddleEngineV2(): OcrEngineV2 {
  type Paddle = Awaited<ReturnType<(typeof import('@paddleocr/paddleocr-js'))['PaddleOCR']['create']>>;
  let ocr: Promise<Paddle> | null = null;
  const start = () =>
    (ocr ??= import('@paddleocr/paddleocr-js').then(({ PaddleOCR }) =>
      PaddleOCR.create({ lang: 'en', ocrVersion: 'PP-OCRv5', ortOptions: { backend: 'auto' } }),
    ));
  return {
    name: 'paddle',
    async recognize(image) {
      const [result] = await (await start()).predict(image);
      const lines = linesFromPaddle((result?.items ?? []) as PaddleItem[]);
      const scores = lines.flatMap((l) => l.words.map((w) => w.confidence));
      return {
        text: lines.map((l) => l.text).join('\n'),
        confidence: scores.length ? scores.reduce((sum, s) => sum + s, 0) / scores.length : 0,
        lines,
      };
    },
    async dispose() {
      const current = ocr;
      ocr = null;
      if (current) await (await current).dispose();
    },
  };
}
