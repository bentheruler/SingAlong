import React from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import './TitleBar.css';

interface TitleBarProps {
  subtitle?: string;
  sidebarVisible?: boolean;
  onToggleSidebar?: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  subtitle,
  sidebarVisible = true,
  onToggleSidebar,
}) => {
  return (
    <header className="fl-titlebar">
      <div className="fl-titlebar-brand">
        {onToggleSidebar && (
          <button
            type="button"
            className="fl-sidebar-toggle-btn clickable"
            onClick={onToggleSidebar}
            title={sidebarVisible ? 'Hide sidebar' : 'Show sidebar'}
            aria-label={sidebarVisible ? 'Hide sidebar' : 'Show sidebar'}
          >
            {sidebarVisible ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
          </button>
        )}
        <span className="fl-logo-mark" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
            <rect x="2" y="5" width="2" height="6" rx="1" fill="currentColor" opacity="0.6" />
            <rect x="6" y="2.5" width="2" height="11" rx="1" fill="currentColor" />
            <rect x="10" y="4" width="2" height="8" rx="1" fill="currentColor" opacity="0.85" />
            <rect x="14" y="6" width="2" height="4" rx="1" fill="currentColor" opacity="0.45" />
          </svg>
        </span>
        <span className="fl-titlebar-name">Floating Lyrics</span>
        {subtitle && <span className="fl-titlebar-subtitle">{subtitle}</span>}
      </div>
      <div className="fl-titlebar-caption-spacer" />
    </header>
  );
};
