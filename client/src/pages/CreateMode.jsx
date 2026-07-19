import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  getAiModels,
  getStylePacks,
  getBrandKits,
  getCharacters,
  getSettings,
  generateReferenceImage,
  generateStoryboard,
  generateStandard,
  generateStandardBatch,
  suggestVoiceCast,
  pollProject
} from '../api';
import VisualSourceSelector from '../components/VisualSourceSelector';

const TITLES = {
  teaches: { title: 'Teaches', sub: 'Educational explainer with two AI character voices.' },
  storytelling: { title: 'Storytelling', sub: 'Narrative-style short video on any topic.' }
};

export default function CreateMode() {
  const { mode } = useParams();
  const meta = TITLES[mode] || TITLES.teaches;
  const [chars, setChars] = useState([]);
  const [topic, setTopic] = useState('');
  const [selected, setSelected] = useState([]);
  const [status, setStatus] = useState('');
  const [projectId, setProjectId] = useState(null);
  const [error, setError] = useState('');
  const [refUrl, setRefUrl] = useState('');
  const [aiModels, setAiModels] = useState([]);
  const [aiModelId, setAiModelId] = useState('studio-director');
  const [stylePacks, setStylePacks] = useState([]);
  const [stylePackId, setStylePackId] = useState('cinematic-trailer');
  const [voiceDirection, setVoiceDirection] = useState('');
  const [batchTopics, setBatchTopics] = useState('');
  const [campaignSeed, setCampaignSeed] = useState('');
  const [campaignCount, setCampaignCount] = useState(6);
  const [batchResult, setBatchResult] = useState(null);
  const [storyboard, setStoryboard] = useState(null);
  const [brandKits, setBrandKits] = useState([]);
  const [brandKitId, setBrandKitId] = useState('neon-dark');
  const [visualSource, setVisualSource] = useState('smart');
  const [hasPexels, setHasPexels] = useState(undefined);
  const [localRunning, setLocalRunning] = useState(undefined);
  const [previewUrl, setPreviewUrl] = useState(null);

  useEffect(() => {
    getCharacters().then((r) => {
      const data = r.data || [];
      setChars(data);
      setSelected((prev) => (prev.length >= 2 ? prev : data.slice(0, 2).map((c) => c.id)));
    });
    getAiModels().then((r) => {
      setAiModels(r.data || []);
      if (r.data?.[0]?.id) setAiModelId(r.data[0].id);
    });
    getStylePacks().then((r) => {
      setStylePacks(r.data || []);
      if (r.data?.[0]?.id) setStylePackId(r.data[0].id);
    });
    getBrandKits().then((r) => {
      setBrandKits(r.data || []);
    });
    getSettings().then((r) => {
      setHasPexels(!!r.pexelsConfigured);
      setLocalRunning(!!r.localEngine?.running);
    }).catch(() => {});
  }, []);

  const toggle = (id) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const generateRef = async () => {
    setError('');
    try {
      const r = await generateReferenceImage(topic || 'funny cartoon character');
      setRefUrl(r.url);
    } catch (e) {
      setError(e.message);
    }
  };

  const autoCast = async () => {
    setError('');
    try {
      const r = await suggestVoiceCast({ topic: topic || campaignSeed, mode });
      const ids = (r.data || []).map((x) => x.id).slice(0, 2);
      if (ids.length === 2) setSelected(ids);
    } catch (e) {
      setError(e.message);
    }
  };

  const buildStoryboard = async () => {
    setError('');
    try {
      const r = await generateStoryboard({
        topic: topic || campaignSeed,
        mode,
        aiModelId,
        stylePackId,
        sceneCount: 8
      });
      setStoryboard(r.data);
    } catch (e) {
      setError(e.message);
    }
  };

  const generate = async () => {
    if (!topic.trim()) {
      setError('Enter a topic first.');
      return;
    }
    setError('');
    setBatchResult(null);
    setPreviewUrl(null);
    setStatus('processing');
    try {
      const characterIds = selected.length >= 2 ? selected : chars.slice(0, 2).map((c) => c.id);
      const { projectId: id } = await generateStandard({
        topic,
        mode,
        characterIds,
        aiModelId,
        stylePackId,
        voiceDirection,
        brandKitId,
        visualSource
      });
      setProjectId(id);
      const result = await pollProject(id, (p) => setStatus(p.status));
      setPreviewUrl(result.previewUrl);
      setStatus('completed');
    } catch (e) {
      setError(e.message);
      setStatus('failed');
    }
  };

  const generateBatch = async () => {
    setError('');
    setProjectId(null);
    setStatus('queueing');
    try {
      const result = await generateStandardBatch({
        topicsText: batchTopics,
        mode,
        characterIds: selected,
        aiModelId,
        stylePackId,
        voiceDirection,
        brandKitId,
        visualSource
      });
      setBatchResult(result);
      setStatus(`queued_${result.count}`);
    } catch (e) {
      setError(e.message);
      setStatus('failed');
    }
  };

  const runCampaign = async () => {
    setError('');
    setStatus('queueing');
    setProjectId(null);
    try {
      const result = await generateStandardBatch({
        seedTopic: campaignSeed || topic,
        mode,
        characterIds: selected,
        aiModelId,
        stylePackId,
        voiceDirection,
        brandKitId,
        visualSource,
        count: Math.max(1, Math.min(30, Number(campaignCount) || 6))
      });
      setBatchResult(result);
      setStatus(`queued_${result.count}`);
    } catch (e) {
      setError(e.message);
      setStatus('failed');
    }
  };

  const selectedModel = aiModels.find((m) => m.id === aiModelId);
  const isGenerating = Boolean(status && !['completed', 'failed'].includes(status) && !status.startsWith('queued_'));
  const statusLabel = status ? status.replace(/_/g, ' ') : '';

  return (
    <div>
      <h1>{meta.title}</h1>
      <p className="sub">{meta.sub}</p>
      <div className="card">
        <label>Topic</label>
        <input
          type="text"
          placeholder="e.g. how to invest with $100"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
        />
        <label>Characters (pick 2, defaults are preselected)</label>
        <div className="char-grid">
          {chars.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`char-chip ${selected.includes(c.id) ? 'selected' : ''}`}
              onClick={() => toggle(c.id)}
            >
              <span>{c.emoji}</span>
              {c.name}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <button type="button" className="btn btn-outline" onClick={autoCast} disabled={!topic.trim() && !campaignSeed.trim()}>
            Auto-cast Best Voices
          </button>
        </div>
        <label>AI expert model</label>
        <select value={aiModelId} onChange={(e) => setAiModelId(e.target.value)}>
          {aiModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label} - {m.specialty}
            </option>
          ))}
        </select>
        {selectedModel && (
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem', marginTop: '0.5rem' }}>
            Active expert: <strong>{selectedModel.label}</strong> - {selectedModel.specialty}
          </p>
        )}
        <label>Style pack</label>
        <select value={stylePackId} onChange={(e) => setStylePackId(e.target.value)}>
          {stylePacks.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <label>Brand kit (colors, subtitle style, audio mood)</label>
        <select value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)}>
          {brandKits.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <div style={{ marginTop: '1rem' }}>
          <VisualSourceSelector
            value={visualSource}
            onChange={setVisualSource}
            hasPexels={hasPexels}
            localRunning={localRunning}
          />
        </div>
        <label>Director notes (optional)</label>
        <input
          type="text"
          placeholder="e.g. suspenseful opening, emotional payoff, quick cuts"
          value={voiceDirection}
          onChange={(e) => setVoiceDirection(e.target.value)}
        />
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
          <button
            className="btn btn-primary"
            disabled={!topic.trim() || isGenerating}
            onClick={generate}
          >
            {isGenerating ? `Generating (${statusLabel})…` : 'Generate Video'}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={buildStoryboard}
            disabled={(!topic.trim() && !campaignSeed.trim()) || selected.length !== 2}
          >
            Build Storyboard
          </button>
          <button type="button" className="btn btn-outline" onClick={generateRef} disabled={!topic.trim()}>
            AI reference image
          </button>
        </div>
        {storyboard?.scenes?.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <p style={{ fontSize: '0.9rem', marginBottom: 8 }}>
              Storyboard ({storyboard.source}, {storyboard.aiModel})
            </p>
            <div style={{ maxHeight: 180, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
              {storyboard.scenes.map((s, i) => (
                <div key={`${s.scene}-${i}`} style={{ marginBottom: 8, fontSize: '0.85rem', color: 'var(--muted)' }}>
                  <strong style={{ color: 'var(--text)' }}>Scene {s.scene || i + 1}:</strong> {s.beat}
                </div>
              ))}
            </div>
          </div>
        )}
        <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '1rem 0' }} />
        <label>Campaign seed topic</label>
        <input
          type="text"
          placeholder="e.g. AI tools for rural farmers"
          value={campaignSeed}
          onChange={(e) => setCampaignSeed(e.target.value)}
        />
        <label>Campaign size</label>
        <input
          type="number"
          min="1"
          max="30"
          value={campaignCount}
          onChange={(e) => setCampaignCount(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-primary"
          disabled={selected.length !== 2 || (!campaignSeed.trim() && !topic.trim())}
          onClick={runCampaign}
        >
          Launch AI Campaign
        </button>
        <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '1rem 0' }} />
        <label>Batch queue (one topic per line)</label>
        <textarea
          rows={5}
          placeholder={'Topic one\nTopic two\nTopic three'}
          value={batchTopics}
          onChange={(e) => setBatchTopics(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-outline"
          disabled={!batchTopics.trim() || selected.length !== 2}
          onClick={generateBatch}
        >
          Queue Batch Generation
        </button>
        {batchResult?.count > 0 && (
          <p style={{ marginTop: 8, color: 'var(--muted)', fontSize: '0.9rem' }}>
            Queued {batchResult.count} videos. Track progress in My Videos.
          </p>
        )}
        {refUrl && (
          <img src={refUrl} alt="Reference" style={{ maxWidth: 200, marginTop: 12, borderRadius: 8 }} />
        )}
        {status && (
          <div className={`status ${status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : 'processing'}`}>
            Status: {statusLabel}
          </div>
        )}
        {error && <div className="status failed">{error}</div>}
        {status === 'completed' && previewUrl && (
          <div style={{ marginTop: '1rem' }}>
            <video controls style={{ width: '100%', maxWidth: 360, borderRadius: 8, display: 'block' }} src={previewUrl} />
            <a className="btn btn-outline" href={`/api/projects/${projectId}/download`} download style={{ marginTop: 8, display: 'inline-flex' }}>
              ⬇ Download MP4
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
