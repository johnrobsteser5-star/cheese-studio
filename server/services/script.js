const OpenAI = require('openai');
const characters = require('../../data/characters.json');

const MODE_PROMPTS = {
  teaches: `Write an educational explainer dialogue. One character teaches the other. Clear, engaging, 8-12 lines. Format: "CHARACTER_NAME: dialogue" with names {charA} and {charB}.`,
  storytelling: `Write a dramatic storytelling monologue/dialogue about the topic. Emotional hooks, 8-12 lines. Format: "CHARACTER_NAME: dialogue" with names {charA} and {charB}.`
};

const AI_MODELS = [
  {
    id: 'studio-director',
    label: 'Studio Director',
    model: 'gpt-4o-mini',
    specialty: 'Cinematic pacing, hooks, and viral short-form structure',
    temperature: 0.95,
    systemAddon:
      'You are an elite short-form director. Prioritize opening hook, scene rhythm, emotional payoff, and high-retention pacing.'
  },
  {
    id: 'story-architect',
    label: 'Story Architect',
    model: 'gpt-4.1-mini',
    specialty: 'Narrative arcs, tension, and payoff',
    temperature: 0.85,
    systemAddon:
      'You are a narrative architect. Build setup, escalation, and payoff cleanly with memorable lines.'
  },
  {
    id: 'edu-master',
    label: 'Edu Master',
    model: 'gpt-4o-mini',
    specialty: 'Teaching clarity and chunked explanations',
    temperature: 0.7,
    systemAddon:
      'You are an educational content strategist. Simplify complex ideas with concrete examples and concise logic.'
  },
  {
    id: 'ad-copy-pro',
    label: 'Ad Copy Pro',
    model: 'gpt-4.1-mini',
    specialty: 'Marketing hooks, CTA, conversion-focused language',
    temperature: 0.88,
    systemAddon:
      'You are a direct-response copywriter. Use benefit-driven phrasing, urgency, and memorable hooks without sounding spammy.'
  },
  {
    id: 'comedy-writer',
    label: 'Comedy Writer',
    model: 'gpt-4o-mini',
    specialty: 'Humor timing, punchlines, absurd twists',
    temperature: 1.0,
    systemAddon:
      'You are a comedy room writer. Keep punchy line rhythm, clever callbacks, and escalating absurdity.'
  }
];

const STYLE_PACKS = [
  {
    id: 'cinematic-trailer',
    label: 'Cinematic Trailer',
    guidance: 'Use dramatic beats, rising stakes, visual punch, and trailer-style momentum.'
  },
  {
    id: 'documentary-real',
    label: 'Documentary Real',
    guidance: 'Use grounded language, concrete details, and realistic observations.'
  },
  {
    id: 'hype-social',
    label: 'Hype Social',
    guidance: 'Use high-energy social pacing, catchy hooks, and short memorable lines.'
  },
  {
    id: 'comedic-chaos',
    label: 'Comedic Chaos',
    guidance: 'Use absurd escalation, punchlines, and unexpected reversals.'
  },
  {
    id: 'motivational',
    label: 'Motivational',
    guidance: 'Use inspiring progression, challenge-to-win arc, and empowering language.'
  }
];

function fallbackScript(topic, charA, charB, mode) {
  const lines = mode === 'teaches'
    ? [
        `${charA}: Alright, listen up — today we're breaking down ${topic}.`,
        `${charB}: Wait, why should I care?`,
        `${charA}: Because this literally changes how you see the world.`,
        `${charB}: Okay, hit me with the facts.`,
        `${charA}: Step one: understand the basics. Step two: apply it daily.`,
        `${charB}: That's actually useful. Keep going.`,
        `${charA}: And that's why ${topic} matters more than you think.`
      ]
    : [
        `${charA}: Bro, ${topic} is absolutely insane.`,
        `${charB}: No cap, explain it like I'm five.`,
        `${charA}: Imagine your brain on maximum scroll mode.`,
        `${charB}: That's just my Tuesday.`,
        `${charA}: Exactly! And here's the wild part...`,
        `${charB}: Don't stop, I'm invested.`,
        `${charA}: So basically, ${topic} is the main character of reality.`
      ];
  return lines.join('\n');
}

