// Settings › Display: the text size, and whether this browser can read the schedule aloud.
import { Type } from 'lucide-react';
import { useState } from 'react';
import { SegmentedControl } from '../../components/SegmentedControl';
import { loadTextSize, saveTextSize, TEXT_SIZE_LABEL, TEXT_SIZES, type TextSize } from '../../lib/display';
import { speechSupported } from '../../lib/speech';

export function DisplaySection() {
  const [size, setSize] = useState<TextSize>(loadTextSize);
  const choose = (next: TextSize) => {
    setSize(next);
    saveTextSize(next);
  };

  return (
    <section id="display" aria-labelledby="display-title" className="scroll-mt-24">
      <h2 id="display-title" className="flex items-center gap-2.5 font-sans text-card-sm font-semibold md:text-card">
        <Type aria-hidden className="size-[22px] text-teal" />
        Display
      </h2>
      <p className="mt-2 text-ink-2">Larger text on every page of CareVault in this browser. The printed passport keeps its usual size.</p>
      <SegmentedControl
        className="mt-3"
        label="Text size"
        options={TEXT_SIZES.map((value) => ({ value, label: TEXT_SIZE_LABEL[value] }))}
        value={size}
        onChange={choose}
      />
      <h3 className="mt-5 font-semibold text-ink">Read aloud</h3>
      {speechSupported() ? (
        <p className="mt-1 text-ink-2">
          &ldquo;Read aloud&rdquo; on Home and on the Doses page reads the day&apos;s medicines with this browser&apos;s own voice.
          CareVault sends nothing for it; some browsers use an online voice of their own, which their settings show.
        </p>
      ) : (
        <p className="mt-1 font-semibold text-ink">This browser cannot read aloud.</p>
      )}
    </section>
  );
}
