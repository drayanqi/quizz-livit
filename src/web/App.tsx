import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { HostGameCreated, Question, Quiz } from '../shared/types.ts';
import { api } from './api.ts';
import { HostApp, TOKEN_KEY } from './HostApp.tsx';
import { LivitLogo } from './LivitLogo.tsx';
import { PlayApp } from './PlayApp.tsx';
import { RecapApp } from './RecapApp.tsx';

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

export function App(): ReactNode {
  const { path, go } = usePathNav();
  if (path === '/play/recap') {
    return <RecapApp />;
  }
  if (path === '/play/standings') {
    return <RecapApp mode="standings" />;
  }
  if (path === '/play' || path === '/play/lobby' || path === '/play/live') {
    return <PlayApp />;
  }
  if (path === '/host') {
    return <HostApp />;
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
  return <QuizList quizzes={quizzes ?? []} go={go} refresh={refresh} />;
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

/** In-app confirmation dialog (E01-REQ-07) — names what will be destroyed. */
function ConfirmDialog({
  title,
  body,
  onConfirm,
  onCancel,
  busy,
}: {
  title: string;
  body: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
}): ReactNode {
  return (
    <div className="dialog-overlay" role="presentation" onClick={onCancel}>
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{title}</h2>
        <p>{body}</p>
        <div className="row">
          <button className="danger" disabled={busy} onClick={onConfirm}>
            Supprimer
          </button>
          <button autoFocus onClick={onCancel}>
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}

/** The quiz list (E01-REQ-03..08): create, rename, duplicate, delete. */
function QuizList({
  quizzes,
  go,
  refresh,
}: {
  quizzes: Quiz[];
  go: (to: string) => void;
  refresh: () => Promise<void>;
}): ReactNode {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleting, setDeleting] = useState<{ name: string; count: number; id: number } | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    } finally {
      setBusy(false);
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const submitted = name;
    await run(async () => {
      const quiz = await api<Quiz>('/admin/quizzes', {
        method: 'POST',
        body: JSON.stringify({ name: submitted }),
      });
      setName('');
      // The editor resolves the quiz from this list's state: without the
      // refresh it opens on « Quiz introuvable. » (the new id isn't cached yet).
      await refresh();
      go(`/admin/quiz/${quiz.id}`);
    });
  };

  // E01-REQ-07 — the confirmation names the quiz and its question count;
  // the count comes from the existing questions endpoint (contract list
  // response is fixed).
  const askDelete = (quiz: Quiz) =>
    void run(async () => {
      const questions = await api<Question[]>(`/admin/quizzes/${quiz.id}/questions`);
      setDeleting({ name: quiz.name, count: questions.length, id: quiz.id });
    });

  const confirmDelete = () => {
    const target = deleting;
    if (!target) return;
    setDeleting(null);
    void run(async () => {
      await api(`/admin/quizzes/${target.id}`, { method: 'DELETE' });
      await refresh();
    });
  };

  const submitRename = (quizId: number) => {
    void run(async () => {
      await api(`/admin/quizzes/${quizId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: renameValue }),
      });
      setRenamingId(null);
      await refresh();
    });
  };

  const duplicate = (quiz: Quiz) =>
    void run(async () => {
      await api(`/admin/quizzes/${quiz.id}/duplicate`, { method: 'POST' });
      await refresh();
    });

  // « Jouer » = create the game here and hand this tab the host command,
  // then project /host in the same tab (the token survives the navigation).
  const play = (quiz: Quiz) =>
    void run(async () => {
      const created = await api<HostGameCreated>('/api/host/game', {
        method: 'POST',
        body: JSON.stringify({ quiz_id: quiz.id }),
      });
      sessionStorage.setItem(TOKEN_KEY, created.host_token);
      go('/host');
    });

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
            <li key={quiz.id} className="quiz-row">
              {renamingId === quiz.id ? (
                <form
                  className="row rename-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitRename(quiz.id);
                  }}
                >
                  <input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    aria-label="Nouveau nom du quiz"
                    autoFocus
                  />
                  <button
                    className="primary"
                    disabled={busy || renameValue.trim().length === 0}
                  >
                    Enregistrer
                  </button>
                  <button type="button" onClick={() => setRenamingId(null)}>
                    Annuler
                  </button>
                </form>
              ) : (
                <>
                  <a
                    href={`/admin/quiz/${quiz.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      go(`/admin/quiz/${quiz.id}`);
                    }}
                  >
                    {quiz.name}
                  </a>
                  <span className="quiz-actions">
                    <button
                      type="button"
                      className="primary"
                      title="Lancer ce quiz"
                      aria-label={`Lancer ${quiz.name}`}
                      disabled={busy}
                      onClick={() => play(quiz)}
                    >
                      Jouer
                    </button>
                    <button
                      type="button"
                      title="Renommer"
                      aria-label={`Renommer ${quiz.name}`}
                      onClick={() => {
                        setRenamingId(quiz.id);
                        setRenameValue(quiz.name);
                      }}
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      title="Dupliquer"
                      aria-label={`Dupliquer ${quiz.name}`}
                      disabled={busy}
                      onClick={() => duplicate(quiz)}
                    >
                      Dupliquer
                    </button>
                    <button
                      type="button"
                      className="danger"
                      title="Supprimer"
                      aria-label={`Supprimer ${quiz.name}`}
                      disabled={busy}
                      onClick={() => askDelete(quiz)}
                    >
                      Supprimer
                    </button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          title="Supprimer ce quiz ?"
          body={
            deleting.count === 0
              ? `« ${deleting.name} » sera définitivement supprimé.`
              : `« ${deleting.name} » et ses ${deleting.count} questions seront définitivement supprimés.`
          }
          busy={busy}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
      <p className="logs-foot">
        <button
          type="button"
          className="logs-btn"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await api('/admin/logs', { method: 'DELETE' });
            })
          }
        >
          nettoyer les logs (hugo)
        </button>
      </p>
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
  // E01-REQ-16 — native HTML5 drag and drop; a drag only starts from the
  // handle (armed on pointerdown), so text selection keeps working.
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const dragArmed = useRef(false);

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

  // E01-REQ-16 — drop saves the new order at once: optimistic local move,
  // one POST, refresh confirms (or reverts) — no separate save step.
  const reorderTo = async (targetId: number) => {
    if (dragId === null || dragId === targetId || !questions) return;
    const dragged = questions.find((q) => q.id === dragId);
    if (!dragged) return;
    const next = questions.filter((q) => q.id !== dragId);
    next.splice(next.findIndex((q) => q.id === targetId), 0, dragged);
    setQuestions(next);
    setDragId(null);
    setOverId(null);
    setError(null);
    try {
      await api(`/admin/quizzes/${quiz.id}/reorder`, {
        method: 'POST',
        body: JSON.stringify({ question_ids: next.map((q) => q.id) }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    }
    // Confirms the new order — or reverts the optimistic one on failure.
    await refresh().catch(() => {});
  };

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
      {questions && questions.length > 1 && (
        <p className="hint">Glisse la poignée ☰ pour ranger tes questions.</p>
      )}
      <ul className="q-list">
        {(questions ?? []).map((q, index) => (
          <li
            key={q.id}
            className={`q-row${dragId !== null && overId === q.id && dragId !== q.id ? ' drop-target' : ''}`}
            draggable
            onDragStart={(e) => {
              if (!dragArmed.current) {
                e.preventDefault();
                return;
              }
              setDragId(q.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => {
              dragArmed.current = false;
              setDragId(null);
              setOverId(null);
            }}
            onDragOver={(e) => {
              if (dragId !== null) {
                e.preventDefault();
                setOverId(q.id);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              void reorderTo(q.id);
            }}
          >
            <span
              className="drag-handle"
              title="Glisse pour ranger"
              aria-hidden="true"
              onMouseDown={() => {
                dragArmed.current = true;
              }}
            >
              ☰
            </span>
            <span className="q-num">{index + 1}</span>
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
