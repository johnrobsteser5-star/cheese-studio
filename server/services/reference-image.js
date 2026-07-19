const OpenAI = require('openai');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

function buildFallbackSvg(prompt) {
  const safeText = (prompt || 'Reference Image').replace(/[<>&]/g, ' ').slice(0, 260);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#141414"/>
      <stop offset="100%" stop-color="#2f7b5f"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <text x="64" y="180" fill="#f8f8f8" font-size="54" font-family="Arial, sans-serif" font-weight="700">Cheese Studio</text>
  <text x="64" y="260" fill="#b9f0d5" font-size="34" font-family="Arial, sans-serif">Reference Image</text>
  <foreignObject x="64" y="320" width="896" height="620">
    <div xmlns="http://www.w3.org/1999/xhtml" style="color:#ffffff;font-family:Arial,sans-serif;font-size:42px;line-height:1.3;word-wrap:break-word;">
      ${safeText}
    </div>
  </foreignObject>
</svg>`;
}

async function generateReferenceImage({ prompt, apiKey, outputDir }) {
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  if (!apiKey) {
    const filePath = path.join(outputDir, `ref_${uuidv4()}.svg`);
    fs.writeFileSync(filePath, buildFallbackSvg(prompt));
    return { filePath, url: null, source: 'fallback' };
  }

  try {
    const openai = new OpenAI({ apiKey });
    const res = await openai.images.generate({
      model: 'dall-e-3',
      prompt: `Professional character portrait for AI video, vibrant, clean background: ${prompt}`,
      size: '1024x1024',
      n: 1
    });
    const url = res.data[0]?.url;
    if (!url) throw new Error('No image returned from OpenAI');

    const imgRes = await fetch(url);
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const filePath = path.join(outputDir, `ref_${uuidv4()}.png`);
    fs.writeFileSync(filePath, buf);
    return { filePath, url, source: 'openai' };
  } catch {
    const filePath = path.join(outputDir, `ref_${uuidv4()}.svg`);
    fs.writeFileSync(filePath, buildFallbackSvg(prompt));
    return { filePath, url: null, source: 'fallback' };
  }
}

module.exports = { generateReferenceImage };
