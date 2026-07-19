const API = '/api';

export async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export const getCharacters = () => api('/characters');
export const getVoices = () => api('/voices');
export const getAiModels = () => api('/ai-models');
export const getStylePacks = () => api('/style-packs');
export const getSettings = () => api('/settings');
export const getTools = () => api('/tools');
export const getCloudHealth = () => api('/cloud-health');
export const getLocalEngine = () => api('/local-engine');
export const saveSettings = (body) =>
  api('/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const getProjects = () => api('/projects');
export const generateStandard = (body) =>
  api('/generate/standard', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const generateStandardBatch = (body) =>
  api('/generate/standard-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
export const suggestVoiceCast = (body) =>
  api('/voice-cast/suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
export const generateCustom = (body) =>
  api('/generate/custom', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const generateTextToVideo = (body) => {
  const { referenceImages = [], ...rest } = body || {};
  const files = (referenceImages || []).filter((f) => f instanceof File);
  if (files.length) {
    const fd = new FormData();
    Object.entries(rest).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, typeof v === 'boolean' ? String(v) : v);
    });
    files.forEach((file) => fd.append('referenceImages', file));
    return api('/generate/text-to-video', { method: 'POST', body: fd });
  }
  return api('/generate/text-to-video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rest)
  });
};
export const getDirectorPlan = (body) =>
  api('/generate/director-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
export const retryProject = (id) => api(`/projects/${id}/retry`, { method: 'POST' });
export const deleteProject = (id) => api(`/projects/${id}`, { method: 'DELETE' });
export const cancelProject = (id) => api(`/projects/${id}/cancel`, { method: 'DELETE' });
export const generateProjectMetadata = (id) =>
  api(`/projects/${id}/metadata`, { method: 'POST' });
export const getBrandKits = () => api('/brand-kits');
export const generateReferenceImage = (prompt) =>
  api('/generate/reference-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt })
  });
export const generateStoryboard = (body) =>
  api('/generate/storyboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
export const generateTimeline = (body) =>
  api('/generate/timeline', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
export const generateCheeseTrailer = (body) =>
  api('/generate/cheese-trailer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

export const pollProject = async (id, onUpdate, { intervalMs = 1500, timeoutMs = 60 * 60 * 1000 } = {}) => {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const { data } = await api(`/projects/${id}`);
    onUpdate(data);
    if (data.status === 'completed' || data.status === 'failed') {
      if (data.status === 'failed') throw new Error(data.error || 'Generation failed');
      return data;
    }
    if (Date.now() > deadline) throw new Error('Timed out waiting for video — check server logs');
    await new Promise((r) => setTimeout(r, intervalMs));
  }
};
