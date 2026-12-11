import { useState } from 'react';
import { Cloud, Globe, Loader2, Plus, Trash2, Zap } from 'lucide-react';
import type { WebsiteRecord } from '../../../server/types.js';
import { api, type WebsiteWithStats } from '../api.js';

interface Props {
  websites: WebsiteWithStats[];
  onChanged: () => void;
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
  route_pattern: '/news/{slug}'
};

export function WebsitesView({ websites, onChanged }: Props) {
  const [editing, setEditing] = useState<WebsiteRecord | null>(null);
  const [bunnyKey, setBunnyKey] = useState('');
  const [provisioningId, setProvisioningId] = useState('');
  const [msg, setMsg] = useState('');

  async function handleSave() {
    if (!editing) return;
    try {
      const res = await api.saveWebsite({ ...editing, ...(bunnyKey.trim() ? { bunny_storage_key: bunnyKey.trim() } : {}) });
      setEditing(null);
      setBunnyKey('');
      if (res.workerSync?.synced) {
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

  async function handleDelete(websiteId: string) {
    if (!confirm(`Xóa website "${websiteId}"?`)) return;
    await api.deleteWebsite(websiteId);
    onChanged();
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

  async function handleProvisionBunny(w: WebsiteWithStats) {
    if (
      !confirm(
        `Tự động tạo (hoặc kết nối) Bunny Storage Zone + Pull Zone CDN cho "${w.website_id}" bằng Bunny Account API Key?\n\nHệ thống sẽ tự lấy Storage Password & Pull Zone ID, lưu cục bộ và mã hóa đẩy thẳng lên Cloudflare Worker D1!`
      )
    ) {
      return;
    }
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
        `✅ Bunny sẵn sàng cho "${w.website_id}": Storage="${p.storageZone}" (${p.createdStorage ? 'tạo mới' : 'đã có'}) · PullZone ID=${p.pullZoneId} (${p.createdPullZone ? 'tạo mới' : 'đã có'}) · CDN: ${p.cdnUrl} · ${syncNote}`
      );
      onChanged();
    } catch (err) {
      setMsg(`Lỗi tạo Bunny tự động: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setProvisioningId('');
    }
  }

  return (
    <div className="space-y-5 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Danh sách Websites</h1>
          <p className="text-xs text-slate-500">Quản lý nhiều dự án Bunny Static &amp; GitHub Next.js độc lập.</p>
        </div>
        <button
          onClick={() => setEditing({ ...EMPTY_SITE })}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" /> Thêm Website
        </button>
      </div>

      {msg && <div className="rounded border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">{msg}</div>}

      {editing && (
        <div className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-800">Thông tin Website</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Input label="Website ID *" value={editing.website_id} onChange={(v) => setEditing({ ...editing, website_id: v })} />
            <Input label="Website Name" value={editing.website_name} onChange={(v) => setEditing({ ...editing, website_name: v })} />
            <Input label="Domain (https://...)" value={editing.domain} onChange={(v) => setEditing({ ...editing, domain: v })} />
            <div>
              <label className="text-xs font-semibold text-slate-600">Framework</label>
              <select
                value={editing.framework}
                onChange={(e) => setEditing({ ...editing, framework: e.target.value })}
                className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
              >
                <option value="static">static</option>
                <option value="nextjs">nextjs</option>
                <option value="astro">astro</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600">Storage Type</label>
              <select
                value={editing.storage_type}
                onChange={(e) => setEditing({ ...editing, storage_type: e.target.value as 'bunny' | 'github' })}
                className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
              >
                <option value="bunny">bunny</option>
                <option value="github">github</option>
              </select>
            </div>
            <Input label="Template ID" value={editing.template_id} onChange={(v) => setEditing({ ...editing, template_id: v })} />
            <div>
              <label className="text-xs font-semibold text-slate-600">Route Pattern (Cấu trúc URL bài viết)</label>
              <select
                value={editing.route_pattern || '/news/{slug}'}
                onChange={(e) => setEditing({ ...editing, route_pattern: e.target.value })}
                className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm font-mono"
              >
                <option value="/{slug}">/{'{slug}'} — Chuẩn WordPress gốc (domain.com/bai-viet/)</option>
                <option value="/tin-tuc/{slug}">/tin-tuc/{'{slug}'} — Thư mục tin tức tiếng Việt</option>
                <option value="/news/{slug}">/news/{'{slug}'} — Mặc định PostCMS</option>
                <option value="/{category}/{slug}">/{'{category}'}/{'{slug}'} — Theo chuyên mục</option>
              </select>
              <p className="mt-0.5 text-[10px] text-slate-400">
                Chọn khớp 100% đường dẫn WP cũ để giữ nguyên thứ hạng Google khi chuyển bài.
              </p>
            </div>
            {editing.storage_type === 'bunny' ? (
              <>
                <Input label="Bunny Storage Zone" value={editing.bunny_storage_zone} onChange={(v) => setEditing({ ...editing, bunny_storage_zone: v })} />
                <Input label="Bunny Region (sg/de/ny)" value={editing.bunny_region} onChange={(v) => setEditing({ ...editing, bunny_region: v })} />
                <div>
                  <label className="text-xs font-semibold text-slate-600">Bunny Storage AccessKey (Password → D1)</label>
                  <input
                    type="password"
                    value={bunnyKey}
                    onChange={(e) => setBunnyKey(e.target.value)}
                    placeholder="Nhập để mã hóa & lưu thẳng lên Worker D1 (để trống giữ nguyên)"
                    className="mt-1 w-full rounded border border-blue-300 bg-blue-50/40 px-2.5 py-1.5 text-sm"
                  />
                </div>
                <Input label="Bunny Pull Zone ID" value={editing.bunny_pull_zone_id} onChange={(v) => setEditing({ ...editing, bunny_pull_zone_id: v })} />
                <Input
                  label="Image Public Base URL"
                  value={editing.image_public_base_url}
                  onChange={(v) => setEditing({ ...editing, image_public_base_url: v })}
                />
              </>
            ) : (
              <>
                <Input label="GitHub Repo (org/repo)" value={editing.github_repo} onChange={(v) => setEditing({ ...editing, github_repo: v })} />
                <Input label="Branch" value={editing.github_branch} onChange={(v) => setEditing({ ...editing, github_branch: v })} />
                <Input label="JSON Destination" value={editing.json_destination} onChange={(v) => setEditing({ ...editing, json_destination: v })} />
              </>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setEditing(null)} className="rounded border px-3 py-1.5 text-xs font-semibold">
              Hủy
            </button>
            <button onClick={handleSave} className="rounded bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white">
              Lưu Website
            </button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900 text-white">
            <tr>
              <th className="px-4 py-3">Website ID</th>
              <th className="px-4 py-3">Tên dự án</th>
              <th className="px-4 py-3">Framework / Storage</th>
              <th className="px-4 py-3">Đích lưu (Bunny / GitHub)</th>
              <th className="px-4 py-3">Template</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {websites.map((w) => (
              <tr key={w.website_id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono font-bold text-slate-900">{w.website_id}</td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-800">{w.website_name}</div>
                  <div className="text-[11px] text-slate-500">{w.domain}</div>
                </td>
                <td className="px-4 py-3">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold uppercase">
                    {w.framework} / {w.storage_type}
                  </span>
                </td>
                <td className="px-4 py-3 font-mono text-slate-600">
                  {w.storage_type === 'bunny' ? `Bunny: ${w.bunny_storage_zone} (${w.bunny_region})` : `GitHub: ${w.github_repo}`}
                </td>
                <td className="px-4 py-3">
                  <div className="font-mono font-semibold text-indigo-700">
                    {w.active_template_name || w.template_id || 'NEWS01'}
                    {w.template_version ? <span className="text-slate-400">@{w.template_version}</span> : null}
                  </div>
                  {w.static_folder_path && (
                    <div className="mt-0.5 max-w-[220px] truncate font-mono text-[10px] text-slate-500" title={w.static_folder_path}>
                      📁 {w.static_folder_path}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {w.storage_type === 'bunny' && (
                    <button
                      disabled={provisioningId === w.website_id}
                      onClick={() => void handleProvisionBunny(w)}
                      title="Tự động tạo Storage Zone + Pull Zone CDN trên Bunny, tự lấy Password và đồng bộ lên D1 (không cần vào Bunny Dashboard)"
                      className="mr-2 rounded bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      {provisioningId === w.website_id ? (
                        <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Cloud className="mr-1 inline h-3.5 w-3.5" />
                      )}
                      {w.bunny_pull_zone_id ? 'Đồng bộ Bunny' : 'Tạo Bunny Auto'}
                    </button>
                  )}
                  {w.storage_type === 'bunny' && (
                    <button
                      onClick={() => void handlePurge(w.website_id)}
                      title="Xóa toàn bộ cache Bunny CDN Pull Zone"
                      className="mr-2 rounded bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Zap className="mr-1 inline h-3.5 w-3.5" /> Purge Cache
                    </button>
                  )}
                  <button
                    onClick={() => setEditing(w)}
                    className="mr-2 rounded bg-slate-100 px-2.5 py-1 font-semibold hover:bg-slate-200"
                  >
                    <Globe className="mr-1 inline h-3.5 w-3.5" /> Sửa
                  </button>
                  <button
                    onClick={() => handleDelete(w.website_id)}
                    className="rounded bg-red-50 px-2 py-1 text-red-600 hover:bg-red-100"
                  >
                    <Trash2 className="inline h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
