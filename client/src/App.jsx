import { Routes, Route, NavLink } from 'react-router-dom';
import Home from './pages/Home';
import EasyCreate from './pages/EasyCreate';
import AiMovie from './pages/AiMovie';
import CreateMode from './pages/CreateMode';
import MotionTransfer from './pages/MotionTransfer';
import ImageToVideo from './pages/ImageToVideo';
import CustomEditor from './pages/CustomEditor';
import TextToVideo from './pages/TextToVideo';
import TimelineEditor from './pages/TimelineEditor';
import Library from './pages/Library';
import Settings from './pages/Settings';
import ErrorBoundary from './ErrorBoundary';

const MODES = [
  { path: '/easy', label: 'Easy Create', icon: '⚡' },
  { path: '/ai-movie', label: 'AI Movie', icon: '🎬' },
  { path: '/create/teaches', label: 'Teaches', icon: '📚' },
  { path: '/create/storytelling', label: 'Storytelling', icon: '📖' }
];

export default function App() {
  return (
    <div className="app">
      <aside className="sidebar">
        <NavLink to="/" className="logo">
          <span className="logo-icon">🧀</span>
          <span>Cheese Studio</span>
        </NavLink>
        <nav>
          <p className="nav-label">Create</p>
          {MODES.map((m) => (
            <NavLink key={m.path} to={m.path} className="nav-link">
              <span>{m.icon}</span> {m.label}
            </NavLink>
          ))}
          <NavLink to="/motion" className="nav-link"><span>🎭</span> Motion Transfer</NavLink>
          <NavLink to="/text-video" className="nav-link"><span>📝</span> Text to Video</NavLink>
          <NavLink to="/image-video" className="nav-link"><span>🖼️</span> Image to Video</NavLink>
          <NavLink to="/editor" className="nav-link"><span>✂️</span> Custom Editor</NavLink>
          <NavLink to="/timeline" className="nav-link"><span>🎬</span> Timeline Editor</NavLink>
          <p className="nav-label">Library</p>
          <NavLink to="/library" className="nav-link"><span>📁</span> My Videos</NavLink>
          <NavLink to="/settings" className="nav-link"><span>⚙️</span> Settings</NavLink>
        </nav>
        <p className="sidebar-note">Personal · Unlimited · No paywall</p>
      </aside>
      <main className="main">
        <ErrorBoundary>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/easy" element={<EasyCreate />} />
            <Route path="/ai-movie" element={<AiMovie />} />
            <Route path="/create/:mode" element={<CreateMode />} />
            <Route path="/motion" element={<MotionTransfer />} />
            <Route path="/text-video" element={<TextToVideo />} />
            <Route path="/image-video" element={<ImageToVideo />} />
            <Route path="/editor" element={<CustomEditor />} />
            <Route path="/timeline" element={<TimelineEditor />} />
            <Route path="/library" element={<Library />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
}
