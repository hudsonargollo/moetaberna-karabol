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
        setError('Google no dejó entrar');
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
      setError('Datos incorrectos');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-wrap">
      <LoginScene />
      <form onSubmit={submit} className="login-card">
        <BrandMark variant="hero" />
        <h1>Entrar al panel</h1>
        <p className="login-sub">La lista, los canjes y las herramientas de la casa.</p>

        <button type="button" className="btn btn-ghost" onClick={() => googleLogin()}>
          Entrar con Google
        </button>

        <div className="login-or">o</div>

        <label className="login-field">
          <span>Correo o teléfono</span>
          <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoFocus />
        </label>
        <label className="login-field">
          <span>Contraseña</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="msg-error">{error}</p>}
        <button type="submit" className="btn" disabled={submitting || !identifier || !password}>
          {submitting ? 'Entrando…' : 'Entrar'}
        </button>
        <p className="login-foot">
          Moe Taberna · Santa Cruz · <strong>moe.clubemkt.digital</strong>
        </p>
      </form>
    </div>
  );
}
