require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const db = require('./db');
const {
  generateScript,
  listAiModels,
  listStylePacks,
  generateStoryboard,
  generateTopicVariants
} = require('./services/script');
const { synthesizeLines } = require('./services/tts');
const { composeDialogueVideo, composeAiVideoWithNarration, composeMotionTransfer, composeSceneClip, concatenateSceneClips, imageToBackgroundVideo, burnSubtitlesOnVideo } = require('./services/video');
const { processImageToVideo } = require('./services/image-to-video');
const { generateReferenceImage } = require('./services/reference-image');
const { polishLinesWithAi, parseTextToLines, parseScenes, toScriptLines } = require('./services/text-to-video');
const { fetchStockVideo, fetchStockPhoto, visualToQuery, getPexelsKey } = require('./services/stock-footage');
const { planScenes } = require('./services/director');
const { ffmpegPath, ffprobePath, getDuration } = require('./utils/ffmpeg');
const { BRAND_KITS, getBrandKit, toSubtitleStyle } = require('./services/brand-kit');
const { generateVideoMetadata, extractThumbnail } = require('./services/metadata');
const { composeTimelineVideo } = require('./services/timeline');
const { generateMotionTransferWithProvider } = require('./services/ai-video-provider');
const { getCloudHealth } = require('./services/cloud-health');
const { getLocalEngineStatus, generateVideoLocal, DEFAULT_LOCAL_AI_URL } = require('./services/local-ai-video');
const { getTalkingHeadStatus, generateTalkingHead, mergeSegmentAudio, DEFAULT_TALKING_HEAD_URL } = require('./services/talking-head');
const { ensureAllLocalEngines } = require('./services/local-ai-spawn');
const { resolveDimensions } = require('./utils/video-dimensions');
const { runTrailerPipeline, DEFAULT_ASSETS } = require('./services/trailer-pipeline');
const { NARRATOR_VOICES } = require('./services/voices');
const { isVoiceCloneConfigured } = require('./services/voice-clone');
const { XFADE_TRANSITIONS } = require('./services/video');
const { shouldSkipOpenAi } = require('./utils/openai-errors');
const characters = require('../data/characters.json');

const thumbnailDir = path.join(__dirname, '..', 'thumbnails');
if (!fs.existsSync(thumbnailDir)) fs.mkdirSync(thumbnailDir, { recursive: true });

const PORT = process.env.PORT || 3847;
const app = express();
const upload = multer({ dest: path.join(__dirname, '..', 'uploads') });

const outputDir = path.join(__dirname, '..', 'output');
const uploadsDir = path.join(__dirname, '..', 'uploads');
[outputDir, uploadsDir].forEach((d) => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

const RENDER_CONCURRENCY = Math.max(parseInt(process.env.RENDER_CONCURRENCY || '1', 10), 1);
const renderQueue = [];
let activeRenders = 0;

app.use(cors());
app.use(express.json({ limit: '200mb' }));
app.use('/output', express.static(outputDir));

function getApiKey() {
  return process.env.OPENAI_API_KEY || getSetting('openai_api_key');
}

// Seed runtime env vars from DB on startup
;(function seedEnvFromDb() {
  const pexels = getSetting('pexels_api_key');
  if (pexels) process.env.PEXELS_API_KEY = pexels;
  const eleven = getSetting('elevenlabs_api_key');
  if (eleven && !process.env.ELEVENLABS_API_KEY) process.env.ELEVENLABS_API_KEY = eleven;
  const cloneUrl = getSetting('voice_clone_url');
  if (cloneUrl && !process.env.VOICE_CLONE_URL) process.env.VOICE_CLONE_URL = cloneUrl;
})();

function getReplicateToken() {
  return process.env.REPLICATE_API_TOKEN || getSetting('replicate_api_token');
}

function getElevenLabsKey() {
  return process.env.ELEVENLABS_API_KEY || getSetting('elevenlabs_api_key') || '';
}

function getVoiceCloneUrl() {
  return process.env.VOICE_CLONE_URL || getSetting('voice_clone_url') || '';
}

function getAiVideoModel(kind) {
  const settingKey = kind === 'motion' ? 'replicate_motion_model' : 'replicate_image_video_model';
  const envKey = kind === 'motion' ? 'REPLICATE_MOTION_TRANSFER_MODEL' : 'REPLICATE_IMAGE_TO_VIDEO_MODEL';
  return process.env[envKey] || getSetting(settingKey) || '';
}

function getLocalVideoUrl() {
  return process.env.LOCAL_AI_VIDEO_URL || getSetting('local_ai_video_url') || DEFAULT_LOCAL_AI_URL;
}

function getTalkingHeadUrl() {
  return process.env.LOCAL_TALKING_HEAD_URL || getSetting('local_talking_head_url') || DEFAULT_TALKING_HEAD_URL;
}

function getVideoEngine() {
  // 'auto' (default), 'local', 'cloud', or 'off'
  return process.env.VIDEO_ENGINE || getSetting('video_engine') || 'auto';
}

function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row?.value;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    value
  );
}

function normalizeCharacterIds(characterIds = []) {
  const validIds = new Set(characters.map((c) => c.id));
  const normalized = [...new Set(characterIds.filter((id) => validIds.has(id)))];
  for (const fallback of ['peter', 'joker', 'narrator', 'stewie']) {
    if (normalized.length >= 2) break;
    if (validIds.has(fallback) && !normalized.includes(fallback)) normalized.push(fallback);
  }
  for (const char of characters) {
    if (normalized.length >= 2) break;
    if (!normalized.includes(char.id)) normalized.push(char.id);
  }
  return normalized.slice(0, 2);
}

function failProject(id, message) {
  db.prepare('UPDATE projects SET status = ?, error = ? WHERE id = ?').run('failed', message, id);
}

function setProjectStatus(id, status) {
  db.prepare('UPDATE projects SET status = ?, error = NULL WHERE id = ?').run(status, id);
}

function setProjectRenderSource(id, source, warning = null) {
  const row = db.prepare('SELECT config FROM projects WHERE id = ?').get(id);
  const config = row?.config ? JSON.parse(row.config) : {};
  config.renderSource = source;
  if (warning) config.renderWarning = warning;
  else delete config.renderWarning;
  db.prepare('UPDATE projects SET config = ? WHERE id = ?').run(JSON.stringify(config), id);
}

function persistUpload(file, destDir, basename = 'input') {
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
  const ext = path.extname(file.originalname || '') || '.jpg';
  const dest = path.join(destDir, `${basename}${ext}`);
  fs.copyFileSync(file.path, dest);
  return dest;
}

async function finishProject(id, outFile, topic, mode, stylePackId = null) {
  db.prepare('UPDATE projects SET status = ?, output_path = ?, credits_used = 0 WHERE id = ?').run(
    'finalizing',
    outFile,
    id
  );
  await postProcessProject(id, outFile, topic, mode, stylePackId);
  db.prepare('UPDATE projects SET status = ?, output_path = ?, credits_used = 0 WHERE id = ?').run(
    'completed',
    outFile,
    id
  );
}

// Track project IDs in queue for cancel support.
const renderQueueIds = [];

function enqueueRender(task, projectId) {
  if (projectId) renderQueueIds.push(projectId);
  renderQueue.push({ task, projectId });
  runRenderQueue();
}

