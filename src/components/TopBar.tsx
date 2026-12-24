import React from 'react';
import { ArrowLeft, Box, Layers, LogOut, Moon, Navigation, Pause, Play, RefreshCw, Route, Settings, Sun } from 'lucide-react';
import { MAP_STYLES } from '../constants';
import { MapStyleKey, OsrmHealthStatus } from '../types';

interface TopBarProps {
  osrmHealth: OsrmHealthStatus;
  onRecheckOsrm: () => void;
  onOpenSettings: () => void;
  mapStyle: MapStyleKey;
  onChangeMapStyle: (style: MapStyleKey) => void;
  is3D: boolean;
  onToggle3D: () => void;
  showExtrusions: boolean;
  onToggleExtrusions: () => void;
  animatePulses: boolean;
  onToggleAnimate: () => void;
  showReturnLegs: boolean;
  onToggleReturnLegs: () => void;
  activeBranchName?: string;
  onLogout?: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onBackToVehicles?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  osrmHealth,
  onRecheckOsrm,
  onOpenSettings,
  mapStyle,
  onChangeMapStyle,
  is3D,
  onToggle3D,
  showExtrusions,
  onToggleExtrusions,
  animatePulses,
  onToggleAnimate,
  showReturnLegs,
  onToggleReturnLegs,
  activeBranchName,
  onLogout,
  darkMode,
  onToggleDarkMode,
  onBackToVehicles,
}) => {
  return (
    <header className="topbar">
      <div className="brand-group">
        <div className="brand-logo">
          <Route size={19} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="brand-title">Smart Routing Pro</div>
          <div className="brand-sub">
            3D WebGL Round-Trip Optimizer{activeBranchName ? ` · Depot: ${activeBranchName}` : ''}
          </div>
        </div>
      </div>

      <div className="topbar-actions">
        {onBackToVehicles && (
          <button
            className="chip-btn"
            onClick={onBackToVehicles}
            title="Go back to Vehicle Selection / Preview"
          >
            <ArrowLeft size={13} />
            Back
          </button>
        )}

        <button
          className="osrm-pill"
          onClick={onRecheckOsrm}
          title={`${osrmHealth.message} — click to re-test local OSRM`}
        >
          <span className={`osrm-dot ${osrmHealth.state}`} />
          <span>
            {osrmHealth.state === 'online'
              ? `Local OSRM ${osrmHealth.latencyMs ?? ''}ms`
              : osrmHealth.state === 'checking'
              ? 'Checking OSRM...'
              : 'OSRM Offline (Est.)'}
          </span>
          <RefreshCw size={11} style={{ opacity: 0.7 }} />
        </button>

        <select
          className="style-select"
          value={mapStyle}
          onChange={(e) => onChangeMapStyle(e.target.value as MapStyleKey)}
          title="Vector Basemap Style"
        >
          {(Object.keys(MAP_STYLES) as MapStyleKey[]).map((key) => (
            <option key={key} value={key}>
              {MAP_STYLES[key].label}
            </option>
          ))}
        </select>

        <button
          className={`chip-btn ${is3D ? 'active' : ''}`}
          onClick={onToggle3D}
          title="Toggle 3D Camera Tilt (52° Pitch)"
        >
          <Box size={13} />
          3D
        </button>

        <button
          className={`chip-btn ${showExtrusions ? 'active' : ''}`}
          onClick={onToggleExtrusions}
          title="Toggle 3D High-Value Customer Pillars & Depot Tower"
        >
          <Layers size={13} />
          Pillars
        </button>

        <button
          className={`chip-btn ${showReturnLegs ? 'active' : ''}`}
          onClick={onToggleReturnLegs}
          title="Show/Hide Return-to-BRN Leg on Map"
        >
          <Navigation size={13} />
          Loop
        </button>

        <button
          className={`chip-btn ${animatePulses ? 'active' : ''}`}
          onClick={onToggleAnimate}
          title="Play/Pause Live Route Pulse Animation"
        >
          {animatePulses ? <Pause size={13} /> : <Play size={13} />}
          Flow
        </button>

        <button
          className="chip-btn"
          onClick={onToggleDarkMode}
          title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {darkMode ? <Sun size={13} /> : <Moon size={13} />}
          {darkMode ? 'Light' : 'Dark'}
        </button>

        <button
          className="chip-btn"
          onClick={onOpenSettings}
          title="Configure Local OSRM Server URL & Fallback Options"
        >
          <Settings size={13} />
          Server
        </button>

        {onLogout && (
          <button
            className="chip-btn"
            onClick={onLogout}
            title="Switch Branch / Sign Out"
          >
            <LogOut size={13} />
            Switch BRN
          </button>
        )}
      </div>
    </header>
  );
};