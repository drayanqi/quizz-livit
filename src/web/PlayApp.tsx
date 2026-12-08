import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from './api.ts';
import { getOrCreatePlayerUuid } from './identity.ts';
import {
  AVATAR_COUNT,
  avatarUrl,
  type AnswerCountEvent,
  type GameSnapshot,
  type ParticipantView,
  type PersonalResult,
  type PlayerMe,
  type PodiumEvent,
  type PreloadQuestion,
  type PreloadQuiz,
  type QuestionOpenEvent,
  type RevealEvent,
  type RosterEvent,
} from '../shared/types.ts';
import { LivitLogo } from './LivitLogo.tsx';

// Answer tiles pair color with a shape so color never carries meaning alone
// (same set as the editor and the host stage).
const SHAPES = ['◆', '●', '▲', '■'];

/** French ordinal of an arrival position: 1er, 2e, 3e… */
const ord = (position: number): string => (position === 1 ? '1er' : `${position}e`);

const points = (score: number): string => `${score} pt${score > 1 ? 's' : ''}`;

/**
 * The phone's state during a live question. `revealAt` is absent on a
 * mid-question (re)connect — the `game` snapshot carries no window; the
 * countdown is display only anyway (the server clock is the authority).
 */
interface LiveState {
  index: number;
  revealAt: string | null;
  answered: number;
  /** The optimistic one-way lock — a tap never un-answers (EXPERIENCE banned patterns). */
  locked: number | null;
  error: string | null;
  revealed: boolean;
  correct: number | null;
  /** The personal reveal — null also covers a missed question (no `result` in the event). */
  result: PersonalResult | null;
}

/**
 * The play surface (E02 + E03's answer path): /play is the join screen, the
 * lobby waits and preloads (INV-1), then every question, answer and personal
 * reveal rides the one SSE stream (INV-2 — the only client-initiated call
 * while a question is live is the answer POST). French only, tutoiement (INV-6),
 * 360–430px paddle (INV-7).
 */