function runRenderQueue() {
  while (activeRenders < RENDER_CONCURRENCY && renderQueue.length > 0) {
    const { task, projectId } = renderQueue.shift();
    const idx = renderQueueIds.indexOf(projectId);
    if (idx !== -1) renderQueueIds.splice(idx, 1);
    activeRenders += 1;
    Promise.resolve()
      .then(task)
      .finally(() => {
        activeRenders -= 1;
        runRenderQueue();
      });
  }
}

app.delete('/api/projects/:id/cancel', (req, res) => {
  const id = req.params.id;
  const qi = renderQueueIds.indexOf(id);
  if (qi !== -1) {
    renderQueueIds.splice(qi, 1);
    const ri = renderQueue.findIndex((r) => r.projectId === id);
    if (ri !== -1) renderQueue.splice(ri, 1);
    db.prepare("UPDATE projects SET status = 'failed', error = ? WHERE id = ?").run('Cancelled by user', id);
    return res.json({ success: true, cancelled: true, queued: true });
  }
  // Already processing — mark failed (render will still finish but output is ignored)
  const row = db.prepare('SELECT status FROM projects WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ success: false, error: 'Not found' });
  if (!['processing', 'queued', 'writing_script', 'generating_voice', 'rendering_video', 'rendering_ai_video_local', 'rendering_ai_video_cloud', 'preparing', 'splitting_text', 'finalizing'].includes(row.status)) {
    return res.status(400).json({ success: false, error: 'Project is not active' });
  }
  db.prepare("UPDATE projects SET status = 'failed', error = ? WHERE id = ?").run('Cancelled by user', id);
  res.json({ success: true, cancelled: true, queued: false });
});

app.get('/api/health', (_, res) => {
  res.json({ ok: true, service: 'cheese-studio', version: '1.4.0', personal: true });
});

app.get('/api/tools', async (_, res) => {
  const { synthesizeOne } = require('./services/tts');
  let ttsOk = false;
  let ttsError = '';
  const testDir = path.join(outputDir, '_tool_test');
  try {
    if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });
    const testMp3 = path.join(testDir, 'ping.mp3');
    await synthesizeOne('test', 'en-US-JennyNeural', testMp3, getApiKey(), 'narrator');
    ttsOk = fs.existsSync(testMp3);
    if (testMp3 && fs.existsSync(testMp3)) fs.unlinkSync(testMp3);
  } catch (e) {
    ttsError = e.message;
  }
  const localEngine = await getLocalEngineStatus(getLocalVideoUrl());
  const talkingHead = await getTalkingHeadStatus(getTalkingHeadUrl());
  res.json({
    success: true,
    ffmpeg: ffmpegPath,
    ffprobe: ffprobePath,
    tts: ttsOk,
    ttsError: ttsOk ? null : ttsError,
    openai: !!getApiKey(),
    openaiBlocked: shouldSkipOpenAi(),
    aiVideo: !!getReplicateToken() || localEngine.running,
    localAi: localEngine.running,
    localAiLoaded: localEngine.loaded,
    localAiDevice: localEngine.device,
    talkingHead: talkingHead.running,
    talkingHeadWav2lip: talkingHead.wav2lip,
    imageToVideoModel: getAiVideoModel('image') || 'stability-ai/stable-video-diffusion',
    motionTransferModel: getAiVideoModel('motion') || null,
    unlimited: true
  });
});

app.get('/api/cloud-health', async (_, res) => {
  const [health, localEngine] = await Promise.all([
    getCloudHealth({
      openaiApiKey: getApiKey(),
      replicateToken: getReplicateToken()
    }),
    getLocalEngineStatus(getLocalVideoUrl())
  ]);
  res.json({
    success: true,
    data: {
      ...health,
      localEngine,
      videoEngine: getVideoEngine(),
      imageToVideoModel: getAiVideoModel('image') || 'stability-ai/stable-video-diffusion',
      motionTransferModel: getAiVideoModel('motion') || null,
      mode: localEngine.running
        ? 'local-ai-ready'
        : health.cloudReady
          ? 'cloud-ai-ready'
          : health.generationReady
            ? 'partial-cloud-ai'
            : 'caption-only',
      videoAiReady: localEngine.running || health.replicate.connected
    }
  });
});

app.get('/api/characters', (_, res) => {
  res.json({ success: true, data: characters });
});

app.get('/api/voices', (_, res) => {
  res.json({
    success: true,
    data: NARRATOR_VOICES,
    transitions: XFADE_TRANSITIONS,
    voiceCloneConfigured: isVoiceCloneConfigured({ elevenlabsKey: getElevenLabsKey(), cloneUrl: getVoiceCloneUrl() })
  });
});

app.get('/api/ai-models', (_, res) => {
  res.json({ success: true, data: listAiModels() });
});

app.get('/api/style-packs', (_, res) => {
  res.json({ success: true, data: listStylePacks() });
});

app.get('/api/brand-kits', (_, res) => {
  res.json({ success: true, data: BRAND_KITS });
});

app.use('/thumbnails', express.static(thumbnailDir));

app.post('/api/voice-cast/suggest', async (req, res) => {
  const { topic = '', mode = 'teaches' } = req.body || {};
  const low = `${topic} ${mode}`.toLowerCase();
  const pick = [];
  const byId = (id) => characters.find((c) => c.id === id);

  if (/(science|data|research|climate|experiment|biology)/.test(low)) pick.push(byId('scientist'));
  if (/(teach|learn|how|guide|explain|habit|discipline)/.test(low)) pick.push(byId('coach'));
  if (/(story|narrative|legend|history|cinematic)/.test(low)) pick.push(byId('narrator'));
  if (/(funny|meme|chaos|brainrot)/.test(low)) pick.push(byId('joker'));

  const unique = [...new Map(pick.filter(Boolean).map((c) => [c.id, c])).values()];
  while (unique.length < 2) {
    const next = characters[unique.length];
    if (!unique.find((u) => u.id === next.id)) unique.push(next);
  }
  res.json({ success: true, data: unique.slice(0, 2) });
});

