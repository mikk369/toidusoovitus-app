import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom';
import { api, UnauthorizedError } from './api.js';
import { LoginPage } from './pages/LoginPage.js';
import { TodayPage } from './pages/TodayPage.js';
import { HistoryPage } from './pages/HistoryPage.js';
import { ProfilePage } from './pages/ProfilePage.js';
import { FavoritesPage } from './pages/FavoritesPage.js';
import { StatsPage } from './pages/StatsPage.js';
import { WheelPage } from './pages/WheelPage.js';
import { CookPage } from './pages/CookPage.js';
import { PairPage } from './pages/PairPage.js';

export function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    api
      .me()
      .then(() => setAuthed(true))
      .catch((err: Error) => {
        if (err instanceof UnauthorizedError) return setAuthed(false);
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

  if (authed === null) return <p className="status">Kontrollin seanssi...</p>;
  if (!authed) return <LoginPage onSuccess={() => setAuthed(true)} />;

  return (
    <BrowserRouter>
      <div className="app">
        <header className="header">
          <div>
            <h1>Mida täna õhtuks?</h1>
            <p className="subtitle">Soovitused õpivad sinu hinnangutest</p>
          </div>
          <nav className="tabs">
            <NavLink to="/" end className={({ isActive }) => isActive ? 'tab tab--active' : 'tab'}>
              Tänane
            </NavLink>
            <NavLink to="/history" className={({ isActive }) => isActive ? 'tab tab--active' : 'tab'}>
              Ajalugu
            </NavLink>
            <NavLink to="/favorites" className={({ isActive }) => isActive ? 'tab tab--active' : 'tab'}>
              Lemmikud
            </NavLink>
            <NavLink to="/pair" className={({ isActive }) => isActive ? 'tab tab--active' : 'tab'}>
              Paarisvalik
            </NavLink>
            <NavLink to="/profile" className={({ isActive }) => isActive ? 'tab tab--active' : 'tab'}>
              Profiil
            </NavLink>
            <button className="tab tab--logout" onClick={() => void logout()}>
              Logi välja
            </button>
          </nav>
        </header>

        <main>
          <Routes>
            <Route path="/" element={<TodayPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/favorites" element={<FavoritesPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/wheel" element={<WheelPage />} />
            <Route path="/cook/:id" element={<CookPage />} />
            <Route path="/pair" element={<PairPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
