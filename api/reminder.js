import {
  checkRateLimit,
  generateReminder,
  getReminderConfig,
  isAllowedOrigin,
  pickFallbackReminder,
} from './_lib/assistant.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: '拒絕跨網域請求。' });
  }

  const { apiKey, model, fallbackModel } = getReminderConfig();
  if (!apiKey) {
    return res.status(200).json({ ...pickFallbackReminder(), source: 'fallback' });
  }

  const limit = checkRateLimit(req, { bucket: 'reminder', maxRequests: 20 });
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(200).json({ ...pickFallbackReminder(), source: 'fallback' });
  }

  try {
    const { quote, footer, modelUsed, fallback } = await generateReminder({
      apiKey,
      model,
      fallbackModel,
    });
    return res.status(200).json({
      quote,
      footer,
      source: 'ai',
      model: modelUsed,
      fallback,
    });
  } catch (err) {
    console.error('[api/reminder] Gemini call failed:', err?.message || err);
    return res.status(200).json({ ...pickFallbackReminder(), source: 'fallback' });
  }
}
