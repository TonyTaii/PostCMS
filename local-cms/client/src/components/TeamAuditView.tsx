import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  Unlock,
  UserPlus,
  Users
} from 'lucide-react';
import type { AuditLogRecord, PublicUser, UserRole } from '../../../server/types.js';
import { api, type WebsiteWithStats } from '../api.js';
import { SmartAlert } from './SmartAlert.js';
import { ConfirmDialog, type ConfirmDialogState } from './ui/index.js';

interface Props {
  websites: WebsiteWithStats[];
  authEnabled: boolean;
  currentUser: PublicUser | null;
  onAuthChanged: () => Promise<void>;
}

const ROLE_META: Record<UserRole, { label: string; color: string; desc: string }> = {
  admin: {
    label: 'Quản trị viên (Admin)',
    color: 'bg-rose-100 text-rose-800 border-rose-200',
    desc: 'Toàn quyền: quản lý User, Settings/Keys, Websites, Templates, Xuất bản & Audit Log'
  },
  chief_editor: {
    label: 'Trưởng ban biên tập',
    color: 'bg-amber-100 text-amber-800 border-amber-200',
    desc: 'Biên tập, duyệt bài & Xuất bản Live trên các Website được giao; xem Audit Log'
  },
  editor: {
    label: 'Biên tập viên (Editor)',
    color: 'bg-sky-100 text-sky-800 border-sky-200',
    desc: 'Tạo/sửa bài viết, chạy AI & gửi duyệt trên các Website được giao (không tự đẩy Live)'
  },
  viewer: {
    label: 'Chỉ xem (Viewer)',
    color: 'bg-slate-100 text-slate-700 border-slate-200',
    desc: 'Chỉ xem Dashboard, danh sách bài & xem trước (không được chỉnh sửa dữ liệu)'
  }
};

function formatVnTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

