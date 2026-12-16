import { useState } from 'react';
import { Lock, LogIn, Mail, Loader2 } from 'lucide-react';
import type { PublicUser } from '../../../server/types.js';
import { api } from '../api.js';
import { SmartAlert } from './SmartAlert.js';

interface Props {
  onLoggedIn: (user: PublicUser) => void;
}

export function LoginScreen({ onLoggedIn }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Vui lòng nhập đầy đủ Email và Mật khẩu.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api.login({ email: email.trim(), password });
      onLoggedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FFF7ED] p-6 dark:bg-[#1A1412]">
      <div className="clay-card w-full max-w-md space-y-6 p-8">
        <div className="flex flex-col items-center text-center">
          <img src="/brand/logo-stacked.svg" alt="PostCMS Studio" className="h-20 w-auto" />
          <h1 className="mt-4 text-xl font-extrabold text-[#2D1B12] dark:text-white">
            Đăng nhập PostCMS Studio
          </h1>
          <p className="mt-1 text-xs text-[#8A6450] dark:text-orange-200/70">
            Mỗi thao tác biên tập, duyệt bài và xuất bản đều được ghi nhận theo tài khoản của bạn.
          </p>
        </div>

        {error && <SmartAlert message={error} onDismiss={() => setError('')} compact />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-extrabold text-[#5C3D2E] dark:text-orange-100">Email tài khoản</label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8A6450]" />
              <input
                type="email"
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ban@company.vn"
                className="w-full rounded-2xl border-2 border-orange-200 bg-white py-2.5 pr-3.5 pl-9 text-sm font-semibold text-[#2D1B12] focus:border-orange-500 focus:outline-none dark:border-[#3A2D28] dark:bg-[#271F1C] dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-extrabold text-[#5C3D2E] dark:text-orange-100">Mật khẩu</label>
            <div className="relative mt-1.5">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8A6450]" />
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu..."
                className="w-full rounded-2xl border-2 border-orange-200 bg-white py-2.5 pr-3.5 pl-9 text-sm font-semibold text-[#2D1B12] focus:border-orange-500 focus:outline-none dark:border-[#3A2D28] dark:bg-[#271F1C] dark:text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="clay-btn clay-btn-primary w-full justify-center py-3 text-sm disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
            {busy ? 'Đang xác thực...' : 'Đăng nhập'}
          </button>
        </form>

        <p className="text-center text-[11px] text-[#8A6450] dark:text-orange-200/60">
          Quên mật khẩu hoặc chưa có tài khoản? Liên hệ Quản trị viên (Admin) của Workspace để cấp lại.
        </p>
      </div>
    </div>
  );
}
