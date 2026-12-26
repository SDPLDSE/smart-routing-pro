import React, { useState } from 'react';
import { Lock, User } from 'lucide-react';
import { PRELOADED_BRANCHES } from '../constants';
import { BranchDepot } from '../types';

interface LoginPageProps {
  onLoginSuccess: (branch: BranchDepot) => void;
}

const REMEMBERED_USER_KEY = 'srp_remembered_user';

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem(REMEMBERED_USER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBERED_USER_KEY));
    } catch {
      return false;
    }
  });
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim().toLowerCase();
    const cleanPass = password.trim().toLowerCase();

    if (!cleanUser || !cleanPass) {
      setError('Please enter username and password.');
      return;
    }

    const matchedBranch = PRELOADED_BRANCHES.find((b) => {
      const abbr = b.id.replace(/^brn_/i, '').toLowerCase();
      return abbr === cleanUser;
    });

    if (!matchedBranch || cleanPass !== `${cleanUser}123`) {
      setError('Invalid username or password.');
      return;
    }

    try {
      if (rememberMe) {
        localStorage.setItem(REMEMBERED_USER_KEY, cleanUser);
      } else {
        localStorage.removeItem(REMEMBERED_USER_KEY);
      }
    } catch {
      // ignore storage errors
    }

    setError('');
    onLoginSuccess(matchedBranch);
  };

  return (
    <div className="login-backdrop">
      {/* Purple Mountain Twilight Landscape SVG */}
      <svg
        className="login-bg-svg"
        viewBox="0 0 1440 820"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d8e3dd" />
            <stop offset="48%" stopColor="#b9b5dc" />
            <stop offset="100%" stopColor="#7c6fd6" />
          </linearGradient>
          <linearGradient id="mtnFar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#9c95dc" />
            <stop offset="100%" stopColor="#6f5cc9" />
          </linearGradient>
          <linearGradient id="mtnMid" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6a4bc4" />
            <stop offset="100%" stopColor="#432889" />
          </linearGradient>
          <linearGradient id="mtnPeak" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4a29a8" />
            <stop offset="100%" stopColor="#2f196d" />
          </linearGradient>
        </defs>
        <rect width="1440" height="820" fill="url(#skyGrad)" />
        {/* Soft clouds */}
        <path d="M0,120 Q240,95 480,125 T960,115 T1440,130 L1440,0 L0,0 Z" fill="#e6ece7" opacity="0.55" />
        <path d="M0,190 Q320,165 640,195 T1280,175 L1440,185 L1440,0 L0,0 Z" fill="#d9dfd9" opacity="0.35" />
        {/* Birds */}
        <g fill="none" stroke="#2d1f59" strokeWidth="2.4" strokeLinecap="round">
          <path d="M980,78 Q990,88 1000,78 Q1010,88 1020,78" />
          <path d="M925,112 Q932,119 939,112 Q946,119 953,112" />
          <path d="M895,128 Q901,134 907,128 Q913,134 919,128" />
        </g>
        {/* Distant mountains */}
        <path
          d="M0,450 L180,350 L360,415 L560,305 L760,385 L980,265 L1220,360 L1440,295 L1440,820 L0,820 Z"
          fill="url(#mtnFar)"
          opacity="0.7"
        />
        {/* Mid mountain range */}
        <path
          d="M0,470 L110,390 L240,465 L420,410 L590,485 L810,210 L960,335 L1120,250 L1320,430 L1440,390 L1440,820 L0,820 Z"
          fill="url(#mtnMid)"
        />
        {/* Prominent right & left dark peaks */}
        <path
          d="M740,560 L1020,180 L1210,310 L1440,255 L1440,820 L740,820 Z"
          fill="url(#mtnPeak)"
        />
        <path
          d="M0,550 L190,415 L410,560 L610,475 L820,620 L0,620 Z"
          fill="#321b72"
          opacity="0.88"
        />
        {/* Foreground dark ridge & pine silhouettes */}
        <path
          d="M0,695 Q280,620 560,695 T1120,660 T1440,680 L1440,820 L0,820 Z"
          fill="#1b0f47"
        />
        <path
          d="M0,740 L30,695 L50,735 L80,675 L105,730 L135,660 L160,728 L195,685 L220,735 L260,695 L290,740 L340,700 L380,745 L440,715 L490,748 L560,710 L620,745 L690,700 L740,738 L810,695 L865,735 L920,665 L965,725 L1010,640 L1055,720 L1100,675 L1145,730 L1195,650 L1240,718 L1290,670 L1335,728 L1385,680 L1440,730 L1440,820 L0,820 Z"
          fill="#130936"
        />
      </svg>

      <div className="login-hero-wrap">
        <div className="login-hero-heading">
          <span className="login-hero-text">SMART ROUTING PRO</span>
          <div className="login-hero-underline" />
        </div>

        <div className="login-glass-card">
        <h1 className="login-glass-title">Login</h1>

        <form onSubmit={handleSubmit} className="login-glass-form">
          <div className="login-pill-field">
            <input
              id="login-user"
              type="text"
              placeholder="Username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError('');
              }}
              autoFocus
              autoComplete="username"
            />
            <User size={16} className="login-pill-icon" />
          </div>

          <div className="login-pill-field">
            <input
              id="login-pass"
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError('');
              }}
              autoComplete="current-password"
            />
            <Lock size={16} className="login-pill-icon" />
          </div>

          <label className="login-remember-row">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span>Remember me</span>
          </label>

          {error && <div className="login-glass-error">{error}</div>}

          <button type="submit" className="login-pill-btn">
            Login
          </button>
        </form>
        </div>
      </div>
    </div>
  );
};
