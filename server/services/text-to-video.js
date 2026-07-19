const OpenAI = require('openai');

// ─── Patterns ────────────────────────────────────────────────────────────────

const DIRECTION_RE = /^(SCENE\s+\d+|ACT\s+\d+|INT\.|EXT\.|Visuals?\s*:|On[- ]?screen[^:]*:|Graphics?\s*:|B[- ]?roll\s*:|CUT\s+TO|FADE\s+(IN|OUT|TO)|TITLE\s*:|TEXT\s*:|CAPTION\s*:|NOTE\s*:|SFX\s*:|MUSIC\s*:)/i;
const SKIP_LINE_RE = /^(\[.*\]|\(.*\)|[-–—]{3,}|\d+:\d{2}.*\d+:\d{2}|[A-Z0-9][A-Z0-9\s—–()\-:]{7,})$/;
const VO_INLINE_RE = /\bV\.?O\.?\s*:|Voice\s*[Oo]ver\s*:|Narrat(?:or|ion)\s*:|Speaker\s*:|HOST\s*:|ANNOUNCER\s*:/i;
const VISUAL_INLINE_RE = /Visuals?\s*:/i;
const SCENE_RE = /^SCENE\s+\d+/i;

function stripQuotes(s) {
  return s.replace(/^[\u201C\u201D\u2018\u2019"']+|[\u201C\u201D\u2018\u2019"']+$/g, '').trim();
}

// ─── Scene-level parser ───────────────────────────────────────────────────────

/**
 * Parse a script into scenes, each with:
 *   { title, visual, voLines[] }
 *
 * Works on both multi-line scripts AND single-line-per-scene scripts like:
 *   "SCENE 1 — HOOK (0:00–0:08)\nVisual: foo. VO: "bar""
 */
function parseScenes(text) {
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const scenes = [];
  let current = null;

  const flush = () => { if (current && current.voLines.length) scenes.push(current); };

  for (const rawLine of lines) {
    // Each line may contain "Visual: ... VO: ..." on the same line — split first
    const splitLines = splitInlineVoVisual(rawLine);

    for (const line of splitLines) {
      if (SCENE_RE.test(line)) {
        flush();
        current = { title: line, visual: '', voLines: [] };
        continue;
      }

      if (!current) current = { title: '', visual: '', voLines: [] };

      if (VISUAL_INLINE_RE.test(line)) {
        const visual = line.replace(VISUAL_INLINE_RE, '').trim();
        if (visual) current.visual = (current.visual ? current.visual + ' ' : '') + visual;
        continue;
      }

      if (VO_INLINE_RE.test(line)) {
        const spoken = stripQuotes(line.replace(VO_INLINE_RE, '').trim());
        if (spoken) current.voLines.push(spoken);
        continue;
      }

      // Scene heading lines and direction lines → skip
      if (DIRECTION_RE.test(line) || SKIP_LINE_RE.test(line)) continue;
      // ALL-CAPS headings → skip
      if (/^[A-Z0-9][A-Z0-9\s—–()\-:]{7,}$/.test(line)) continue;
    }
  }
  flush();
  return scenes;
}

/**
 * Split a single line that contains "Visual: ... VO: ..." into separate parts.
 */
function splitInlineVoVisual(line) {
  // Split on VO marker wherever it appears in the line
  const parts = line.split(VO_INLINE_RE);
  if (parts.length <= 1) return [line];
  // parts[0] is everything before the first VO: marker (may contain Visual:)
  // parts[1..] are alternating separator-matches and captured VO content
  const result = [];
  if (parts[0].trim()) result.push(parts[0].trim());
  // Odd indices are the VO content (after each VO: delimiter)
  for (let i = 1; i < parts.length; i++) {
    if (parts[i]?.trim()) result.push(`VO: ${parts[i].trim()}`);
  }
  return result;
}

// ─── Flat line extractor (legacy / prose mode) ────────────────────────────────

function extractVoLines(text) {
  const chunks = text.split(VO_INLINE_RE);
  const out = [];
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i]?.trim();
    if (!chunk) continue;
    const lines = chunk.split(/\n+/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (DIRECTION_RE.test(trimmed) || SKIP_LINE_RE.test(trimmed)) break;
      const clean = stripQuotes(trimmed);
      if (clean) out.push(clean);
      break;
    }
  }
  return out;
}

