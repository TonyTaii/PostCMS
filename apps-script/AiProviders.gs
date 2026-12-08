/**
 * Provider-agnostic AI Content Engine Adapter.
 * Supports: OpenAI, Anthropic, Gemini, DeepSeek.
 * Does NOT lock into Gemini and does NOT hardcode assumed model names.
 */

function callAiJson_(systemPrompt, userPrompt) {
  const settings = getSettings_();
  const apiKey = getSecret_(SECRET_KEYS.AI_API_KEY);
  if (!apiKey) {
    throw new Error('AI API key is not configured. Open AI NEWSROOM -> Settings to save your API key.');
  }
  if (!settings.aiModel) {
    throw new Error('AI Model is not configured. Open AI NEWSROOM -> Settings, click "Load Models", and select an available model.');
  }

  const provider = String(settings.aiProvider || '').toLowerCase();
  let rawText = '';

  switch (provider) {
    case 'openai':
      rawText = callOpenAiCompatible_('https://api.openai.com/v1/chat/completions', apiKey, settings, systemPrompt, userPrompt, 'OpenAI');
      break;
    case 'deepseek':
      rawText = callOpenAiCompatible_('https://api.deepseek.com/v1/chat/completions', apiKey, settings, systemPrompt, userPrompt, 'DeepSeek');
      break;
    case 'anthropic':
      rawText = callAnthropic_(apiKey, settings, systemPrompt, userPrompt);
      break;
    case 'gemini':
      rawText = callGemini_(apiKey, settings, systemPrompt, userPrompt);
      break;
    default:
      throw new Error('Unsupported AI provider: ' + provider);
  }

  return parseStrictJsonResponse_(rawText);
}

function callOpenAiCompatible_(endpoint, apiKey, settings, systemPrompt, userPrompt, label) {
  const body = {
    model: settings.aiModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    response_format: { type: 'json_object' }
  };
  if (typeof settings.aiTemperature === 'number' && !isNaN(settings.aiTemperature)) {
    body.temperature = settings.aiTemperature;
  }

  const resp = fetchWithRetry_(endpoint, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + apiKey },
    payload: JSON.stringify(body)
  });

  const code = resp.getResponseCode();
  const text = resp.getContentText();
  if (code < 200 || code >= 300) {
    if (code === 401 || code === 402 || code === 429) {
      throw new Error(
        label + ' API billing/auth error (HTTP ' + code + '). Note: ChatGPT Plus/Pro subscriptions are separate from OpenAI API billing credits. Details: ' + text.slice(0, 250)
      );
    }
    throw new Error(label + ' API error (HTTP ' + code + '): ' + text.slice(0, 300));
  }

  const json = JSON.parse(text);
  return json.choices && json.choices[0] && json.choices[0].message
    ? json.choices[0].message.content
    : '';
}

function callAnthropic_(apiKey, settings, systemPrompt, userPrompt) {
  const body = {
    model: settings.aiModel,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }]
  };
  if (typeof settings.aiTemperature === 'number' && !isNaN(settings.aiTemperature)) {
    body.temperature = settings.aiTemperature;
  }

  const resp = fetchWithRetry_('https://api.anthropic.com/v1/messages', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    payload: JSON.stringify(body)
  });

  const code = resp.getResponseCode();
  const text = resp.getContentText();
  if (code < 200 || code >= 300) {
    throw new Error('Anthropic API error (HTTP ' + code + '): ' + text.slice(0, 300));
  }
  const json = JSON.parse(text);
  return json.content && json.content[0] ? json.content[0].text : '';
}

function callGemini_(apiKey, settings, systemPrompt, userPrompt) {
  const modelName = settings.aiModel.indexOf('models/') === 0 ? settings.aiModel : 'models/' + settings.aiModel;
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/' + modelName + ':generateContent?key=' + encodeURIComponent(apiKey);
  const body = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: {
      responseMimeType: 'application/json'
    }
  };
  if (typeof settings.aiTemperature === 'number' && !isNaN(settings.aiTemperature)) {
    body.generationConfig.temperature = settings.aiTemperature;
  }

  const resp = fetchWithRetry_(endpoint, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(body)
  });

  const code = resp.getResponseCode();
  const text = resp.getContentText();
  if (code < 200 || code >= 300) {
    throw new Error('Gemini API error (HTTP ' + code + '): ' + text.slice(0, 300));
  }
  const json = JSON.parse(text);
  return json.candidates &&
    json.candidates[0] &&
    json.candidates[0].content &&
    json.candidates[0].content.parts &&
    json.candidates[0].content.parts[0]
    ? json.candidates[0].content.parts[0].text
    : '';
}

/**
 * Fetches live available models from the selected provider API so no model names are hardcoded.
 */
function fetchAvailableModelsFromSidebar(provider) {
  const apiKey = getSecret_(SECRET_KEYS.AI_API_KEY);
  if (!apiKey) {
    throw new Error('Save your API key first before loading available models.');
  }
  const p = String(provider || '').toLowerCase();

  if (p === 'openai' || p === 'deepseek') {
    const url = p === 'openai' ? 'https://api.openai.com/v1/models' : 'https://api.deepseek.com/v1/models';
    const resp = fetchWithRetry_(url, { method: 'get', headers: { Authorization: 'Bearer ' + apiKey } }, 1);
    if (resp.getResponseCode() !== 200) {
      throw new Error('Could not fetch models (HTTP ' + resp.getResponseCode() + ').');
    }
    const data = JSON.parse(resp.getContentText()).data || [];
    return data.map(function (m) { return m.id; }).sort();
  }

  if (p === 'anthropic') {
    const resp = fetchWithRetry_('https://api.anthropic.com/v1/models', {
      method: 'get',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
    }, 1);
    if (resp.getResponseCode() !== 200) {
      throw new Error('Could not fetch Anthropic models (HTTP ' + resp.getResponseCode() + ').');
    }
    const data = JSON.parse(resp.getContentText()).data || [];
    return data.map(function (m) { return m.id; }).sort();
  }

  if (p === 'gemini') {
    const resp = fetchWithRetry_('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(apiKey), {
      method: 'get'
    }, 1);
    if (resp.getResponseCode() !== 200) {
      throw new Error('Could not fetch Gemini models (HTTP ' + resp.getResponseCode() + ').');
    }
    const models = JSON.parse(resp.getContentText()).models || [];
    return models
      .filter(function (m) {
        return (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1;
      })
      .map(function (m) { return m.name.replace(/^models\//, ''); })
      .sort();
  }

  throw new Error('Unsupported provider: ' + p);
}

function parseStrictJsonResponse_(raw) {
  if (!raw) throw new Error('AI returned empty response.');
  const cleaned = String(raw)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Failed to parse AI JSON output: ' + err.message);
  }
}
