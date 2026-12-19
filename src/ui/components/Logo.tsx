import { cx } from '../lib/cx';

export function Logo({ withName = true, small = false, className }: { withName?: boolean; small?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-2', className)}>
      <img src="/favicon.svg" alt="" className={small ? 'size-8' : 'size-9 md:size-10'} />
      <span className={cx('font-heading font-bold tracking-[-0.045em] text-ink', small ? 'text-[18px]' : 'text-[23px]', !withName && 'sr-only')}>
        CareVault
      </span>
    </span>
  );
}