function parseScript(text, charA, charB) {
  const map = { [charA.name]: charA.id, [charB.name]: charB.id };
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(':');
      if (idx === -1) return null;
      const speaker = line.slice(0, idx).trim();
      const textLine = line.slice(idx + 1).trim();
      const charId = map[speaker] || charA.id;
      return { characterId: charId, speaker, text: textLine };
    })
    .filter(Boolean);
}

function getAiModelProfile(aiModelId) {
  return AI_MODELS.find((m) => m.id === aiModelId) || AI_MODELS[0];
}

function getStylePack(stylePackId) {
  return STYLE_PACKS.find((s) => s.id === stylePackId) || STYLE_PACKS[0];
}

async function generateScript({
  topic,
  characterIds,
  mode,
  apiKey,
  aiModelId = 'studio-director',
  stylePackId = 'cinematic-trailer',
  voiceDirection = ''
}) {
  const charA = characters.find((c) => c.id === characterIds[0]) || characters[0];
  const charB = characters.find((c) => c.id === characterIds[1]) || characters[1];
  const profile = getAiModelProfile(aiModelId);
  const stylePack = getStylePack(stylePackId);

  if (!apiKey) {
    const raw = fallbackScript(topic, charA.name, charB.name, mode);
    return { lines: parseScript(raw, charA, charB), source: 'template', aiModel: profile.id };
  }

  try {
    const openai = new OpenAI({ apiKey });
    const prompt = (MODE_PROMPTS[mode] || MODE_PROMPTS.teaches)
      .replace(/\{charA\}/g, charA.name)
      .replace(/\{charB\}/g, charB.name);

    const systemPrompt = `${prompt}\n\n${profile.systemAddon}\n\nStyle Pack: ${stylePack.label} — ${stylePack.guidance}\n${
      voiceDirection ? `Creative Direction: ${voiceDirection}` : ''
    }`;
    const candidates = [profile.model, 'gpt-4o-mini'];
    let res = null;
    let usedModel = candidates[0];
    for (const modelName of candidates) {
      try {
        usedModel = modelName;
        res = await openai.chat.completions.create({
          model: modelName,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Topic: ${topic}` }
          ],
          temperature: profile.temperature,
          max_tokens: 1000
        });
        break;
      } catch (e) {
        if (modelName === candidates[candidates.length - 1]) throw e;
      }
    }

    if (!res) throw new Error('No AI response');
    const raw = res.choices[0]?.message?.content || '';
    const lines = parseScript(raw, charA, charB);
    if (lines.length) {
      return {
        lines,
        source: 'openai',
        aiModel: profile.id,
        modelUsed: usedModel,
        stylePack: stylePack.id
      };
    }
  } catch (e) {
    console.warn('OpenAI script failed:', e.message);
  }

  const raw = fallbackScript(topic, charA.name, charB.name, mode);
  return { lines: parseScript(raw, charA, charB), source: 'template', aiModel: profile.id };
}

function listAiModels() {
  return AI_MODELS;
}

function listStylePacks() {
  return STYLE_PACKS;
}

async function generateStoryboard({
  topic,
  mode = 'storytelling',
  aiModelId = 'studio-director',
  stylePackId = 'cinematic-trailer',
  apiKey,
  sceneCount = 6
}) {
  const profile = getAiModelProfile(aiModelId);
  const stylePack = getStylePack(stylePackId);
  const fallback = Array.from({ length: Math.max(3, Math.min(sceneCount, 12)) }).map((_, i) => ({
    scene: i + 1,
    beat: `Scene ${i + 1}: ${topic} progression`,
    visual: 'Vertical 9:16 cinematic framing with clear action',
    voiceover: `Narration beat ${i + 1} for ${topic}`
  }));

  if (!apiKey) return { scenes: fallback, source: 'template', aiModel: profile.id, stylePack: stylePack.id };

  try {
    const openai = new OpenAI({ apiKey });
    const res = await openai.chat.completions.create({
      model: profile.model,
      messages: [
        {
          role: 'system',
          content:
            `Create a concise vertical-video storyboard in strict JSON array format. ` +
            `Each item keys: scene(number), beat(string), visual(string), voiceover(string). ` +
            `Mode: ${mode}. Style: ${stylePack.label} - ${stylePack.guidance}.`
        },
        { role: 'user', content: `Topic: ${topic}\nScene count: ${Math.max(3, Math.min(sceneCount, 12))}` }
      ],
      temperature: 0.75,
      max_tokens: 1200
    });
    const raw = res.choices[0]?.message?.content || '[]';
    const jsonStart = raw.indexOf('[');
    const jsonEnd = raw.lastIndexOf(']');
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1));
      if (Array.isArray(parsed) && parsed.length) {
        return { scenes: parsed, source: 'openai', aiModel: profile.id, stylePack: stylePack.id };
      }
    }
  } catch (e) {
    console.warn('Storyboard generation failed:', e.message);
  }

  return { scenes: fallback, source: 'template', aiModel: profile.id, stylePack: stylePack.id };
}

async function generateTopicVariants({ seedTopic, count = 5, mode = 'teaches', apiKey }) {
  const safeCount = Math.max(1, Math.min(count, 30));
  const fallback = Array.from({ length: safeCount }).map((_, i) => `${seedTopic} variation ${i + 1}`);
  if (!apiKey) return fallback;

  try {
    const openai = new OpenAI({ apiKey });
    const res = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Generate distinct short-form video topic variants. Return ONLY plain lines, one topic per line, no numbering.'
        },
        {
          role: 'user',
          content: `Seed topic: ${seedTopic}\nMode: ${mode}\nCount: ${safeCount}`
        }
      ],
      temperature: 0.95,
      max_tokens: 700
    });
    const raw = res.choices[0]?.message?.content || '';
    const lines = raw
      .split('\n')
      .map((x) => x.replace(/^\d+[\).\s]+/, '').trim())
      .filter(Boolean);
    if (lines.length) return lines.slice(0, safeCount);
  } catch (e) {
    console.warn('Variant generation failed:', e.message);
  }
  return fallback;
}

async function generateMetadataPack({ topic, mode = 'teaches', stylePackId = 'cinematic-trailer', apiKey }) {
  const fallback = {
    title: `${topic} | ${mode.toUpperCase()} Cut`,
    description: `A ${mode} short generated in Cheese Studio about ${topic}.`,
    hook: `Wait until the end: ${topic} hits different.`,
    cta: 'Follow for more AI-generated studio cuts.',
    hashtags: ['#CheeseStudio', '#AIVideo', '#Shorts', '#Brainrot']
  };
  if (!apiKey) return { ...fallback, source: 'template' };
  try {
    const openai = new OpenAI({ apiKey });
    const res = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Return strict JSON with keys: title, description, hook, cta, hashtags(array max 10). Make it social-ready and concise.'
        },
        { role: 'user', content: `Topic: ${topic}\nMode: ${mode}\nStyle: ${stylePackId}` }
      ],
      temperature: 0.85,
      max_tokens: 500
    });
    const raw = res.choices[0]?.message?.content || '{}';
    const jsonStart = raw.indexOf('{');
    const jsonEnd = raw.lastIndexOf('}');
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1));
      if (parsed?.title) return { ...parsed, source: 'openai' };
    }
  } catch (e) {
    console.warn('Metadata pack failed:', e.message);
  }
  return { ...fallback, source: 'template' };
}

module.exports = {
  generateScript,
  parseScript,
  listAiModels,
  listStylePacks,
  getAiModelProfile,
  getStylePack,
  generateStoryboard,
  generateTopicVariants,
  generateMetadataPack
};
