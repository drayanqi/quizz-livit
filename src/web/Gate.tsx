import { useState, type FormEvent, type ReactNode } from 'react';
import { api } from './api.ts';

/** The shared-password gate (E01-REQ-01, E01-REQ-02) — now also the /host door. */
export function Gate({ onAuthed }: { onAuthed: () => void }): ReactNode {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      onAuthed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page stub">
      <form className="gate" onSubmit={submit}>
        <h1 className="wordmark">LIVIT</h1>
        <p className="tagline">Espace admin</p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Mot de passe"
          aria-label="Mot de passe"
          autoFocus
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy || password.length === 0}>
          Entrer
        </button>
      </form>
    </main>
  );
}
