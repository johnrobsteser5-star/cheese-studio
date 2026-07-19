/**
 * Stock footage fetcher — Pexels API (free tier: 200 req/hour, no watermark).
 *
 * Falls back gracefully if no API key is configured or the network is down.
 * Returns a local MP4 file path, or null on failure.
 *
 * Set PEXELS_API_KEY in .env or via Settings to enable.
 */
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function getPexelsKey() {
  return process.env.PEXELS_API_KEY || '';
}

function httpsGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const mod = parsed.protocol === 'https:' ? https : http;
    mod.get(url, { headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return httpsGet(res.headers.location, headers).then(resolve).catch(reject);
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks), headers: res.headers }));
      res.on('error', reject);
    }).on('error', reject);
  });
}

/**
 * Search Pexels for a video matching the query and download the best vertical clip.
 * Returns local file path or null.
 */
async function fetchStockVideo({ query, outputPath, orientation = 'portrait', minDuration = 3, maxDuration = 30, pickIndex = 0 }) {
  const apiKey = getPexelsKey();
  if (!apiKey) return null;

  try {
    const searchUrl = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=${orientation}&per_page=15&size=medium`;
    const res = await httpsGet(searchUrl, { Authorization: apiKey });
    if (res.status !== 200) {
      console.warn(`[pexels] search error ${res.status} for "${query}"`);
      return null;
    }
    const data = JSON.parse(res.body.toString('utf8'));
    const videos = (data.videos || []).filter(v =>
      v.duration >= minDuration && v.duration <= maxDuration
    );
    if (!videos.length) {
      console.warn(`[pexels] no results for "${query}"`);
      return null;
    }

    // Rotate through results per scene so clips don't all look the same
    const idx = pickIndex % videos.length;
    const video = videos[idx];
    const files = (video.video_files || []).sort((a, b) => {
      // Prefer HD portrait (width < height), largest width <= 1080
      const scoreA = (a.height >= a.width ? 2 : 0) + (a.width <= 1080 ? 1 : 0);
      const scoreB = (b.height >= b.width ? 2 : 0) + (b.width <= 1080 ? 1 : 0);
      if (scoreA !== scoreB) return scoreB - scoreA;
      return b.width - a.width;
    });
    const file = files[0];
    if (!file?.link) return null;

    console.log(`[pexels] downloading "${query}" → ${file.width}x${file.height} ${file.quality}`);
    const dlRes = await httpsGet(file.link);
    if (dlRes.status !== 200) return null;

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, dlRes.body);
    console.log(`[pexels] saved ${Math.round(dlRes.body.length / 1024)}KB → ${outputPath}`);
    return outputPath;
  } catch (e) {
    console.warn(`[pexels] fetch failed for "${query}":`, e.message);
    return null;
  }
}

// Words that add no visual meaning to a stock search.
const STOPWORDS = new Set([
  'the','a','an','and','or','but','of','to','in','on','at','for','with','as','by','from',
  'into','onto','over','under','out','up','down','off','this','that','these','those','it',
  'its','their','your','our','his','her','they','them','we','you','i','is','are','was','were',
  'be','been','being','then','than','so','very','just','also','more','most','some','any','all',
  'no','not','can','could','would','should','will','shall','may','might','must','do','does','did',
  'scene','visual','visuals','vo','voiceover','narrator','onscreen','on','screen','text','shows',
  'showing','show','appears','appear','forms','form','swirl','swirls','cut','fade','title','graphic',
  'graphics','animation','animated','style','shot','close','wide','frame','logo'
]);

// Concrete topic keywords that make great stock searches when present.
const PRIORITY_HINTS = [
  'blockchain','crypto','bitcoin','network','technology','data','server','code','coding','hacker',
  'security','finance','money','trading','chart','stock','market','city','nature','ocean','mountain',
  'space','galaxy','ai','robot','neural','digital','futuristic','business','office','team','people',
  'document','phone','mobile','wallet','rocket','launch','particles','gold','abstract','glowing','neon'
];

/**
 * Build a strong stock-search query from a freeform Visual: description.
 * Extracts the most meaningful concrete keywords (max ~4) for better relevance.
 */
function visualToQuery(visual) {
  const cleaned = String(visual || '')
    .replace(/\d+:\d{2}\s*[–-]\s*\d+:\d{2}/g, ' ')
    .replace(/→|->|<-|⟶|=>/g, ' ')
    .replace(/SHA-?256|0x[0-9a-f]+/gi, ' ')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ').filter(w => w.length > 2 && !STOPWORDS.has(w));

  // Prioritize concrete topic hints, then fall back to first meaningful words.
  const priority = words.filter(w => PRIORITY_HINTS.includes(w));
  const rest = words.filter(w => !PRIORITY_HINTS.includes(w));
  const chosen = [...new Set([...priority, ...rest])].slice(0, 4);

  return chosen.join(' ') || cleaned.slice(0, 60) || 'abstract background';
}

/**
 * Search Pexels for a still PHOTO and download it. Returns local path or null.
 */
async function fetchStockPhoto({ query, outputPath, orientation = 'portrait', pickIndex = 0 }) {
  const apiKey = getPexelsKey();
  if (!apiKey) return null;
  try {
    const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=${orientation}&per_page=15`;
    const res = await httpsGet(url, { Authorization: apiKey });
    if (res.status !== 200) return null;
    const data = JSON.parse(res.body.toString('utf8'));
    const photos = data.photos || [];
    if (!photos.length) return null;
    const photo = photos[pickIndex % photos.length];
    const link = photo?.src?.portrait || photo?.src?.large2x || photo?.src?.original;
    if (!link) return null;
    const dl = await httpsGet(link);
    if (dl.status !== 200) return null;
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, dl.body);
    console.log(`[pexels] photo "${query}" → ${Math.round(dl.body.length / 1024)}KB`);
    return outputPath;
  } catch (e) {
    console.warn(`[pexels] photo fetch failed "${query}":`, e.message);
    return null;
  }
}

module.exports = { fetchStockVideo, fetchStockPhoto, visualToQuery, getPexelsKey };
