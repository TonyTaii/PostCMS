import { useEffect, useState } from 'react';
import { Activity, RefreshCw, Save } from 'lucide-react';
import type { PublicSettings } from '../../../server/types.js';
import { api } from '../api.js';

export function SettingsView() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [secrets, setSecrets] = useState({
    aiApiKey: '',
    publisherHmacSecret: '',
    githubToken: '',
    bunnyStorageKey: '',
    bunnyAccountKey: ''
  });
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState('');

  async function load() {
    const res = await api.getSettings();
    setSettings(res.settings);
  }

  useEffect(() => {
    void load();
  }, []);

  if (!settings) return <div className="p-6 text-sm text-slate-500">Đang tải cấu hình...</div>;

  async function handleSave() {
    if (!settings) return;
    setStatus('Đang lưu...');
    try {
      const res = await api.saveSettings({
        aiProvider: settings.aiProvider,
        aiModel: settings.aiModel,
        aiTemperature: settings.aiTemperature,
        defaultRewriteMode: settings.defaultRewriteMode,
        editorialStyle: settings.editorialStyle,
        defaultLanguage: settings.defaultLanguage,
        editorialPrompt: settings.editorialPrompt,
        seoPrompt: settings.seoPrompt,
        publisherWorkerUrl: settings.publisherWorkerUrl,
        cloudflareAccountId: settings.cloudflareAccountId,
        ...secrets
      });
      setSettings(res.settings);
      setSecrets({ aiApiKey: '', publisherHmacSecret: '', githubToken: '', bunnyStorageKey: '', bunnyAccountKey: '' });
      setStatus('Đã lưu cấu hình an toàn vào SQLite cục bộ!');
    } catch (err) {
      setStatus(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleLoadModels() {
    if (!settings) return;
    setStatus(`Đang tải danh sách model từ ${settings.aiProvider}...`);
    try {
      const res = await api.loadModels(settings.aiProvider);
      setModels(res.models);
      setStatus(`Đã tải ${res.models.length} model khả dụng.`);
    } catch (err) {
      setStatus(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleCheckWorker() {
    setStatus('Đang kiểm tra kết nối Publisher Worker...');
    try {
      const res = await api.checkWorkerHealth();
      setStatus(`Kết nối Worker THÀNH CÔNG: ${JSON.stringify(res.health)}`);
    } catch (err) {
      setStatus(`Lỗi kết nối Worker: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Cài đặt hệ thống (Local SQLite)</h1>
          <p className="text-xs text-slate-500">Toàn bộ API keys & secrets được lưu cục bộ trong data/cms.db (gitignored).</p>
        </div>
        <button
          onClick={handleSave}
          className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
        >
          <Save className="h-4 w-4" /> Lưu Settings
        </button>
      </div>

      {status && (
        <div className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${status.startsWith('Lỗi') ? 'border-red-200 bg-red-50 text-red-700' : 'border-blue-200 bg-blue-50 text-blue-800'}`}>
          {status}
        </div>
      )}

      {/* AI Provider */}
      <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800">1. AI Content & SEO Engine</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">AI Provider</label>
            <select
              value={settings.aiProvider}
              onChange={(e) => setSettings({ ...settings, aiProvider: e.target.value })}
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            >
              <option value="gemini">Gemini API</option>
              <option value="openai">OpenAI API</option>
              <option value="anthropic">Anthropic API</option>
              <option value="deepseek">DeepSeek API</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              AI API Key <span className="text-emerald-600">{settings.hasAiApiKey ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.aiApiKey}
              onChange={(e) => setSecrets({ ...secrets, aiApiKey: e.target.value })}
              placeholder="Để trống để giữ nguyên key cũ"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">AI Model</label>
            <div className="mt-1 flex gap-2">
              <input
                value={settings.aiModel}
                onChange={(e) => setSettings({ ...settings, aiModel: e.target.value })}
                className="flex-1 rounded border px-2.5 py-1.5 text-sm font-mono"
              />
              <button
                onClick={handleLoadModels}
                className="flex items-center gap-1 rounded border bg-slate-100 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-200"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Load
              </button>
            </div>
            {models.length > 0 && (
              <select
                onChange={(e) => setSettings({ ...settings, aiModel: e.target.value })}
                value={settings.aiModel}
                className="mt-1.5 w-full rounded border bg-slate-50 px-2.5 py-1 text-xs"
              >
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">Default Rewrite Mode</label>
            <select
              value={settings.defaultRewriteMode}
              onChange={(e) => setSettings({ ...settings, defaultRewriteMode: e.target.value as 'rewrite' | 'keep_source' })}
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            >
              <option value="rewrite">Có Rewrite (mặc định viết lại)</option>
              <option value="keep_source">Không Rewrite (giữ nguyên nguồn)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Static Publisher Worker */}
      <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800">2. Cloudflare Static Publisher Worker (Bunny Static)</h2>
          <button
            onClick={handleCheckWorker}
            className="flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Activity className="h-3.5 w-3.5" /> Check Worker Connection
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">Static Publisher Worker URL</label>
            <input
              value={settings.publisherWorkerUrl}
              onChange={(e) => setSettings({ ...settings, publisherWorkerUrl: e.target.value })}
              placeholder="https://postcms-publisher-worker.xxx.workers.dev"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Publisher HMAC Secret{' '}
              <span className="text-emerald-600">{settings.hasPublisherHmacSecret ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.publisherHmacSecret}
              onChange={(e) => setSecrets({ ...secrets, publisherHmacSecret: e.target.value })}
              placeholder="Khớp với PUBLISHER_HMAC_SECRET trên Worker"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>
      </section>

      {/* GitHub & Bunny Account API Key */}
      <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800">3. Bunny Account API Key (Purge Cache CDN) &amp; GitHub Token</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Bunny Account API Key (dùng cho nút Purge Cache){' '}
              <span className="text-emerald-600">{settings.hasBunnyAccountKey ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.bunnyAccountKey}
              onChange={(e) => setSecrets({ ...secrets, bunnyAccountKey: e.target.value })}
              placeholder="Lấy tại Bunny Dashboard -> Account Settings -> API"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Nếu để trống, nút Purge Cache sẽ tự gọi qua BUNNY_ACCOUNT_API_KEY trên Cloudflare Worker.
            </p>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              GitHub Personal Access Token{' '}
              <span className="text-emerald-600">{settings.hasGithubToken ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.githubToken}
              onChange={(e) => setSecrets({ ...secrets, githubToken: e.target.value })}
              placeholder="ghp_... (để trống nếu giữ nguyên)"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
