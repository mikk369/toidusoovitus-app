import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Profile, type Reason } from '../api.js';

function TasteChart({ items, color }: { items: Reason[]; color: string }) {
  if (items.length === 0) return <p className="muted">Veel pole piisavalt hinnanguid.</p>;
  const max = Math.max(...items.map((i) => i.weight));
  return (
    <div className="taste-chart">
      {items.map((item) => (
        <div key={item.feature} className="taste-chart__row">
          <span className="taste-chart__label">{item.label}</span>
          <div className="taste-chart__bar-bg">
            <div
              className="taste-chart__bar"
              style={{
                width: `${(item.weight / max) * 100}%`,
                backgroundColor: color,
              }}
            />
          </div>
          <span className="taste-chart__value">{item.weight.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

function VarietySlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const percent = Math.round(value * 100);
  return (
    <div className="variety-slider">
      <div className="variety-slider__header">
        <span>Tuttav maitse</span>
        <span>Avastamine</span>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        value={percent}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="variety-slider__input"
        aria-label="Avastamisjanu"
      />
      <p className="variety-slider__label">
        {percent < 20 ? 'Peamiselt tuttavad maitsed' :
         percent < 40 ? 'Valdavalt tuttavad, natuke uut' :
         percent < 60 ? 'Tasakaalus' :
         percent < 80 ? 'Pigem uued maitsed' :
         'Peamiselt avastamine'}
      </p>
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

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exploreRate, setExploreRate] = useState(0.175);

  useEffect(() => {
    api.profile().then((p) => {
      setProfile(p);
      setExploreRate(p.exploreRate);
    }).catch((err: Error) => setError(err.message));
  }, []);

  const saveExploreRate = (value: number) => {
    setExploreRate(value);
    api.updateProfile({ exploreRate: value }).catch(() => undefined);
  };

  if (error) return <p className="status status--error">{error}</p>;
  if (!profile) return <p className="status">Laen...</p>;

  return (
    <div className="profile">
      <div className="stats">
        <Stat label="Retsepte andmebaasis" value={profile.stats.recipes} />
        <Stat label="Hinnanguid" value={profile.stats.ratings} />
        <Stat label="Meeldis" value={profile.stats.likes} />
        <Stat label="Ei meeldinud" value={profile.stats.dislikes} />
      </div>
      <Link to="/stats" className="link-button" style={{ display: 'block', marginTop: '12px' }}>
        Üksikasjalik statistika →
      </Link>

      <section>
        <h2>Avastamisjanu</h2>
        <VarietySlider value={exploreRate} onChange={saveExploreRate} />
      </section>

      <section>
        <h2>Mis sulle meeldib</h2>
        <TasteChart items={profile.liked} color="var(--good)" />
      </section>

      <section>
        <h2>Mida väldid</h2>
        <TasteChart items={profile.disliked} color="var(--bad)" />
      </section>
    </div>
  );
}