export function PlayApp(): ReactNode {
  const uuid = useMemo(() => getOrCreatePlayerUuid(window.localStorage), []);
  const [state, setState] = useState<'checking' | 'no-game' | 'join' | 'lobby'>('checking');
  const [quiz, setQuiz] = useState<PreloadQuiz | null>(null);
  const [me, setMe] = useState<ParticipantView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [players, setPlayers] = useState<RosterEvent['players']>([]);
  const [live, setLive] = useState<LiveState | null>(null);
  const [end, setEnd] = useState<{ rank: number | null } | null>(null);
  // E03-REQ-24 — the stream is down while EventSource retries itself: the
  // overlay covers whatever screen is up and auto-dismisses on return.
  const [reconnecting, setReconnecting] = useState(false);
  // E04-REQ-05 — a restore 409 also covers "my game just ended": keep the one
  // stream open so the podium resync can lift the phone onto its end screen.
  const [resync, setResync] = useState(false);
  // Synchronous guard: between the first tap and the re-render a second tap
  // would still see `locked === null` — the ref makes one-tap-one-POST exact,
  // scoped to the question it locked (a new question opens the taps again).
  const submitting = useRef<{ questionId: number; choiceId: number } | null>(null);

  // E02-REQ-05 / E02-REQ-10 — restore first: a uuid the server knows skips the
  // join form entirely (nothing retyped) and lands back in the lobby. A 404
  // (unknown uuid — wiped DB, new event) is treated as a first visit; a 409 is
  // the French no-game screen (E02-REQ-11).
  const boot = useCallback(async () => {
    setError(null);
    try {
      const restored = await api<PlayerMe>(`/api/players/me?player_uuid=${uuid}`);
      setMe(restored);
      if (restored.game_status === 'ended') {
        // Past the podium: the identity rides to the end screen and the SSE
        // replay seats the phone back on its rank (E04-REQ-05).
        setQuiz(null);
        setState('no-game');
        setResync(true);
        return;
      }
      setQuiz(await api<PreloadQuiz>('/api/game/quiz'));
      // Same surface the join flow lands on — the URL follows the lobby.
      window.history.replaceState(null, '', '/play/lobby');
      setState('lobby');
      return;
    } catch (restoreErr) {
      setMe(null);
      if ((restoreErr as { code?: string }).code === 'NO_OPEN_GAME') {
        setQuiz(null);
        setState('no-game');
        setError(restoreErr instanceof Error ? restoreErr.message : 'Erreur inattendue.');
        // The phone may just be past the podium — keep listening (E04-REQ-05).
        setResync(true);
        return;
      }
      // Unknown uuid or a restore hiccup: the normal one-pass join.
    }
    try {
      setQuiz(await api<PreloadQuiz>('/api/game/quiz'));
      setState('join');
    } catch (err) {
      setQuiz(null);
      setState('no-game');
      setError(err instanceof Error ? err.message : 'Erreur inattendue.');
    }
  }, [uuid]);

  useEffect(() => {
    void boot();
  }, [boot]);

  // The one stream (AD-3), opened once seated: roster in the lobby, then the
  // whole live loop. EventSource reconnects by itself; the server re-sends a
  // `game` snapshot first on every (re)connect, which lands the phone back on
  // the current state (drop recovery — S3 adds the overlay).
  const seated = me !== null;
  useEffect(() => {
    if (!seated && !resync) return;
    // Same revival as the host stream: a 502 (deploy restart) fails an
    // EventSource permanently — without this, the reconnect overlay freezes
    // and the resync listener dies with it.
    let source: EventSource | null = null;
    let revive: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      source = new EventSource(`/api/stream?player=${uuid}`);
      source.onopen = () => setReconnecting(false);
      source.onerror = () => {
        setReconnecting(true);
        if (source?.readyState === EventSource.CLOSED) {
          revive = setTimeout(connect, 3000);
        }
      };
      const listen = <T,>(name: string, apply: (data: T) => void) => {
        source!.addEventListener(name, (event) => {
          apply(JSON.parse((event as MessageEvent).data) as T);
        });
      };
      listen<RosterEvent>('roster', (data) => setPlayers(data.players));
      listen<GameSnapshot>('game', (snapshot) => {
        // Unseated resync (E04-REQ-05): the phone waits for its podium replay
        // only — a mid-game reload keeps the French no-game screen, and a new
        // game's lobby snapshot drops any end screen so Réessayer hands over
        // to the join flow.
        if (!seated) {
          if (snapshot.phase === 'lobby') setEnd(null);
          return;
        }
        // Standings change nothing — the personal reveal stays up between questions.
        if (snapshot.phase === 'question' || snapshot.phase === 'reveal') {
          // Every (re)connect re-sends the snapshot: a stream blip mid-question
          // must not unlock a locked tile or zero the count — keep the state the
          // phone already holds for this question; only a fresh or different
          // question rebuilds it.
          setLive((current) =>
            current && current.index === (snapshot.question_index ?? 1)
              ? current
              : {
                  index: snapshot.question_index ?? 1,
                  revealAt: null,
                  answered: 0,
                  locked: null,
                  error: null,
                  revealed: false,
                  correct: null,
                  result: null,
                },
          );
          window.history.replaceState(null, '', '/play/live');
        } else if (snapshot.phase === 'podium') {
          setLive(null);
          setEnd((current) => current ?? { rank: null });
        } else if (snapshot.phase === 'lobby') {
          setLive(null);
          setEnd(null);
          window.history.replaceState(null, '', '/play/lobby');
        }
      });
      listen<QuestionOpenEvent>('question_open', (open) => {
        if (!seated) return; // the resync phone has no live state to drive
        setEnd(null);
        setLive({
          index: open.index,
          revealAt: open.reveal_at,
          answered: 0,
          locked: null,
          error: null,
          revealed: false,
          correct: null,
          result: null,
        });
        window.history.replaceState(null, '', '/play/live');
      });
      listen<AnswerCountEvent>('answer_count', ({ answered }) => {
        setLive((current) => (current ? { ...current, answered } : current));
      });
      listen<RevealEvent>('reveal', (reveal) => {
        if (!seated) return; // the resync phone has no live state to drive
        // The connect-time replay can arrive with no live state at all (a phone
        // (re)connecting during the standings) — rebuild from the event; a
        // reveal for the question already on screen merges into it.
        setLive((current) =>
          current && current.index === reveal.index
            ? { ...current, revealed: true, correct: reveal.correct_choice_id, result: reveal.result ?? null }
            : {
                index: reveal.index,
                revealAt: null,
                answered: 0,
                locked: null,
                error: null,
                revealed: true,
                correct: reveal.correct_choice_id,
                result: reveal.result ?? null,
              },
        );
      });
      listen<PodiumEvent>('podium', (podium) => {
        setLive(null);
        setEnd({ rank: podium.you?.rank ?? null });
      });
    };
    connect();
    return () => {
      clearTimeout(revive);
      source?.close();
    };
  }, [uuid, seated, resync]);

  // E03-REQ-07 — one tap locks optimistically and POSTs exactly once; a refusal
  // unlocks with the server's French message (duplicate, late, foreign choice).
  const answer = useCallback(
    (questionId: number, choiceId: number) => {
      if (submitting.current?.questionId === questionId) return;
      submitting.current = { questionId, choiceId };
      setLive((current) =>
        current && current.locked === null && !current.revealed
          ? { ...current, locked: choiceId, error: null }
          : current,
      );
      void api('/api/answers', {
        method: 'POST',
        body: JSON.stringify({ player_uuid: uuid, question_id: questionId, choice_id: choiceId }),
      }).catch((err) => {
        submitting.current = null;
        setLive((current) =>
          current && current.locked === choiceId
            ? {
                ...current,
                locked: null,
                error: err instanceof Error ? err.message : 'Erreur inattendue.',
              }
            : current,
        );
      });
    },
    [uuid],
  );

  if (state === 'checking') {
    return (
      <main className="page play stub">
        <h1 className="wordmark">LIVIT</h1>
        <p className="empty">Connexion…</p>
      </main>
    );
  }
  // E04-REQ-04 — the end screen owns whatever is under it, seated or not: the
  // reload resync lands here with state 'no-game' and no quiz loaded.
  if (end) {
    return (
      <>
        {reconnecting && (
          <div className="reconnect-overlay" role="status">
            <p>Reconnexion…</p>
            <p>ton score est gardé</p>
          </div>
        )}
        <EndScreen rank={end.rank} me={me} />
      </>
    );
  }
  if (state === 'no-game') {
    return (
      <main className="page play stub">
        <h1 className="wordmark">LIVIT</h1>
        <p className="empty">{error ?? 'Aucune partie n’est ouverte pour l’instant.'}</p>
        <button onClick={() => void boot()}>Réessayer</button>
      </main>
    );
  }
  if (state === 'lobby' && me && quiz) {
    const question = live ? quiz.questions[live.index - 1] : undefined;
    return (
      <>
        {reconnecting && (
          <div className="reconnect-overlay" role="status">
            <p>Reconnexion…</p>
            <p>ton score est gardé</p>
          </div>
        )}
        {live && question ? (
          <LiveQuestion
            quiz={quiz}
            question={question}
            live={live}
            total={players.length}
            onAnswer={answer}
          />
        ) : (
          <Lobby uuid={uuid} me={me} quiz={quiz} players={players} />
        )}
      </>
    );
  }
  return (
    <JoinScreen
      uuid={uuid}
      quiz={quiz}
      error={error}
      onJoined={(participant) => {
        setMe(participant);
        setState('lobby');
        // The lobby is /play/lobby in the IA — replaceState keeps back from
        // re-serving the join form; a reload re-checks the game (restore: S3).
        window.history.replaceState(null, '', '/play/lobby');
      }}
      onError={setError}
      onNoGame={() => {
        setState('no-game');
        setQuiz(null);
      }}
    />
  );
}

