import { Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { speak, speechSupported, stopSpeaking } from '../lib/speech';
import { Button } from './Button';

/**
 * Reads the given lines with the browser's own speech; pressed again, it stops. Shows nothing in a
 * browser without speech (Settings › Display says so).
 */
export function ReadAloudButton({ lines, label = 'Read aloud', className }: { lines: () => string[]; label?: string; className?: string }) {
  const [speaking, setSpeakingState] = useState(false);
  const speakingRef = useRef(false);
  const setSpeaking = (on: boolean) => {
    speakingRef.current = on;
    setSpeakingState(on);
  };
  // Leaving the page stops what this button started.
  useEffect(() => () => {
    if (speakingRef.current) stopSpeaking();
  }, []);
  if (!speechSupported()) return null;

  const toggle = () => {
    if (speaking) {
      stopSpeaking();
      setSpeaking(false);
    } else if (speak(lines(), () => setSpeaking(false))) {
      setSpeaking(true);
    }
  };
  return (
    <Button
      size="sm"
      variant="secondary"
      className={className}
      icon={speaking ? <Square aria-hidden className="size-4" /> : <Volume2 aria-hidden className="size-4" />}
      onClick={toggle}
    >
      {speaking ? 'Stop reading' : label}
    </Button>
  );
}
