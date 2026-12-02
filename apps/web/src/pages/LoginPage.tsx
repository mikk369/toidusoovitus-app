import { useState, type FormEvent } from 'react';
import { api } from '../api.js';

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(username, password);
      setUsername('');
      setPassword('');
      onSuccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app app--login">
      <form className="login" onSubmit={(event) => void submit(event)}>
        <h1>Mida täna õhtuks?</h1>
        <p className="subtitle">Logi sisse, et jätkata.</p>

        <input
          className="login__input"
          type="text"
          value={username}
          autoFocus
          autoComplete="username"
          placeholder="Kasutajanimi"
          onChange={(event) => setUsername(event.target.value)}
        />

        <input
          className="login__input"
          type="password"
          value={password}
          autoComplete="current-password"
          placeholder="Parool"
          onChange={(event) => setPassword(event.target.value)}
        />

        {error && <p className="status status--error">{error}</p>}

        <button className="button button--like" type="submit" disabled={busy || !username || !password}>
          {busy ? 'Kontrollin...' : 'Sisene'}
        </button>
      </form>
    </div>
  );
}
