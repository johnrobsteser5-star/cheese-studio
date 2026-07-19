const fs = require('fs');
const path = require('path');

const REPLICATE_API = 'https://api.replicate.com/v1';
const IMAGE_TO_VIDEO_MODEL = 'stability-ai/stable-video-diffusion';

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.mov') return 'video/quicktime';
  return ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'application/octet-stream';
}

function fileToDataUri(filePath) {
  const data = fs.readFileSync(filePath).toString('base64');
  return `data:${mimeFor(filePath)};base64,${data}`;
}

function predictionUrlFor(modelOrVersion) {
  if (!modelOrVersion || modelOrVersion === 'default') {
    return `${REPLICATE_API}/models/${IMAGE_TO_VIDEO_MODEL}/predictions`;
  }
  if (modelOrVersion.includes('/')) {
    return `${REPLICATE_API}/models/${modelOrVersion}/predictions`;
  }
  return `${REPLICATE_API}/predictions`;
}

async function createPrediction({ token, modelOrVersion, input }) {
  const body = modelOrVersion && !modelOrVersion.includes('/') && modelOrVersion !== 'default'
    ? { version: modelOrVersion, input }
    : { input };

  const res = await fetch(predictionUrlFor(modelOrVersion), {
    method: 'POST',
    headers: {
      Authorization: `Token ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'wait'
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || data.error || `Replicate request failed (${res.status})`);
  return data;
}

async function pollPrediction({ token, prediction, timeoutMs = 10 * 60 * 1000 }) {
  let current = prediction;
  const started = Date.now();
  while (!['succeeded', 'failed', 'canceled'].includes(current.status)) {
    if (Date.now() - started > timeoutMs) throw new Error('AI video provider timed out');
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const res = await fetch(current.urls.get, { headers: { Authorization: `Token ${token}` } });
    current = await res.json();
  }
  if (current.status !== 'succeeded') {
    throw new Error(current.error || `AI video provider ${current.status}`);
  }
  return current;
}

function firstOutputUrl(output) {
  if (typeof output === 'string') return output;
  if (Array.isArray(output)) return output.find((x) => typeof x === 'string');
  if (output && typeof output === 'object') {
    return output.video || output.url || output.output || firstOutputUrl(Object.values(output));
  }
  return null;
}

async function downloadOutput(url, outputPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Unable to download AI video output (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(outputPath, buf);
  return outputPath;
}

async function runReplicateVideo({ token, modelOrVersion, input, outputPath }) {
  if (!token) throw new Error('Replicate token is not configured');
  const created = await createPrediction({ token, modelOrVersion, input });
  const prediction = created.status === 'succeeded' ? created : await pollPrediction({ token, prediction: created });
  const outputUrl = firstOutputUrl(prediction.output);
  if (!outputUrl) throw new Error('AI video provider returned no downloadable video');
  await downloadOutput(outputUrl, outputPath);
  return { outputPath, source: 'replicate', predictionId: prediction.id, outputUrl };
}

async function generateImageToVideoWithProvider({ token, modelOrVersion, imagePath, prompt, durationSec, outputPath }) {
  const selectedModel = modelOrVersion || IMAGE_TO_VIDEO_MODEL;
  const frameCount = Math.max(14, Math.min(120, Math.round((Number(durationSec) || 5) * 8)));
  const image = fileToDataUri(imagePath);
  const input = !selectedModel || selectedModel === 'default' || selectedModel.includes('stable-video-diffusion')
    ? {
        input_image: image,
        video_length: frameCount,
        sizing_strategy: 'maintain_aspect_ratio',
        motion_bucket_id: 127,
        fps: 8
      }
    : {
        image,
        prompt,
        duration: Number(durationSec) || 5,
        num_frames: frameCount,
        video_length: frameCount
      };
  return runReplicateVideo({
    token,
    modelOrVersion: selectedModel,
    outputPath,
    input
  });
}

async function generateMotionTransferWithProvider({ token, modelOrVersion, videoPath, imagePath, outputPath }) {
  return runReplicateVideo({
    token,
    modelOrVersion,
    outputPath,
    input: {
      video: fileToDataUri(videoPath),
      source_video: fileToDataUri(videoPath),
      image: fileToDataUri(imagePath),
      reference_image: fileToDataUri(imagePath),
      driving_video: fileToDataUri(videoPath)
    }
  });
}

module.exports = {
  generateImageToVideoWithProvider,
  generateMotionTransferWithProvider
};
