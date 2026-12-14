// The week grid as a calendar week: dated day buttons, today marked, a day's medicines by time,
// moving between weeks, and the plain whole week on paper.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { WEEKDAYS } from '../../contract/schedule';
import { WeekGrid, type GridMedicine } from './WeekGrid';
import { addDays, weekRangeLabel, weekStartOf } from './weekGridText';

const every = [...WEEKDAYS];
const MEDICINES: GridMedicine[] = [
  { key: 'a', name: 'Amlodipine 10 mg', amount: '1 tablet', schedule: { slots: ['after_breakfast'], days: every, asNeeded: false, confirmed: true }, href: '/passport/medicines/a' },
  { key: 'm', name: 'Metformin 500 mg', schedule: { slots: ['after_breakfast', 'after_dinner'], days: every, asNeeded: false, confirmed: true } },
  { key: 'v', name: 'Vitamin D3', schedule: { slots: ['after_lunch'], days: ['sun'], asNeeded: false, confirmed: true } },
];

// Monday 14 December 2026.
const TODAY = '2026-12-14';
const show = (props: Partial<Parameters<typeof WeekGrid>[0]> = {}) =>
  render(<MemoryRouter><WeekGrid medicines={MEDICINES} today={TODAY} {...props} /></MemoryRouter>);
const days = () => within(screen.getByRole('group', { name: 'Days of the week' })).getAllByRole('button');

describe('the week grid as a calendar week', () => {
  it('has a button for each day with its date, today marked and chosen', () => {
    show();
    expect(days().map((b) => b.textContent)).toEqual(['Mon14', 'Tue15', 'Wed16', 'Thu17', 'Fri18', 'Sat19', 'Sun20']);
    const today = screen.getByRole('button', { name: 'Monday 14, today' });
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(today).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('14 – 20 Dec 2026')).toBeInTheDocument();
  });

  it('lists the chosen day’s medicines by time', async () => {
    show();
    const monday = screen.getByRole('region', { name: /Monday, 14 December/ });
    expect(within(monday).getByText('After breakfast')).toBeInTheDocument();
    expect(within(monday).getByRole('link', { name: /Amlodipine 10 mg/ })).toHaveAttribute('href', '/passport/medicines/a');
    expect(within(monday).queryByText(/Vitamin D3/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Sunday 20' }));
    expect(screen.getByRole('button', { name: 'Sunday 20' })).toHaveAttribute('aria-pressed', 'true');
    const sunday = screen.getByRole('region', { name: /Sunday, 20 December/ });
    expect(within(sunday).getByText('After lunch')).toBeInTheDocument();
    expect(within(sunday).getByText('Vitamin D3')).toBeInTheDocument();
    expect(within(sunday).getByText('After dinner')).toBeInTheDocument();
  });

  it('moves to the previous and next week, and Today comes back', async () => {
    show();
    const todayButton = screen.getByRole('button', { name: 'Today' });
    expect(todayButton).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    expect(screen.getByText('21 – 27 Dec 2026')).toBeInTheDocument();
    expect(days()[0]).toHaveAccessibleName('Monday 21');
    expect(screen.queryByRole('button', { name: /today$/ })).not.toBeInTheDocument();
    expect(todayButton).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(screen.getByText('7 – 13 Dec 2026')).toBeInTheDocument();

    await userEvent.click(todayButton);
    expect(screen.getByText('14 – 20 Dec 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Monday 14, today' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('on paper: the whole week as day names, without navigation or a day list', () => {
    show({ print: true });
    expect(screen.queryByRole('group', { name: 'Days of the week' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Vitamin D3: after lunch, sun/i })).toBeInTheDocument();
  });

  it('marks the device’s date when no date is given', () => {
    render(<MemoryRouter><WeekGrid medicines={MEDICINES} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: /, today$/ })).toHaveAttribute('aria-current', 'date');
  });
});

describe('week dates', () => {
  it('starts weeks on Monday and labels them across months and years', () => {
    expect(weekStartOf('2026-12-20')).toBe('2026-12-14');
    expect(weekStartOf('2026-12-14')).toBe('2026-12-14');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekRangeLabel('2026-11-30')).toBe('30 Nov – 6 Dec 2026');
    expect(weekRangeLabel('2026-12-28')).toBe('28 Dec 2026 – 3 Jan 2027');
  });
});
