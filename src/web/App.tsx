import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { ErrorEnvelope, Quiz } from '../shared/types.ts';

/**
 * Minimal path router — the SPA has three surfaces (/play, /host, /admin) and
 * a handful of admin sub-routes; a router dependency buys nothing here.
 */
function usePathNav(): { path: string; go: (to: string) => void } {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback((to: string) => {
    window.history.pushState(null, '', to);
    setPath(to);
  }, []);
  return { path, go };
}

/** Fetch helper: throws nothing, returns the JSON error envelope on failure. */
async function api<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, {
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    ...init,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorEnvelope | null;
    throw new Error(body?.error.message ?? 'Erreur inattendue.');
  }
  return res.json() as Promise<T>;
}

export function App(): ReactNode {
  const { path, go } = usePathNav();
  if (path === '/play') {
    return <Stub title="LIVIT" note="L'écran joueur arrive très vite, prépare ton pseudo !" />;
  }
  if (path === '/host') {
    return <Stub title="LIVIT" note="L'écran animateur arrive très vite !" />;
  }
  if (path === '/admin' || path.startsWith('/admin/')) {
    return <AdminApp path={path} go={go} />;
  }
  return <Stub title="LIVIT" note="Page introuvable — retourne à l'accueil." />;
}

function Stub({ title, note }: { title: string; note: string }): ReactNode {
  return (
    <main className="page stub">
      <h1 className="wordmark">{title}</h1>
      <p className="empty">{note}</p>
    </main>
  );
}

type AdminRoute = { page: 'list' } | { page: 'editor'; id: number };

function parseAdminPath(path: string): AdminRoute {
  const editor = path.match(/^\/admin\/quiz\/(\d+)$/);
  if (editor) return { page: 'editor', id: Number(editor[1]) };
  return { page: 'list' };
}

/**
 * Admin area (E01-S1): the gate, the quiz list and the empty editor shell.
 * The session is checked against the API itself — 401 shows the gate.
 */
function AdminApp({ path, go }: { path: string; go: (to: string) => void }): ReactNode {
  const route = parseAdminPath(path);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[] | null>(null);

  const refresh = useCallback(async () => {
    try {
      setQuizzes(await api<Quiz[]>('/admin/quizzes'));
      setAuthed(true);
    } catch {
      setAuthed(false);
      setQuizzes(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (authed === null) {
    return (
      <main className="page stub">
        <h1 className="wordmark">LIVIT</h1>
        <p className="empty">Connexion…</p>
      </main>
    );
  }
  if (!authed) {
    return (
      <Gate
        onAuthed={() => {
          setAuthed(true);
          void refresh();
        }}
      />
    );
  }
  if (route.page === 'editor') {
    const quiz = quizzes?.find((q) => q.id === route.id);
    return <EditorShell quiz={quiz} go={go} />;
  }
  return <QuizList quizzes={quizzes ?? []} go={go} />;
}

/** The shared-password gate (E01-REQ-01, E01-REQ-02). */
function Gate({ onAuthed }: { onAuthed: () => void }): ReactNode {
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

/** The quiz list (E01-REQ-03, E01-REQ-04). */
function QuizList({ quizzes, go }: { quizzes: Quiz[]; go: (to: string) => void }): ReactNode {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const quiz = await api<Quiz>('/admin/quizzes', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setName('');
      go(`/admin/quiz/${quiz.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page">
      <h1>Mes quiz</h1>
      <form className="row" onSubmit={create}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nom du nouveau quiz…"
          aria-label="Nom du nouveau quiz"
        />
        <button className="primary" disabled={busy || name.trim().length === 0}>
          Créer
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {quizzes.length === 0 ? (
        <p className="empty">Aucun quiz pour l'instant — crée le premier !</p>
      ) : (
        <ul className="quiz-list">
          {quizzes.map((quiz) => (
            <li key={quiz.id}>
              <a
                href={`/admin/quiz/${quiz.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  go(`/admin/quiz/${quiz.id}`);
                }}
              >
                {quiz.name}
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

/** Empty editor shell — questions arrive with story E01-S2. */
function EditorShell({ quiz, go }: { quiz: Quiz | undefined; go: (to: string) => void }): ReactNode {
  if (!quiz) {
    return (
      <main className="page">
        <p className="empty">Quiz introuvable.</p>
        <button onClick={() => go('/admin/quizzes')}>Retour à mes quiz</button>
      </main>
    );
  }
  return (
    <main className="page">
      <p>
        <a
          href="/admin/quizzes"
          onClick={(e) => {
            e.preventDefault();
            go('/admin/quizzes');
          }}
        >
          ← Mes quiz
        </a>
      </p>
      <h1>{quiz.name}</h1>
      <p className="empty">Aucune question pour l'instant.</p>
      <button className="primary" disabled title="Les questions arrivent avec la prochaine étape">
        Ajoute ta première question
      </button>
    </main>
  );
}
