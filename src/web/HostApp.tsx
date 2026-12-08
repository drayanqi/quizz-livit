import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { avatarUrl } from '../shared/types.ts';
import type {
  GameSnapshot,
  HostGameView,
  HostQuizOption,
  PodiumEvent,
  QuestionOpenEvent,
  RevealEvent,
  RosterEvent,
  StandingsEvent,
} from '../shared/types.ts';
import { api } from './api.ts';
import { Gate } from './Gate.tsx';
import { LivitLogo } from './LivitLogo.tsx';

// Answer tiles pair color with a shape so color never carries meaning alone.
const SHAPES = ['◆', '●', '▲', '■'];

const points = (score: number): string => `${score} pt${score > 1 ? 's' : ''}`;

/**
 * The projected host surface (E03): setup (quiz, giant QR, live roster),
 * then the machine question → reveal → standings → podium, driven by
 * Space/→/click. Everything else rides the shared SSE stream — the host
 * screen never polls and never re-fetches per question (INV-2). The admin
 * session is the host credential (2026-12-08): a 401 shows the gate, and the
 * admin alone can stop the running game (E03-REQ-24).
 */
export function HostApp(): ReactNode {
  const [view, setView] = useState<HostGameView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      setView(await api<HostGameView>('/api/host/game'));
      setAuthed(true);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'UNAUTHORIZED') {
        setView(null);
        setAuthed(false);
        return;
      }
      setAuthed(true);
      if (code !== 'NO_GAME') {
        setError(err instanceof Error ? err.message : 'Erreur inattendue.');
      }
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!authed) return;
    // A non-200 response (deploy restart → 502) fails an EventSource for good:
    // the spec stops the retry. Rebuild the stream after 3 s — the connect
    // replay (game snapshot → load) reconciles whatever was missed while down.
    let source: EventSource | null = null;
    let revive: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      source = new EventSource('/api/stream?role=host');
      const on = <T,>(
        name: string,
        apply: (data: T, current: HostGameView | null) => HostGameView | null,
      ) => {
        source!.addEventListener(name, (event) => {
          const data = JSON.parse((event as MessageEvent).data) as T;
          setView((current) => apply(data, current));
        });
      };
      on<GameSnapshot>('game', (snapshot, current) => {
        // The snapshot carries no quiz content — refetch so a tab open across a
        // game switch (new quiz) never projects stale questions.
        void load();
        return current ? { ...current, ...snapshot } : current;
      });
      on<RosterEvent>('roster', (r, current) =>
        current ? { ...current, players: r.players } : current,
      );
      on<QuestionOpenEvent>('question_open', (q, current) =>
        current
          ? {
              ...current,
              status: 'running',
              phase: 'question',
              question_index: q.index,
              reveal_at: q.reveal_at,
              correct_choice_id: undefined,
            }
          : current,
      );
      on<RevealEvent>('reveal', (r, current) =>
        current ? { ...current, phase: 'reveal', correct_choice_id: r.correct_choice_id } : current,
      );
      on<StandingsEvent>('standings', (s, current) =>
        current ? { ...current, phase: 'standings', scores: s.ranking } : current,
      );
      on<PodiumEvent>('podium', (_p, current) =>
        current ? { ...current, status: 'ended', phase: 'podium' } : current,
      );
      source.onerror = () => {
        if (source?.readyState === EventSource.CLOSED) {
          revive = setTimeout(connect, 3000);
        }
      };
    };
    connect();
    return () => {
      clearTimeout(revive);
      source?.close();
    };
  }, [authed, load]);

  const advance = useCallback(async () => {
    setError(null);
    try {
      await api('/api/host/game/advance', { method: 'POST' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    }
  }, []);

  // E03-REQ-15 — Space / → chain the machine; holding a key must not skip steps.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || (event.code !== 'Space' && event.code !== 'ArrowRight')) return;
      event.preventDefault();
      if (view?.status === 'running') void advance();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advance, view?.status]);

  // The 15 s countdown runs locally from the server's reveal_at (E03-REQ-05).
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const remainingMs =
    view?.phase === 'question' && view.reveal_at ? Date.parse(view.reveal_at) - now : null;

  // EXPERIENCE — at 0 the host screen auto-flows to reveal: one trigger per
  // question, and only from the tab that holds the session.
  const autoAdvanced = useRef<number | null>(null);
  useEffect(() => {
    if (
      remainingMs !== null &&
      remainingMs <= 0 &&
      view?.question_index != null &&
      autoAdvanced.current !== view.question_index
    ) {
      autoAdvanced.current = view.question_index;
      void advance();
    }
  }, [remainingMs, view?.question_index, advance]);

  const start = useCallback(async () => {
    setError(null);
    try {
      await api('/api/host/game/start', { method: 'POST' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    }
  }, []);

  // E03-REQ-24 — the admin cuts the game short; the podium push lands every
  // phone on its end screen and reopens game creation (INV-4).
  const [confirmStop, setConfirmStop] = useState(false);
  const stopGame = useCallback(async () => {
    setConfirmStop(false);
    setError(null);
    try {
      await api('/api/host/game/stop', { method: 'POST' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    }
  }, []);

  if (!loaded) {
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
          void load();
        }}
      />
    );
  }
  if (!view) {
    return (
      <main className="page host">
        <SetupPick onPicked={() => void load()} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </main>
    );
  }

  return (
    <main className="stage-wrap">
      {view.phase === 'lobby' && (
        <LobbyStage view={view} onStart={start} />
      )}
      {(view.phase === 'question' || view.phase === 'reveal') && (
        <QuestionStage view={view} remainingMs={remainingMs} />
      )}
      {view.phase === 'standings' && <StandingsStage scores={view.scores} />}
      {view.phase === 'podium' && <PodiumStage view={view} onNewGame={() => setView(null)} />}
      {view.status === 'running' && <RosterStrip players={view.players} />}
      <footer className="advance-bar">
        <div className="bar-cluster">
          {view.status !== 'ended' &&
            (confirmStop ? (
              <>
                <span className="advance-hint">Arrêter la partie ?</span>
                <button type="button" className="danger" onClick={() => void stopGame()}>
                  Arrêter
                </button>
                <button type="button" onClick={() => setConfirmStop(false)}>
                  Annuler
                </button>
              </>
            ) : (
              <button type="button" className="danger" onClick={() => setConfirmStop(true)}>
                Arrêter la partie
              </button>
            ))}
          <p className="credit">Avatars : Fun Emoji par Davis Uche — CC BY 4.0</p>
        </div>
        {view.status === 'running' && (
          <div className="bar-cluster">
            <p className="advance-hint">Espace ou →</p>
            <button type="button" className="advance" onClick={() => void advance()}>
              Question suivante
            </button>
          </div>
        )}
      </footer>
      {error && (
        <p className="error stage-error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}

/** The setup picker (E03-REQ-01): one quiz tap creates the game for the evening. */
function SetupPick({ onPicked }: { onPicked: () => void }): ReactNode {
  const [quizzes, setQuizzes] = useState<HostQuizOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQuizzes = useCallback(() => {
    setError(null);
    api<HostQuizOption[]>('/api/host/quizzes')
      .then(setQuizzes)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur inattendue.'));
  }, []);

  useEffect(() => {
    loadQuizzes();
  }, [loadQuizzes]);

  const pick = async (quiz: HostQuizOption) => {
    setBusy(true);
    setError(null);
    try {
      await api('/api/host/game', {
        method: 'POST',
        body: JSON.stringify({ quiz_id: quiz.id }),
      });
      onPicked();
    } catch (err) {
      if ((err as { code?: string }).code === 'GAME_ALREADY_OPEN') {
        // No dead-end (2026-12-08): the game already runs — show it, however
        // this tab got here (a restart's 502, a second laptop, a stale picker).
        onPicked();
        return;
      }
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="wordmark">LIVIT</h1>
      <p className="tagline">Choisis le quiz de la soirée</p>
      {error && (
        <>
          <p className="error" role="alert">
            {error}
          </p>
          {quizzes === null && (
            <button type="button" className="primary" onClick={loadQuizzes}>
              Réessayer
            </button>
          )}
        </>
      )}
      <ul className="quiz-list">
        {(quizzes ?? []).map((quiz) => (
          <li key={quiz.id} className="quiz-row">
            <button
              type="button"
              className="pick"
              disabled={busy || quiz.question_count === 0}
              onClick={() => void pick(quiz)}
            >
              {quiz.name}
              <span className="pick-side">
                <span className="count">
                  {quiz.question_count} question{quiz.question_count > 1 ? 's' : ''}
                </span>
                <span className="play">Jouer</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {quizzes && quizzes.length === 0 && (
        <p className="empty">Aucun quiz pour l'instant — crée-le dans l'admin !</p>
      )}
    </>
  );
}

/**
 * The lobby: giant QR of the origin /play URL, live roster, always-enabled
 * « Lancer ». Start rule (Hugo, 2026-12-07): IF players are still loading,
 * a warning with the not-ready count shows before the game starts — never a block.
 */
function LobbyStage({
  view,
  onStart,
}: {
  view: HostGameView;
  onStart: () => void;
}): ReactNode {
  const [confirm, setConfirm] = useState(false);
  const notReady = view.players.filter((p) => !p.ready).length;
  const readyCount = view.players.length - notReady;

  return (
    <section className="stage lobby">
      <div className="lobby-grid">
        <div className="lobby-qr">
          <QrCard />
          <p className="hint">Scannez pour rejoindre la partie</p>
        </div>
        <div className="lobby-side">
          <p className="lobby-count">
            {view.players.length === 0
              ? 'En attente des joueurs…'
              : `${readyCount}/${view.players.length} prêt${readyCount > 1 ? 's' : ''}`}
          </p>
          <ul className="roster">
            {view.players.map((player, index) => (
              <li key={`${player.name}-${index}`} className="roster-row">
                <img className="avatar-chip" src={avatarUrl(player.avatar_id)} alt="" />
                <span className="roster-name">{player.name}</span>
                <span className={`badge${player.ready ? ' ready' : ''}`}>
                  {player.ready ? 'Prêt' : 'En attente…'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {confirm ? (
        <div className="start-warn" role="alert">
          <p>
            {notReady === 1
              ? '1 joueur n’a pas fini de charger.'
              : `${notReady} joueurs n’ont pas fini de charger.`}
          </p>
          <div className="row">
            <button className="primary big" onClick={onStart}>
              Lancer quand même
            </button>
            <button onClick={() => setConfirm(false)}>Attendre</button>
          </div>
        </div>
      ) : (
        <button
          className="primary big"
          onClick={() => (notReady > 0 ? setConfirm(true) : onStart())}
        >
          Lancer
        </button>
      )}
    </section>
  );
}

/** The giant QR — generated in this tab only, so /play never downloads the encoder. */
function QrCard(): ReactNode {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void import('qrcode').then(async (mod) => {
      const url = await mod.default.toDataURL(`${window.location.origin}/play`, {
        margin: 2,
        width: 512,
      });
      if (alive) setSrc(url);
    });
    return () => {
      alive = false;
    };
  }, []);
  return src ? (
    <img className="qr" src={src} alt="QR code — scannez pour rejoindre la partie" />
  ) : (
    <div className="qr qr-wait" aria-hidden="true" />
  );
}

/**
 * The projected question (E03-REQ-04): photo large — LIVIT logo if none —
 * text and the four tiles. The correct tile is marked only at reveal (INV-3).
 */
function QuestionStage({
  view,
  remainingMs,
}: {
  view: HostGameView;
  remainingMs: number | null;
}): ReactNode {
  const question =
    view.question_index !== null ? view.quiz.questions[view.question_index - 1] : undefined;
  if (!question) return null;
  const revealed = view.phase === 'reveal';
  const seconds = remainingMs === null ? null : Math.max(0, Math.ceil(remainingMs / 1000));
  return (
    <section className="stage live">
      <div className="live-photo photo-frame">
        {question.photo_url ? <img src={question.photo_url} alt="" /> : <LivitLogo />}
      </div>
      <div className="live-main">
        <p className="live-counter">
          Question {view.question_index} / {view.quiz.questions.length}
        </p>
        <h2 className={`live-question${question.text.length > 25 ? ' long' : ''}`}>
          {question.text}
        </h2>
        <div className="tiles live-tiles">
          {question.choices.map((choice, i) => (
            <div
              key={choice.id}
              className={`tile tile-${i + 1}${
                revealed ? (choice.id === view.correct_choice_id ? ' correct' : ' dim') : ''
              }`}
            >
              <span aria-hidden="true">{SHAPES[i]}</span>
              <span>{choice.text}</span>
            </div>
          ))}
        </div>
      </div>
      {seconds !== null && (
        <div
          className={`timer${seconds <= 5 ? ' orange' : ''}`}
          role="timer"
          aria-label={`Temps restant : ${seconds} secondes`}
        >
          {seconds}
        </div>
      )}
    </section>
  );
}

/** DESIGN.md — roster strip along the bottom of the projected screen. The
    small QR keeps the door open: a latecomer scans, joins, plays what's left
    (2026-12-08 — past questions stand as misses on their recap). */
function RosterStrip({ players }: { players: HostGameView['players'] }): ReactNode {
  return (
    <footer className="live-roster">
      <span className="live-roster-player live-roster-join">
        <QrCard />
        Rejoindre la partie
      </span>
      {players.map((player, index) => (
        <span key={`${player.name}-${index}`} className="live-roster-player">
          <img className="avatar-chip" src={avatarUrl(player.avatar_id)} alt="" />
          {player.name}
        </span>
      ))}
    </footer>
  );
}

/** E03-REQ-14 — the full ranking between questions. */
function StandingsStage({ scores }: { scores: HostGameView['scores'] }): ReactNode {
  return (
    <section className="stage center">
      <h2 className="stage-title">Scores</h2>
      <ol className="standings">
        {scores.map((row, index) => (
          <li key={`${row.name}-${index}`}>
            <span className="rank">{index + 1}</span>
            <img className="avatar-chip" src={avatarUrl(row.avatar_id)} alt="" />
            <span className="name">{row.name}</span>
            <span className="pts">{points(row.score)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** E03-REQ-20 — top 3 in Gold on stage, the rest of the ranking below, and
 *  the way back to the quiz list once the game is over (INV-4 reopens there). */
function PodiumStage({ view, onNewGame }: { view: HostGameView; onNewGame: () => void }): ReactNode {
  const top3 = view.scores.slice(0, 3);
  const rest = view.scores.slice(3);
  return (
    <section className="stage center">
      <h2 className="stage-title gold">Bravo !</h2>
      <ol className="podium">
        {top3.map((row, index) => (
          <li key={`${row.name}-${index}`} className={`podium-step step-${index + 1}`}>
            <span className="rank">{index + 1}</span>
            <img className="avatar-chip" src={avatarUrl(row.avatar_id)} alt="" />
            <span className="name">{row.name}</span>
            <span className="pts">{points(row.score)}</span>
          </li>
        ))}
      </ol>
      {rest.length > 0 && (
        <ol className="standings dimmed">
          {rest.map((row, index) => (
            <li key={`${row.name}-${index}`}>
              <span className="rank">{index + 4}</span>
              <img className="avatar-chip" src={avatarUrl(row.avatar_id)} alt="" />
              <span className="name">{row.name}</span>
              <span className="pts">{points(row.score)}</span>
            </li>
          ))}
        </ol>
      )}
      <button className="primary big" onClick={onNewGame}>
        Nouvelle partie
      </button>
    </section>
  );
}
