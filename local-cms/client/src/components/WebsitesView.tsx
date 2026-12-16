import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Globe,
  Laptop,
  Loader2,
  Lock,
  MoreHorizontal,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  Zap
} from 'lucide-react';
import type { WebsiteRecord } from '../../../server/types.js';
import { api, type WebsiteWithStats } from '../api.js';
import { SmartAlert } from './SmartAlert.js';
import { ConfirmDialog, type ConfirmDialogState } from './ui/index.js';

interface Props {
  websites: WebsiteWithStats[];
  onChanged: () => void;
  onOpenWebsite: (websiteId: string) => void;
}

const EMPTY_SITE: WebsiteRecord = {
  website_id: '',
  website_name: '',
  domain: '',
  framework: 'static',
  storage_type: 'bunny',
  github_repo: '',
  github_branch: 'main',
  bunny_storage_zone: '',
  bunny_region: 'sg',
  bunny_pull_zone_id: '',
  json_destination: 'content/posts',
  image_destination: 'media',
  image_public_base_url: '',
  preview_url: '',
  cloudflare_pages_project: '',
  website_config_json: '',
  publishing_status: 'active',
  template_id: 'NEWS01',
  template_version: '1.0.0',
  route_pattern: '/news/{slug}',
  origin_type: 'manual'
};