/** E02-REQ-03 — name + one avatar tap + « C'est parti » = seated, one pass. */
function JoinScreen({
  uuid,
  quiz,
  error,
  onJoined,
  onError,
  onNoGame,
}: {
  uuid: string;
  quiz: PreloadQuiz | null;
  error: string | null;
  onJoined: (participant: ParticipantView) => void;
  onError: (message: string | null) => void;
  onNoGame: () => void;
}): ReactNode {
  const [name, setName] = useState('');
  const [avatarId, setAvatarId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const join = async (event: FormEvent) => {
    event.preventDefault();
    if (avatarId === null) return;
    setBusy(true);
    onError(null);
    try {
      const participant = await api<ParticipantView>('/api/join', {
        method: 'POST',
        body: JSON.stringify({ player_uuid: uuid, name: name.trim(), avatar_id: avatarId }),
      });
      onJoined(participant);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur inattendue.');
      // The game closed while typing — back to the French no-game screen.
      if ((err as { code?: string }).code === 'NO_OPEN_GAME') onNoGame();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page play">
      <header className="play-head">
        <h1 className="wordmark">LIVIT</h1>
        {quiz && <p className="tagline">Quiz : {quiz.name}</p>}
      </header>
      <form className="join-card" onSubmit={join}>
        <label className="field-label" htmlFor="player-name">Ton pseudo</label>
        <input
          id="player-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ton pseudo…"
          maxLength={20}
          autoComplete="off"
          required
        />
        <p className="field-label">Choisis ton avatar</p>
        <div className="avatar-grid" role="group" aria-label="Avatar">
          {Array.from({ length: AVATAR_COUNT }, (_, i) => {
            const id = i + 1;
            return (
              <button
                type="button"
                key={id}
                className={`avatar-choice${avatarId === id ? ' on' : ''}`}
                onClick={() => setAvatarId(id)}
                aria-pressed={avatarId === id}
                aria-label={`Avatar ${id}`}
              >
                <img src={avatarUrl(id)} alt="" />
              </button>
            );
          })}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy || name.trim().length === 0 || avatarId === null}>
          C’est parti
        </button>
      </form>
    </main>
  );
}

/**
 * The lobby (E02-REQ-06..09): roster fed by the stream owner (PlayApp), INV-1
 * preload — every question image (one retry each) plus all 12 avatars — then
 * the ready report. The badge is never faked by a timer.
 */
function Lobby({
  uuid,
  me,
  quiz,
  players,
}: {
  uuid: string;
  me: ParticipantView;
  quiz: PreloadQuiz;
  players: RosterEvent['players'];
}): ReactNode {
  const [myReady, setMyReady] = useState(me.ready);

  useEffect(() => {
    let cancelled = false;
    // One retry per image (epic decision): one bad asset cannot deadlock the lobby.
    const loadImage = (url: string) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        let tries = 0;
        img.onload = () => resolve();
        img.onerror = () => {
          tries += 1;
          if (tries < 2) img.src = url;
          else resolve();
        };
        img.src = url;
      });
    const photos = quiz.questions
      .filter((q) => q.photo_url !== null)
      .map((q) => loadImage(q.photo_url as string));
    // Photo-less questions render the inline LIVIT logo — nothing to fetch.
    const avatars = Array.from({ length: AVATAR_COUNT }, (_, i) => loadImage(avatarUrl(i + 1)));
    void Promise.allSettled([...photos, ...avatars]).then(() => {
      if (cancelled) return;
      void api('/api/players/me/ready', {
        method: 'POST',
        body: JSON.stringify({ player_uuid: uuid }),
      })
        .then(() => setMyReady(true))
        .catch(() => {
          // Stays « En attente… » — the honest state; the roster follows the server.
        });
    });
    return () => {
      cancelled = true;
    };
  }, [quiz, uuid]);

  return (
    <main className="page play">
      <header className="play-head">
        <h1 className="wordmark">LIVIT</h1>
        <p className="tagline">{quiz.name}</p>
      </header>
      <ul className="roster">
        {players.map((player, index) => {
          // The roster payload carries no uuid (contract); match my row by
          // name + avatar and let my own ready call drive my badge.
          const isMe = player.name === me.name && player.avatar_id === me.avatar_id;
          const ready = isMe ? myReady : player.ready;
          return (
            <li key={index} className="roster-row">
              <img className="avatar-chip" src={avatarUrl(player.avatar_id)} alt="" />
              <span className="roster-name">{player.name}</span>
              <span className={`badge${ready ? ' ready' : ''}`}>{ready ? 'Prêt' : 'En attente…'}</span>
            </li>
          );
        })}
      </ul>
      {players.length === 0 && (
        <div className="empty lobby-empty">
          <LivitLogo />
          <p>En attente des joueurs…</p>
        </div>
      )}
    </main>
  );
}

