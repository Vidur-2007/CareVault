// The change notifier: subscribers hear once per tick, and one bad listener stops nobody.
import { describe, expect, it, vi } from 'vitest';
import { createChangeNotifier } from './events';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('change notifier', () => {
  it('collapses notifications made in the same tick', async () => {
    const n = createChangeNotifier();
    const listener = vi.fn();
    n.subscribe(listener);
    n.notify();
    n.notify();
    n.notify();
    expect(listener).not.toHaveBeenCalled();
    await tick();
    expect(listener).toHaveBeenCalledTimes(1);
    n.notify();
    await tick();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('keeps notifying the others when one listener throws', async () => {
    const n = createChangeNotifier();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const second = vi.fn();
    n.subscribe(() => {
      throw new Error('bad listener');
    });
    n.subscribe(second);
    n.notify();
    await tick();
    expect(second).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
