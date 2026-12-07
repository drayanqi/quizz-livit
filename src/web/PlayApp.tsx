import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { api } from './api.ts';
import { getOrCreatePlayerUuid } from './identity.ts';
import { AVATAR_COUNT, avatarUrl, type ParticipantView, type PlayerMe, type PreloadQuiz, type RosterEvent } from '../shared/types.ts';
import { LivitLogo } from './LivitLogo.tsx';

/**
 * The play surface (E02): /play is the join screen, /play/lobby the lobby —
 * one flow, no second screen (E02-REQ-03). French only, tutoiement (INV-6),
 * 360–430px paddle (INV-7).
 */
export function PlayApp(): ReactNode {
  const uuid = useMemo(() => getOrCreatePlayerUuid(window.localStorage), []);
  const [state, setState] = useState<'checking' | 'no-game' | 'join' | 'lobby'>('checking');
  const [quiz, setQuiz] = useState<PreloadQuiz | null>(null);
  const [me, setMe] = useState<ParticipantView | null>(null);
  const [error, setError] = useState<string | null>(null);

  // E02-REQ-05 / E02-REQ-10 — restore first: a uuid the server knows skips the
  // join form entirely (nothing retyped) and lands back in the lobby. A 404
  // (unknown uuid — wiped DB, new event) is treated as a first visit; a 409 is
  // the French no-game screen (E02-REQ-11).
  const boot = useCallback(async () => {
    setError(null);
    try {
      const restored = await api<PlayerMe>(`/api/players/me?player_uuid=${uuid}`);
      setMe(restored);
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

  if (state === 'checking') {
    return (
      <main className="page play stub">
        <h1 className="wordmark">LIVIT</h1>
        <p className="empty">Connexion…</p>
      </main>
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
    return <Lobby uuid={uuid} me={me} quiz={quiz} />;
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
 * The lobby (E02-REQ-06..09): roster fed by the SSE stream, INV-1 preload —
 * every question image (one retry each) plus all 12 avatars — then the ready
 * report. The badge is never faked by a timer.
 */
function Lobby({ uuid, me, quiz }: { uuid: string; me: ParticipantView; quiz: PreloadQuiz }): ReactNode {
  const [players, setPlayers] = useState<RosterEvent['players']>([]);
  const [myReady, setMyReady] = useState(me.ready);

  useEffect(() => {
    const source = new EventSource(`/api/stream?player=${uuid}`);
    source.addEventListener('roster', (event) => {
      const data = JSON.parse((event as MessageEvent).data) as RosterEvent;
      setPlayers(data.players);
    });
    // EventSource reconnects by itself (AD-3); the stream re-sends the roster
    // on every connection, so nothing to replay here.
    return () => source.close();
  }, [uuid]);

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
