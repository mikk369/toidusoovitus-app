import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api, type Recipe } from '../api.js';

export function CookPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [step, setStep] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const touchStartX = useRef(0);

  // Load recipe
  useEffect(() => {
    if (!id) return;
    api
      .recipe(id)
      .then(setRecipe)
      .catch((err: Error) => setError(err.message));
  }, [id]);

  // Wake Lock — keep screen on while cooking
  useEffect(() => {
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator) {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        }
      } catch {
        // Wake lock not supported or denied — silently ignore
      }
    };
    void requestWakeLock();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void wakeLockRef.current?.release().catch(() => undefined);
    };
  }, []);

  if (error) {
    return (
      <div className="cook">
        <p className="status status--error">{error}</p>
      </div>
    );
  }

  if (!recipe) {
    return (
      <div className="cook">
        <p className="status">Laen retsepti...</p>
      </div>
    );
  }

  const steps = (recipe.instructions ?? '')
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (steps.length === 0) {
    return (
      <div className="cook">
        <p className="status">Sellel retseptil pole valmistamisjuhiseid.</p>
        <button className="button" onClick={() => navigate(-1)}>
          Tagasi
        </button>
      </div>
    );
  }

  const showIngredients = step === -1;
  const isFirst = step === 0;
  const isLast = step === steps.length - 1;

  const prev = () => setStep((s) => Math.max(-1, s - 1));
  const next = () => {
    if (isLast) return;
    setStep((s) => s + 1);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const diff = touchStartX.current - e.changedTouches[0].clientX;
    if (diff > 60) next();
    if (diff < -60) prev();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft') prev();
    if (e.key === 'Escape') navigate(-1);
  };

  return (
    <div
      className="cook"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onKeyDown={onKeyDown}
      tabIndex={0}
      role="dialog"
      aria-label="Samm-sammuline valmistamine"
    >
      <div className="cook__header">
        <button
          className="cook__close"
          onClick={() => navigate(-1)}
          aria-label="Sulge valmistamisvaade"
        >
          &#x2715;
        </button>
        <h1 className="cook__title">{recipe.title}</h1>
        <span className="cook__progress">
          {showIngredients ? 'Koostisosad' : `${step + 1} / ${steps.length}`}
        </span>
      </div>

      <div className="cook__body">
        {showIngredients ? (
          <ul className="cook__ingredients">
            {recipe.ingredients.map((ing, i) => (
              <li key={i}>{ing}</li>
            ))}
          </ul>
        ) : (
          <p className="cook__step">{steps[step]}</p>
        )}
      </div>

      <div className="cook__progress-bar" role="progressbar" aria-valuenow={showIngredients ? 0 : step + 1} aria-valuemin={0} aria-valuemax={steps.length}>
        <div
          className="cook__progress-fill"
          style={{ width: `${showIngredients ? 0 : ((step + 1) / steps.length) * 100}%` }}
        />
      </div>

      <div className="cook__nav">
        {showIngredients ? (
          <button className="button button--like cook__nav-btn" onClick={() => setStep(0)}>
            Alusta valmistamist
          </button>
        ) : (
          <>
            <button className="button cook__nav-btn" onClick={prev} disabled={isFirst && step === 0}>
              &larr; Eelmine
            </button>
            {isLast ? (
              <button className="button button--like cook__nav-btn" onClick={() => navigate(-1)}>
                Valmis!
              </button>
            ) : (
              <button className="button button--like cook__nav-btn" onClick={next}>
                J&auml;rgmine &rarr;
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
