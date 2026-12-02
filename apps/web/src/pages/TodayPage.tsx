import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Recommendation, type PopularEntry } from '../api.js';
import { RecipeCard, RecipeMeta } from '../components/RecipeCard.js';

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

function PopularCarousel({ items }: { items: PopularEntry[] }) {
  if (items.length === 0) return null;
  return (
    <section className="section">
      <h2 className="section__title">Populaarsed retseptid</h2>
      <div className="carousel">
        {items.map((entry) => (
          <a
            key={entry.recipe.id}
            className="carousel__item"
            href={entry.recipe.sourceUrl}
            target="_blank"
            rel="noreferrer"
          >
            {entry.recipe.imageUrl && (
              <div
                className="carousel__image"
                style={{ backgroundImage: `url(${entry.recipe.imageUrl})` }}
              />
            )}
            <div className="carousel__body">
              <span className="carousel__title">{entry.recipe.title}</span>
              <span className="carousel__likes">{entry.likes} meeldimist</span>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}

export function TodayPage() {
  const [data, setData] = useState<Recommendation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showReasons, setShowReasons] = useState(false);
  const [popular, setPopular] = useState<PopularEntry[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [favIds, setFavIds] = useState<Set<string>>(new Set());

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
    api.popular().then((res) => setPopular(res.recipes)).catch(() => undefined);
    api.favoriteIds().then((ids) => setFavIds(new Set(ids))).catch(() => undefined);
  }, [load]);

  const toggleFav = async (recipeId: string) => {
    if (favIds.has(recipeId)) {
      await api.removeFavorite(recipeId);
      setFavIds((prev) => { const next = new Set(prev); next.delete(recipeId); return next; });
    } else {
      await api.addFavorite(recipeId);
      setFavIds((prev) => new Set(prev).add(recipeId));
    }
  };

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

  const discover = async () => {
    setDiscovering(true);
    setError(null);
    try {
      const result = await api.discover();
      setData(result);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDiscovering(false);
    }
  };

  if (loading && !data) return <p className="status">Laen soovitust...</p>;

  if (error && !data) {
    return (
      <div className="status status--error">
        <p>{error}</p>
        <button className="button" onClick={() => void load(true)}>
          Proovi uuesti
        </button>
      </div>
    );
  }

  return (
    <>
      <PopularCarousel items={popular} />

      {error && <p className="status status--error">{error}</p>}

      {data && (
        <>
          {data.explore && (
            <p className="banner">
              Avastamise soovitus — midagi sinu tavapärasest maitsest väljaspoolt.
            </p>
          )}

          <RecipeCard recipe={data.recipe} isFavorite={favIds.has(data.recipe.id)} onToggleFavorite={() => void toggleFav(data.recipe.id)}>
            <div className="actions">
              <button className="button button--like" disabled={loading} onClick={() => void rate(true)}>
                Meeldib
              </button>
              <button className="button button--dislike" disabled={loading} onClick={() => void rate(false)}>
                Ei meeldi
              </button>
              <button className="button button--ghost" disabled={loading} onClick={() => void load(true)}>
                Näita muud
              </button>
            </div>

            <div className="actions actions--secondary">
              <button className="button button--ghost" disabled={discovering} onClick={() => void discover()}>
                {discovering ? 'Otsin...' : 'Proovi midagi uut'}
              </button>
              <Link to="/wheel" className="button button--ghost" style={{ textAlign: 'center', textDecoration: 'none' }}>
                Keeruta ratast
              </Link>
            </div>

            {data.recipe.instructions && (
              <Link
                to={`/cook/${data.recipe.id}`}
                className="button button--ghost"
                style={{ textAlign: 'center', textDecoration: 'none', display: 'block', marginTop: '8px' }}
              >
                Valmista samm-sammult
              </Link>
            )}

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
      )}
    </>
  );
}
