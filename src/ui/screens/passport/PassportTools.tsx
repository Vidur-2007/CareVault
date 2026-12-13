// The other pages made from the same records, each with what it is for.
import { ChevronRight, ClipboardList, FileStack, FlaskConical, GitCompareArrows, Route, Siren } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '../../components/Card';

const TOOLS = [
  { to: '/passport/visit-brief', label: 'Visit brief', what: 'Questions and changes for the next visit', icon: ClipboardList },
  { to: '/passport/emergency', label: 'Emergency card', what: 'The essentials on one small card', icon: Siren },
  { to: '/passport/results', label: 'Test results', what: 'Values from reports, over time', icon: FlaskConical },
  { to: '/passport/conflicts', label: 'Possible conflicts', what: 'Where two records say different things', icon: GitCompareArrows },
  { to: '/passport/journey', label: 'Medical journey', what: 'Everything in date order', icon: Route },
  { to: '/passport/second-opinion', label: 'Second opinion', what: 'A summary for another doctor', icon: FileStack },
];

export function PassportTools() {
  return (
    <Card as="section" aria-labelledby="tools-title">
      <h2 id="tools-title" className="font-sans text-card-sm font-semibold">Made from these records</h2>
      <nav aria-label="Passport tools" className="mt-2">
        <ul className="divide-y divide-line">
          {TOOLS.map(({ to, label, what, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="group flex min-h-14 items-center gap-3 py-2">
                <Icon aria-hidden className="size-5 shrink-0 text-teal" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink group-hover:underline">{label}</span>
                  <span aria-hidden className="block text-secondary text-ink-3">{what}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </Card>
  );
}
