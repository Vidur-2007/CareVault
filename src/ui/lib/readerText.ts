// What the app says about the reader on the device (Tesseract with its English model): it reads
// printed English. Said wherever a record is read without the cloud reader, so nobody takes a
// handwritten or Hindi prescription read on the device as checked.
export const ENGLISH_READER = {
  title: 'Read on this device, by a reader for printed English only',
  detail: 'Handwriting, and words in Hindi, Tamil or other languages, may be missed or misread. Check every medicine name and dose against the paper.',
  noCloud: 'Cloud reading is not available on this server, so pages are only read on this device.',
  reading: 'This device’s reader reads printed English only.',
} as const;
