import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMotionPresets } from '../app/motion';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { cx } from '../lib/cx';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Hide the close (X) button, e.g. while a request is pending. */
  hideClose?: boolean;
  /**
   * For long forms on small screens: the description scrolls with the body, so only the title row
   * and the footer stay fixed, set apart from the body by lines.
   */
  scrollDescription?: boolean;
}

const WIDTH = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl' };

/** Modal dialog: labelled, traps focus, closes on Escape and on backdrop click, restores focus. */
export function Dialog(props: DialogProps) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>{props.open && <DialogPanel key="dialog" {...props} />}</AnimatePresence>,
    document.body,
  );
}

function DialogPanel({ onClose, title, description, children, footer, size = 'md', hideClose, scrollDescription = false }: DialogProps) {
  const presets = useMotionPresets();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  useFocusTrap(ref, true, onClose);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center p-0 sm:items-center sm:p-6">
      <motion.div {...presets.backdrop} className="absolute inset-0 bg-ink/40" onClick={onClose} aria-hidden />
      <motion.div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        {...presets.dialog}
        className={cx(
          'relative flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-card-sm bg-surface shadow-overlay sm:rounded-card',
          WIDTH[size],
        )}
      >
        <div
          data-dialog-header
          className={cx(
            'flex items-start gap-3 px-5 md:px-7',
            scrollDescription ? 'border-b border-line pb-3 pt-4 md:pb-4 md:pt-6' : 'pt-5 md:pt-7',
          )}
        >
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-card-sm md:text-card">
              {title}
            </h2>
            {description && !scrollDescription && (
              <p id={descId} className="mt-2 text-ink-2">
                {description}
              </p>
            )}
          </div>
          {!hideClose && (
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              data-focus-skip
              className={cx(
                '-mr-2 flex size-11 shrink-0 items-center justify-center rounded-button text-ink-3 hover:bg-grey-tint',
                scrollDescription ? '-my-1.5' : '-mt-2',
              )}
            >
              <X aria-hidden className="size-5" />
            </button>
          )}
        </div>
        {scrollDescription ? (
          (children || description) && (
            <div data-dialog-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 md:px-7">
              {description && (
                <p id={descId} className="mb-5 text-ink-2">
                  {description}
                </p>
              )}
              {children}
            </div>
          )
        ) : (
          children && <div data-dialog-body className="min-h-0 overflow-y-auto px-5 pt-4 md:px-7">{children}</div>
        )}
        {footer && (
          <div
            data-dialog-footer
            className={cx(
              'flex flex-col-reverse gap-3 px-5 sm:flex-row sm:justify-end md:px-7',
              scrollDescription ? 'border-t border-line py-3 md:py-4' : 'pb-5 pt-6 md:pb-7',
            )}
          >
            {footer}
          </div>
        )}
        {!footer && !scrollDescription && <div className="pb-5 md:pb-7" />}
      </motion.div>
    </div>
  );
}
