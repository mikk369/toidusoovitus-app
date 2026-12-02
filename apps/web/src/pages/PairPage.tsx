import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Recipe, type PairStatus } from '../api.js';

type Phase = 'lobby' | 'swiping' | 'results';

export function PairPage() {
  const [phase, setPhase] = useState<Phase>('lobby');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [displayCode, setDisplayCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  const [status, setStatus] = useState<PairStatus | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => () => stopPolling(), []);

  const loadRecipes = async (sid: string) => {
    const data = await api.pairRecipes(sid);
    setRecipes(data.recipes);
    const swipedSet = new Set(data.swipedIds);
    const firstUnswiped = data.recipes.findIndex((r) => !swipedSet.has(r.id));
    setCurrentIndex(firstUnswiped >= 0 ? firstUnswiped : data.recipes.length);
  };

  const createSession = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.pairCreate();
      setSessionId(result.sessionId);
      setDisplayCode(result.code);
      // Poll for partner to join
      pollRef.current = setInterval(async () => {
        try {
          const s = await api.pairStatus(result.sessionId);
          if (s.status === 'active' || s.status === 'done') {
            stopPolling();
            await loadRecipes(result.sessionId);
            setPhase('swiping');
          }
        } catch {
          // ignore poll errors
        }
      }, 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const joinSession = async () => {
    if (code.length !== 6) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.pairJoin(code);
      setSessionId(result.sessionId);
      await loadRecipes(result.sessionId);
      setPhase('swiping');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const swipe = async (liked: boolean) => {
    if (!sessionId || currentIndex >= recipes.length) return;
    const recipe = recipes[currentIndex];
    setLoading(true);
    try {
      await api.pairSwipe(sessionId, recipe.id, liked);
      const nextIndex = currentIndex + 1;
      setCurrentIndex(nextIndex);
      if (nextIndex >= recipes.length) {
        await checkResults();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const checkResults = useCallback(async () => {
    if (!sessionId) return;
    try {
      const s = await api.pairStatus(sessionId);
      setStatus(s);
      setPhase('results');
    } catch (err) {
      setError((err as Error).message);
    }
  }, [sessionId]);

  const resetSession = () => {
    stopPolling();
    setPhase('lobby');
    setSessionId(null);
    setDisplayCode(null);
    setStatus(null);
    setCode('');
    setError(null);
  };

  // LOBBY
  if (phase === 'lobby') {
    return (
      <div className="pair">
        <h2>Paarisvalik</h2>
        <p className="muted">Otsusta koos! Mõlemad swipe'ivad samu retsepte ja näete, mis sobib.</p>

        {error && <p className="status status--error">{error}</p>}

        {displayCode ? (
          <div className="pair__waiting">
            <p>Jaga koodi oma partnerile:</p>
            <div className="pair__code">{displayCode}</div>
            <p className="muted">Ootan liitumist...</p>
          </div>
        ) : (
          <div className="pair__actions">
            <button className="button button--like" onClick={() => void createSession()} disabled={loading}>
              {loading ? 'Loon...' : 'Loo uus seanss'}
            </button>

            <div className="pair__join">
              <p>Või liitu koodiga:</p>
              <div className="pair__join-row">
                <input
                  className="login__input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-kohaline kood"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
                <button className="button button--like" onClick={() => void joinSession()} disabled={loading || code.length !== 6}>
                  Liitu
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // SWIPING
  if (phase === 'swiping') {
    if (currentIndex >= recipes.length) {
      return (
        <div className="pair">
          <p className="status">Oled kõik retseptid läbi vaadanud!</p>
          <p className="muted">Ootan partnerit...</p>
          <button className="button" onClick={() => void checkResults()}>Vaata tulemusi</button>
        </div>
      );
    }

    const recipe = recipes[currentIndex];
    return (
      <div className="pair">
        <div className="pair__progress">{currentIndex + 1} / {recipes.length}</div>

        <div className="pair__card">
          {recipe.imageUrl && (
            <div className="pair__image" style={{ backgroundImage: `url(${recipe.imageUrl})` }} />
          )}
          <h3>{recipe.title}</h3>
          <div className="chips">
            {[recipe.cuisine, recipe.mainIngredient, recipe.difficulty]
              .filter(Boolean)
              .map((chip) => (
                <span className="chip" key={chip!}>{chip}</span>
              ))}
          </div>
        </div>

        <div className="pair__swipe-actions">
          <button className="button button--dislike pair__swipe-btn" onClick={() => void swipe(false)} disabled={loading}>
            ✕
          </button>
          <button className="button button--like pair__swipe-btn" onClick={() => void swipe(true)} disabled={loading}>
            ♥
          </button>
        </div>
      </div>
    );
  }

  // RESULTS
  return (
    <div className="pair">
      <h2>Tulemused</h2>
      {!status ? (
        <p className="status">Laen...</p>
      ) : status.matches.length > 0 ? (
        <>
          <p className="pair__match-text">See on match! Teile mõlemale meeldisid:</p>
          <ul className="pair__matches">
            {status.matches.map((recipe) => (
              <li key={recipe.id} className="pair__match-item">
                {recipe.imageUrl && (
                  <div className="pair__match-image" style={{ backgroundImage: `url(${recipe.imageUrl})` }} />
                )}
                <div>
                  <a href={recipe.sourceUrl} target="_blank" rel="noreferrer">
                    {recipe.title}
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="status">Kahjuks matche ei leidnud. Proovi uuesti!</p>
      )}

      <div className="pair__status-info">
        <p className="muted">
          {status && (
            <>
              Sina: {status.isUser1 ? status.user1Swiped : status.user2Swiped} / {status.totalRecipes}
              {' · '}
              Partner: {status.isUser1 ? status.user2Swiped : status.user1Swiped} / {status.totalRecipes}
            </>
          )}
        </p>
      </div>

      <button className="button" onClick={resetSession}>Uus seanss</button>
    </div>
  );
}
