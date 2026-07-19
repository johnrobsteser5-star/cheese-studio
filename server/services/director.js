/**
 * Cheese Studio Director — Seedance-inspired pre-generation planner.
 * Breaks ANY text into scenes with visual descriptions, stock queries, and AI prompts
 * BEFORE rendering starts. Works on script format OR plain prose.
 */
const OpenAI = require('openai');
const { parseScenes, parseTextToLines, polishLinesWithAi } = require('./text-to-video');
const { visualToQuery } = require('./stock-footage');
const { getAiModelProfile, getStylePack } = require('./script');
const { shouldSkipOpenAi, markOpenAiBlocked, isQuotaOrAuthError } = require('../utils/openai-errors');

const MOODS = ['hook', 'tension', 'reveal', 'detail', 'energy', 'trust', 'cta'];

function buildAiPrompt(visual, voLines) {
  const base = visual || voLines?.join('. ') || 'cinematic vertical video';
  return `${base}. Cinematic 9:16 vertical video, dramatic lighting, smooth camera motion, professional quality, no text overlays.`;
}

function heuristicVisual(voLines, index, total) {
  const text = voLines.join(' ').toLowerCase();
  const ratio = index / Math.max(total - 1, 1);

  if (index === 0) return 'Dramatic cinematic opening, dark background, glowing particles, high energy hook shot';
  if (ratio >= 0.85 || /\b(join|visit|sign up|get started|now|today|cheeseblockchain)\b/i.test(text)) {
    return 'Bold call-to-action finale, logo energy, golden light, inspiring upward motion';
  }
  if (/\b(problem|slow|outdated|hack|middlemen|never built|reactive)\b/i.test(text)) {
    return 'Chaotic industrial scene, gray tones, warning alerts, slow conveyor belts, tension';
  }
  if (/\b(ai|neural|engine|models|fraud|prediction|consensus|smart)\b/i.test(text)) {
    return 'Futuristic AI network, glowing nodes, neural pathways, real-time data pulses, blue and gold';
  }
  if (/\b(blockchain|crypto|wallet|dex|token|stake|trade|defi|nch)\b/i.test(text)) {
    return 'Modern fintech interface, blockchain visualization, digital coins, secure mobile app UI';
  }
  if (/\b(farm|investor|producer|consensus|transparent|ledger|financing)\b/i.test(text)) {
    return 'Business handshake, transparent ledger, funds flowing on screen, trust and partnership';
  }
  if (/\b(notary|document|hash|stamp|verified|tamper|immutable)\b/i.test(text)) {
    return 'Legal document stamping, digital fingerprint, green verified checkmark, secure archive';
  }
  if (/\b(different|built|scratch|revelation|twenty|27)\b/i.test(text)) {
    return 'Epic technology reveal, core engine powering up, light burst, transformation moment';
  }
  return `Professional cinematic B-roll matching: ${voLines.slice(0, 2).join('. ')}`;
}

function groupLinesIntoScenes(lines, maxScenes = 12) {
  if (!lines.length) return [];
  const target = Math.min(maxScenes, Math.max(3, Math.ceil(lines.length / 3)));
  const perScene = Math.max(1, Math.ceil(lines.length / target));
  const chunks = [];
  for (let i = 0; i < lines.length; i += perScene) {
    chunks.push(lines.slice(i, i + perScene));
  }
  return chunks;
}

function enrichScene(scene, index) {
  const voLines = scene.voLines || [];
  const visual = scene.visual || heuristicVisual(voLines, index, 10);
  return {
    title: scene.title || `Scene ${index + 1}`,
    visual,
    voLines,
    sceneNum: index + 1,
    searchQuery: visualToQuery(visual || voLines.join(' ')),
    aiPrompt: buildAiPrompt(visual, voLines),
    mood: MOODS[Math.min(index, MOODS.length - 1)],
    estimatedDurationSec: Math.max(4, voLines.length * 3)
  };
}

