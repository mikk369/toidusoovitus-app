import { useCallback, useEffect, useState } from 'react';
import { api, type Recipe } from '../api.js';

const COLORS = [
  '#e07bb4', '#2f8f5b', '#c2483c', '#5b8fd4', '#d4a35b',
  '#8f5bd4', '#5bd4a3', '#d45b5b', '#5bb8d4', '#b8d45b',
  '#d45bb8', '#5bd4d4',
];

export function WheelPage() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [winner, setWinner] = useState<Recipe | null>(null);
  const [loading, setLoading] = useState(true);

  const loadRecipes = useCallback(async () => {
    setLoading(true);
    setWinner(null);
    try {
      setRecipes(await api.randomRecipes(8));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadRecipes(); }, [loadRecipes]);

  const spin = () => {
    if (spinning || recipes.length === 0) return;
    setSpinning(true);
    setWinner(null);
    const extraSpins = 5 + Math.random() * 5; // 5-10 full rotations
    const winnerIndex = Math.floor(Math.random() * recipes.length);
    const segmentAngle = 360 / recipes.length;
    const targetAngle = 360 - (winnerIndex * segmentAngle + segmentAngle / 2);
    const newRotation = rotation + extraSpins * 360 + targetAngle;
    setRotation(newRotation);
    setTimeout(() => {
      setSpinning(false);
      setWinner(recipes[winnerIndex]);
    }, 4000);
  };

  if (loading) return <p className="status">Laen retsepte...</p>;
  if (recipes.length === 0) return <p className="status">Retsepte ei leitud.</p>;

  const segmentAngle = 360 / recipes.length;

  return (
    <div className="wheel-page">
      <div className="wheel-container">
        <div className="wheel-pointer" aria-hidden="true">&#9660;</div>
        <div
          className="wheel"
          style={{
            transform: `rotate(${rotation}deg)`,
            transition: spinning ? 'transform 4s cubic-bezier(0.17, 0.67, 0.12, 0.99)' : 'none',
          }}
        >
          {recipes.map((recipe, i) => (
            <div
              key={recipe.id}
              className="wheel__segment"
              style={{
                transform: `rotate(${i * segmentAngle}deg) skewY(-${90 - segmentAngle}deg)`,
                backgroundColor: COLORS[i % COLORS.length],
              }}
            >
              <span
                className="wheel__label"
                style={{
                  transform: `skewY(${90 - segmentAngle}deg) rotate(${segmentAngle / 2}deg)`,
                }}
              >
                {recipe.title.length > 20 ? recipe.title.slice(0, 18) + '\u2026' : recipe.title}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="wheel-controls">
        <button className="button button--like" disabled={spinning} onClick={spin}>
          {spinning ? 'Keerleb...' : 'Keeruta!'}
        </button>
        <button className="button button--ghost" disabled={spinning} onClick={() => void loadRecipes()}>
          Uued retseptid
        </button>
      </div>

      {winner && (
        <div className="wheel-result">
          <h2>T&auml;nane valik:</h2>
          <a href={winner.sourceUrl} target="_blank" rel="noreferrer" className="wheel-result__title">
            {winner.title}
          </a>
          {winner.imageUrl && (
            <div className="wheel-result__image" style={{ backgroundImage: `url(${winner.imageUrl})` }} />
          )}
        </div>
      )}
    </div>
  );
}
