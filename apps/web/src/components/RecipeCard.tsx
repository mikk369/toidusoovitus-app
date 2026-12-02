import type { Recipe } from '../api.js';

export function RecipeMeta({ recipe }: { recipe: Recipe }) {
  const chips = [
    recipe.prepTimeMinutes ? `⏱ ${recipe.prepTimeMinutes} min` : null,
    recipe.difficulty,
    recipe.cuisine,
    recipe.mainIngredient,
    ...recipe.lifestyleTags,
  ].filter(Boolean) as string[];

  return (
    <div className="chips">
      {chips.map((chip) => (
        <span className="chip" key={chip}>
          {chip}
        </span>
      ))}
    </div>
  );
}

export function RecipeCard({ recipe, children, isFavorite, onToggleFavorite }: {
  recipe: Recipe;
  children?: React.ReactNode;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
}) {
  return (
    <article className="card">
      {recipe.imageUrl && (
        <div className="card__image" style={{ backgroundImage: `url(${recipe.imageUrl})` }} role="presentation" />
      )}
      <div className="card__body">
        <h2>
          {recipe.title}
          {onToggleFavorite && (
            <button
              className={`favorite-btn${isFavorite ? ' favorite-btn--active' : ''}`}
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Eemalda lemmikutest' : 'Lisa lemmikuks'}
            >
              {isFavorite ? '\u2665' : '\u2661'}
            </button>
          )}
        </h2>
        <RecipeMeta recipe={recipe} />

        {recipe.ingredients.length > 0 && (
          <section>
            <h3>Koostisained</h3>
            <ul className="ingredients">
              {recipe.ingredients.map((ingredient, index) => (
                <li key={`${ingredient}-${index}`}>{ingredient}</li>
              ))}
            </ul>
          </section>
        )}

        {recipe.instructions && (
          <section>
            <h3>Valmistamine</h3>
            <ol className="steps">
              {recipe.instructions
                .split(/\n{2,}/)
                .map((step) => step.trim())
                .filter(Boolean)
                .map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
            </ol>
          </section>
        )}

        {children}

        <a className="source" href={recipe.sourceUrl} target="_blank" rel="noreferrer">
          Allikas: {recipe.sourceSite} ↗
        </a>
      </div>
    </article>
  );
}
