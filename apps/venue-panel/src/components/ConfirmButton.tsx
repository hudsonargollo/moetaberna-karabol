import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A destructive action takes two taps: the first arms it, the second does it.
 *  It disarms by itself, so a stray tap on a busy night costs nothing. */
export function ConfirmButton({
  onConfirm,
  label,
  confirmLabel,
  className,
  disabled,
  children,
}: {
  onConfirm: () => void;
  label: string;
  confirmLabel: string;
  className: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  const armedAt = useRef(0);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);

  return (
    <button
      type="button"
      className={`${className} ${armed ? 'armed' : ''}`}
      disabled={disabled}
      title={label}
      aria-label={armed ? confirmLabel : label}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (!armed) {
          armedAt.current = Date.now();
          setArmed(true);
        } else if (Date.now() - armedAt.current > 400) {
          // The pause keeps a double click from confirming itself.
          setArmed(false);
          onConfirm();
        }
      }}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}