app.post('/api/generate/storyboard', async (req, res) => {
  const { topic, mode = 'storytelling', aiModelId = 'studio-director', stylePackId = 'cinematic-trailer', sceneCount = 6 } =
    req.body || {};
  if (!topic?.trim()) return res.status(400).json({ success: false, error: 'Topic required' });
  try {
    const data = await generateStoryboard({
      topic,
      mode,
      aiModelId,
      stylePackId,
      sceneCount,
      apiKey: getApiKey()
    });
    res.json({ success: true, data });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get('/api/settings', async (_, res) => {
  res.json({
    success: true,
    personal: true,
    unlimited: true,
    openaiConfigured: !!getApiKey(),
    aiVideoConfigured: !!getReplicateToken() || (await getLocalEngineStatus(getLocalVideoUrl())).running,
    pexelsConfigured: !!getPexelsKey(),
    imageToVideoModel: getAiVideoModel('image'),
    motionTransferModel: getAiVideoModel('motion'),
    videoEngine: getVideoEngine(),
    localVideoUrl: getLocalVideoUrl(),
    elevenlabsConfigured: !!getElevenLabsKey(),
    voiceCloneUrl: getVoiceCloneUrl(),
    voiceCloneConfigured: isVoiceCloneConfigured({ elevenlabsKey: getElevenLabsKey(), cloneUrl: getVoiceCloneUrl() }),
    localEngine: await getLocalEngineStatus(getLocalVideoUrl())
  });
});

app.post('/api/settings', (req, res) => {
  const { openaiApiKey, replicateApiToken, imageToVideoModel, motionTransferModel, videoEngine, localVideoUrl, pexelsApiKey, elevenlabsApiKey, voiceCloneUrl } = req.body || {};
  if (openaiApiKey !== undefined) setSetting('openai_api_key', openaiApiKey || '');
  if (replicateApiToken !== undefined) setSetting('replicate_api_token', replicateApiToken || '');
  if (imageToVideoModel !== undefined) setSetting('replicate_image_video_model', imageToVideoModel);
  if (motionTransferModel !== undefined) setSetting('replicate_motion_model', motionTransferModel);
  if (videoEngine !== undefined) setSetting('video_engine', videoEngine);
  if (localVideoUrl !== undefined) setSetting('local_ai_video_url', localVideoUrl);
  if (elevenlabsApiKey !== undefined) {
    setSetting('elevenlabs_api_key', elevenlabsApiKey || '');
    if (elevenlabsApiKey) process.env.ELEVENLABS_API_KEY = elevenlabsApiKey;
    else delete process.env.ELEVENLABS_API_KEY;
  }
  if (voiceCloneUrl !== undefined) {
    setSetting('voice_clone_url', voiceCloneUrl || '');
    if (voiceCloneUrl) process.env.VOICE_CLONE_URL = voiceCloneUrl;
    else delete process.env.VOICE_CLONE_URL;
  }
  if (pexelsApiKey !== undefined) {
    setSetting('pexels_api_key', pexelsApiKey || '');
    if (pexelsApiKey) process.env.PEXELS_API_KEY = pexelsApiKey;
    else delete process.env.PEXELS_API_KEY;
  }
  res.json({ success: true, unlimited: true });
});

app.get('/api/local-engine', async (_, res) => {
  res.json({ success: true, data: await getLocalEngineStatus(getLocalVideoUrl()) });
});

function serializeProject(r) {
  const config = r.config ? JSON.parse(r.config) : null;
  return {
    ...r,
    config,
    renderSource: config?.renderSource || null,
    renderWarning: config?.renderWarning || null,
    metadata: r.metadata ? JSON.parse(r.metadata) : null,
    previewUrl: r.output_path && fs.existsSync(r.output_path) ? `/output/${path.basename(r.output_path)}` : null,
    thumbnailUrl: r.thumbnail_path && fs.existsSync(r.thumbnail_path) ? `/thumbnails/${path.basename(r.thumbnail_path)}` : null
  };
}

app.get('/api/projects', (_, res) => {
  const rows = db.prepare('SELECT * FROM projects ORDER BY created_at DESC LIMIT 100').all();
  res.json({ success: true, data: rows.map(serializeProject) });
});

app.get('/api/projects/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ success: false, error: 'Not found' });
  res.json({ success: true, data: serializeProject(row) });
});

app.post('/api/projects/:id/metadata', async (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ success: false, error: 'Not found' });
  try {
    const config = row.config ? JSON.parse(row.config) : {};
    const [meta] = await Promise.all([
      generateVideoMetadata({ title: row.title, topic: config.topic || row.title, mode: row.mode, apiKey: getApiKey() })
    ]);
    let thumbUrl = null;
    if (row.output_path && fs.existsSync(row.output_path)) {
      const thumbPath = path.join(thumbnailDir, `${row.id}.jpg`);
      await extractThumbnail({ videoPath: row.output_path, outputPath: thumbPath });
      db.prepare('UPDATE projects SET thumbnail_path = ? WHERE id = ?').run(thumbPath, row.id);
      thumbUrl = `/thumbnails/${row.id}.jpg`;
    }
    db.prepare('UPDATE projects SET metadata = ? WHERE id = ?').run(JSON.stringify(meta), row.id);
    res.json({ success: true, data: meta, thumbnailUrl: thumbUrl });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

function removePathIfExists(target) {
  if (!target) return;
  try {
    if (!fs.existsSync(target)) return;
    if (fs.statSync(target).isDirectory()) fs.rmSync(target, { recursive: true, force: true });
    else fs.unlinkSync(target);
  } catch (_) {
    // best-effort cleanup
  }
}

function deleteProjectAssets(row) {
  removePathIfExists(row.output_path);
  removePathIfExists(row.thumbnail_path);
  removePathIfExists(path.join(outputDir, row.id));
  removePathIfExists(path.join(outputDir, `${row.id}.mp4`));
  if (row.config) {
    try {
      const config = JSON.parse(row.config);
      // Clean up temp multer paths that weren't yet moved to workDir.
      for (const field of ['imagePath', 'videoPath', 'motionVideoPath']) {
        if (config[field] && config[field].includes('/uploads/')) removePathIfExists(config[field]);
      }
    } catch (_) {}
  }
}

app.delete('/api/projects/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ success: false, error: 'Project not found' });
  deleteProjectAssets(row);
  db.prepare('DELETE FROM projects WHERE id = ?').run(row.id);
  res.json({ success: true, deletedId: row.id });
});

app.post('/api/projects/:id/retry', (req, res) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ success: false, error: 'Project not found' });
  const config = row.config ? JSON.parse(row.config) : {};

  const id = uuidv4();
  db.prepare('INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    row.mode,
    row.title,
    'processing',
    JSON.stringify(config),
    Date.now()
  );
  res.json({ success: true, projectId: id, status: 'processing' });

  if (row.mode === 'teaches' || row.mode === 'storytelling') {
    enqueueRender(() => processStandardVideo(id, config).catch((err) => failProject(id, err.message)), id);
  } else if (row.mode === 'text_to_video' || row.mode === 'ai_movie') {
    enqueueRender(() => processTextToVideo(id, config).catch((err) => failProject(id, err.message)), id);
  } else if (row.mode === 'custom') {
    enqueueRender(() => processCustomVideo(id, config).catch((err) => failProject(id, err.message)), id);
  } else if (row.mode === 'timeline') {
    enqueueRender(() => processTimelineVideo(id, config).catch((err) => failProject(id, err.message)), id);
  } else if (row.mode === 'image_to_video') {
    enqueueRender(async () => {
      try {
        const workDir = path.join(outputDir, id);
        if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
        const outFile = path.join(outputDir, `${id}.mp4`);
        setProjectStatus(id, 'preparing');
        const result = await processImageToVideo({
          imagePaths: config.imagePaths,
          imagePath: config.imagePath,
          prompt: config.prompt,
          durationSec: config.duration,
          workDir,
          outputPath: outFile,
          apiKey: getApiKey(),
          replicateToken: getReplicateToken(),
          replicateModel: getAiVideoModel('image'),
          videoEngine: getVideoEngine(),
          localVideoUrl: getLocalVideoUrl(),
          onStatus: (s) => setProjectStatus(id, s)
        });
        setProjectRenderSource(id, result.source || 'unknown', result.warning || null);
        await finishProject(id, outFile, config.prompt, 'image_to_video');
      } catch (err) {
        failProject(id, err.message);
      }
    });
  } else if (row.mode === 'motion_transfer') {
    enqueueRender(() => processMotionTransfer(id, config).catch((err) => failProject(id, err.message)), id);
  } else {
    failProject(id, `Retry not supported for mode: ${row.mode}`);
  }
});

