import { useState } from 'react';
import { useGoogleLogin } from '@react-oauth/google';
import { api } from '../lib/api';
import { LoginScene } from '../components/LoginScene';
import { BrandMark } from '../components/BrandMark';

export function Login({ onLoggedIn }: { onLoggedIn: (token: string) => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const googleLogin = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      try {
        const { token } = await api.loginWithGoogle(tokenResponse.code, window.location.origin);
        localStorage.setItem('token', token);
        onLoggedIn(token);
      } catch (err) {
        setError('Google login failed');
      }
    },
    flow: 'auth-code',
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { token } = await api.login(identifier, password);
      localStorage.setItem('token', token);
      onLoggedIn(token);
    } catch {
      setError('Invalid credentials');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-wrap">
      <LoginScene />
      <form onSubmit={submit} className="login-card">
        <BrandMark variant="hero" />
        <h1>Venue login</h1>
        <p className="login-sub">Access your queue, redemptions, and venue tools.</p>

        <button type="button" className="btn btn-ghost" onClick={() => googleLogin()}>
          Login with Google
        </button>

        <div className="login-or">or</div>

        <label className="login-field">
          <span>Email or phone</span>
          <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoFocus />
        </label>
        <label className="login-field">
          <span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="msg-error">{error}</p>}
        <button type="submit" className="btn" disabled={submitting || !identifier || !password}>
          {submitting ? 'Logging in…' : 'Log in'}
        </button>
        <p className="login-foot">
          Moe Taberna · Santa Cruz · <strong>moe.clubemkt.digital</strong>
        </p>
      </form>
    </div>
  );
}
