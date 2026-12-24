import React, { useState } from 'react';
import { Lock, LogIn, MapPin, Navigation, User } from 'lucide-react';
import { PRELOADED_BRANCHES } from '../constants';
import { BranchDepot } from '../types';

interface LoginPageProps {
  onLoginSuccess: (branch: BranchDepot) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim().toLowerCase();
    const cleanPass = password.trim().toLowerCase();

    if (!cleanUser || !cleanPass) {
      setError('Please enter your branch username and password.');
      return;
    }

    const matchedBranch = PRELOADED_BRANCHES.find((b) => {
      const abbr = b.id.replace(/^brn_/i, '').toLowerCase();
      return abbr === cleanUser;
    });

    if (!matchedBranch) {
      setError(`Unknown branch "${username.trim()}". Use branch code like nka, tvm, ekm, clt, ktm, etc.`);
      return;
    }

    const expectedPass = `${cleanUser}123`;
    if (cleanPass !== expectedPass) {
      setError(`Invalid password for ${cleanUser.toUpperCase()}. Expected format: ${expectedPass}`);
      return;
    }

    setError('');
    onLoginSuccess(matchedBranch);
  };

  return (
    <div className="login-backdrop">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-icon" style={{ width: 44, height: 44 }}>
            <Navigation size={22} color="#fff" />
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#f8fafc', letterSpacing: '-0.02em' }}>
              Smart Routing Pro
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              3D Fleet Optimizer · Branch Login
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          <div className="field">
            <label htmlFor="login-user">Branch Username</label>
            <div className="input-with-icon">
              <User size={15} className="input-icon" />
              <input
                id="login-user"
                type="text"
                list="branch-codes-list"
                placeholder="e.g. nka, tvm, ekm, clt..."
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setError('');
                }}
                autoFocus
                autoComplete="username"
              />
              <datalist id="branch-codes-list">
                {PRELOADED_BRANCHES.map((b) => {
                  const abbr = b.id.replace(/^brn_/i, '').toLowerCase();
                  return (
                    <option key={b.id} value={abbr}>
                      {b.name}
                    </option>
                  );
                })}
              </datalist>
            </div>
          </div>

          <div className="field">
            <label htmlFor="login-pass">Password</label>
            <div className="input-with-icon">
              <Lock size={15} className="input-icon" />
              <input
                id="login-pass"
                type="password"
                placeholder="e.g. nka123"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                }}
                autoComplete="current-password"
              />
            </div>
          </div>

          {error && <div className="login-error">{error}</div>}

          <button type="submit" className="btn btn-primary login-submit">
            <LogIn size={16} /> Sign In & Select Home Branch
          </button>
        </form>

        <div className="login-hint">
          <MapPin size={13} color="#38bdf8" />
          <span>
            28 Kerala Branches loaded · Your login automatically sets the Home BRN depot & GPS.
          </span>
        </div>
      </div>
    </div>
  );
};