app.post('/api/generate/standard', async (req, res) => {
  const {
    topic,
    mode = 'teaches',
    characterIds = [],
    aiModelId = 'studio-director',
    stylePackId = 'cinematic-trailer',
    voiceDirection = '',
    brandKitId = 'neon-dark',
    visualSource = 'smart'
  } = req.body || {};
  if (!topic?.trim()) return res.status(400).json({ success: false, error: 'Topic required' });

  const id = uuidv4();
  const config = {
    topic,
    mode,
    characterIds: normalizeCharacterIds(characterIds),
    aiModelId,
    stylePackId,
    voiceDirection,
    brandKitId,
    visualSource
  };
  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, mode, topic.slice(0, 80), 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing' });
  enqueueRender(() => processStandardVideo(id, config).catch((err) => failProject(id, err.message)), id);
});

app.post('/api/generate/timeline', async (req, res) => {
  const {
    shots = [],
    brandKitId = 'neon-dark',
    title = 'Timeline Edit',
    resolution = '1080p',
    aspectRatio = '9:16'
  } = req.body || {};
  if (!shots.length) return res.status(400).json({ success: false, error: 'At least one shot required' });

  const id = uuidv4();
  const config = { shots, brandKitId, title, resolution, aspectRatio };
  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, 'timeline', title.slice(0, 80), 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing' });
  enqueueRender(() => processTimelineVideo(id, config).catch((err) => failProject(id, err.message)), id);
});

