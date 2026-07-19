import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Cheese Studio render error:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="card" style={{ borderColor: '#ef4444' }}>
          <h1 style={{ color: '#ef4444', fontSize: '1.25rem' }}>Something went wrong</h1>
          <p style={{ marginTop: 8, color: 'var(--muted)', lineHeight: 1.5 }}>
            {this.state.error.message}
          </p>
          <button
            className="btn btn-outline"
            style={{ marginTop: 12 }}
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
