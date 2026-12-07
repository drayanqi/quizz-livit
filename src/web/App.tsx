import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { ErrorEnvelope, Question, Quiz } from '../shared/types.ts';
import { LivitLogo } from './LivitLogo.tsx';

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
    // JSON only — a FormData body (photo upload) sets its own multipart header.
    headers: typeof init?.body === 'string' ? { 'content-type': 'application/json' } : undefined,
    ...init,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorEnvelope | null;
    throw new Error(body?.error.message ?? 'Erreur inattendue.');
  }
  if (res.status === 204) return undefined as T;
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

/**
 * The question editor (E01-S2): add/edit/delete questions, photo with LIVIT
 * logo fallback, and a preview rendered as players see it (E01-REQ-17).
 */
function EditorShell({ quiz, go }: { quiz: Quiz | undefined; go: (to: string) => void }): ReactNode {
  if (!quiz) {
    return (
      <main className="page">
        <p className="empty">Quiz introuvable.</p>
        <button onClick={() => go('/admin/quizzes')}>Retour à mes quiz</button>
      </main>
    );
  }
  return <QuestionEditor quiz={quiz} go={go} />;
}

// Answer tiles pair color with a shape so color never carries meaning alone.
const SHAPES = ['◆', '●', '▲', '■'];

interface QuestionForm {
  text: string;
  choices: string[];
  correct: number | null;
  photo: File | null;
}

const EMPTY_FORM: QuestionForm = { text: '', choices: ['', '', '', ''], correct: null, photo: null };

function QuestionEditor({ quiz, go }: { quiz: Quiz; go: (to: string) => void }): ReactNode {
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [editing, setEditing] = useState<Question | null>(null);
  const [form, setForm] = useState<QuestionForm>(EMPTY_FORM);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setQuestions(await api<Question[]>(`/admin/quizzes/${quiz.id}/questions`));
  }, [quiz.id]);

  useEffect(() => {
    refresh().catch((err) => setError(err instanceof Error ? err.message : 'Erreur inattendue.'));
  }, [refresh]);

  const objectUrl = useMemo(
    () => (form.photo ? URL.createObjectURL(form.photo) : null),
    [form.photo],
  );
  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl); }, [objectUrl]);
  // The photo IS the question visual: new file > stored photo > LIVIT logo.
  const photoUrl = objectUrl ?? (editing ? `/media/photos/${editing.id}` : null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const url = `/admin/quizzes/${quiz.id}/questions${editing ? `/${editing.id}` : ''}`;
      if (form.photo) {
        const data = new FormData();
        data.set('text', form.text);
        form.choices.forEach((c, i) => data.set(`choice_${i}`, c));
        data.set('correct', String(form.correct));
        data.set('photo', form.photo);
        await api<Question>(url, { method: editing ? 'PATCH' : 'POST', body: data });
      } else {
        await api<Question>(url, {
          method: editing ? 'PATCH' : 'POST',
          body: JSON.stringify({ text: form.text, choices: form.choices, correct: form.correct }),
        });
      }
      setForm(EMPTY_FORM);
      setEditing(null);
      setPreviewing(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    } finally {
      setBusy(false);
    }
  };

  const editQuestion = (q: Question) => {
    setEditing(q);
    setForm({
      text: q.text,
      choices: q.choices.map((c) => c.text),
      correct: q.choices.findIndex((c) => c.is_correct),
      photo: null,
    });
    setError(null);
  };

  const remove = async (q: Question) => {
    setError(null);
    try {
      await api(`/admin/quizzes/${quiz.id}/questions/${q.id}`, { method: 'DELETE' });
      if (editing?.id === q.id) {
        setEditing(null);
        setForm(EMPTY_FORM);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    }
  };

  const setChoice = (i: number, value: string) =>
    setForm((f) => ({ ...f, choices: f.choices.map((c, j) => (j === i ? value : c)) }));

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

      <form className="q-form" onSubmit={save}>
        <h2>{editing ? 'Modifier la question' : 'Nouvelle question'}</h2>
        <label className="field-label" htmlFor="photo">Photo (facultative)</label>
        <input
          id="photo"
          type="file"
          accept="image/*"
          onChange={(e) => setForm((f) => ({ ...f, photo: e.target.files?.[0] ?? null }))}
        />
        <input
          value={form.text}
          onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))}
          placeholder="Écris ta question…"
          aria-label="Question"
        />
        {form.choices.map((c, i) => (
          <div key={i} className="choice-row">
            <button
              type="button"
              className={`mark tile-${i + 1}${form.correct === i ? ' on' : ''}`}
              onClick={() =>
                setForm((f) => ({ ...f, correct: f.correct === i ? null : i }))
              }
              aria-pressed={form.correct === i}
              aria-label={`Bonne réponse : réponse ${i + 1}`}
              title="Marque la bonne réponse"
            >
              {SHAPES[i]}
            </button>
            <input
              value={c}
              onChange={(e) => setChoice(i, e.target.value)}
              placeholder={`Réponse ${i + 1}`}
              aria-label={`Réponse ${i + 1}`}
            />
          </div>
        ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button className="primary" disabled={busy}>
            {editing ? 'Enregistrer' : 'Ajouter la question'}
          </button>
          <button type="button" onClick={() => setPreviewing((p) => !p)}>
            {previewing ? 'Fermer l’aperçu' : 'Aperçu joueur'}
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setForm(EMPTY_FORM);
                setError(null);
              }}
            >
              Annuler
            </button>
          )}
        </div>
      </form>

      {previewing && (
        <section className="preview" aria-label="Aperçu joueur">
          <div className="photo-frame">
            {photoUrl ? <img src={photoUrl} alt="" /> : <LivitLogo />}
          </div>
          <p className="q-display">{form.text || 'Ta question s’affiche ici'}</p>
          <div className="tiles">
            {form.choices.map((c, i) => (
              <div key={i} className={`tile tile-${i + 1}`}>
                <span aria-hidden="true">{SHAPES[i]}</span>
                <span>{c || `Réponse ${i + 1}`}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <h2>Questions {questions ? `(${questions.length})` : ''}</h2>
      {questions && questions.length === 0 && (
        <p className="empty">Aucune question pour l'instant. Ajoute ta première question !</p>
      )}
      <ul className="q-list">
        {(questions ?? []).map((q) => (
          <li key={q.id} className="q-row">
            <span className="q-num">{q.position}</span>
            <span className="q-thumb">
              {q.has_photo ? <img src={`/media/photos/${q.id}`} alt="" /> : <LivitLogo />}
            </span>
            <span className="q-text">{q.text}</span>
            <span className="q-actions">
              <button type="button" onClick={() => editQuestion(q)}>
                Modifier
              </button>
              <button type="button" className="danger" onClick={() => void remove(q)}>
                Supprimer
              </button>
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
