import '../test/configureTesting';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerWaking } from './ServerWaking';
import { SERVER_WAKING } from './serverWake';

afterEach(() => vi.useRealTimers());

describe('ServerWaking', () => {
  it('says nothing when the server answers quickly', async () => {
    vi.useFakeTimers();
    render(<ServerWaking check={async () => {}} delayMs={3000} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.queryByText(SERVER_WAKING)).not.toBeInTheDocument();
  });

  it('shows the notice while the server wakes, keeps asking, and hides it once it answers', async () => {
    vi.useFakeTimers();
    let up = false;
    const check = vi.fn(async () => { if (!up) throw new Error('asleep'); });
    render(<ServerWaking check={check} delayMs={3000} retryMs={5000} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(screen.getByRole('status')).toHaveTextContent(SERVER_WAKING);
    up = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.queryByText(SERVER_WAKING)).not.toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('shows the notice while one slow request is still waiting for the server', async () => {
    vi.useFakeTimers();
    let answer: () => void = () => {};
    render(<ServerWaking check={() => new Promise<void>((resolve) => { answer = resolve; })} delayMs={3000} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(screen.getByText(SERVER_WAKING)).toBeInTheDocument();
    await act(async () => { answer(); });
    expect(screen.queryByText(SERVER_WAKING)).not.toBeInTheDocument();
  });
});
