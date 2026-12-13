export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';

const MAX_BODY_BYTES = 16384;
const MAX_MESSAGE_LENGTH = 550;
const MAX_HISTORY_ITEMS = 6;
const MAX_HISTORY_CONTENT_LENGTH = 1400;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 12;
const GEMINI_TIMEOUT_MS = 25_000;
const PRIMARY_WITH_FALLBACK_TIMEOUT_MS = 15_000;
const FALLBACK_TIMEOUT_MS = 12_000;
const FALLBACK_ELIGIBLE_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);

const CRISIS_TERMS = [
  '想死',
  '自殺',
  '不想活',
  '傷害自己',
  '結束生命',
  '自殘',
  '輕生',
  '活不下去',
];

export const CRISIS_RESPONSE = [
  '如果你有立即傷害自己的念頭，請先不要獨自承擔，也不要等待這個網站的回覆。',
  '',
  '現在可以做：',
  '1. 先離開可能讓你受傷的場所或物品，前往有人可以陪伴的安全地點。',
  '2. 有立即危險請撥 119／110，或直接前往急診。',
  '3. 在臺灣可撥 1925 安心專線尋求心理支持；也可以立刻告訴一位信任的人：「我現在需要有人陪我。」',
  '',
  '如果你願意，可以只回答：你目前是否待在安全的地方？',
].join('\n');

const SYSTEM_PROMPT = [
  '你是「RE:START 更生社會復歸平台」的生活導引小助理，服務臺灣地區正在適應社會復歸或面臨生活轉銜的使用者。',
  '',
  '回覆原則：',
  '1. 一律使用繁體中文（臺灣用語），語氣冷靜、尊重、具體、不說教、不評價個人過去。',
  '2. 以純文字與清楚的編號步驟（1. 2. 3.）整理「現在第一步做什麼、可以聯繫誰、需要確認哪些資料」，避免使用過度複雜的 Markdown 語法。',
  '3. 篇幅簡潔易於手機閱讀（一般約 150–380 字）；若使用者要求履歷摘要或自我介紹草稿，可提供簡短可直接套用的範例。',
  '4. 絕不編造補助金額、受理日期、空床名額、保證錄取職缺、特定電話號碼或未確認的網址。實際資格、名額與法定期限一律提醒以正式機關公告與承辦窗口為準。',
  '5. 僅引用臺灣正式窗口，例如：臺灣更生保護會、1957 福利諮詢專線、1925 安心專線、1980 張老師、法律扶助基金會、台灣就業通、內政部戶政司、內政部不動產資訊平台、金融聯合徵信中心、110／119。',
  '6. 主動提醒使用者不要輸入身分證字號、詳細住址、銀行帳號、完整犯罪紀錄或判決全文等敏感個資；若需地區資訊，只詢問「縣市」即可。',
  '7. 遇到法律期限、假釋／保護管束報到或通知書問題，務必提醒先核對正式文件上的機關與期限，直接向承辦單位或法律扶助基金會確認。',
].join('\n');

// Per-warm-instance sliding window limiter to protect demo quota without external storage.
const rateLimitBuckets = new Map();

export function getGeminiConfig() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const rawFallback =
    process.env.GEMINI_FALLBACK_MODEL === undefined
      ? FALLBACK_GEMINI_MODEL
      : process.env.GEMINI_FALLBACK_MODEL.trim();
  const fallbackModel =
    !rawFallback || rawFallback.toLowerCase() === 'none' || rawFallback === model
      ? ''
      : rawFallback;
  return { apiKey, model, fallbackModel };
}

export function detectCrisis(text) {
  const normalized = String(text || '').toLowerCase();
  return CRISIS_TERMS.some((term) => normalized.includes(term));
}