/**
 * The live question (E03): photo or LIVIT logo, text, the four neon tiles.
 * One tap locks instantly with « Réponse enregistrée » (no confirm dialog, no
 * resubmit); the reveal highlights the correct tile and shows the personal
 * result — « 2e — 912 pts » — or « Pas de réponse — 0 pt ».
 */
function LiveQuestion({
  quiz,
  question,
  live,
  total,
  onAnswer,
}: {
  quiz: PreloadQuiz;
  question: PreloadQuestion;
  live: LiveState;
  total: number;
  onAnswer: (questionId: number, choiceId: number) => void;
}): ReactNode {
  const [now, setNow] = useState(() => Date.now());
  // The phone countdown is display only (E03-REQ-05): 250 ms tick like the
  // host screen; absent on a mid-question reconnect (no revealAt in the snapshot).
  useEffect(() => {
    if (!live.revealAt || live.revealed) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [live.revealAt, live.revealed]);

  const remainingMs = live.revealAt && !live.revealed ? Date.parse(live.revealAt) - now : null;
  const seconds = remainingMs === null ? null : Math.max(0, Math.ceil(remainingMs / 1000));
  const countLabel =
    total > 0
      ? `${live.answered}/${total} ont répondu`
      : `${live.answered} réponse${live.answered > 1 ? 's' : ''}`;
  return (
    <main className="page play live-play">
      <header className="play-head">
        <h1 className="wordmark">LIVIT</h1>
        <p className="tagline">
          Question {live.index} / {quiz.questions.length}
        </p>
      </header>
      <div className="photo-frame play-photo">
        {question.photo_url ? <img src={question.photo_url} alt="" /> : <LivitLogo />}
      </div>
      <p className={`q-display live-question${question.text.length > 25 ? ' long' : ''}`}>
        {question.text}
      </p>
      <div className="tiles play-tiles">
        {question.choices.map((choice, i) => {
          const isLocked = live.locked === choice.id;
          const isCorrect = live.revealed && live.correct === choice.id;
          const dimmed = live.revealed && live.correct !== null && !isCorrect;
          return (
            <button
              key={choice.id}
              type="button"
              className={`tile tile-${i + 1}${isLocked ? ' locked' : ''}${isCorrect ? ' correct' : ''}${dimmed ? ' dim' : ''}`}
              disabled={live.locked !== null || live.revealed}
              onClick={() => onAnswer(question.id, choice.id)}
            >
              <span aria-hidden="true">{SHAPES[i]}</span>
              <span>{choice.text}</span>
            </button>
          );
        })}
      </div>
      {seconds !== null && (
        <div
          className={`timer-ring${seconds <= 5 ? ' orange' : ''}`}
          role="timer"
          aria-label={`Temps restant : ${seconds} secondes`}
        >
          {seconds}
        </div>
      )}
      {live.error && (
        <p className="error" role="alert">
          {live.error}
        </p>
      )}
      {live.revealed ? (
        <div className={`result-banner ${live.result ? (live.result.correct ? 'ok' : 'ko') : 'miss'}`}>
          {live.result
            ? live.result.correct
              ? `${ord(live.result.position ?? 0)} — ${points(live.result.points)}`
              : 'Raté — 0 pt'
            : 'Pas de réponse — 0 pt'}
        </div>
      ) : live.locked !== null ? (
        <p className="answer-note ok">Réponse enregistrée</p>
      ) : (
        <p className="answer-note">{countLabel}</p>
      )}
    </main>
  );
}

/**
 * End of quiz (E04-REQ-04) — the personal rank and the one-tap road to the
 * recap: the localStorage uuid keys /play/recap, nothing to retype (INV-5).
 * SPA navigation — App's usePathNav re-reads the path on popstate.
 */
function EndScreen({ rank, me }: { rank: number | null; me: ParticipantView | null }): ReactNode {
  const goRecap = () => {
    window.history.pushState(null, '', '/play/recap');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  return (
    <main className="page play stub">
      <h1 className="wordmark">LIVIT</h1>
      {me && (
        <p className="end-identity">
          <img className="avatar-chip" src={avatarUrl(me.avatar_id)} alt="" />
          <span className="name">{me.name}</span>
        </p>
      )}
      <p className="end-rank">
        {rank === 1 ? 'Tu as gagné !' : rank !== null ? `Tu termines ${ord(rank)} !` : 'C’est fini !'}
      </p>
      <p className="empty">Bravo à tous !</p>
      <button className="primary" onClick={goRecap}>
        Voir mon récap
      </button>
      <button
        className="secondary"
        onClick={() => {
          window.history.pushState(null, '', '/play/standings');
          window.dispatchEvent(new PopStateEvent('popstate'));
        }}
      >
        Voir le classement complet
      </button>
    </main>
  );
}
