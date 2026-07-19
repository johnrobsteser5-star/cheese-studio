/** Shared OpenAI quota/auth backoff — used by TTS, director, polishLines. */
let openaiBlockedUntil = 0;

function isQuotaOrAuthError(msg = '') {
  return /\b(429|401|quota|insufficient|exceeded|invalid api key|incorrect api key|billing)\b/i.test(String(msg));
}

function shouldSkipOpenAi() {
  return Date.now() < openaiBlockedUntil;
}

function markOpenAiBlocked(minutes = 15) {
  openaiBlockedUntil = Date.now() + minutes * 60 * 1000;
  console.warn(`[openai] API disabled for ${minutes}min (quota/auth). Using local fallbacks.`);
}

function getOpenAiBlockedUntil() {
  return openaiBlockedUntil;
}

module.exports = { isQuotaOrAuthError, shouldSkipOpenAi, markOpenAiBlocked, getOpenAiBlockedUntil };
