import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, UnauthorizedError, type Profile, type RatingEntry, type Recommendation } from './api.js';
import { RecipeCard, RecipeMeta } from './components/RecipeCard.js';

type Tab = 'today' | 'history' | 'profile';

export function App() {
  const [tab, setTab] = useState<Tab>('today');
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    api
      .me()
      .then(() => setAuthed(true))
      .catch((err: Error) => {
        if (err instanceof UnauthorizedError) return setAuthed(false);
        // Muu viga (nt API maas) — lase äpil sisse, vaated näitavad oma veateate.
        setAuthed(true);
      });

    const onUnauthorized = () => setAuthed(false);
    window.addEventListener('toidu:unauthorized', onUnauthorized);
    return () => window.removeEventListener('toidu:unauthorized', onUnauthorized);
  }, []);

  const logout = async () => {
    await api.logout().catch(() => undefined);
    setAuthed(false);
  };

  if (authed === null) return <p className="status">Kontrollin seanssi…</p>;
  if (!authed) return <LoginView onSuccess={() => setAuthed(true)} />;

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>Mida täna õhtuks?</h1>
          <p className="subtitle">Soovitused õpivad sinu hinnangutest</p>
        </div>
        <nav className="tabs">
          {(
            [
              ['today', 'Tänane'],
              ['history', 'Ajalugu'],
              ['profile', 'Maitse-profiil'],
            ] as [Tab, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              className={tab === value ? 'tab tab--active' : 'tab'}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
          <button className="tab tab--logout" onClick={() => void logout()}>
            Logi välja
          </button>
        </nav>
      </header>

      <main>
        {tab === 'today' && <TodayView />}
        {tab === 'history' && <HistoryView />}
        {tab === 'profile' && <ProfileView />}
      </main>
    </div>
  );
}

function LoginView({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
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
        <p className="subtitle">Sisesta parool, et jätkata.</p>

        <input
          className="login__input"
          type="password"
          value={password}
          autoFocus
          autoComplete="current-password"
          placeholder="Parool"
          onChange={(event) => setPassword(event.target.value)}
        />

        {error && <p className="status status--error">{error}</p>}

        <button className="button button--like" type="submit" disabled={busy || !password}>
          {busy ? 'Kontrollin…' : 'Sisene'}
        </button>
      </form>
    </div>
  );
}

function TodayView() {
  const [data, setData] = useState<Recommendation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showReasons, setShowReasons] = useState(false);

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.recommendation(refresh));
    } catch (err) {
      setError((err as Error).message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const rate = async (liked: boolean) => {
    if (!data) return;
    setLoading(true);
    try {
      await api.rate(data.recipe.id, liked);
      await load(true);
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  };

  if (loading && !data) return <p className="status">Laen soovitust…</p>;

  if (error) {
    return (
      <div className="status status--error">
        <p>{error}</p>
        <button className="button" onClick={() => void load(true)}>
          Proovi uuesti
        </button>
      </div>
    );
  }

  if (!data) return <p className="status">Soovitust ei leitud.</p>;

  return (
    <>
      {data.explore && (
        <p className="banner">
          🎲 Avastamise soovitus — midagi sinu tavapärasest maitsest väljaspoolt.
        </p>
      )}

      <RecipeCard recipe={data.recipe}>
        <div className="actions">
          <button className="button button--like" disabled={loading} onClick={() => void rate(true)}>
            👍 Meeldib
          </button>
          <button className="button button--dislike" disabled={loading} onClick={() => void rate(false)}>
            👎 Ei meeldi
          </button>
          <button className="button button--ghost" disabled={loading} onClick={() => void load(true)}>
            🔄 Näita muud
          </button>
        </div>

        <button className="link-button" onClick={() => setShowReasons((v) => !v)}>
          {showReasons ? 'Peida' : 'Miks see soovitus?'}
        </button>

        {showReasons && (
          <div className="reasons">
            <p className="reasons__score">
              Skoor <strong>{data.score.toFixed(2)}</strong>
              {data.rank != null && data.poolSize != null && (
                <>
                  {' '}
                  · koht {data.rank} / {data.poolSize}
                </>
              )}
            </p>
            {data.reasons.length === 0 ? (
              <p className="muted">Sellel retseptil pole veel sildistatud tunnuseid.</p>
            ) : (
              <ul>
                {data.reasons.map((reason) => (
                  <li key={reason.feature}>
                    <span>{reason.label}</span>
                    <WeightBar value={reason.weight} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </RecipeCard>
    </>
  );
}

function WeightBar({ value }: { value: number }) {
  const percent = Math.round(value * 100);
  const tone = value > 0.55 ? 'good' : value < 0.45 ? 'bad' : 'neutral';
  return (
    <span className="weight">
      <span className={`weight__fill weight__fill--${tone}`} style={{ width: `${percent}%` }} />
      <span className="weight__label">{value.toFixed(2)}</span>
    </span>
  );
}

function HistoryView() {
  const [entries, setEntries] = useState<RatingEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.ratings().then(setEntries).catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p className="status status--error">{error}</p>;
  if (!entries) return <p className="status">Laen…</p>;
  if (entries.length === 0) return <p className="status">Hinnanguid pole veel. Hinda tänast soovitust!</p>;

  return (
    <ul className="history">
      {entries.map((entry) => (
        <li key={entry.id} className="history__item">
          <span className={entry.liked ? 'verdict verdict--like' : 'verdict verdict--dislike'}>
            {entry.liked ? '👍' : '👎'}
          </span>
          <div>
            <a href={entry.recipe.sourceUrl} target="_blank" rel="noreferrer">
              {entry.recipe.title}
            </a>
            <RecipeMeta recipe={entry.recipe} />
          </div>
          <time className="muted">{new Date(entry.createdAt).toLocaleDateString('et-EE')}</time>
        </li>
      ))}
    </ul>
  );
}

function ProfileView() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.profile().then(setProfile).catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p className="status status--error">{error}</p>;
  if (!profile) return <p className="status">Laen…</p>;

  return (
    <div className="profile">
      <div className="stats">
        <Stat label="Retsepte andmebaasis" value={profile.stats.recipes} />
        <Stat label="Hinnanguid" value={profile.stats.ratings} />
        <Stat label="Meeldis" value={profile.stats.likes} />
        <Stat label="Ei meeldinud" value={profile.stats.dislikes} />
      </div>

      <section>
        <h2>Mis sulle meeldib</h2>
        {profile.liked.length === 0 ? (
          <p className="muted">Veel pole piisavalt hinnanguid.</p>
        ) : (
          <ul className="weights">
            {profile.liked.map((item) => (
              <li key={item.feature}>
                <span>{item.label}</span>
                <WeightBar value={item.weight} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>Mida väldid</h2>
        {profile.disliked.length === 0 ? (
          <p className="muted">Midagi pole veel miinusesse langenud.</p>
        ) : (
          <ul className="weights">
            {profile.disliked.map((item) => (
              <li key={item.feature}>
                <span>{item.label}</span>
                <WeightBar value={item.weight} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}
