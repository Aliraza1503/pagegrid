import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, X } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import type { PasswordErrorReason } from '../types/pdf';

interface PasswordModalProps {
  isOpen: boolean;
  fileName: string | null;
  reason: PasswordErrorReason | null;
  isSubmitting: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

export function PasswordModal({
  isOpen,
  fileName,
  reason,
  isSubmitting,
  onSubmit,
  onCancel,
}: PasswordModalProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();
  const descId = useId();
  const errorId = useId();

  useFocusTrap(dialogRef, isOpen, onCancel);

  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setShowPassword(false);
      return;
    }

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, reason, onCancel]);

  if (!isOpen) {
    return null;
  }

  const isIncorrect = reason === 'incorrect-password';

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!password || isSubmitting) return;
    onSubmit(password);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="pg-surface-raised w-full max-w-md rounded-card-lg p-6 text-pg-text shadow-modal"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-pg-accent-soft text-pg-accent">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id={titleId} className="text-base font-semibold tracking-tight text-pg-text">
                Password Required
              </h2>
              <p id={descId} className="mt-0.5 text-xs text-pg-text-muted">
                {fileName ? (
                  <>
                    <span className="font-medium text-pg-text">{fileName}</span> is encrypted.
                  </>
                ) : (
                  'This PDF document is encrypted.'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel password entry"
            className="pg-focus-ring rounded-md p-1.5 text-pg-text-subtle transition-colors hover:bg-pg-surface-elevated hover:text-pg-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="pg-pdf-password"
              className="mb-1.5 block text-xs font-medium text-pg-text-muted"
            >
              Enter document password
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="pg-pdf-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="off"
                aria-invalid={isIncorrect}
                aria-describedby={isIncorrect ? errorId : undefined}
                placeholder="Password"
                disabled={isSubmitting}
                className={`pg-focus-ring pg-surface-inset w-full rounded-xl py-2.5 pl-3.5 pr-10 text-sm text-pg-text placeholder:text-pg-text-subtle disabled:opacity-60 ${
                  isIncorrect ? 'border-pg-danger' : ''
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="pg-focus-ring absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-pg-text-subtle transition-colors hover:text-pg-text"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {isIncorrect ? (
              <p id={errorId} role="alert" className="mt-2 text-xs font-medium text-pg-danger">
                Incorrect password. Please try again.
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="pg-focus-ring pg-surface-raised-sm rounded-full px-4 py-2 text-sm font-medium text-pg-text transition-colors hover:text-pg-accent disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!password || isSubmitting}
              className="pg-focus-ring pg-pill-primary rounded-full px-5 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? 'Unlocking…' : 'Unlock PDF'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
