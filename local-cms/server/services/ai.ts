import { getPublicSettings, getSetting, setSetting } from '../db.js';

export interface AiRateLimitOptions {
  rpmLimit?: number;
  tpmLimit?: number;
  rpdLimit?: number;
  estimatedTokens?: number;
}

export interface AiUsageStats {
  date: string;
  rpdUsed: number;
  tokensToday: number;
  rpmCurrent: number;
  tpmCurrent: number;
}

interface DailyUsageState {
  date: string;
  requests: number;
  tokens: number;
}

const recentCalls: Array<{ ts: number; tokens: number }> = [];

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function readDailyUsage(): DailyUsageState {
  const today = todayKey();
  try {
    const raw = getSetting('AI_USAGE_DAILY_JSON');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyUsageState>;
      if (parsed.date === today) {
        return {
          date: today,
          requests: Number(parsed.requests) || 0,
          tokens: Number(parsed.tokens) || 0
        };
      }
    }
  } catch {
    // ignore malformed usage json
  }
  return { date: today, requests: 0, tokens: 0 };
}

function pruneRecentCalls(now = Date.now()) {
  const cutoff = now - 60_000;
  while (recentCalls.length > 0 && recentCalls[0].ts < cutoff) {
    recentCalls.shift();
  }
}

export function estimateTokens(text: string): number {
  return Math.max(100, Math.ceil((text || '').length / 3.5));
}

export function getAiUsageStats(): AiUsageStats {
  pruneRecentCalls();
  const daily = readDailyUsage();
  const tpmCurrent = recentCalls.reduce((s, c) => s + c.tokens, 0);
  return {
    date: daily.date,
    rpdUsed: daily.requests,
    tokensToday: daily.tokens,
    rpmCurrent: recentCalls.length,
    tpmCurrent
  };
}

function recordAiUsage(tokens: number) {
  const now = Date.now();
  pruneRecentCalls(now);
  recentCalls.push({ ts: now, tokens });
  const daily = readDailyUsage();
  daily.requests += 1;
  daily.tokens += tokens;
  try {
    setSetting('AI_USAGE_DAILY_JSON', JSON.stringify(daily));
  } catch {
    // non-fatal
  }
}

export async function waitForAiQuota(opts?: AiRateLimitOptions): Promise<void> {
  if (!opts) return;
  const rpdLimit = opts.rpdLimit && opts.rpdLimit > 0 ? opts.rpdLimit : 0;
  const rpmLimit = opts.rpmLimit && opts.rpmLimit > 0 ? opts.rpmLimit : 0;
  const tpmLimit = opts.tpmLimit && opts.tpmLimit > 0 ? opts.tpmLimit : 0;
  const estTokens = opts.estimatedTokens || 1500;

  if (rpdLimit > 0) {
    const daily = readDailyUsage();
    if (daily.requests >= rpdLimit) {
      throw new Error(
        `Đã chạm giới hạn AI RPD (${daily.requests}/${rpdLimit} request/ngày). Hệ thống tự dừng để bảo vệ hạn mức API.`
      );
    }
  }

  for (let guard = 0; guard < 12; guard++) {
    const now = Date.now();
    pruneRecentCalls(now);
    const rpmExceeded = rpmLimit > 0 && recentCalls.length >= rpmLimit;
    const currentTpm = recentCalls.reduce((s, c) => s + c.tokens, 0);
    const tpmExceeded = tpmLimit > 0 && currentTpm > 0 && currentTpm + estTokens > tpmLimit;

    if (!rpmExceeded && !tpmExceeded) return;

    const oldest = recentCalls[0];
    const waitMs = oldest ? Math.max(500, oldest.ts + 60_250 - now) : 2000;
    await new Promise((r) => setTimeout(r, Math.min(waitMs, 61_000)));
  }
}

