import { useEffect, useRef, useState, type FormEvent } from 'react';
import { loginAdmin } from '../lib/api';
import { EyeIcon, EyeOffIcon, LockIcon, XIcon } from './Icons';

interface AdminLoginModalProps {
  open: boolean;
  configured: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function AdminLoginModal({
  open,
  configured,
  onClose,
  onSuccess,
}: AdminLoginModalProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setPassword('');
    setShowPassword(false);
    setError(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!configured) return;
    const trimmed = password.trim();
    if (!trimmed) {
      setError('请输入管理员密码');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await loginAdmin(password);
      setPassword('');
      onSuccess();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '登录失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-login-title"
      className="fixed inset-0 z-50 flex items-center justify-center px-5"
    >
      <div
        aria-hidden="true"
        onClick={() => {
          if (!submitting) onClose();
        }}
        className="absolute inset-0 bg-ink/25 backdrop-blur-[2px]"
      />

      <div className="flat-card relative z-10 w-full max-w-[380px] rounded-2xl p-6 shadow-sm sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-accent">
              <LockIcon className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="admin-login-title"
                className="text-[15px] font-semibold text-ink"
              >
                管理员登录
              </h2>
              <p className="text-xs text-ink-muted">
                验证通过后进入站长工作台
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭登录弹窗"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink disabled:opacity-50"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {!configured ? (
          <div className="mt-5 rounded-xl border border-danger-border bg-danger-bg px-3.5 py-3 text-xs leading-relaxed text-danger-ink">
            暂未启用管理员登录：请在项目根目录{' '}
            <code className="rounded bg-surface/60 px-1 py-0.5 font-mono text-[11px]">
              .env
            </code>{' '}
            中配置{' '}
            <code className="rounded bg-surface/60 px-1 py-0.5 font-mono text-[11px]">
              ADMIN_TOKEN
            </code>{' '}
            后重启服务。
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-password-input"
                className="mb-1.5 block text-xs font-medium text-ink-secondary"
              >
                管理密码
              </label>
              <div className="relative">
                <input
                  ref={inputRef}
                  id="admin-password-input"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  placeholder="请输入密码"
                  className="h-10 w-full rounded-xl border border-border-strong bg-surface-soft pl-3.5 pr-10 text-sm text-ink placeholder:text-ink-muted transition-colors focus:border-accent"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  className="absolute top-1/2 right-2.5 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted transition-colors hover:text-ink"
                >
                  {showPassword ? (
                    <EyeOffIcon className="h-4 w-4" />
                  ) : (
                    <EyeIcon className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-ink"
              >
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="h-9 rounded-full px-4 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-soft hover:text-ink disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-9 items-center justify-center rounded-full bg-btn-primary-bg px-5 text-xs font-medium text-btn-primary-ink transition-colors hover:bg-btn-primary-hover disabled:opacity-60"
              >
                {submitting ? '验证中…' : '登录并进入'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