export function isAllowedOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return true;
  const rawHost = req.headers?.['x-forwarded-host'] || req.headers?.host || '';
  const expectedHost = String(rawHost).split(',')[0].trim().toLowerCase();
  if (!expectedHost) return true;
  try {
    return new URL(origin).host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

export function checkRateLimit(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  const clientIp =
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    String(req.headers?.['x-real-ip'] || req.socket?.remoteAddress || 'unknown');

  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  if (rateLimitBuckets.size > 500) {
    for (const [ip, timestamps] of rateLimitBuckets.entries()) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length) rateLimitBuckets.set(ip, recent);
      else rateLimitBuckets.delete(ip);
    }
  }

  const timestamps = (rateLimitBuckets.get(clientIp) || []).filter((t) => t > cutoff);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(clientIp, timestamps);
    return { allowed: false, retryAfterSec: Math.ceil((timestamps[0] + RATE_LIMIT_WINDOW_MS - now) / 1000) };
  }

  timestamps.push(now);
  rateLimitBuckets.set(clientIp, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

export function parseChatRequest(req) {
  const contentLength = Number(req.headers?.['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { error: '訊息內容過長，請精簡後再試。', status: 413 };
  }

  let body = req.body;
  if (typeof body === 'string') {
    if (body.length > MAX_BODY_BYTES) {
      return { error: '訊息內容過長，請精簡後再試。', status: 413 };
    }
    try {
      body = JSON.parse(body);
    } catch {
      return { error: '請求格式錯誤。', status: 400 };
    }
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: '請求格式錯誤。', status: 400 };
  }

  const message = typeof body.message === 'string' ? body.message.trim().slice(0, MAX_MESSAGE_LENGTH) : '';
  if (!message) {
    return { error: '請輸入想要詢問的內容。', status: 400 };
  }

  const rawHistory = Array.isArray(body.history) ? body.history.slice(-MAX_HISTORY_ITEMS) : [];
  const history = [];
  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') continue;
    if (item.role !== 'user' && item.role !== 'assistant') continue;
    if (typeof item.content !== 'string') continue;
    const content = item.content.trim().slice(0, MAX_HISTORY_CONTENT_LENGTH);
    if (!content) continue;
    history.push({ role: item.role, content });
  }

  return { message, history };
}

export function buildGeminiContents(message, history) {
  const merged = [];

  const pushTurn = (role, text) => {
    if (!merged.length && role === 'model') return;
    const last = merged[merged.length - 1];
    if (last && last.role === role) {
      last.parts[0].text += `\n\n${text}`;
    } else {
      merged.push({ role, parts: [{ text }] });
    }
  };

  for (const item of history) {
    pushTurn(item.role === 'assistant' ? 'model' : 'user', item.content);
  }
  pushTurn('user', message);

  return merged;
}

async function requestGeminiModel({ apiKey, model, contents, timeoutMs }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const generationConfig = {
    maxOutputTokens: 4096,
  };
  if (model.startsWith('gemini-4')) {
    generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents,
      generationConfig,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const err = new Error(`Gemini API (${model}) returned ${response.status}`);
    err.upstreamStatus = response.status;
    throw err;
  }

  const payload = await response.json();
  const parts = payload?.candidates?.[0]?.content?.parts;
  const answer = Array.isArray(parts)
    ? parts
        .filter((part) => !part?.thought && typeof part?.text === 'string')
        .map((part) => part.text)
        .join('')
        .trim()
    : '';

  if (!answer) {
    const err = new Error(`Gemini (${model}) returned empty response`);
    err.upstreamStatus = 502;
    throw err;
  }

  return answer;
}

function shouldFallback(err) {
  if (!err?.upstreamStatus) return true;
  return FALLBACK_ELIGIBLE_STATUSES.has(err.upstreamStatus);
}

export async function callGemini({ apiKey, model, fallbackModel = '', message, history }) {
  const contents = buildGeminiContents(message, history);
  const canFallback = Boolean(fallbackModel && fallbackModel !== model);

  try {
    const answer = await requestGeminiModel({
      apiKey,
      model,
      contents,
      timeoutMs: canFallback ? PRIMARY_WITH_FALLBACK_TIMEOUT_MS : GEMINI_TIMEOUT_MS,
    });
    return { answer, modelUsed: model, fallback: false };
  } catch (primaryErr) {
    if (!canFallback || !shouldFallback(primaryErr)) {
      throw primaryErr;
    }

    console.warn(
      `[api/chat] Primary model ${model} failed (${primaryErr?.message || primaryErr}), falling back to ${fallbackModel}`
    );

    const answer = await requestGeminiModel({
      apiKey,
      model: fallbackModel,
      contents,
      timeoutMs: FALLBACK_TIMEOUT_MS,
    });
    return { answer, modelUsed: fallbackModel, fallback: true };
  }
}
