const OpenAI = require('openai');
const path = require('path');
const fs = require('fs');
const { ffmpeg } = require('../utils/ffmpeg');

async function generateVideoMetadata({ title, topic, mode, apiKey }) {
  const fallback = {
    videoTitle: title || topic || 'Cheese Studio Video',
    description: `AI-generated ${mode || 'video'} about "${topic || title}". Created with Cheese Studio — personal unlimited AI video studio.`,
    hashtags: ['#ai', '#cheesestudio', '#aivideo', '#content', '#viral']
  };
  if (!apiKey) return fallback;
  try {
    const openai = new OpenAI({ apiKey });
    const res = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content:
            'Generate video metadata. Return ONLY a JSON object with fields: videoTitle (catchy, under 60 chars), description (2-3 sentences), hashtags (array of 6-8 hashtags with #).'
        },
        { role: 'user', content: `Topic: ${topic || title}\nMode: ${mode}` }
      ],
      temperature: 0.85,
      max_tokens: 350
    });
    const raw = res.choices[0]?.message?.content || '{}';
    const s = raw.indexOf('{');
    const e = raw.lastIndexOf('}');
    if (s >= 0 && e > s) {
      const parsed = JSON.parse(raw.slice(s, e + 1));
      if (parsed.videoTitle) return { ...fallback, ...parsed };
    }
  } catch (err) {
    console.warn('Metadata generation failed:', err.message);
  }
  return fallback;
}

async function extractThumbnail({ videoPath, outputPath, timeOffset = 1.5 }) {
  async function grabFrame(offset) {
    await ffmpeg([
      '-y',
      '-ss',
      String(offset),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      'scale=540:960',
      outputPath
    ]);
  }

  await grabFrame(timeOffset);
  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 100) {
    await grabFrame(0);
  }
  if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size < 100) {
    throw new Error('Unable to extract thumbnail frame');
  }
  return outputPath;
}

module.exports = { generateVideoMetadata, extractThumbnail };
