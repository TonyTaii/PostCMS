import { getPublicSettings, getSetting } from '../db.js';

async function fetchWithRetry(url: string, init: RequestInit, maxRetries = 3): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await fetch(url, init);
      if (resp.ok) return resp;
      if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) {
        return resp;
      }
      const txt = await resp.text();
      lastErr = new Error(`HTTP ${resp.status}: ${txt.slice(0, 300)}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < maxRetries) {
      const delay = Math.min(10000, Math.pow(2, attempt + 1) * 1000) + Math.floor(Math.random() * 400);
      await new Promise((r) => setTimeout(r, delay));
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

export async function callAiJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  const settings = getPublicSettings();
  const provider = settings.aiProvider.toLowerCase();
  const apiKey = getSetting('AI_API_KEY');
  const model = settings.aiModel;
  const temperature = settings.aiTemperature;

  if (!apiKey) throw new Error('Chưa cấu hình AI API Key trong Settings.');
  if (!model) throw new Error('Chưa chọn AI Model trong Settings (bấm Load Available Models).');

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
