import { useEffect, useState } from 'react';
import { api, type RatingEntry } from '../api.js';
import { RecipeMeta } from '../components/RecipeCard.js';

export function HistoryPage() {
  const [entries, setEntries] = useState<RatingEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.ratings().then(setEntries).catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p className="status status--error">{error}</p>;
  if (!entries) return <p className="status">Laen...</p>;
  if (entries.length === 0) return <p className="status">Hinnanguid pole veel. Hinda tänast soovitust!</p>;

  return (
    <ul className="history">
      {entries.map((entry) => (
        <li key={entry.id} className="history__item">
          <span className={entry.liked ? 'verdict verdict--like' : 'verdict verdict--dislike'}>
            {entry.liked ? '+' : '-'}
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
