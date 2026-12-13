import {
  CRISIS_RESPONSE,
  callGemini,
  checkRateLimit,
  detectCrisis,
  getGeminiConfig,
  isAllowedOrigin,
  parseChatRequest,
} from './_lib/assistant.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: '拒絕跨網域請求。' });
  }

  const parsed = parseChatRequest(req);
  if (parsed.error) {
    return res.status(parsed.status).json({ error: parsed.error });
  }

  // Always return verified crisis guidance immediately without relying on LLM generation.
  if (detectCrisis(parsed.message)) {
    return res.status(200).json({ answer: CRISIS_RESPONSE, mode: 'safety' });
  }

  const { apiKey, model, fallbackModel } = getGeminiConfig();
  if (!apiKey) {
    return res.status(503).json({ error: '尚未設定 AI 服務金鑰，已切換為實用導引。' });
  }

  const limit = checkRateLimit(req);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ error: '提問次數過於頻繁，請稍候再試。' });
  }

  try {
    const { answer, modelUsed, fallback } = await callGemini({
      apiKey,
      model,
      fallbackModel,
      message: parsed.message,
      history: parsed.history,
    });
    return res.status(200).json({ answer, model: modelUsed, fallback });
  } catch (err) {
    console.error('[api/chat] Gemini call failed:', err?.message || err);
    if (err?.upstreamStatus === 429) {
      return res.status(429).json({ error: '目前 AI 額度暫時滿載，已切換為實用導引。' });
    }
    return res.status(502).json({ error: 'AI 服務暫時無法連線，已切換為實用導引。' });
  }
}