async function aiPlanScenes(originalText, chunks, apiKey, { aiModelId = 'studio-director', stylePackId = 'cinematic-trailer', directorNotes = '' } = {}) {
  if (!apiKey || !chunks.length || shouldSkipOpenAi()) return null;
  try {
    const profile = getAiModelProfile(aiModelId);
    const stylePack = getStylePack(stylePackId);
    const openai = new OpenAI({ apiKey });
    const res = await openai.chat.completions.create({
      model: profile.model,
      temperature: Math.min(profile.temperature, 0.7),
      messages: [
        {
          role: 'system',
          content: `${profile.systemAddon}

You are the permanent expert director for Cheese Studio. Given voiceover lines grouped into scenes, write a cinematic Visual: description and stock-footage search query for EACH scene.

Style pack: ${stylePack.label} — ${stylePack.guidance}
${directorNotes ? `Director notes: ${directorNotes}` : ''}

Return ONLY valid JSON object with a "scenes" array:
{"scenes":[{"visual":"cinematic description for AI/stock footage","searchQuery":"2-4 word stock search","mood":"hook|tension|reveal|detail|energy|trust|cta"}]}

Rules:
- Visual descriptions must be concrete, filmable, vertical 9:16
- searchQuery = simple English words Pexels would have footage for (e.g. "blockchain network", "mobile wallet", "rocket launch")
- Match visuals to what is being SAID, not generic
- No text/logos in visual descriptions`
        },
        {
          role: 'user',
          content: `Script context:\n${originalText.slice(0, 2000)}\n\nScenes to plan (${chunks.length} total):\n${chunks.map((c, i) => `Scene ${i + 1} VO: ${c.join(' ')}`).join('\n')}`
        }
      ],
      max_tokens: 1200,
      response_format: { type: 'json_object' }
    });
    const raw = res.choices[0]?.message?.content || '{}';
    const parsed = JSON.parse(raw);
    const plans = Array.isArray(parsed) ? parsed : (parsed.scenes || parsed.data || []);
    if (!plans.length) return null;

    return chunks.map((voLines, i) => {
      const plan = plans[i] || {};
      const visual = plan.visual || heuristicVisual(voLines, i, chunks.length);
      return enrichScene({
        title: `Scene ${i + 1}`,
        visual,
        voLines,
        searchQuery: plan.searchQuery || visualToQuery(visual),
        aiPrompt: buildAiPrompt(visual, voLines),
        mood: plan.mood || MOODS[Math.min(i, MOODS.length - 1)]
      }, i);
    });
  } catch (e) {
    if (isQuotaOrAuthError(e.message)) markOpenAiBlocked();
    console.warn('[director] AI planning failed:', e.message);
    return null;
  }
}

/**
 * Plan scenes from any text input. Returns array of:
 * { title, visual, voLines[], searchQuery, aiPrompt, mood, sceneNum }
 */
async function planScenes(text, { apiKey, useAiSplit = true, maxScenes = 12, aiModelId = 'studio-director', stylePackId = 'cinematic-trailer', directorNotes = '' } = {}) {
  const directorOpts = { aiModelId, stylePackId, directorNotes };
  const openAiBlocked = shouldSkipOpenAi();
  const effectiveUseAi = useAiSplit && apiKey && !openAiBlocked;
  const trimmed = String(text || '').trim();
  if (!trimmed) return [];

  // Script format — use existing parser, enrich with director metadata
  const scriptScenes = parseScenes(trimmed);
  if (scriptScenes.length && scriptScenes.some(s => s.voLines.length)) {
    // Optionally enhance visuals with AI if scenes lack Visual: descriptions
    const needsAi = scriptScenes.some(s => !s.visual?.trim()) && apiKey;
    if (needsAi) {
      const chunks = scriptScenes.map(s => s.voLines);
      const aiEnhanced = await aiPlanScenes(trimmed, chunks, apiKey, directorOpts);
      if (aiEnhanced) {
        return aiEnhanced.map((ai, i) => ({
          ...enrichScene({ ...scriptScenes[i], visual: scriptScenes[i].visual || ai.visual }, i),
          title: scriptScenes[i].title || ai.title
        }));
      }
    }
    return scriptScenes.map((s, i) => enrichScene(s, i));
  }

  // Plain prose — split into lines then group into scenes
  const lines = effectiveUseAi
    ? await polishLinesWithAi(trimmed, apiKey, aiModelId)
    : parseTextToLines(trimmed);
  if (!lines.length) return [];

  const chunks = groupLinesIntoScenes(lines, maxScenes);

  // AI director (Seedance-style "describe your vision" step)
  const aiScenes = await aiPlanScenes(trimmed, chunks, apiKey, directorOpts);
  if (aiScenes?.length) return aiScenes;

  // Heuristic fallback (always works, no API needed)
  const scenes = chunks.map((voLines, i) => enrichScene({
    title: `Scene ${i + 1}`,
    visual: heuristicVisual(voLines, i, chunks.length),
    voLines
  }, i));
  scenes._directorFallback = openAiBlocked ? 'openai-quota' : 'heuristic';
  return scenes;
}

module.exports = { planScenes, heuristicVisual, buildAiPrompt, groupLinesIntoScenes };
