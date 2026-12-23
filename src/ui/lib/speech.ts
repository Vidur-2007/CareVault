// Read aloud with the browser's own speech (the Web Speech API). Nothing is sent anywhere by
// CareVault; some browsers use an online voice of their own, which the Settings text says.

export function speechSupported(): boolean {
  return typeof globalThis.speechSynthesis !== 'undefined' && typeof globalThis.SpeechSynthesisUtterance !== 'undefined';
}

/** Reads the lines one after another, stopping anything read before. Returns false without speech. */
export function speak(lines: readonly string[], onDone?: () => void): boolean {
  if (!speechSupported() || lines.length === 0) return false;
  const synth = globalThis.speechSynthesis;
  synth.cancel();
  lines.forEach((line, i) => {
    const u = new SpeechSynthesisUtterance(line);
    u.lang = document.documentElement.lang || 'en';
    u.rate = 0.9;
    if (i === lines.length - 1 && onDone) {
      u.onend = () => onDone();
      u.onerror = () => onDone();
    }
    synth.speak(u);
  });
  return true;
}

export function stopSpeaking() {
  if (speechSupported()) globalThis.speechSynthesis.cancel();
}
