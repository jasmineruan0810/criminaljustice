import { getGeminiConfig } from './_lib/assistant.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { apiKey, model, fallbackModel } = getGeminiConfig();
  return res.status(200).json({
    ai: Boolean(apiKey),
    provider: 'gemini',
    model,
    fallbackModel: fallbackModel || null,
  });
}
