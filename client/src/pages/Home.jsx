import { Link } from 'react-router-dom';

const features = [
  { to: '/easy', title: 'Easy Create', desc: 'One button — paste script, get video. Expert AI handles the rest.', icon: '⚡', primary: true },
  { to: '/ai-movie', title: 'AI Movie', desc: 'Upload a host photo + script → AI presenter movie with voice & scenes', icon: '🎬', primary: true },
  { to: '/text-video', title: 'Text to Video', desc: 'Full control: scenes, visuals, reference images, director plan', icon: '📝' },
  { to: '/image-video', title: 'Image to Video', desc: 'Animate unlimited photos into one video with AI motion', icon: '🖼️' },
  { to: '/create/teaches', title: 'Teaches', desc: 'Educational explainer with AI expert voices', icon: '📚' },
  { to: '/create/storytelling', title: 'Storytelling', desc: 'Dramatic narrative short videos', icon: '📖' },
  { to: '/motion', title: 'Motion Transfer', desc: 'Apply motion from video onto a character image', icon: '🎭' },
  { to: '/timeline', title: 'Timeline Editor', desc: 'Scene-by-scene storyboard editor', icon: '🎞️' },
];

export default function Home() {
  return (
    <div>
      <h1>Cheese Studio</h1>
      <p className="sub">
        AI video studio with an expert director built in. Personal use — unlimited, no paywall.
        Start with <strong>Easy Create</strong> or <strong>AI Movie</strong> for the fastest results.
      </p>
      <div className="grid-3">
        {features.map((f) => (
          <Link
            key={f.to}
            to={f.to}
            className="feature-card"
            style={f.primary ? { border: '2px solid var(--accent)', background: 'rgba(34,197,94,0.06)' } : undefined}
          >
            <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>{f.icon}</div>
            <h3>{f.title}</h3>
            <p>{f.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