async function fetchWithRetry(url: string, init: RequestInit, maxRetries = 3): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let retryAfterMs = 0;
    try {
      const resp = await fetch(url, init);
      if (resp.ok) return resp;
      if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) {
        return resp;
      }
      if (resp.status === 429) {
        const ra = resp.headers.get('retry-after');
        const sec = ra ? Number(ra) : 0;
        if (Number.isFinite(sec) && sec > 0) {
          retryAfterMs = Math.min(30_000, sec * 1000);
        }
      }
      const txt = await resp.text();
      lastErr = new Error(`HTTP ${resp.status}: ${txt.slice(0, 300)}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < maxRetries) {
      const backoff = Math.min(15_000, Math.pow(2, attempt + 1) * 1000) + Math.floor(Math.random() * 500);
      await new Promise((r) => setTimeout(r, Math.max(backoff, retryAfterMs)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('AI API request failed');
}

export async function fetchAvailableModels(provider?: string): Promise<string[]> {
  const settings = getPublicSettings();
  const prov = (provider || settings.aiProvider).toLowerCase();
  const apiKey = getSetting('AI_API_KEY');
  if (!apiKey) throw new Error('Chưa cấu hình AI API Key trong Settings.');

  if (prov === 'openai') {
    const resp = await fetchWithRetry('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    const data = (await resp.json()) as { data?: Array<{ id: string }>; error?: { message: string } };
    if (!resp.ok) throw new Error(data.error?.message || `OpenAI HTTP ${resp.status}`);
    return (data.data || [])
      .map((m) => m.id)
      .filter((id) => /gpt|o1|o3|o4/i.test(id))
      .sort();
  }

  if (prov === 'deepseek') {
    const resp = await fetchWithRetry('https://api.deepseek.com/models', {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    const data = (await resp.json()) as { data?: Array<{ id: string }>; error?: { message: string } };
    if (!resp.ok) throw new Error(data.error?.message || `DeepSeek HTTP ${resp.status}`);
    return (data.data || []).map((m) => m.id).sort();
  }

  if (prov === 'anthropic') {
    const resp = await fetchWithRetry('https://api.anthropic.com/v1/models', {
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
    });
    const data = (await resp.json()) as { data?: Array<{ id: string }>; error?: { message: string } };
    if (!resp.ok) throw new Error(data.error?.message || `Anthropic HTTP ${resp.status}`);
    return (data.data || []).map((m) => m.id).sort();
  }

  if (prov === 'gemini') {
    const resp = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      {}
    );
    const data = (await resp.json()) as {
      models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
      error?: { message: string };
    };
    if (!resp.ok) throw new Error(data.error?.message || `Gemini HTTP ${resp.status}`);
    return (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .sort();
  }

  throw new Error(`Unsupported AI provider: ${prov}`);
}

export async function callAiJson<T>(
  systemPrompt: string,
  userPrompt: string,
  rateLimit?: AiRateLimitOptions
): Promise<T> {
  const settings = getPublicSettings();
  const provider = settings.aiProvider.toLowerCase();
  const apiKey = getSetting('AI_API_KEY');
  const model = settings.aiModel;
  const temperature = settings.aiTemperature;

  if (!apiKey) throw new Error('Chưa cấu hình AI API Key trong Settings.');
  if (!model) throw new Error('Chưa chọn AI Model trong Settings (bấm Load Available Models).');

  const estTokens = rateLimit?.estimatedTokens || estimateTokens(systemPrompt + userPrompt) + 800;
  await waitForAiQuota(rateLimit ? { ...rateLimit, estimatedTokens: estTokens } : undefined);
  recordAiUsage(estTokens);

  let rawText = '';

  if (provider === 'openai' || provider === 'deepseek') {
    const endpoint =
      provider === 'deepseek'
        ? 'https://api.deepseek.com/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
    const resp = await fetchWithRetry(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        temperature,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    });
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message: string };
    };
    if (!resp.ok) throw new Error(data.error?.message || `${provider} HTTP ${resp.status}`);
    rawText = data.choices?.[0]?.message?.content || '';
  } else if (provider === 'anthropic') {
    const resp = await fetchWithRetry('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        temperature,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });
    const data = (await resp.json()) as {
      content?: Array<{ text?: string }>;
      error?: { message: string };
    };
    if (!resp.ok) throw new Error(data.error?.message || `Anthropic HTTP ${resp.status}`);
    rawText = data.content?.[0]?.text || '';
  } else if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature,
          responseMimeType: 'application/json'
        }
      })
    });
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message: string };
    };
    if (!resp.ok) throw new Error(data.error?.message || `Gemini HTTP ${resp.status}`);
    rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    throw new Error(`Unsupported AI provider: ${provider}`);
  }

  return parseStrictJson<T>(rawText);
}

function parseStrictJson<T>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error(`AI không trả về JSON hợp lệ: ${cleaned.slice(0, 200)}`);
  }
  return JSON.parse(cleaned.slice(start, end + 1)) as T;
}
