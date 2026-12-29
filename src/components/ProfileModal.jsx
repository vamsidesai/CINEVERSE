import { useEffect, useState } from 'react';
import { Calendar, Check, LogOut, Mail, MapPin, X } from 'lucide-react';

function getInitials(user) {
  const source = (user?.username || user?.email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatUserDate(raw) {
  if (!raw) return '—';
  const parsed = new Date(String(raw).replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) return String(raw).slice(0, 10);
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function ProfileModal({
  user,
  preferences,
  onSaveProfile,
  onLogout,
  onClose,
}) {
  const [username, setUsername] = useState(user?.username || '');
  const [city, setCity] = useState(preferences?.default_city || 'Bengaluru');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUsername(user?.username || '');
    setCity(preferences?.default_city || 'Bengaluru');
  }, [user?.username, preferences?.default_city]);

  useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveProfile({
        username: username.trim() || user?.username || 'Cinema Member',
        preferences: {
          theme: preferences?.theme || 'editorial-gold',
          default_city: city.trim() || 'Bengaluru',
          default_platform: preferences?.default_platform || 'BookMyShow',
          assumed_avg_mins: Number(preferences?.assumed_avg_mins) || 145,
        },
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="User Profile">
      <div className="modal-card profile-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="profile-modal-head">
          <div className="profile-identity">
            <div className="profile-avatar-lg">{getInitials(user)}</div>
            <div>
              <div className="profile-title-row">
                <h2>{user?.username || 'Cinema Member'}</h2>
              </div>
              <p className="profile-email">
                <Mail size={13} />
                <span>{user?.email || 'No email'}</span>
              </p>
            </div>
          </div>

          <button type="button" className="btn" onClick={onClose} aria-label="Close profile">
            <X size={15} />
          </button>
        </div>

        <div className="profile-details-grid">
          <div className="profile-meta-item">
            <span className="profile-meta-label">Status</span>
            <span className="profile-meta-value">
              <span className={`live-dot ${user?.is_active === false ? 'offline' : ''}`} />
              {user?.is_active === false ? 'Inactive' : 'Active'}
            </span>
          </div>
          <div className="profile-meta-item">
            <span className="profile-meta-label">Member Since</span>
            <span className="profile-meta-value">
              <Calendar size={12} /> {formatUserDate(user?.created_at)}
            </span>
          </div>
          <div className="profile-meta-item">
            <span className="profile-meta-label">City</span>
            <span className="profile-meta-value">
              <MapPin size={12} /> {preferences?.default_city || 'Bengaluru'}
            </span>
          </div>
        </div>

        <form className="profile-prefs-form" onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="profile-username">Display Name</label>
              <input
                id="profile-username"
                className="input-ctrl"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Your name"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="pref-city">City</label>
              <input
                id="pref-city"
                className="input-ctrl"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Bengaluru"
              />
            </div>
          </div>

          <div className="profile-modal-foot">
            <button type="button" className="btn danger" onClick={onLogout}>
              <LogOut size={14} /> Log out
            </button>
            <div className="profile-modal-foot-right">
              <button type="button" className="btn" onClick={onClose}>
                Close
              </button>
              <button type="submit" className="btn gold" disabled={saving}>
                <Check size={14} /> {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
