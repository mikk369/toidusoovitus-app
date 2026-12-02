import { useEffect, useState } from 'react';
import { api, type Stats } from '../api.js';

export function StatsPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.stats().then(setStats).catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p className="status status--error">{error}</p>;
  if (!stats) return <p className="status">Laen...</p>;

  return (
    <div className="profile">
      <div className="stats">
        <div className="stat"><strong>{stats.totalRated}</strong><span>Hinnatud</span></div>
        <div className="stat"><strong>{stats.likes}</strong><span>Meeldis</span></div>
        <div className="stat"><strong>{stats.dislikes}</strong><span>Ei meeldinud</span></div>
        <div className="stat"><strong>{stats.totalFavorites}</strong><span>Lemmikud</span></div>
        <div className="stat"><strong>{stats.longestStreak}</strong><span>Pikim seeria</span></div>
        <div className="stat"><strong>{stats.activeDays}</strong><span>Aktiivseid p&auml;evi</span></div>
      </div>

      {(stats.favoriteCuisine || stats.favoriteIngredient) && (
        <section className="stats-highlights">
          {stats.favoriteCuisine && (
            <p>Lemmikk&ouml;&ouml;k: <strong>{stats.favoriteCuisine}</strong></p>
          )}
          {stats.favoriteIngredient && (
            <p>Lemmikkoostisosa: <strong>{stats.favoriteIngredient}</strong></p>
          )}
        </section>
      )}

      {stats.cuisineDistribution.length > 0 && (
        <section>
          <h2>K&ouml;&ouml;gid</h2>
          <div className="taste-chart">
            {(() => {
              const max = Math.max(...stats.cuisineDistribution.map((d) => d.count));
              return stats.cuisineDistribution.map((d) => (
                <div key={d.cuisine} className="taste-chart__row">
                  <span className="taste-chart__label">{d.cuisine}</span>
                  <div className="taste-chart__bar-bg">
                    <div
                      className="taste-chart__bar"
                      style={{ width: `${(d.count / max) * 100}%`, backgroundColor: 'var(--accent)' }}
                    />
                  </div>
                  <span className="taste-chart__value">{d.count}</span>
                </div>
              ));
            })()}
          </div>
        </section>
      )}
    </div>
  );
}