export function WebsitesView({ websites, onChanged, onOpenWebsite }: Props) {
  const [editing, setEditing] = useState<WebsiteRecord | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [formDirty, setFormDirty] = useState(false);
  const [autoProvisionOnCreate, setAutoProvisionOnCreate] = useState(true);
  const [openMenuSiteId, setOpenMenuSiteId] = useState('');
  const [bunnyKey, setBunnyKey] = useState('');

  function patchEditing(patch: Partial<WebsiteRecord>) {
    setEditing((prev) => (prev ? { ...prev, ...patch } : prev));
    setFormDirty(true);
  }

  function safeStartEditing(target: WebsiteRecord, isNew: boolean) {
    const apply = () => {
      setEditing({ ...target });
      setIsCreatingNew(isNew);
      setFormDirty(false);
      setBunnyKey('');
      setAutoProvisionOnCreate(isNew);
      setOpenMenuSiteId('');
    };
    if (editing && formDirty) {
      setConfirmDlg({
        title: 'Bỏ thay đổi đang nhập?',
        description: `Bạn đang chỉnh sửa dở website "${editing.website_id || 'mới'}" nhưng chưa lưu. Chuyển sang form khác sẽ mất các thay đổi chưa lưu.`,
        confirmLabel: 'Bỏ thay đổi & Chuyển',
        tone: 'danger',
        onConfirm: apply
      });
      return;
    }
    apply();
  }
  const [provisioningId, setProvisioningId] = useState('');
  const [syncingAllBunny, setSyncingAllBunny] = useState(false);
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);
  const [deleteModal, setDeleteModal] = useState<{
    site: WebsiteWithStats;
    deleteBunny: boolean;
    deleteLocalStatic: boolean;
    step: 1 | 2;
    confirmInput: string;
    deleting: boolean;
  } | null>(null);
  const [msg, setMsg] = useState('');

  // Bunny Custom Domain & SSL/HTTPS panel state
  type BunnyDomainInfo = Awaited<ReturnType<typeof api.getBunnyDomains>>['info'];
  const [domainPanelSiteId, setDomainPanelSiteId] = useState('');
  const [domainInfo, setDomainInfo] = useState<BunnyDomainInfo | null>(null);
  const [domainBusy, setDomainBusy] = useState(false);
  const [newCustomDomain, setNewCustomDomain] = useState('');
  const [newDomainEnableSsl, setNewDomainEnableSsl] = useState<boolean>(true);
  const [newDomainSetPrimary, setNewDomainSetPrimary] = useState<boolean>(true);

  async function openBunnyDomainsPanel(websiteId: string) {
    setDomainPanelSiteId(websiteId);
    setDomainInfo(null);
    setNewCustomDomain('');
    setNewDomainEnableSsl(true);
    setNewDomainSetPrimary(true);
    setDomainBusy(true);
    try {
      const res = await api.getBunnyDomains(websiteId);
      setDomainInfo(res.info);
      onChanged();
    } catch (err) {
      setMsg(`Lỗi tải thông tin Bunny Domain: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDomainBusy(false);
    }
  }

  async function handleAddCustomDomain() {
    if (!domainPanelSiteId || !newCustomDomain.trim()) {
      setMsg('Hãy nhập Custom Domain (ví dụ: elysian.vn).');
      return;
    }
    setDomainBusy(true);
    try {
      const res = await api.addBunnyCustomDomain(domainPanelSiteId, {
        hostname: newCustomDomain.trim(),
        enableSsl: newDomainEnableSsl,
        setAsPrimaryDomain: newDomainSetPrimary
      });
      setDomainInfo(res.info);
      setNewCustomDomain('');
      setMsg(`✅ Đã gắn "${res.hostname}" lên Bunny Pull Zone! ${res.sslNote}`);
      onChanged();
    } catch (err) {
      setMsg(`Lỗi gắn Custom Domain: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDomainBusy(false);
    }
  }

  function handleRemoveCustomDomain(hostname: string) {
    if (!domainPanelSiteId) return;
    setConfirmDlg({
      title: `Gỡ Custom Domain "${hostname}"?`,
      description: `Tên miền "${hostname}" sẽ bị gỡ khỏi Bunny Pull Zone và hệ thống sẽ tự động cập nhật lại link bài viết / SEO về domain mặc định .b-cdn.net.`,
      confirmLabel: 'Gỡ domain',
      tone: 'danger',
      onConfirm: async () => {
        setDomainBusy(true);
        try {
          const res = await api.removeBunnyCustomDomain(domainPanelSiteId, hostname);
          setDomainInfo(res.info);
          setMsg(`Đã gỡ Custom Domain "${hostname}" khỏi Bunny.`);
          onChanged();
        } catch (err) {
          setMsg(`Lỗi gỡ domain: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          setDomainBusy(false);
        }
      }
    });
  }

  async function handleUpdateSsl(hostname: string, forceSsl: boolean, requestFreeCert = false) {
    if (!domainPanelSiteId) return;
    setDomainBusy(true);
    try {
      const res = await api.updateBunnyDomainSsl(domainPanelSiteId, { hostname, forceSsl, requestFreeCert });
      setDomainInfo(res.info);
      setMsg(res.certMsg || `Đã ${forceSsl ? 'bật' : 'tắt'} Force HTTPS (SSL) cho "${hostname}".`);
    } catch (err) {
      setMsg(`Lỗi cập nhật SSL: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDomainBusy(false);
    }
  }

  async function handleSave() {
    if (!editing) return;
    if (!editing.website_id.trim()) {
      setMsg('Lỗi: Vui lòng nhập Website ID (ví dụ: elysian-vn).');
      return;
    }
    try {
      const targetId = editing.website_id.trim();
      const shouldAutoProvision = isCreatingNew && autoProvisionOnCreate && editing.storage_type === 'bunny';
      const res = await api.saveWebsite({ ...editing, website_id: targetId, ...(bunnyKey.trim() ? { bunny_storage_key: bunnyKey.trim() } : {}) });
      setEditing(null);
      setFormDirty(false);
      setBunnyKey('');

      if (shouldAutoProvision) {
        setProvisioningId(targetId);
        setMsg(`Đã lưu "${targetId}". Đang tự động khởi tạo Bunny Storage Zone + Pull Zone CDN...`);
        try {
          const prov = await api.provisionBunny(targetId, {
            zoneName: editing.bunny_storage_zone || targetId,
            region: editing.bunny_region || 'sg'
          });
          setMsg(
            `Đã tạo "${targetId}" & khởi tạo Bunny thành công! Storage="${prov.provision.storageZone}" · CDN: ${prov.provision.cdnUrl}`
          );
        } catch (provErr) {
          setMsg(
            `Đã lưu website "${targetId}", nhưng tự khởi tạo Bunny lỗi: ${provErr instanceof Error ? provErr.message : String(provErr)}`
          );
        } finally {
          setProvisioningId('');
        }
      } else if (res.workerSync?.synced) {
        setMsg(
          `Đã lưu website & đồng bộ thẳng lên Cloudflare Worker D1! (${res.workerSync.hasKey ? 'Đã mã hóa Bunny Key trên D1' : 'Chưa có Bunny Key trên D1'})`
        );
      } else if (res.workerSync?.warning) {
        setMsg(`Đã lưu local, nhưng đồng bộ Worker lỗi: ${res.workerSync.warning}`);
      } else {
        setMsg('Đã lưu cấu hình website.');
      }
      onChanged();
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function handleDelete(site: WebsiteWithStats) {
    setDeleteModal({
      site,
      deleteBunny: false,
      deleteLocalStatic: false,
      step: 1,
      confirmInput: '',
      deleting: false
    });
  }

  async function executeWebsiteDelete() {
    if (!deleteModal) return;
    const { site, deleteBunny, deleteLocalStatic } = deleteModal;
    setDeleteModal((prev) => (prev ? { ...prev, deleting: true } : null));
    try {
      const res = await api.deleteWebsite(site.website_id, { deleteBunny, deleteLocalStatic });
      if (editing?.website_id === site.website_id) {
        setEditing(null);
        setFormDirty(false);
      }
      const c = res.cleanup;
      const details: string[] = [];
      if (deleteBunny) {
        if (c?.deletedPullZone) details.push('đã xóa Bunny Pull Zone CDN');
        if (c?.deletedStorageZone) details.push('đã xóa Bunny Storage Zone');
      }
      if (deleteLocalStatic && c?.deletedLocalStatic) {
        details.push(`đã xóa thư mục Local Static (${c.localStaticPath})`);
      }
      const warnTxt = c?.warnings?.length ? ` | Lưu ý: ${c.warnings.join('; ')}` : '';
      setMsg(
        `Đã xóa website "${site.website_name || site.website_id}"${details.length > 0 ? ` (${details.join(', ')})` : ''}.${warnTxt}`
      );
      setDeleteModal(null);
      onChanged();
    } catch (err) {
      setMsg(`Lỗi xóa website "${site.website_id}": ${err instanceof Error ? err.message : String(err)}`);
      setDeleteModal((prev) => (prev ? { ...prev, deleting: false } : null));
    }
  }

  async function handlePurge(websiteId: string) {
    setMsg(`Đang Purge Cache Bunny CDN cho "${websiteId}"...`);
    try {
      const res = await api.purgeWebsiteCache(websiteId);
      setMsg(`Đã Purge Cache thành công cho "${websiteId}" (Pull Zone ID: ${res.purge.pull_zone_id})!`);
    } catch (err) {
      setMsg(`Lỗi Purge Cache: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function handleProvisionBunny(w: WebsiteWithStats) {
    setConfirmDlg({
      title: `Khởi tạo / Đồng bộ Bunny Auto cho "${w.website_id}"?`,
      description:
        'Hệ thống sẽ tự tạo (hoặc kết nối) Bunny Storage Zone + Pull Zone CDN bằng Bunny Account API Key, lưu Storage Password cục bộ và mã hóa AES-256-GCM đẩy thẳng lên Cloudflare Worker D1.',
      confirmLabel: 'Thực hiện ngay',
      tone: 'primary',
      onConfirm: async () => {
        setProvisioningId(w.website_id);
        setMsg(`Đang gọi Bunny API khởi tạo Storage Zone + Pull Zone CDN cho "${w.website_id}"...`);
        try {
          const res = await api.provisionBunny(w.website_id, {
            zoneName: w.bunny_storage_zone || w.website_id,
            region: w.bunny_region || 'sg'
          });
          const p = res.provision;
          const syncNote = p.workerSync.synced
            ? 'Đã mã hóa Password & đồng bộ D1!'
            : p.workerSync.warning
              ? `Lưu local OK (Worker D1: ${p.workerSync.warning})`
              : 'Đã lưu Password cục bộ!';
          setMsg(
            `Bunny sẵn sàng cho "${w.website_id}": Storage="${p.storageZone}" (${p.createdStorage ? 'tạo mới' : 'đã có'}) · PullZone ID=${p.pullZoneId} (${p.createdPullZone ? 'tạo mới' : 'đã có'}) · CDN: ${p.cdnUrl} · ${syncNote}`
          );
          onChanged();
        } catch (err) {
          setMsg(`Lỗi tạo Bunny tự động: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          setProvisioningId('');
        }
      }
    });
  }

  async function handleSyncAllBunny() {
    setSyncingAllBunny(true);
    setMsg('Đang đồng bộ trạng thái Domain & SSL trực tiếp từ Bunny API cho tất cả websites...');
    try {
      const res = await api.syncAllBunnySites();
      const okCount = res.results.filter((r) => r.ok).length;
      const errCount = res.results.filter((r) => !r.ok).length;
      const updatedLinks = res.results.reduce((sum, r) => sum + (r.updatedArticlesCount || 0), 0);
      setMsg(
        `✅ Đã đồng bộ Bunny thành công ${okCount} website${errCount > 0 ? ` (${errCount} lỗi)` : ''}. Đã cập nhật tự động ${updatedLinks} link bài viết theo domain đang live!`
      );
      onChanged();
    } catch (err) {
      setMsg(`Lỗi đồng bộ Bunny: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSyncingAllBunny(false);
    }
  }

  const bunnyLiveCount = websites.filter((w) => w.storage_type === 'bunny' && Boolean(w.bunny_storage_zone)).length;
  const customDomainCount = websites.filter((w) => w.bunny_live_mode === 'custom').length;
  const localStaticCount = websites.filter((w) => Boolean(w.has_local_static)).length;

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-6 p-6 lg:p-8">
      <div className="clay-hero-card flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#2D1B12]">Danh sách Websites</h1>
          <p className="mt-0.5 text-xs font-semibold text-[#5C3D2E]">
            Nhấp vào bất kỳ website nào để mở thẳng trình quản lý bài viết · Hỗ trợ đồng bộ trạng thái Domain &amp; SSL trực tiếp từ Bunny.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            disabled={syncingAllBunny}
            onClick={() => void handleSyncAllBunny()}
            className="clay-btn clay-btn-soft px-4 py-2 text-xs disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-orange-600 ${syncingAllBunny ? 'animate-spin' : ''}`} /> Đồng bộ Bunny (Domain &amp; SSL)
          </button>
          <button
            onClick={() => safeStartEditing(EMPTY_SITE, true)}
            className="clay-btn clay-btn-primary px-4 py-2 text-xs"
          >
            <Plus className="h-4 w-4" /> Thêm Website
          </button>
        </div>
      </div>

      {/* Websites Pastel Clay Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="clay-card-peach px-5 py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#5C3D2E]">Tổng số Websites</div>
          <div className="font-display mt-1 text-3xl font-extrabold tabular-nums text-orange-700">{websites.length}</div>
        </div>
        <div className="clay-card-lilac px-5 py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#5C3D2E]">Đang nối Bunny CDN</div>
          <div className="font-display mt-1 text-3xl font-extrabold tabular-nums text-violet-700">{bunnyLiveCount}</div>
        </div>
        <div className="clay-card-mint px-5 py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#5C3D2E]">Đã gắn Custom Domain</div>
          <div className="font-display mt-1 text-3xl font-extrabold tabular-nums text-emerald-700">{customDomainCount}</div>
        </div>
        <div className="clay-card-sky px-5 py-4">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#5C3D2E]">Có Static Local trên máy</div>
          <div className="font-display mt-1 text-3xl font-extrabold tabular-nums text-sky-700">{localStaticCount}</div>
        </div>
      </div>

      {msg && <SmartAlert message={msg} onDismiss={() => setMsg('')} />}

      {/* Bunny Custom Domain & SSL/HTTPS Management Panel */}
      {domainPanelSiteId && (
        <div className="space-y-4 rounded-xl border border-indigo-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-indigo-600" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Cài đặt Bunny Domain &amp; Chứng chỉ HTTPS (SSL/TLS) — <span className="font-mono text-indigo-700">{domainPanelSiteId}</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Quản lý trang gốc <code>.b-cdn.net</code>, gắn Custom Domain riêng và bật/cấp chứng chỉ HTTPS trực tiếp qua Bunny API.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={domainBusy}
                onClick={() => void openBunnyDomainsPanel(domainPanelSiteId)}
                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${domainBusy ? 'animate-spin' : ''}`} /> Tải lại từ Bunny
              </button>
              <button
                type="button"
                onClick={() => {
                  setDomainPanelSiteId('');
                  setDomainInfo(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {domainBusy && !domainInfo ? (
            <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" /> Đang tải cấu hình Pull Zone từ Bunny.net...
            </div>
          ) : domainInfo ? (
            <div className="space-y-4">
              {/* Default Bunny URL & Mode Status */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <div className="font-semibold text-slate-600">Trang gốc Bunny CDN (tự cập nhật)</div>
                  <div className="mt-1 flex items-center gap-2">
                    <a
                      href={domainInfo.defaultUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono font-bold text-indigo-700 hover:underline"
                    >
                      {domainInfo.defaultUrl}
                    </a>
                    <ExternalLink className="h-3 w-3 text-slate-400" />
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-500">
                    Trạng thái:{' '}
                    {domainInfo.usingCustomDomain ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                        Đang dùng Custom Domain ({domainInfo.primaryDomain}) · b-cdn.net làm link gốc dự phòng
                      </span>
                    ) : (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-800">
                        Đang dùng trực tiếp link gốc .b-cdn.net
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900">
                  <div className="font-bold">Hướng dẫn trỏ DNS cho Custom Domain</div>
                  <p className="mt-1 text-[11px] leading-relaxed">
                    Tại nhà cung cấp tên miền (Cloudflare DNS / GoDaddy / Mắt Bão...), tạo bản ghi{' '}
                    <strong>CNAME</strong> trỏ về{' '}
                    <code className="rounded bg-white px-1.5 py-0.5 font-bold text-slate-900">{domainInfo.defaultHostname}</code>{' '}
                    rồi bấm cấp chứng chỉ HTTPS (Free SSL) bên dưới.
                  </p>
                </div>
              </div>

              {/* Existing Hostnames List */}
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Hostname</th>
                      <th className="px-3 py-2">Loại</th>
                      <th className="px-3 py-2">Chứng chỉ HTTPS (SSL)</th>
                      <th className="px-3 py-2 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {domainInfo.hostnames.map((h) => (
                      <tr key={h.value} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 font-mono font-semibold text-slate-900">{h.value}</td>
                        <td className="px-3 py-2">
                          {h.isSystemHostname ? (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              Bunny mặc định
                            </span>
                          ) : (
                            <span className="rounded bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                              Custom Domain
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            {h.hasCertificate ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                <Lock className="h-2.5 w-2.5" /> Đã có SSL
                              </span>
                            ) : (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                                Chưa có SSL
                              </span>
                            )}
                            {h.forceSSL && (
                              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                                Force HTTPS
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {!h.isSystemHostname && (
                            <div className="inline-flex items-center gap-1.5">
                              {!h.hasCertificate && (
                                <button
                                  type="button"
                                  disabled={domainBusy}
                                  onClick={() => void handleUpdateSsl(h.value, true, true)}
                                  className="rounded bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                >
                                  Cấp Free SSL
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={domainBusy}
                                onClick={() => void handleUpdateSsl(h.value, !h.forceSSL, false)}
                                className="rounded border px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                {h.forceSSL ? 'Tắt Force HTTPS' : 'Bật Force HTTPS'}
                              </button>
                              <button
                                type="button"
                                disabled={domainBusy}
                                onClick={() => void handleRemoveCustomDomain(h.value)}
                                className="rounded bg-rose-50 p-1 text-rose-600 hover:bg-rose-100"
                                title="Gỡ Custom Domain"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Add New Custom Domain Form + SSL/TLS Radio */}
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3 text-xs">
                <div className="font-bold text-indigo-950">+ Thêm Custom Domain mới vào Bunny Pull Zone</div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-12 items-end">
                  <div className="md:col-span-5">
                    <label className="text-[11px] font-semibold text-slate-700">Tên miền (Custom Domain)</label>
                    <input
                      value={newCustomDomain}
                      onChange={(e) => setNewCustomDomain(e.target.value)}
                      placeholder="vd: elysian.vn hoặc www.elysian.vn"
                      className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="md:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Cài đặt Chứng chỉ HTTPS (SSL/TLS) cho Custom Domain này
                    </label>
                    <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-white px-3 py-1.5">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-emerald-800">
                        <input
                          type="radio"
                          name="bunny-ssl-radio"
                          checked={newDomainEnableSsl}
                          onChange={() => setNewDomainEnableSsl(true)}
                        />
                        Có (Cấp Free SSL &amp; bật Force HTTPS)
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-600">
                        <input
                          type="radio"
                          name="bunny-ssl-radio"
                          checked={!newDomainEnableSsl}
                          onChange={() => setNewDomainEnableSsl(false)}
                        />
                        Không (Chỉ gắn domain)
                      </label>
                    </div>
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      disabled={domainBusy || !newCustomDomain.trim()}
                      onClick={() => void handleAddCustomDomain()}
                      className="w-full rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {domainBusy ? 'Đang xử lý...' : '+ Gắn Domain'}
                    </button>
                  </div>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={newDomainSetPrimary}
                    onChange={(e) => setNewDomainSetPrimary(e.target.checked)}
                  />
                  Tự động cập nhật làm <strong>Domain chính</strong> của Website trong PostCMS (đồng bộ Canonical &amp; Sitemap)
                </label>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {editing && (
        <div className="clay-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-orange-100 pb-3 dark:border-[#3A2D28]">
            <div>
              <h3 className="font-display text-base font-extrabold text-[#2D1B12]">
                {isCreatingNew ? 'Tạo Website mới nhanh' : `Cập nhật Website: ${editing.website_id}`}
              </h3>
              <p className="text-[11px] font-medium text-[#8A6450]">
                {isCreatingNew
                  ? 'Chỉ cần điền 3 thông tin cốt lõi bên dưới — hệ thống có thể tự khởi tạo Bunny Storage & CDN ngay khi lưu.'
                  : 'Chỉnh sửa thông tin website, Route Pattern và cấu hình hạ tầng Bunny / GitHub.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {formDirty && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
                  ● Có thay đổi chưa lưu
                </span>
              )}
              <span
                className={`clay-pill px-2.5 py-0.5 text-[11px] font-bold ${
                  editing.origin_type === 'wp_convert'
                    ? 'border-violet-200 bg-violet-50 text-violet-800'
                    : 'border-sky-200 bg-sky-50 text-sky-800'
                }`}
              >
                {editing.origin_type === 'wp_convert' ? 'Convert WP → Static' : 'Tự tạo trong CMS'}
              </span>
            </div>
          </div>

          {/* Core 3 fields (always visible, clean & approachable) */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Input
              label="Website ID * (không dấu, viết liền)"
              value={editing.website_id}
              onChange={(v) => patchEditing({ website_id: v })}
            />
            <Input
              label="Tên hiển thị (Website Name)"
              value={editing.website_name}
              onChange={(v) => patchEditing({ website_name: v })}
            />
            <div>
              <label className="text-xs font-bold text-[#5C3D2E]">Route Pattern (Cấu trúc URL bài viết)</label>
              <select
                value={editing.route_pattern || '/news/{slug}'}
                onChange={(e) => patchEditing({ route_pattern: e.target.value })}
                className="mt-1 w-full rounded-xl border-2 border-orange-200 bg-white px-2.5 py-1.5 font-mono text-sm"
              >
                <option value="/{slug}">/{'{slug}'} — Chuẩn WordPress gốc</option>
                <option value="/tin-tuc/{slug}">/tin-tuc/{'{slug}'} — Thư mục tin tức</option>
                <option value="/news/{slug}">/news/{'{slug}'} — Mặc định PostCMS</option>
                <option value="/{category}/{slug}">/{'{category}'}/{'{slug}'} — Theo chuyên mục</option>
              </select>
            </div>
          </div>

          {isCreatingNew && editing.storage_type === 'bunny' && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-bold text-emerald-900">
              <input
                type="checkbox"
                checked={autoProvisionOnCreate}
                onChange={(e) => setAutoProvisionOnCreate(e.target.checked)}
                className="rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Tự động khởi tạo Bunny Storage Zone + Pull Zone CDN ngay khi bấm Lưu (khuyên dùng)</span>
            </label>
          )}

          {/* Advanced Technical Fields (collapsed by default on Create, open on Edit) */}
          <details open={!isCreatingNew} className="rounded-2xl border-2 border-orange-100 bg-orange-50/35 p-3.5 dark:border-[#3A2D28] dark:bg-[#211916]">
            <summary className="cursor-pointer text-xs font-extrabold text-[#5C3D2E]">
              Cấu hình kỹ thuật nâng cao (Domain, Framework, Bunny Zone / GitHub)
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              <Input label="Domain chính (https://...)" value={editing.domain} onChange={(v) => patchEditing({ domain: v })} />
              <div>
                <label className="text-xs font-bold text-[#5C3D2E]">Nguồn khởi tạo Website</label>
                <select
                  value={editing.origin_type || 'manual'}
                  onChange={(e) => patchEditing({ origin_type: e.target.value as 'manual' | 'wp_convert' })}
                  className="mt-1 w-full rounded-xl border-2 border-orange-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="manual">Tự tạo mới từ tab Website</option>
                  <option value="wp_convert">Convert từ WordPress → Static</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#5C3D2E]">Framework</label>
                <select
                  value={editing.framework}
                  onChange={(e) => patchEditing({ framework: e.target.value })}
                  className="mt-1 w-full rounded-xl border-2 border-orange-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="static">static</option>
                  <option value="nextjs">nextjs</option>
                  <option value="astro">astro</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#5C3D2E]">Storage Type</label>
                <select
                  value={editing.storage_type}
                  onChange={(e) => patchEditing({ storage_type: e.target.value as 'bunny' | 'github' })}
                  className="mt-1 w-full rounded-xl border-2 border-orange-200 bg-white px-2.5 py-1.5 text-sm"
                >
                  <option value="bunny">bunny</option>
                  <option value="github">github</option>
                </select>
              </div>
              <Input label="Template ID" value={editing.template_id} onChange={(v) => patchEditing({ template_id: v })} />
              {editing.storage_type === 'bunny' ? (
                <>
                  <Input label="Bunny Storage Zone" value={editing.bunny_storage_zone} onChange={(v) => patchEditing({ bunny_storage_zone: v })} />
                  <Input label="Bunny Region (sg/de/ny)" value={editing.bunny_region} onChange={(v) => patchEditing({ bunny_region: v })} />
                  <div>
                    <label className="text-xs font-bold text-[#5C3D2E]">Bunny Storage AccessKey (Password → D1)</label>
                    <input
                      type="password"
                      value={bunnyKey}
                      onChange={(e) => {
                        setBunnyKey(e.target.value);
                        setFormDirty(true);
                      }}
                      placeholder="Để trống nếu giữ nguyên"
                      className="mt-1 w-full rounded-xl border-2 border-sky-200 bg-sky-50/40 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <Input label="Bunny Pull Zone ID" value={editing.bunny_pull_zone_id} onChange={(v) => patchEditing({ bunny_pull_zone_id: v })} />
                  <Input
                    label="Trang gốc Bunny (xxxx.b-cdn.net)"
                    value={editing.preview_url}
                    onChange={(v) => patchEditing({ preview_url: v })}
                  />
                  <Input
                    label="Image Public Base URL"
                    value={editing.image_public_base_url}
                    onChange={(v) => patchEditing({ image_public_base_url: v })}
                  />
                </>
              ) : (
                <>
                  <Input label="GitHub Repo (org/repo)" value={editing.github_repo} onChange={(v) => patchEditing({ github_repo: v })} />
                  <Input label="Branch" value={editing.github_branch} onChange={(v) => patchEditing({ github_branch: v })} />
                  <Input label="JSON Destination" value={editing.json_destination} onChange={(v) => patchEditing({ json_destination: v })} />
                </>
              )}
            </div>
          </details>

          <div className="flex justify-end gap-2 pt-1">
            <button
              onClick={() => {
                setEditing(null);
                setFormDirty(false);
              }}
              className="clay-btn clay-btn-soft px-4 py-1.5 text-xs"
            >
              Hủy
            </button>
            <button onClick={handleSave} className="clay-btn clay-btn-primary px-5 py-1.5 text-xs">
              {isCreatingNew && autoProvisionOnCreate && editing.storage_type === 'bunny'
                ? 'Lưu & Khởi tạo Bunny'
                : 'Lưu Website'}
            </button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900 text-white">
            <tr>
              <th className="px-4 py-3">Website &amp; Nguồn khởi tạo</th>
              <th className="px-4 py-3">Domain &amp; Bunny CDN</th>
              <th className="px-4 py-3">Chế độ Dữ liệu &amp; Bài viết</th>
              <th className="px-4 py-3">Template &amp; Route</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {websites.length === 0 && (
              <tr>
                <td colSpan={5} className="px-6 py-10 text-center text-slate-500">
                  Chưa có Website nào. Bạn có thể bấm <strong>+ Thêm Website</strong> ở góc phải, dùng tab <strong>Convert WP → Static</strong>, hoặc dán <strong>Mã mời Workspace</strong> trong Cài đặt để tải dữ liệu từ nhóm.
                </td>
              </tr>
            )}
            {websites.map((w) => (
              <tr
                key={w.website_id}
                onClick={() => onOpenWebsite(w.website_id)}
                title={`Nhấp để mở trình quản lý bài viết của ${w.website_name}`}
                className="cursor-pointer transition hover:bg-indigo-50/40"
              >
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-indigo-700">{w.website_id}</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        w.origin_type === 'wp_convert'
                          ? 'bg-violet-50 text-violet-700 ring-1 ring-violet-200'
                          : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                      }`}
                    >
                      {w.origin_type === 'wp_convert' ? <Zap className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                      {w.origin_type === 'wp_convert' ? 'Convert WP' : 'Tự tạo CMS'}
                    </span>
                  </div>
                  <div className="mt-0.5 font-semibold text-slate-900">{w.website_name}</div>
                  <div className="mt-0.5 text-[10px] uppercase text-slate-400">
                    {w.framework} / {w.storage_type} · <span className="normal-case font-semibold text-indigo-600">Mở bài viết →</span>
                  </div>
                </td>
                <td className="px-4 py-3">
                  {w.storage_type === 'bunny' ? (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {w.bunny_live_url ? (
                          <a
                            href={w.bunny_live_url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:text-indigo-600 hover:underline"
                          >
                            {w.bunny_live_url} <ExternalLink className="h-3 w-3 text-slate-400" />
                          </a>
                        ) : (
                          <span className="font-semibold text-slate-500">{w.domain || '(Chưa khởi tạo Bunny)'}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {w.bunny_live_mode === 'custom' ? (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200">
                              <CheckCircle2 className="h-3 w-3" /> Đã gắn Custom Domain
                            </span>
                            {w.bunny_ssl_enabled ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                                <Lock className="h-2.5 w-2.5" /> SSL{w.bunny_force_ssl ? ' · HTTPS' : ''}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                                <AlertTriangle className="h-3 w-3" /> Chưa có SSL
                              </span>
                            )}
                          </>
                        ) : w.bunny_live_mode === 'default' ? (
                          <>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200">
                              Chưa có Custom Domain
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-700">
                              <Lock className="h-2.5 w-2.5" /> Mặc định Bunny
                            </span>
                          </>
                        ) : (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">
                            Chưa khởi tạo Bunny
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        Zone: <strong>{w.bunny_storage_zone || '(chưa có)'}</strong> ({w.bunny_region || 'sg'})
                        {w.bunny_pull_zone_id ? ` · PZ #${w.bunny_pull_zone_id}` : ''}
                        {w.bunny_live_mode === 'custom' && w.bunny_default_url && (
                          <>
                            {' · '}
                            <a
                              href={w.bunny_default_url}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="text-indigo-600 hover:underline"
                            >
                              {w.bunny_default_url.replace(/^https?:\/\//, '')}
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="font-semibold text-slate-800">{w.domain || '(Chưa gắn domain chính)'}</div>
                      <div className="mt-1 font-mono text-[11px] text-slate-600">GitHub: {w.github_repo || '(chưa điền)'}</div>
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {w.has_local_static ? (
                      <span
                        title={`Thư mục Static trên máy này: ${w.static_folder_path}`}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200"
                      >
                        <Laptop className="h-3 w-3" /> Local + Bunny
                      </span>
                    ) : w.bunny_storage_zone ? (
                      <span
                        title="Máy này chưa có thư mục Static Local — tự động ưu tiên hiển thị ảnh/CSS và xuất bản trực tiếp qua Bunny CDN."
                        className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200"
                      >
                        <Cloud className="h-3 w-3" /> Ưu tiên Bunny CDN
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        Chưa có Bunny / Static
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-600">
                    Tổng <strong>{w.stats.total}</strong> · Duyệt <strong className="text-amber-700">{w.stats.approved}</strong> · Live{' '}
                    <strong className="text-emerald-700">{w.stats.published}</strong>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-indigo-700">
                      {w.active_template_name || w.template_id || 'NEWS01'}
                    </span>
                    {w.template_ready ? (
                      <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                        Sẵn sàng
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        Thiếu {w.template_missing_count || 1} mục
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500">Route: {w.route_pattern || '/news/{slug}'}</div>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                  <div className="relative inline-flex items-center justify-end gap-1.5">
                    <button
                      onClick={() => onOpenWebsite(w.website_id)}
                      className="clay-btn clay-btn-primary px-3 py-1.5 text-xs"
                    >
                      Mở bài viết
                    </button>
                    <button
                      onClick={() => safeStartEditing(w, false)}
                      className="clay-btn clay-btn-soft px-3 py-1.5 text-xs"
                    >
                      <Globe className="h-3.5 w-3.5 text-orange-600" /> Sửa
                    </button>
                    <button
                      type="button"
                      aria-label={`Thao tác khác cho ${w.website_id}`}
                      onClick={() => setOpenMenuSiteId((cur) => (cur === w.website_id ? '' : w.website_id))}
                      className="clay-btn clay-btn-soft px-2 py-1.5 text-xs"
                      title="Thêm thao tác (Bunny, Domain/SSL, Cache, Xóa)"
                    >
                      {provisioningId === w.website_id ? (
                        <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                      ) : (
                        <MoreHorizontal className="h-4 w-4" />
                      )}
                    </button>

                    {openMenuSiteId === w.website_id && (
                      <div className="clay-card absolute top-full right-0 z-30 mt-1.5 w-56 space-y-1 p-2 text-left text-xs shadow-xl">
                        {w.storage_type === 'bunny' && (
                          <>
                            <button
                              type="button"
                              disabled={provisioningId === w.website_id}
                              onClick={() => {
                                setOpenMenuSiteId('');
                                void handleProvisionBunny(w);
                              }}
                              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                            >
                              <Cloud className="h-3.5 w-3.5" />
                              {w.bunny_pull_zone_id ? 'Cấu hình Bunny Auto' : 'Khởi tạo Bunny (1-Click)'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuSiteId('');
                                void openBunnyDomainsPanel(w.website_id);
                              }}
                              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 font-bold text-indigo-700 hover:bg-indigo-50"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> Domain &amp; SSL (HTTPS)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuSiteId('');
                                void handlePurge(w.website_id);
                              }}
                              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 font-bold text-amber-700 hover:bg-amber-50"
                            >
                              <Zap className="h-3.5 w-3.5" /> Xóa Cache CDN
                            </button>
                          </>
                        )}
                        <div className="my-1 border-t border-orange-100 dark:border-[#3A2D28]" />
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuSiteId('');
                            handleDelete(w);
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 font-bold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Xóa website này
                        </button>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog dialog={confirmDlg} onClose={() => setConfirmDlg(null)} />

      {/* 2-Step Safe Delete Website Modal */}
      {deleteModal && (
        <div
          onClick={() => !deleteModal.deleting && setDeleteModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="clay-card w-full max-w-lg space-y-4 border-2 border-rose-200 p-6"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
                <Trash2 className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-extrabold text-rose-900">
                  {deleteModal.step === 1
                    ? `Bước 1/2 — Tùy chọn xóa website "${deleteModal.site.website_name || deleteModal.site.website_id}"`
                    : `Bước 2/2 — Cảnh báo xác nhận xóa vĩnh viễn!`}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Website ID: <code className="font-mono font-bold text-rose-700">{deleteModal.site.website_id}</code> ·{' '}
                  <strong>{deleteModal.site.stats?.total || 0}</strong> bài viết trong CMS.
                </p>
              </div>
            </div>

            {deleteModal.step === 1 ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  Mặc định sẽ xóa cấu hình website, bài viết và template của website này trong <strong>CMS (SQLite &amp; D1)</strong>. Bạn có muốn xóa thêm tài nguyên bên ngoài không?
                </div>

                {/* Option 1: Delete Bunny Storage & Pull Zone CDN */}
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3.5 text-xs transition ${
                    deleteModal.deleteBunny
                      ? 'border-rose-500 bg-rose-50/70'
                      : 'border-slate-200 bg-white hover:border-rose-200'
                  } ${!deleteModal.site.bunny_storage_zone && !deleteModal.site.bunny_pull_zone_id ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <input
                    type="checkbox"
                    disabled={!deleteModal.site.bunny_storage_zone && !deleteModal.site.bunny_pull_zone_id}
                    checked={deleteModal.deleteBunny}
                    onChange={(e) => setDeleteModal({ ...deleteModal, deleteBunny: e.target.checked })}
                    className="mt-0.5 h-4 w-4 rounded accent-rose-600"
                  />
                  <div className="flex-1">
                    <div className="font-extrabold text-slate-900">
                      Xóa luôn Bunny Storage Zone &amp; Pull Zone CDN trên Bunny.net
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Storage Zone: <code className="font-mono">{deleteModal.site.bunny_storage_zone || '(không có)'}</code> · Pull Zone ID:{' '}
                      <code className="font-mono">{deleteModal.site.bunny_pull_zone_id || '(không có)'}</code>
                    </p>
                    {deleteModal.deleteBunny && (
                      <p className="mt-1 text-[11px] font-bold text-rose-700">
                        Cảnh báo: Toàn bộ file HTML, ảnh và website đang Live trên Bunny sẽ bị xóa vĩnh viễn!
                      </p>
                    )}
                  </div>
                </label>

                {/* Option 2: Delete Local Static Folder */}
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3.5 text-xs transition ${
                    deleteModal.deleteLocalStatic
                      ? 'border-rose-500 bg-rose-50/70'
                      : 'border-slate-200 bg-white hover:border-rose-200'
                  } ${!deleteModal.site.static_folder_path ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <input
                    type="checkbox"
                    disabled={!deleteModal.site.static_folder_path}
                    checked={deleteModal.deleteLocalStatic}
                    onChange={(e) => setDeleteModal({ ...deleteModal, deleteLocalStatic: e.target.checked })}
                    className="mt-0.5 h-4 w-4 rounded accent-rose-600"
                  />
                  <div className="flex-1">
                    <div className="font-extrabold text-slate-900">
                      Xóa luôn Thư mục Local Static trên máy tính này
                    </div>
                    <p className="mt-0.5 break-all font-mono text-[11px] text-slate-600">
                      {deleteModal.site.static_folder_path || '(Website chưa gắn thư mục Local Static)'}
                    </p>
                  </div>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteModal(null)}
                    className="clay-btn clay-btn-soft px-4 py-2 text-xs"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteModal({ ...deleteModal, step: 2, confirmInput: '' })}
                    className="clay-btn bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700"
                  >
                    Tiếp tục xóa →
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-4 text-xs text-rose-900">
                  <div className="font-extrabold">Hành động này KHÔNG THỂ HOÀN TÁC! Các dữ liệu sau sẽ bị xóa vĩnh viễn:</div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-[11px]">
                    <li>
                      Cấu hình Website, <strong>{deleteModal.site.stats?.total || 0} bài viết</strong> và Template trong SQLite + Cloudflare D1.
                    </li>
                    {deleteModal.deleteBunny && (
                      <li className="font-bold text-rose-700">
                        Toàn bộ <strong>Bunny Storage Zone ({deleteModal.site.bunny_storage_zone || '—'})</strong> và{' '}
                        <strong>Bunny Pull Zone CDN (#{deleteModal.site.bunny_pull_zone_id || '—'})</strong> trên Bunny.net (web live sẽ ngừng hoạt động ngay!).
                      </li>
                    )}
                    {deleteModal.deleteLocalStatic && (
                      <li className="font-bold text-rose-700">
                        Toàn bộ thư mục Local Static trên ổ cứng: <code className="break-all">{deleteModal.site.static_folder_path}</code>.
                      </li>
                    )}
                  </ul>
                </div>

                {(deleteModal.deleteBunny || deleteModal.deleteLocalStatic) && (
                  <div>
                    <label className="text-xs font-bold text-slate-700">
                      Nhập chính xác Website ID <code className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-rose-800">{deleteModal.site.website_id}</code> để xác nhận:
                    </label>
                    <input
                      autoFocus
                      value={deleteModal.confirmInput}
                      onChange={(e) => setDeleteModal({ ...deleteModal, confirmInput: e.target.value })}
                      placeholder={deleteModal.site.website_id}
                      className="mt-1.5 w-full rounded-xl border-2 border-rose-200 bg-white px-3 py-2 font-mono text-xs font-bold focus:border-rose-500 focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={deleteModal.deleting}
                    onClick={() => setDeleteModal({ ...deleteModal, step: 1 })}
                    className="clay-btn clay-btn-soft px-4 py-2 text-xs disabled:opacity-50"
                  >
                    ← Quay lại
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deleteModal.deleting}
                      onClick={() => setDeleteModal(null)}
                      className="clay-btn clay-btn-soft px-4 py-2 text-xs disabled:opacity-50"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={
                        deleteModal.deleting ||
                        ((deleteModal.deleteBunny || deleteModal.deleteLocalStatic) &&
                          deleteModal.confirmInput.trim() !== deleteModal.site.website_id)
                      }
                      onClick={() => void executeWebsiteDelete()}
                      className="clay-btn bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-40"
                    >
                      {deleteModal.deleting ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Input({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="text-xs font-semibold text-slate-600">{label}</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
      />
    </div>
  );
}
