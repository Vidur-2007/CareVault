import { beforeEach, describe, expect, it } from 'vitest';
import { MEAL_SLOTS } from '../../contract/schedule';
import { DEFAULT_TIMES, dueReminders, loadFired, loadReminders, reminderText, REMINDER_KEY, saveFired, saveReminders } from './doseReminders';

beforeEach(() => localStorage.clear());
const at = (hh: number, mm: number) => new Date(2026, 10, 14, hh, mm);

describe('dose reminders', () => {
  it('say when a dose is due, never what or for whom', () => {
    for (const slot of MEAL_SLOTS) {
      const { title, body } = reminderText(slot);
      expect(`${title} ${body}`).not.toMatch(/mg|tablet|Metformin|Ramesh/i);
      expect(title).toBe('A dose is due');
    }
    expect(reminderText('after_breakfast').body).toBe('After breakfast. Open CareVault to see which and log it.');
  });
  it('are due from their time for 30 minutes, once a day, only when something is not logged', () => {
    expect(dueReminders(at(8, 29), DEFAULT_TIMES, ['after_breakfast'], [])).toEqual([]);
    expect(dueReminders(at(8, 30), DEFAULT_TIMES, ['after_breakfast'], [])).toEqual(['after_breakfast']);
    expect(dueReminders(at(8, 59), DEFAULT_TIMES, ['after_breakfast'], [])).toEqual(['after_breakfast']);
    expect(dueReminders(at(9, 0), DEFAULT_TIMES, ['after_breakfast'], [])).toEqual([]);
    expect(dueReminders(at(8, 40), DEFAULT_TIMES, ['after_breakfast'], ['after_breakfast'])).toEqual([]);
    expect(dueReminders(at(8, 40), DEFAULT_TIMES, [], [])).toEqual([]);
  });
  it('are off until turned on, keep only valid times, and remember what was shown today only', () => {
    expect(loadReminders()).toEqual({ on: false, times: DEFAULT_TIMES, push: false });
    localStorage.setItem(REMINDER_KEY, JSON.stringify({ on: true, times: { bedtime: '21:15', after_lunch: '25:00' } }));
    expect(loadReminders()).toEqual({ on: true, times: { ...DEFAULT_TIMES, bedtime: '21:15' }, push: false });
    saveReminders({ on: false, times: DEFAULT_TIMES });
    expect(loadReminders().on).toBe(false);
    saveFired('2026-11-14', ['bedtime']);
    expect(loadFired('2026-11-14')).toEqual(['bedtime']);
    expect(loadFired('2026-11-15')).toEqual([]);
  });
});