function isScriptFormat(text) {
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  let voCount = 0, dirCount = 0;
  for (const l of lines) {
    if (VO_INLINE_RE.test(l)) voCount++;
    if (DIRECTION_RE.test(l)) dirCount++;
  }
  return voCount >= 1 || dirCount >= 2;
}

function splitLongLines(lines, maxLen = 90) {
  const out = [];
  for (const line of lines) {
    if (line.length <= maxLen) { out.push(line); continue; }
    const words = line.split(/\s+/);
    let buf = '';
    for (const w of words) {
      const next = buf ? `${buf} ${w}` : w;
      if (next.length > maxLen) { if (buf) out.push(buf); buf = w; }
      else buf = next;
    }
    if (buf) out.push(buf);
  }
  return out;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Parse text into flat spoken lines for TTS.
 * Strips all stage directions, Visual:, SCENE headings, etc.
 */
function parseTextToLines(text, maxLines = 300) {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (isScriptFormat(trimmed)) {
    const scenes = parseScenes(trimmed);
    if (scenes.length) {
      const all = scenes.flatMap(s => s.voLines);
      if (all.length) return splitLongLines(all).slice(0, maxLines);
    }
    const voLines = extractVoLines(trimmed);
    if (voLines.length) return splitLongLines(voLines).slice(0, maxLines);
  }

  // Plain prose
  let lines = trimmed
    .split(/\n+/)
    .map(l => l.trim())
    .filter(Boolean)
    .filter(l => !DIRECTION_RE.test(l) && !SKIP_LINE_RE.test(l));

  if (lines.length === 1 && lines[0].length > 100) {
    const sentences = lines[0].match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [lines[0]];
    lines = sentences.map(s => s.trim()).filter(Boolean);
  }

  return splitLongLines(lines).slice(0, maxLines);
}

const { shouldSkipOpenAi, markOpenAiBlocked, isQuotaOrAuthError } = require('../utils/openai-errors');

async function polishLinesWithAi(text, apiKey, aiModelId = 'studio-director') {
  if (!apiKey || shouldSkipOpenAi()) return parseTextToLines(text);
  try {
    const { getAiModelProfile } = require('./script');
    const profile = getAiModelProfile(aiModelId);
    const openai = new OpenAI({ apiKey });
    const voOnly = isScriptFormat(text)
      ? parseScenes(text).flatMap(s => s.voLines).join('\n')
      : text;
    if (!voOnly.trim()) return parseTextToLines(text);

    const res = await openai.chat.completions.create({
      model: profile.model,
      messages: [
        {
          role: 'system',
          content: `${profile.systemAddon}\n\nRe-split voiceover into short, punchy, natural caption lines (max ~10 words each). Return ONLY spoken lines, one per line, no numbering, no stage directions.`
        },
        { role: 'user', content: voOnly.slice(0, 4000) }
      ],
      temperature: Math.min(profile.temperature, 0.5),
      max_tokens: 800
    });
    const raw = res.choices[0]?.message?.content || '';
    const parsed = raw.split('\n').map(l => l.replace(/^\d+[\).\s]+/, '').trim()).filter(Boolean);
    if (parsed.length) return parsed.slice(0, 300);
  } catch (e) {
    if (isQuotaOrAuthError(e.message)) markOpenAiBlocked();
    console.warn('Text polish failed:', e.message);
  }
  return parseTextToLines(text);
}

function toScriptLines(lineTexts, characterId) {
  return lineTexts.map(text => ({ characterId, speaker: 'Narrator', text }));
}

module.exports = { parseTextToLines, parseScenes, polishLinesWithAi, toScriptLines };