app.post('/api/generate/standard-batch', async (req, res) => {
  const {
    topics = [],
    topicsText = '',
    seedTopic = '',
    mode = 'teaches',
    characterIds = [],
    aiModelId = 'studio-director',
    stylePackId = 'cinematic-trailer',
    voiceDirection = '',
    brandKitId = 'neon-dark',
    visualSource = 'smart',
    count = 5
  } = req.body || {};
  const normalizedCharacterIds = normalizeCharacterIds(characterIds);

  let normalized = [
    ...topics,
    ...String(topicsText || '')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
  ];
  if (!normalized.length && seedTopic?.trim()) {
    normalized = await generateTopicVariants({
      seedTopic: seedTopic.trim(),
      count,
      mode,
      apiKey: getApiKey()
    });
  }
  if (!normalized.length) return res.status(400).json({ success: false, error: 'Provide at least one topic' });

  const items = normalized.map((topic) => {
    const id = uuidv4();
    const config = {
      topic,
      mode,
      characterIds: normalizedCharacterIds,
      aiModelId,
      stylePackId,
      voiceDirection,
      brandKitId,
      visualSource
    };
    db.prepare(
      'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, mode, topic.slice(0, 80), 'queued', JSON.stringify(config), Date.now());
    enqueueRender(async () => {
      setProjectStatus(id, 'processing');
      await processStandardVideo(id, config).catch((err) => failProject(id, err.message));
    }, id);
    return { topic, projectId: id };
  });

  res.json({ success: true, count: items.length, items, status: 'queued' });
});

const aiMovieUpload = upload.fields([
  { name: 'presenterImage', maxCount: 5 },
  { name: 'referenceImages' }
]);

app.post('/api/generate/ai-movie', aiMovieUpload, async (req, res) => {
  const body = req.body || {};
  const text = body.text;
  if (!text?.trim()) return res.status(400).json({ success: false, error: 'Script required' });

  const presenterFiles = req.files?.presenterImage || [];
  if (!presenterFiles.length) return res.status(400).json({ success: false, error: 'Upload a presenter/host photo' });

  const id = uuidv4();
  const workDir = path.join(outputDir, id);
  const refsDir = path.join(workDir, 'refs');
  const hostImages = presenterFiles.map((f, i) => persistUpload(f, refsDir, `host_${i + 1}`));
  const sceneImages = (req.files?.referenceImages || []).map((f, i) => persistUpload(f, refsDir, `scene_${i + 1}`));
  const referenceImages = [...hostImages, ...sceneImages];

  const config = {
    text: text.trim(),
    characterId: body.characterId || 'narrator',
    voiceId: body.voiceId || null,
    useAiSplit: body.useAiSplit !== 'false',
    brandKitId: body.brandKitId || 'cinema-gold',
    audioBed: body.audioBed || 'epic',
    audioBedLevel: body.audioBedLevel !== undefined ? Number(body.audioBedLevel) : 0.08,
    visualSource: body.visualSource || 'my-images',
    resolution: ['720p', '1080p', '4k'].includes(body.resolution) ? body.resolution : '1080p',
    aspectRatio: ['9:16', '16:9', '1:1'].includes(body.aspectRatio) ? body.aspectRatio : '9:16',
    imageFit: body.imageFit === 'fill' ? 'fill' : 'fit',
    transition: body.transition || 'fade',
    hostImages,
    sceneImages,
    referenceImages,
    aiMovie: true,
    mode: 'ai_movie',
    aiModelId: body.aiModelId || 'studio-director',
    stylePackId: body.stylePackId || 'cinematic-trailer'
  };
  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, 'ai_movie', text.trim().slice(0, 80), 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing', imageCount: referenceImages.length });
  enqueueRender(() => processTextToVideo(id, config).catch((err) => failProject(id, err.message)), id);
});

app.post('/api/generate/director-plan', async (req, res) => {
  const { text, useAiSplit = true } = req.body || {};
  if (!text?.trim()) return res.status(400).json({ success: false, error: 'Text required' });
  try {
    const scenes = await planScenes(text.trim(), { apiKey: getApiKey(), useAiSplit });
    res.json({
      success: true,
      directorFallback: scenes._directorFallback || null,
      openaiBlocked: shouldSkipOpenAi(),
      sceneCount: scenes.length,
      estimatedDurationSec: scenes.reduce((s, sc) => s + (sc.estimatedDurationSec || 5), 0),
      data: scenes.map(s => ({
        sceneNum: s.sceneNum,
        title: s.title,
        visual: s.visual,
        searchQuery: s.searchQuery,
        mood: s.mood,
        voPreview: (s.voLines || []).join(' ').slice(0, 120),
        lineCount: (s.voLines || []).length
      }))
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

function maybeUploadReferences(req, res, next) {
  const ct = req.headers['content-type'] || '';
  if (ct.includes('multipart/form-data')) {
    return upload.array('referenceImages')(req, res, next);
  }
  next();
}

app.post('/api/generate/text-to-video', maybeUploadReferences, async (req, res) => {
  const body = req.body || {};
  const text = body.text;
  const characterId = body.characterId || 'narrator';
  const useAiSplit = body.useAiSplit !== 'false' && body.useAiSplit !== false;
  const brandKitId = body.brandKitId || 'neon-dark';
  const visualSource = body.visualSource || 'smart';
  const resolution = body.resolution || '1080p';
  const aspectRatio = body.aspectRatio || '9:16';
  if (!text?.trim()) return res.status(400).json({ success: false, error: 'Text required' });

  const id = uuidv4();
  const workDir = path.join(outputDir, id);
  const referenceImages = [];
  for (let i = 0; i < (req.files || []).length; i++) {
    const saved = persistUpload(req.files[i], path.join(workDir, 'refs'), `ref_${i + 1}`);
    referenceImages.push(saved);
  }

  const title = text.trim().slice(0, 80);
  const config = {
    text: text.trim(),
    characterId,
    useAiSplit,
    brandKitId,
    visualSource,
    resolution,
    aspectRatio,
    referenceImages,
    mode: 'text_to_video',
    aiModelId: body.aiModelId || 'studio-director',
    stylePackId: body.stylePackId || 'cinematic-trailer'
  };
  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, 'text_to_video', title, 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing', referenceImageCount: referenceImages.length });
  enqueueRender(() => processTextToVideo(id, config).catch((err) => failProject(id, err.message)), id);
});

async function processTextToVideo(id, config) {
  const workDir = path.join(outputDir, id);
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const apiKey = getApiKey();
  const videoEngine = getVideoEngine();
  const localVideoUrl = getLocalVideoUrl();
  const talkingHeadUrl = getTalkingHeadUrl();
  const outFile = path.join(outputDir, `${id}.mp4`);
  const dims = resolveDimensions({ resolution: config.resolution, aspectRatio: config.aspectRatio });

  // ── 1. Director plans scenes (Seedance-style pre-generation) ─────────────
  setProjectStatus(id, 'directing');
  const scenes = await planScenes(config.text, {
    apiKey,
    useAiSplit: config.useAiSplit,
    aiModelId: config.aiModelId || 'studio-director',
    stylePackId: config.stylePackId || 'cinematic-trailer',
    directorNotes: config.directorNotes || ''
  });
  if (!scenes.length || !scenes.some(s => s.voLines?.length)) {
    throw new Error('No spoken lines found — paste your script or narration text');
  }
  const directorWarning = scenes._directorFallback === 'openai-quota'
    ? 'OpenAI quota reached — expert director used offline heuristics (voice still works).'
    : null;
  console.log(`[director] planned ${scenes.length} scenes`);

  // ── 2. Generate voice per scene ──────────────────────────────────────────
  setProjectStatus(id, 'generating_voice');
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    if (!scene.voLines?.length) continue;
    const lines = toScriptLines(scene.voLines, config.characterId);
    const sceneWorkDir = path.join(workDir, `scene_${i}`);
    scene.segments = await synthesizeLines(lines, sceneWorkDir, config.characterId, apiKey, config.voiceId);
    await applyBrandKitToSegments(scene.segments, config.brandKitId, {
      audioBed: config.audioBed,
      audioBedLevel: config.audioBedLevel
    });
  }

  // ── 3. Resolve visual source ──────────────────────────────────────────────
  let visualSource = config.visualSource;
  if (!visualSource) {
    if (videoEngine === 'off') visualSource = 'captions';
    else visualSource = getPexelsKey() ? 'smart' : 'ai';
  }

  const hasPexels = !!getPexelsKey();
  const myImagesOnly = visualSource === 'my-images';
  const wantsStockVideo = !myImagesOnly && (visualSource === 'smart' || visualSource === 'stock-video');
  const wantsStockPhoto = !myImagesOnly && (visualSource === 'smart' || visualSource === 'stock-photo');
  const wantsAi = !myImagesOnly && (visualSource === 'smart' || visualSource === 'ai');
  const captionsOnly = visualSource === 'captions';

  if (myImagesOnly && !(config.referenceImages || []).length) {
    throw new Error('My Images mode requires at least one reference image — upload images above.');
  }

  let localRunning = false;
  if ((wantsAi && !captionsOnly) || config.aiMovie) {
    const engine = await ensureAllLocalEngines(localVideoUrl, talkingHeadUrl);
    localRunning = engine.ltx?.running;
    if (!localRunning && visualSource === 'ai') {
      throw new Error('AI engine selected but not running. Start: npm run local-ai');
    }
  }

  let talkingHeadReady = false;
  if (config.aiMovie) {
    const th = await getTalkingHeadStatus(talkingHeadUrl);
    talkingHeadReady = th.running;
  }

  const brandKit = getBrandKit(config.brandKitId);
  const subtitleStyle = brandKit ? toSubtitleStyle(brandKit) : {};
  const bgColorHex = brandKit?.bgColor || '0x0a0a0a';

  const hostImages = (config.hostImages || []).filter((p) => fs.existsSync(p));
  const sceneImages = (config.sceneImages || []).filter((p) => fs.existsSync(p));
  const referenceImages = (config.referenceImages || []).filter((p) => fs.existsSync(p));
  const imageFit = config.imageFit || (config.aiMovie ? 'fit' : 'fill');

  /** AI Movie: scene 0 = host, scenes 1+ = B-roll in upload order (no wrap/scramble). */
  function pickAiMovieImage(sceneIndex) {
    const hosts = hostImages.length ? hostImages : (referenceImages.length ? [referenceImages[0]] : []);
    const broll = sceneImages.length ? sceneImages : referenceImages.slice(1);
    if (sceneIndex === 0) return hosts[0] || null;
    const brollIdx = sceneIndex - 1;
    if (broll.length && brollIdx < broll.length) return broll[brollIdx];
    return null;
  }

  async function resolveSceneBackground(scene, i, sceneWorkDir) {
    const query = scene.searchQuery || visualToQuery(scene.visual || scene.voLines.join(' '));

    // 0. User reference images — strict sequential order for AI Movie
    if (!captionsOnly && (referenceImages.length || hostImages.length || sceneImages.length)) {
      const myImagesOnly = visualSource === 'my-images';
      const hasDedicatedRef = i < referenceImages.length;
      if (myImagesOnly || hasDedicatedRef || config.aiMovie) {
        const refPath = config.aiMovie
          ? pickAiMovieImage(i)
          : referenceImages[myImagesOnly ? (i % referenceImages.length) : i];
        if (refPath && fs.existsSync(refPath)) {
          const label = config.aiMovie
            ? (i === 0 ? 'host' : `scene ${i}`)
            : `@Image${referenceImages.indexOf(refPath) + 1}`;
          console.log(`[scene ${i + 1}] reference ${label}: ${path.basename(refPath)}`);
          return { path: refPath, type: 'image', source: 'reference-image' };
        }
      }
    }

    if (!captionsOnly && wantsStockVideo && hasPexels && query) {
      try {
        const p = await fetchStockVideo({ query, outputPath: path.join(sceneWorkDir, 'stock.mp4'), pickIndex: i });
        if (p) { console.log(`[scene ${i + 1}] stock video: ${query}`); return { path: p, type: 'video', source: 'pexels-video' }; }
      } catch (_) {}
    }
    if (!captionsOnly && wantsStockPhoto && hasPexels && query) {
      try {
        const p = await fetchStockPhoto({ query, outputPath: path.join(sceneWorkDir, 'stock.jpg'), pickIndex: i });
        if (p) { console.log(`[scene ${i + 1}] stock photo: ${query}`); return { path: p, type: 'image', source: 'pexels-photo' }; }
      } catch (_) {}
    }
    if (!captionsOnly && wantsAi && localRunning) {
      try {
        setProjectStatus(id, `rendering_ai_video_local`);
        let segDur = 0;
        for (const s of scene.segments) { try { segDur += await getDuration(s.path) + 0.12; } catch (_) { segDur += 2.12; } }
        const ltxDur = Math.min(Math.max(segDur, 4), 8);
        const prompt = scene.aiPrompt || (scene.visual + '. Cinematic vertical video.');
        const p = path.join(sceneWorkDir, 'ltx.mp4');
        await generateVideoLocal({ url: localVideoUrl, mode: 'text', prompt: prompt.slice(0, 400), durationSec: ltxDur, width: dims.ltxWidth, height: dims.ltxHeight, outputPath: p });
        console.log(`[scene ${i + 1}] LTX generated`);
        return { path: p, type: 'video', source: 'local-ltx' };
      } catch (e) {
        console.warn(`[scene ${i + 1}] LTX failed:`, e.message);
      }
    }
    return { path: null, type: null, source: 'caption-only' };
  }

  // ── 4. Per-scene render + crossfade stitch (ALL text, not just scripts) ──
  setProjectStatus(id, 'rendering_video');
  const clipPaths = [];
  const sourcesUsed = new Set();

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    if (!scene.segments?.length) continue;
    const sceneWorkDir = path.join(workDir, `scene_${i}`);
    const sceneClip = path.join(sceneWorkDir, 'clip.mp4');

    const hostPhoto = hostImages[0] || referenceImages[0];
    if (config.aiMovie && i === 0 && hostPhoto && talkingHeadReady && scene.segments?.length) {
      setProjectStatus(id, 'rendering_talking_head');
      const sceneAudio = path.join(sceneWorkDir, 'scene_voice.mp3');
      await mergeSegmentAudio(scene.segments, sceneAudio, sceneWorkDir);
      const hostVideo = path.join(sceneWorkDir, 'host_talk.mp4');
      try {
        await generateTalkingHead({
          url: talkingHeadUrl,
          imagePath: hostPhoto,
          audioPath: sceneAudio,
          outputPath: hostVideo,
          width: dims.width,
          height: dims.height
        });
        await burnSubtitlesOnVideo({
          videoPath: hostVideo,
          segments: scene.segments,
          outputPath: sceneClip,
          workDir: sceneWorkDir,
          subtitleStyle,
          dims
        });
        sourcesUsed.add('talking-head');
        clipPaths.push(sceneClip);
        continue;
      } catch (e) {
        console.warn('[ai-movie] Talking head failed, Ken Burns fallback:', e.message);
      }
    }

    const bg = captionsOnly
      ? { path: null, type: null, source: 'caption-only' }
      : await resolveSceneBackground(scene, i, sceneWorkDir);
    sourcesUsed.add(bg.source);

    await composeSceneClip({
      backgroundPath: bg.path, backgroundType: bg.type,
      segments: scene.segments, outputPath: sceneClip, workDir: sceneWorkDir,
      subtitleStyle, bgColorHex, dims, imageFit
    });
    clipPaths.push(sceneClip);
  }

  if (!clipPaths.length) throw new Error('No scenes rendered');

  const transition = config.transition || 'fade';
  await concatenateSceneClips({
    clipPaths, outputPath: outFile, workDir,
    crossfadeSec: transition === 'none' ? 0 : 0.4,
    transition
  });

  const { source, warning } = summarizeRenderSources(sourcesUsed, { hasPexels, captionsOnly, visualSource });
  const combinedWarning = [directorWarning, warning].filter(Boolean).join(' ') || null;
  setProjectRenderSource(id, source, combinedWarning);
  await finishProject(id, outFile, config.text.slice(0, 80), config.mode || 'text_to_video', config.stylePackId);
}

// Summarize which background sources were used across scenes into one label + warning.
function summarizeRenderSources(sourcesUsed, { hasPexels, captionsOnly, visualSource }) {
  const has = (s) => sourcesUsed.has(s);
  const onlyCaptions = sourcesUsed.size === 1 && has('caption-only');

  let source = 'caption-only';
  if (has('talking-head')) source = 'talking-head';
  else if (has('reference-image')) source = 'reference-image';
  else if (has('local-ltx')) source = 'local-ltx';
  else if (has('pexels-video')) source = 'pexels-stock';
  else if (has('pexels-photo')) source = 'pexels-photo';

  let warning = null;
  if (onlyCaptions && !captionsOnly) {
    if (!hasPexels && (visualSource === 'smart' || visualSource === 'stock-video' || visualSource === 'stock-photo')) {
      warning = 'No Pexels API key set — used caption mode. Add a free key in Settings for real footage.';
    } else if (visualSource === 'ai') {
      warning = 'AI engine produced no clips — used caption mode. Check `npm run local-ai`.';
    } else {
      warning = 'No matching footage found — used caption mode.';
    }
  } else if (has('caption-only')) {
    warning = 'Some scenes had no matching footage and used caption mode.';
  }
  return { source, warning };
}

app.post('/api/generate/custom', async (req, res) => {
  const { clips = [], characterId = 'narrator', brandKitId = 'neon-dark' } = req.body || {};
  if (!clips.length) return res.status(400).json({ success: false, error: 'Add at least one clip' });

  const id = uuidv4();
  const config = { clips, characterId, brandKitId };
  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, 'custom', 'Custom edit', 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing' });
  enqueueRender(() => processCustomVideo(id, config).catch((err) => failProject(id, err.message)), id);
});

async function applyBrandKitToSegments(segments, brandKitId, overrides = {}) {
  const kit = getBrandKit(brandKitId || 'neon-dark');
  if (segments.length > 0) {
    segments[0].audioBed = overrides.audioBed !== undefined ? overrides.audioBed : kit.audioBed;
    segments[0].audioBedLevel = overrides.audioBedLevel !== undefined ? overrides.audioBedLevel : kit.audioBedLevel;
    segments[0].subtitleStyle = toSubtitleStyle(kit);
    segments[0].bgColor = kit.bgColor;
  }
  return segments;
}

async function postProcessProject(id, outFile, topic, mode, stylePackId) {
  const updates = [];
  const values = [];
  try {
    const apiKey = getApiKey();
    const meta = await generateVideoMetadata({ title: topic, topic, mode, apiKey });
    updates.push('metadata = ?');
    values.push(JSON.stringify(meta));
  } catch (e) {
    console.warn('Metadata post-process failed:', e.message);
  }
  try {
    const thumbPath = path.join(thumbnailDir, `${id}.jpg`);
    await extractThumbnail({ videoPath: outFile, outputPath: thumbPath });
    updates.push('thumbnail_path = ?');
    values.push(thumbPath);
  } catch (e) {
    console.warn('Thumbnail post-process failed:', e.message);
  }
  if (updates.length) {
    db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...values, id);
  }
}

async function processTimelineVideo(id, config) {
  const workDir = path.join(outputDir, id);
  const outFile = path.join(outputDir, `${id}.mp4`);
  const localVideoUrl = getLocalVideoUrl();
  const engines = await ensureAllLocalEngines(localVideoUrl, getTalkingHeadUrl());
  setProjectStatus(id, 'rendering_video');
  await composeTimelineVideo({
    shots: config.shots,
    outputPath: outFile,
    workDir,
    brandKitId: config.brandKitId,
    apiKey: getApiKey(),
    resolution: config.resolution || '1080p',
    aspectRatio: config.aspectRatio || '9:16',
    localVideoUrl,
    videoEngine: getVideoEngine(),
    hasPexels: !!getPexelsKey(),
    localRunning: engines.ltx?.running
  });
  await finishProject(id, outFile, config.title || 'Timeline Edit', 'timeline');
}

async function processMotionTransfer(id, config) {
  const outFile = path.join(outputDir, `${id}.mp4`);
  setProjectStatus(id, 'rendering_video');
  const replicateToken = getReplicateToken();
  const replicateModel = getAiVideoModel('motion');

  if (replicateToken && replicateModel) {
    try {
      await generateMotionTransferWithProvider({
        token: replicateToken,
        modelOrVersion: replicateModel,
        videoPath: config.videoPath,
        imagePath: config.imagePath,
        outputPath: outFile
      });
    } catch (e) {
      console.warn('AI motion-transfer provider failed, using local fallback:', e.message);
      await composeMotionTransfer({
        videoPath: config.videoPath,
        imagePath: config.imagePath,
        outputPath: outFile
      });
    }
  } else {
    await composeMotionTransfer({
      videoPath: config.videoPath,
      imagePath: config.imagePath,
      outputPath: outFile
    });
  }

  await finishProject(id, outFile, config.title || 'Motion Transfer', 'motion_transfer');
}

async function processStandardVideo(id, config) {
  const workDir = path.join(outputDir, id);
  const apiKey = getApiKey();
  const localVideoUrl = getLocalVideoUrl();
  const dims = resolveDimensions({ resolution: config.resolution || '1080p', aspectRatio: config.aspectRatio || '9:16' });

  setProjectStatus(id, 'writing_script');
  const { lines, topic: resolvedTopic } = await generateScript({
    topic: config.topic,
    characterIds: config.characterIds,
    mode: config.mode,
    apiKey,
    aiModelId: config.aiModelId,
    stylePackId: config.stylePackId,
    voiceDirection: config.voiceDirection
  });

  setProjectStatus(id, 'generating_voice');
  const segments = await synthesizeLines(lines, workDir, null, apiKey);
  await applyBrandKitToSegments(segments, config.brandKitId);
  const outFile = path.join(outputDir, `${id}.mp4`);
  const topic = config.topic || resolvedTopic || '';

  // Resolve visual source (same model as text-to-video, but one background for the whole clip).
  const visualSource = config.visualSource || (getVideoEngine() === 'off' ? 'captions' : (getPexelsKey() ? 'smart' : 'ai'));
  const hasPexels = !!getPexelsKey();
  const wantsStockVideo = visualSource === 'smart' || visualSource === 'stock-video';
  const wantsStockPhoto = visualSource === 'smart' || visualSource === 'stock-photo';
  const wantsAi = visualSource === 'smart' || visualSource === 'ai';
  const captionsOnly = visualSource === 'captions';

  let audioDuration = 0;
  for (const seg of segments) {
    try { audioDuration += await getDuration(seg.path) + 0.12; } catch (_) { audioDuration += 2.12; }
  }
  const query = visualToQuery(topic);

  // 1. Stock video background
  if (!captionsOnly && wantsStockVideo && hasPexels && query) {
    try {
      const stockPath = await fetchStockVideo({ query, outputPath: path.join(workDir, 'stock.mp4') });
      if (stockPath) {
        setProjectStatus(id, 'rendering_video');
        await composeAiVideoWithNarration({ aiVideoPath: stockPath, segments, outputPath: outFile, workDir, dims });
        setProjectRenderSource(id, 'pexels-stock');
        await finishProject(id, outFile, config.topic, config.mode, config.stylePackId);
        return;
      }
    } catch (e) { console.warn('[standard] stock video failed:', e.message); }
  }

  // 2. Stock photo (Ken Burns) background
  if (!captionsOnly && wantsStockPhoto && hasPexels && query) {
    try {
      const photoPath = await fetchStockPhoto({ query, outputPath: path.join(workDir, 'stock.jpg') });
      if (photoPath) {
        setProjectStatus(id, 'rendering_video');
        const bgVideo = await imageToBackgroundVideo({ imagePath: photoPath, durationSec: Math.min(Math.max(audioDuration, 3), 30), outputPath: path.join(workDir, 'photo_bg.mp4'), dims });
        await composeAiVideoWithNarration({ aiVideoPath: bgVideo, segments, outputPath: outFile, workDir, dims });
        setProjectRenderSource(id, 'pexels-photo');
        await finishProject(id, outFile, config.topic, config.mode, config.stylePackId);
        return;
      }
    } catch (e) { console.warn('[standard] stock photo failed:', e.message); }
  }

  // 3. Local LTX AI background
  if (!captionsOnly && wantsAi) {
    const engine = await ensureAllLocalEngines(localVideoUrl, getTalkingHeadUrl());
    if (engine.ltx?.running) {
      try {
        setProjectStatus(id, 'rendering_ai_video_local');
        const ltxDurationSec = Math.min(Math.max(audioDuration, 3), 6);
        const visualPrompt = `${topic.slice(0, 120)}. Cinematic vertical video, dramatic lighting, smooth motion, highly detailed.`;
        const aiVideoPath = path.join(workDir, 'ltx_visual.mp4');
        await generateVideoLocal({ url: localVideoUrl, mode: 'text', prompt: visualPrompt, durationSec: ltxDurationSec, width: dims.ltxWidth, height: dims.ltxHeight, outputPath: aiVideoPath });
        setProjectStatus(id, 'rendering_video');
        await composeAiVideoWithNarration({ aiVideoPath, segments, outputPath: outFile, workDir, dims });
        setProjectRenderSource(id, 'local-ltx');
        await finishProject(id, outFile, config.topic, config.mode, config.stylePackId);
        return;
      } catch (e) {
        if (visualSource === 'ai') throw new Error(`Local LTX failed: ${e.message}`);
        console.warn('[standard] LTX failed, caption fallback:', e.message);
      }
    } else if (visualSource === 'ai') {
      throw new Error('AI engine selected but not running. Start it with: npm run local-ai');
    }
  }

  // 4. Caption fallback
  setProjectStatus(id, 'rendering_video');
  await composeDialogueVideo({ segments, outputPath: outFile, workDir });
  let warning = null;
  if (!captionsOnly) {
    warning = hasPexels
      ? 'No matching footage found — used caption mode.'
      : 'Add a Pexels key or start `npm run local-ai` for real visuals.';
  }
  setProjectRenderSource(id, 'caption-only', warning);
  await finishProject(id, outFile, config.topic, config.mode, config.stylePackId);
}

async function processCustomVideo(id, config) {
  const workDir = path.join(outputDir, id);
  const lines = config.clips.map((c) => ({
    characterId: c.characterId || config.characterId,
    speaker: 'Line',
    text: c.text
  }));
  setProjectStatus(id, 'generating_voice');
  const segments = await synthesizeLines(lines, workDir, config.characterId, getApiKey());
  segments.forEach((seg, index) => {
    const targetDuration = Number(config.clips[index]?.duration);
    if (Number.isFinite(targetDuration) && targetDuration > 0) seg.targetDuration = targetDuration;
  });
  await applyBrandKitToSegments(segments, config.brandKitId);
  const outFile = path.join(outputDir, `${id}.mp4`);
  setProjectStatus(id, 'rendering_video');
  await composeDialogueVideo({ segments, outputPath: outFile, workDir });
  await finishProject(id, outFile, 'Custom edit', 'custom');
}

app.post('/api/generate/motion-transfer', upload.fields([{ name: 'video' }, { name: 'image' }]), (req, res) => {
  const videoFile = req.files?.video?.[0];
  const imageFile = req.files?.image?.[0];
  if (!videoFile || !imageFile) {
    return res.status(400).json({ success: false, error: 'Upload both video and reference image' });
  }

  const id = uuidv4();
  // Persist uploads immediately so retries survive temp-file cleanup.
  const workDir = path.join(outputDir, id);
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const videoPath = persistUpload(videoFile, workDir, 'source_video');
  const imagePath = persistUpload(imageFile, workDir, 'reference_image');
  const config = { videoPath, imagePath };
  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, 'motion_transfer', 'Motion Transfer', 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing' });
  enqueueRender(() => processMotionTransfer(id, config).catch((err) => failProject(id, err.message)), id);
});

const imageToVideoUpload = upload.fields([
  { name: 'images' },
  { name: 'image', maxCount: 1 },
  { name: 'voiceSample', maxCount: 1 }
]);

app.post('/api/generate/image-to-video', imageToVideoUpload, (req, res) => {
  const body = req.body || {};
  const { prompt, duration = 5 } = body;
  const uploaded = [
    ...(req.files?.images || []),
    ...(req.files?.image || [])
  ];
  if (!uploaded.length) return res.status(400).json({ success: false, error: 'Upload at least one image' });
  if (!prompt?.trim()) return res.status(400).json({ success: false, error: 'Action prompt required' });

  const narrationMode = ['auto', 'custom', 'off'].includes(body.narrationMode) ? body.narrationMode : 'auto';
  const useVoiceClone = body.useVoiceClone === 'true' || body.useVoiceClone === true;

  const id = uuidv4();
  const workDir = path.join(outputDir, id);
  if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
  const refsDir = path.join(workDir, 'refs');
  const imagePaths = uploaded.map((f, i) => persistUpload(f, refsDir, `img_${i + 1}`));

  let voiceSamplePath = null;
  const sampleFile = req.files?.voiceSample?.[0];
  if (useVoiceClone && sampleFile) {
    voiceSamplePath = persistUpload(sampleFile, workDir, 'voice_sample');
  }

  const config = {
    prompt,
    duration,
    imagePaths,
    imagePath: imagePaths[0],
    narrationMode,
    narrationScript: (body.narrationScript || '').slice(0, 4000),
    voiceId: body.voiceId || 'en-US-JennyNeural',
    audioBed: body.audioBed || 'none',
    audioBedLevel: body.audioBedLevel !== undefined ? Number(body.audioBedLevel) : 0.06,
    transition: body.transition || 'fade',
    useVoiceClone,
    voiceSamplePath
  };
  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, 'image_to_video', prompt.slice(0, 80), 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing', imageCount: imagePaths.length });
  enqueueRender(async () => {
    try {
      const outFile = path.join(outputDir, `${id}.mp4`);
      setProjectStatus(id, 'preparing');
      const result = await processImageToVideo({
        imagePaths: config.imagePaths,
        imagePath: config.imagePath,
        prompt: config.prompt,
        durationSec: config.duration,
        workDir,
        outputPath: outFile,
        apiKey: getApiKey(),
        replicateToken: getReplicateToken(),
        replicateModel: getAiVideoModel('image'),
        videoEngine: getVideoEngine(),
        localVideoUrl: getLocalVideoUrl(),
        narrationMode: config.narrationMode,
        narrationScript: config.narrationScript,
        voiceId: config.voiceId,
        audioBed: config.audioBed,
        audioBedLevel: config.audioBedLevel,
        transition: config.transition,
        useVoiceClone: config.useVoiceClone,
        voiceSamplePath: config.voiceSamplePath,
        elevenlabsKey: getElevenLabsKey(),
        cloneUrl: getVoiceCloneUrl(),
        onStatus: (s) => setProjectStatus(id, s)
      });
      setProjectRenderSource(id, result.source || 'unknown', result.warning || null);
      await finishProject(id, outFile, config.prompt, 'image_to_video');
    } catch (e) {
      failProject(id, e.message);
    }
  }, id);
});

app.post('/api/generate/cheese-trailer', async (req, res) => {
  const body = req.body || {};
  const mode = body.mode || 'pro';
  const aspectRatio = body.aspectRatio || '16:9';
  const resolution = body.resolution || '1080p';
  const imageFit = body.imageFit || 'fit';
  const sceneCrossfadeSec = Number(body.sceneCrossfadeSec) || 0.65;
  const clipFolder = body.clipFolder || null;

  const id = uuidv4();
  const workDir = path.join(outputDir, `trailer_${id}`);
  const outFile = path.join(outputDir, `CHEESE_BLOCKCHAIN_TRAILER_${id}.mp4`);
  const config = {
    mode,
    aspectRatio,
    resolution,
    imageFit,
    sceneCrossfadeSec,
    clipFolder,
    assetsRoot: body.assetsRoot || DEFAULT_ASSETS
  };

  db.prepare(
    'INSERT INTO projects (id, mode, title, status, config, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, 'cheese_trailer', 'CHEESE Blockchain Trailer', 'processing', JSON.stringify(config), Date.now());

  res.json({ success: true, projectId: id, status: 'processing', mode });
  enqueueRender(async () => {
    try {
      setProjectStatus(id, 'rendering_trailer');
      const result = await runTrailerPipeline({
        ...config,
        outputPath: mode === 'export-clips' ? null : outFile,
        workDir,
        apiKey: getApiKey(),
        onProgress: (msg) => {
          console.log(`[trailer:${id.slice(0, 8)}] ${msg}`);
          setProjectStatus(id, msg.slice(0, 60));
        }
      });
      if (mode === 'export-clips') {
        setProjectStatus(id, 'completed');
        db.prepare('UPDATE projects SET status = ?, config = ? WHERE id = ?').run(
          'completed',
          JSON.stringify({ ...config, exportManifest: result.jsonPath, clipCount: result.clipCount }),
          id
        );
        return;
      }
      await finishProject(id, outFile, 'CHEESE Blockchain Trailer', 'cheese_trailer');
      console.log(`[trailer] done ${outFile}`, result.audioDurationSec ? `${result.audioDurationSec.toFixed(1)}s audio` : '');
    } catch (e) {
      failProject(id, e.message);
    }
  }, id);
});

app.post('/api/generate/reference-image', async (req, res) => {
  const { prompt } = req.body || {};
  if (!prompt?.trim()) return res.status(400).json({ success: false, error: 'Prompt required' });
  const apiKey = getApiKey();
  try {
    const refDir = path.join(outputDir, 'references');
    const { filePath, url, source } = await generateReferenceImage({ prompt, apiKey, outputDir: refDir });
    res.json({
      success: true,
      url: `/output/references/${path.basename(filePath)}`,
      remoteUrl: url,
      source
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get('/api/projects/:id/download', (req, res) => {
  const row = db.prepare('SELECT output_path FROM projects WHERE id = ?').get(req.params.id);
  if (!row?.output_path || !fs.existsSync(row.output_path)) {
    return res.status(404).json({ success: false, error: 'Video not ready' });
  }
  res.download(row.output_path);
});

const clientDist = path.join(__dirname, '..', 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, () => {
  console.log(`🧀 Cheese Studio API http://${HOST}:${PORT} (personal · unlimited)`);
  console.log(`   video engine: ${getVideoEngine()} · LTX: ${getLocalVideoUrl()} · talking-head: ${getTalkingHeadUrl()}`);
  if (process.env.AUTO_START_LOCAL_AI !== 'false' && process.env.NODE_ENV !== 'production') {
    ensureAllLocalEngines(getLocalVideoUrl(), getTalkingHeadUrl()).catch((e) => {
      console.warn('[boot] Local engine auto-start:', e.message);
    });
  }
});
