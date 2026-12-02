import { useEffect, useState } from 'react';
import { api, type FavoriteEntry } from '../api.js';
import { RecipeMeta } from '../components/RecipeCard.js';

export function FavoritesPage() {
  const [entries, setEntries] = useState<FavoriteEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.favorites().then(setEntries).catch((err: Error) => setError(err.message));
  }, []);

  const remove = async (recipeId: string) => {
    await api.removeFavorite(recipeId);
    setEntries((prev) => prev ? prev.filter((e) => e.recipe.id !== recipeId) : prev);
  };

  if (error) return <p className="status status--error">{error}</p>;
  if (!entries) return <p className="status">Laen...</p>;
  if (entries.length === 0) return <p className="status">Lemmikuid pole veel. Lisa retsepte sudamega!</p>;

  return (
    <ul className="history">
      {entries.map((entry) => (
        <li key={entry.id} className="history__item">
          <button
            className="favorite-btn favorite-btn--active"
            onClick={() => void remove(entry.recipe.id)}
            aria-label="Eemalda lemmikutest"
          >
            &#9829;
          </button>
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
