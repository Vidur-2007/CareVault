// Imported by UI tests. The frozen global setup (src/test/setup.ts) keeps Testing Library's
// 1 s default for findBy* and Vitest's 5 s per test. The screens load lazily and each runs several
// queries; with 35 jsdom files in parallel on a busy machine the first test of a file can need
// more, so both limits are raised for the UI tests only.
import { configure } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';

configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 20000 });

// jsdom has no object URLs. Vitest adds them by reading the bytes out of jsdom's private Blob
// internals, which jsdom 31.3 moved, so it throws on every jsdom Blob. The screens only hand the URL
// to an <img> or a download link, which jsdom never loads, so an opaque blob: URL is all they need.
let objectUrls = 0;
URL.createObjectURL = () => `blob:test/${++objectUrls}`;
URL.revokeObjectURL = () => {};

// Each visit starts on the profile chooser (/profiles). UI tests start inside an open session, as if a
// profile had been chosen in this tab; the chooser's own tests clear it.
beforeEach(() => {
  sessionStorage.setItem('cv.session', 'open');
});

// One clock: every screen uses the device's date, and the sample's dates are moved to the day it
// is loaded. UI tests run on the sample's own calendar: each test starts at 10:00 on the device on
// 14 Nov 2026, so what they expect never depends on the day they run. The clock still runs at real
// speed from there (an offset, not a frozen time), so timers, waits and measured times are as before.
export const TEST_NOW = new Date(2026, 10, 14, 10, 0, 0);
const RealDate = Date;
let offset = 0;
class TestDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...(args as [string | number | Date]));
  }
  static now() {
    return RealDate.now() + offset;
  }
}
globalThis.Date = TestDate as DateConstructor;
beforeEach(() => {
  offset = TEST_NOW.getTime() - RealDate.now();
});
