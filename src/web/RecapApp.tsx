import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { avatarUrl, type RecapPayload, type RecapQuestion } from '../shared/types.ts';
import { api } from './api.ts';
import { getOrCreatePlayerUuid } from './identity.ts';
import { LivitLogo } from './LivitLogo.tsx';

/** French ordinal of an arrival position: 1er, 2e, 3e… (same as the live reveal). */
const ord = (position: number): string => (position === 1 ? '1er' : `${position}e`);

/** fr-FR thousands — « 1 493 pts » like EXPERIENCE's podium line. */
const points = (score: number): string => `${score.toLocaleString('fr-FR')} pt${score > 1 ? 's' : ''}`;

/** The card's result line — the reveal triad, replayed from the recorded answers. */
const resultLine = (q: RecapQuestion): string => {
  if (!q.answered) return 'Pas de réponse — 0 pt';
  // No rank without a correct answer (Hugo, 2026-12-07) — a wrong tap is 0 pt.
  // Points ride the same line as the live reveal does (« 2e — 912 pts »).
  return q.correct
    ? `Bonne réponse — ${ord(q.position_rank ?? 0)} — ${points(q.points)}`
    : 'Raté — 0 pt';
};

/**
 * The recap screen (E04): no stream, no live state — one fetch on mount keyed
 * by the localStorage uuid (INV-5 seam with E02's restore, nothing retyped).
 * French, tutoiement (INV-6), the 360–430px paddle (INV-7); a reload keeps it.
 */
export function RecapApp({ mode = 'recap' }: { mode?: 'recap' | 'standings' }): ReactNode {
  const uuid = useMemo(() => getOrCreatePlayerUuid(window.localStorage), []);
  const [state, setState] = useState<'loading' | 'ready' | 'not-found' | 'error'>('loading');
  const [recap, setRecap] = useState<RecapPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** SPA navigation — App's usePathNav re-reads the path on popstate. */
  const go = (path: string) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  useEffect(() => {
    let cancelled = false;
    api<RecapPayload>(`/api/recap?player_uuid=${uuid}`)
      .then((payload) => {
        if (cancelled) return;
        setRecap(payload);
        setState('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Erreur inattendue.');
        setState((err as { code?: string }).code === 'NOT_FOUND' ? 'not-found' : 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [uuid]);

  if (state !== 'ready' || !recap) {
    return (
      <main className="page play stub">
        <h1 className="wordmark">LIVIT</h1>
        <p className="empty">
          {state === 'loading'
            ? 'Connexion…'
            : state === 'not-found'
              ? 'Aucune partie pour ce joueur — rejoins la prochaine !'
              : (error ?? 'Erreur inattendue.')}
        </p>
      </main>
    );
  }
  return (
    <main className="page play">
      <header className="play-head">
        <h1 className="wordmark">LIVIT</h1>
        <p className="tagline">{recap.quiz.name}</p>
      </header>
      {mode === 'standings' ? (
        <>
          <h2 className="standings-title">Classement complet</h2>
          <ol className="standings-full">
            {recap.standings.map((row) => (
              <li key={row.rank} className={row.rank === recap.rank ? 'me' : ''}>
                <span className="rank">{row.rank}</span>
                <img className="avatar-chip" src={avatarUrl(row.avatar_id)} alt="" />
                <span className="name">{row.name}</span>
                <span className="pts">{points(row.score)}</span>
              </li>
            ))}
          </ol>
          <button className="secondary" onClick={() => go('/play/recap')}>
            Voir mon récap
          </button>
        </>
      ) : (
        <>
          <p className="recap-summary">
            Tu termines {ord(recap.rank)} — {points(recap.score)}
          </p>
          <ul className="recap-list">
            {recap.questions.map((q) => (
              <li key={q.question_id} className="recap-card">
                <div className="photo-frame recap-photo">
                  {q.photo_url ? <img src={q.photo_url} alt="" /> : <LivitLogo />}
                </div>
                <p className="q-display">{q.text}</p>
                <p className={`recap-result ${q.answered ? (q.correct ? 'ok' : 'ko') : 'miss'}`}>
                  {resultLine(q)}
                </p>
              </li>
            ))}
          </ul>
          <button className="secondary" onClick={() => go('/play/standings')}>
            Voir le classement complet
          </button>
        </>
      )}
    </main>
  );
}
