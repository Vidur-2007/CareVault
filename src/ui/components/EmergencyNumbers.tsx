// The emergency numbers, as one line of phone links: 112 and 108 in India, 911 in the US and
// Canada (contract/askSafety.ts). Works offline and prints as plain numbers.
import { EMERGENCY_NUMBERS } from '../../contract/askSafety';

export function EmergencyNumbers({ className }: { className?: string }) {
  return (
    <ul aria-label="Emergency numbers" className={`flex flex-wrap gap-x-4 gap-y-1 ${className ?? ''}`}>
      {EMERGENCY_NUMBERS.map((n) => (
        <li key={n.number}>
          <a href={`tel:${n.number}`} className="font-semibold text-red-ink underline underline-offset-2">{n.number}</a>
          <span className="text-ink-2"> {n.label}</span>
        </li>
      ))}
    </ul>
  );
}