export function TeamAuditView({ websites, authEnabled, currentUser, onAuthChanged }: Props) {
  const isAdmin = !authEnabled || currentUser?.role === 'admin';
  const [subTab, setSubTab] = useState<'users' | 'audit'>(isAdmin ? 'users' : 'audit');

  // Users state
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [msg, setMsg] = useState('');
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);

  // Create / Bootstrap form
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('editor');
  const [allowedWebsites, setAllowedWebsites] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Edit user modal/inline
  const [editingUser, setEditingUser] = useState<PublicUser | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('editor');
  const [editWebsites, setEditWebsites] = useState<string[]>([]);
  const [editPassword, setEditPassword] = useState('');

  // Audit logs state
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logSearch, setLogSearch] = useState('');
  const [logSiteFilter, setLogSiteFilter] = useState('');
  const [logActorFilter, setLogActorFilter] = useState('');

  async function loadUsers() {
    if (!isAdmin || !authEnabled) {
      setUsers([]);
      return;
    }
    setLoadingUsers(true);
    try {
      const res = await api.listUsers();
      setUsers(res.users);
    } catch (err) {
      setMsg(`Lỗi tải danh sách user: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingUsers(false);
    }
  }

  async function loadLogs() {
    setLoadingLogs(true);
    try {
      const res = await api.listAuditLogs({
        websiteId: logSiteFilter || undefined,
        actorId: logActorFilter || undefined,
        search: logSearch.trim() || undefined,
        limit: 250
      });
      setLogs(res.logs);
    } catch (err) {
      setMsg(`Lỗi tải nhật ký thao tác: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingLogs(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, [authEnabled, isAdmin]);

  useEffect(() => {
    if (subTab === 'audit') void loadLogs();
  }, [subTab, logSiteFilter, logActorFilter]);

  const uniqueActorsInLogs = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of logs) {
      if (l.actor_id && !map.has(l.actor_id)) {
        map.set(l.actor_id, l.actor_email ? `${l.actor_name} (${l.actor_email})` : l.actor_name);
      }
    }
    for (const u of users) {
      map.set(u.user_id, `${u.display_name} (${u.email})`);
    }
    return [...map.entries()];
  }, [logs, users]);

  async function handleBootstrapAdmin(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setMsg('');
    try {
      await api.bootstrapAdmin({ email: email.trim(), displayName: displayName.trim(), password });
      setEmail('');
      setDisplayName('');
      setPassword('');
      setMsg('Đã kích hoạt chế độ Đa người dùng & đăng nhập bằng tài khoản Admin đầu tiên! Bạn có thể tạo thêm tài khoản nhân sự ngay bên dưới.');
      await onAuthChanged();
      await loadUsers();
    } catch (err) {
      setMsg(`Lỗi khởi tạo Admin: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setMsg('');
    try {
      await api.createUser({
        email: email.trim(),
        displayName: displayName.trim(),
        password,
        role,
        allowedWebsites: role === 'admin' ? [] : allowedWebsites
      });
      setEmail('');
      setDisplayName('');
      setPassword('');
      setRole('editor');
      setAllowedWebsites([]);
      setMsg('Đã tạo tài khoản thành công & đồng bộ lên Cloudflare D1!');
      await loadUsers();
    } catch (err) {
      setMsg(`Lỗi tạo user: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEditUser() {
    if (!editingUser) return;
    setSubmitting(true);
    setMsg('');
    try {
      await api.updateUser(editingUser.user_id, {
        role: editRole,
        allowedWebsites: editRole === 'admin' ? [] : editWebsites,
        ...(editPassword.trim() ? { password: editPassword.trim() } : {})
      });
      setEditingUser(null);
      setEditPassword('');
      setMsg('Đã cập nhật phân quyền tài khoản!');
      await loadUsers();
      await onAuthChanged();
    } catch (err) {
      setMsg(`Lỗi cập nhật user: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(u: PublicUser) {
    const nextStatus = u.status === 'active' ? 'disabled' : 'active';
    try {
      await api.updateUser(u.user_id, { status: nextStatus });
      setMsg(nextStatus === 'disabled' ? `Đã khóa tài khoản ${u.email} (đăng xuất ngay lập tức).` : `Đã mở khóa tài khoản ${u.email}.`);
      await loadUsers();
    } catch (err) {
      setMsg(`Lỗi đổi trạng thái: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function handleDeleteUser(u: PublicUser) {
    setConfirmDlg({
      title: `Xóa tài khoản ${u.display_name}?`,
      description: `Tài khoản ${u.email} sẽ bị xóa khỏi hệ thống và đăng xuất khỏi mọi thiết bị. Lịch sử Audit Log cũ vẫn được giữ nguyên.`,
      confirmLabel: 'Xóa tài khoản',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await api.deleteUser(u.user_id);
          setMsg(`Đã xóa tài khoản ${u.email}.`);
          await loadUsers();
        } catch (err) {
          setMsg(`Lỗi xóa tài khoản: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    });
  }

  function toggleWebsite(list: string[], id: string, setter: (next: string[]) => void) {
    if (list.includes(id)) setter(list.filter((x) => x !== id));
    else setter([...list, id]);
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-orange-500 text-white shadow-sm">
              <Users className="h-5 w-5" />
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#2D1B12] dark:text-white">
              Quản lý User &amp; Nhật ký thao tác (Audit Log)
            </h1>
          </div>
          <p className="mt-1 text-xs text-[#8A6450] dark:text-orange-200/70">
            Phân quyền tài khoản Email/Mật khẩu theo vai trò &amp; Website, đồng bộ qua Cloudflare D1 và truy vết toàn bộ lịch sử chỉnh sửa.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              onClick={() => setSubTab('users')}
              className={`clay-btn px-4 py-2 text-xs ${subTab === 'users' ? 'clay-btn-primary' : 'clay-btn-soft'}`}
            >
              <Shield className="h-3.5 w-3.5" /> Tài khoản &amp; Phân quyền ({users.length})
            </button>
          )}
          <button
            onClick={() => setSubTab('audit')}
            className={`clay-btn px-4 py-2 text-xs ${subTab === 'audit' ? 'clay-btn-primary' : 'clay-btn-soft'}`}
          >
            <Activity className="h-3.5 w-3.5" /> Nhật ký thao tác (Audit Log)
          </button>
        </div>
      </div>

      {msg && <SmartAlert message={msg} onDismiss={() => setMsg('')} />}

      {/* TAB 1: USERS & PERMISSIONS */}
      {subTab === 'users' && isAdmin && (
        <div className="space-y-6">
          {!authEnabled ? (
            <div className="clay-card border-2 border-orange-200 bg-orange-50/40 p-6 dark:border-orange-500/30 dark:bg-[#271F1C]">
              <div className="flex items-start gap-3">
                <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-orange-600" />
                <div className="flex-1">
                  <h2 className="text-base font-extrabold text-[#2D1B12] dark:text-white">
                    Chưa bật chế độ Đăng nhập Đa người dùng
                  </h2>
                  <p className="mt-1 text-xs text-[#5C3D2E] dark:text-orange-100/80">
                    Tạo <strong>tài khoản Quản trị viên (Admin) đầu tiên</strong> bên dưới để kích hoạt màn hình Đăng nhập Email + Mật khẩu, phân quyền từng nhân sự theo Website và ghi nhận chính xác ai thực hiện từng thao tác.
                  </p>
                  <form onSubmit={handleBootstrapAdmin} className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Họ tên Admin (VD: Nguyễn Tài)"
                      className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Admin (VD: nttai.v@gmail.com)"
                      className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-semibold"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mật khẩu (tối thiểu 6 ký tự)"
                      className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-semibold"
                    />
                    <button
                      type="submit"
                      disabled={submitting}
                      className="clay-btn clay-btn-primary justify-center px-4 py-2 text-xs disabled:opacity-50"
                    >
                      <UserPlus className="h-4 w-4" /> Tạo Admin &amp; Kích hoạt
                    </button>
                  </form>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Create new user form */}
              <form onSubmit={handleCreateUser} className="clay-card space-y-4 p-5">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#2D1B12] dark:text-white">
                  <Plus className="h-4 w-4 text-orange-500" /> Tạo tài khoản nhân sự mới
                </h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Họ tên hiển thị</label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="VD: Minh Biên Tập"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Email đăng nhập</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="minh@company.vn"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Mật khẩu ban đầu</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Tối thiểu 6 ký tự"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600">Vai trò (Role)</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as UserRole)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                    >
                      <option value="editor">Biên tập viên (Editor)</option>
                      <option value="chief_editor">Trưởng ban biên tập</option>
                      <option value="viewer">Chỉ xem (Viewer)</option>
                      <option value="admin">Quản trị viên (Admin)</option>
                    </select>
                  </div>
                </div>

                {role !== 'admin' && websites.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <label className="text-[11px] font-bold text-slate-700">
                      Phạm vi Website được phép truy cập (để trống = được truy cập tất cả website)
                    </label>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {websites.map((w) => {
                        const checked = allowedWebsites.includes(w.website_id);
                        return (
                          <button
                            key={w.website_id}
                            type="button"
                            onClick={() => toggleWebsite(allowedWebsites, w.website_id, setAllowedWebsites)}
                            className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                              checked
                                ? 'border-orange-500 bg-orange-500 text-white'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-orange-300'
                            }`}
                          >
                            {w.website_name} ({w.website_id})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">{ROLE_META[role].desc}</span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="clay-btn clay-btn-primary px-4 py-2 text-xs disabled:opacity-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Tạo tài khoản
                  </button>
                </div>
              </form>

              {/* Users table */}
              <div className="clay-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-orange-100 px-5 py-3.5">
                  <h3 className="text-sm font-extrabold text-[#2D1B12] dark:text-white">
                    Danh sách tài khoản ({users.length})
                  </h3>
                  <button
                    onClick={() => void loadUsers()}
                    disabled={loadingUsers}
                    className="clay-btn clay-btn-soft px-3 py-1.5 text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers ? 'animate-spin' : ''}`} /> Làm mới
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-orange-50/60 text-[11px] font-extrabold text-[#5C3D2E] uppercase">
                      <tr>
                        <th className="px-4 py-3">Tài khoản</th>
                        <th className="px-4 py-3">Vai trò</th>
                        <th className="px-4 py-3">Website được giao</th>
                        <th className="px-4 py-3">Trạng thái</th>
                        <th className="px-4 py-3">Đăng nhập gần nhất</th>
                        <th className="px-4 py-3 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-orange-100/70">
                      {users.map((u) => {
                        const meta = ROLE_META[u.role] || ROLE_META.editor;
                        const isSelf = currentUser?.user_id === u.user_id;
                        return (
                          <tr key={u.user_id} className="hover:bg-orange-50/30">
                            <td className="px-4 py-3">
                              <div className="font-bold text-slate-900">
                                {u.display_name}{' '}
                                {isSelf && (
                                  <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                    Bạn
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                            </td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${meta.color}`}>
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              {u.role === 'admin' || u.allowed_websites.length === 0 ? (
                                <span className="text-[11px] font-semibold text-emerald-700">Tất cả Website</span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {u.allowed_websites.map((wid) => (
                                    <span key={wid} className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                      {wid}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {u.status === 'active' ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" /> Đang hoạt động
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                                  <Lock className="h-3 w-3" /> Đã khóa
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-[11px] text-slate-500">{formatVnTime(u.last_login_at)}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() => {
                                    setEditingUser(u);
                                    setEditRole(u.role);
                                    setEditWebsites(u.allowed_websites);
                                    setEditPassword('');
                                  }}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                                >
                                  <KeyRound className="mr-1 inline h-3 w-3" /> Sửa / Đổi MK
                                </button>
                                {!isSelf && (
                                  <>
                                    <button
                                      onClick={() => void handleToggleStatus(u)}
                                      className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                                    >
                                      {u.status === 'active' ? (
                                        <>
                                          <Lock className="mr-1 inline h-3 w-3" /> Khóa
                                        </>
                                      ) : (
                                        <>
                                          <Unlock className="mr-1 inline h-3 w-3" /> Mở
                                        </>
                                      )}
                                    </button>
                                    <button
                                      onClick={() => handleDeleteUser(u)}
                                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                                      title="Xóa tài khoản"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Edit User Modal */}
              {editingUser && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                  <div className="clay-card w-full max-w-lg space-y-4 p-6">
                    <h3 className="text-base font-extrabold text-[#2D1B12] dark:text-white">
                      Cập nhật phân quyền: {editingUser.display_name} ({editingUser.email})
                    </h3>
                    <div>
                      <label className="text-xs font-bold text-slate-700">Vai trò</label>
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value as UserRole)}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                      >
                        <option value="editor">Biên tập viên (Editor)</option>
                        <option value="chief_editor">Trưởng ban biên tập</option>
                        <option value="viewer">Chỉ xem (Viewer)</option>
                        <option value="admin">Quản trị viên (Admin)</option>
                      </select>
                    </div>
                    {editRole !== 'admin' && websites.length > 0 && (
                      <div>
                        <label className="text-xs font-bold text-slate-700">Website được phép (trống = tất cả)</label>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {websites.map((w) => {
                            const checked = editWebsites.includes(w.website_id);
                            return (
                              <button
                                key={w.website_id}
                                type="button"
                                onClick={() => toggleWebsite(editWebsites, w.website_id, setEditWebsites)}
                                className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                                  checked
                                    ? 'border-orange-500 bg-orange-500 text-white'
                                    : 'border-slate-200 bg-white text-slate-700'
                                }`}
                              >
                                {w.website_name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div>
                      <label className="text-xs font-bold text-slate-700">Đặt lại mật khẩu mới (để trống nếu giữ nguyên)</label>
                      <input
                        type="password"
                        value={editPassword}
                        onChange={(e) => setEditPassword(e.target.value)}
                        placeholder="Nhập mật khẩu mới (>= 6 ký tự)..."
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setEditingUser(null)}
                        className="clay-btn clay-btn-soft px-4 py-2 text-xs"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleSaveEditUser()}
                        className="clay-btn clay-btn-primary px-4 py-2 text-xs"
                      >
                        Lưu phân quyền
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: AUDIT LOG */}
      {subTab === 'audit' && (
        <div className="clay-card overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-orange-100 p-4">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadLogs()}
                placeholder="Tìm theo tên người dùng, bài viết, hành động..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-8 text-xs"
              />
            </div>
            <select
              value={logSiteFilter}
              onChange={(e) => setLogSiteFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="">Tất cả Website</option>
              {websites.map((w) => (
                <option key={w.website_id} value={w.website_id}>
                  {w.website_name}
                </option>
              ))}
            </select>
            <select
              value={logActorFilter}
              onChange={(e) => setLogActorFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
            >
              <option value="">Tất cả người dùng</option>
              {uniqueActorsInLogs.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <button
              onClick={() => void loadLogs()}
              disabled={loadingLogs}
              className="clay-btn clay-btn-primary px-3.5 py-2 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} /> Tải lại
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-orange-50/60 text-[11px] font-extrabold text-[#5C3D2E] uppercase">
                <tr>
                  <th className="px-4 py-3">Thời gian</th>
                  <th className="px-4 py-3">Người thực hiện</th>
                  <th className="px-4 py-3">Hành động</th>
                  <th className="px-4 py-3">Website</th>
                  <th className="px-4 py-3">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-orange-100/70">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">
                      Chưa có bản ghi nhật ký thao tác nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.log_id} className="hover:bg-orange-50/30">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {formatVnTime(l.created_at)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-slate-900">{l.actor_name || 'Hệ thống'}</div>
                        <div className="text-[10px] text-slate-500">
                          {l.actor_email ? `${l.actor_email} · ` : ''}
                          <span className="uppercase">{l.actor_role}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                          {l.action}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{l.website_id || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-800">{l.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog dialog={confirmDlg} onClose={() => setConfirmDlg(null)} />
    </div>
  );
}
