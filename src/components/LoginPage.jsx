import { useEffect, useState } from 'react';
import cineverseLogo from '../../cineverse-seat-c.svg';
import '../styles/login.css';

const STARS = [
  [-1.2, 1114, 143, 1], [-4.6, 970, 604, 0.7], [-3.0, 960, 275, 1.4], [-1.2, 963, 563, 1.4],
  [-2.4, 1308, 164, 0.7], [-3.2, 1071, 409, 1.4], [-0.1, 131, 173, 1.4], [-0.2, 63, 285, 1],
  [-3.0, 793, 447, 1], [-3.6, 1181, 465, 0.7], [-4.4, 199, 46, 0.7], [-2.5, 528, 456, 1.4],
  [-4.3, 862, 529, 1], [-2.9, 1093, 609, 1], [-2.9, 689, 39, 1], [-5.0, 1374, 177, 1.4],
  [-4.3, 1109, 595, 1.4], [-0.5, 1342, 226, 1.4], [-4.2, 1174, 283, 1], [-0.6, 987, 505, 0.7],
  [-1.7, 136, 430, 0.7], [-0.1, 874, 435, 0.7], [-0.2, 1258, 56, 1], [-3.6, 677, 574, 1],
  [-2.5, 73, 327, 0.7], [-0.4, 1228, 558, 0.7], [-4.7, 835, 308, 1.4], [-1.3, 1412, 53, 1],
  [-1.6, 283, 396, 1], [-2.3, 1065, 405, 1.4], [-4.3, 1394, 582, 0.7], [-3.1, 1038, 287, 1],
  [-3.2, 486, 318, 1], [-4.9, 1067, 320, 1.4], [-1.7, 850, 603, 1], [-0.1, 1261, 613, 1.4],
  [-0.7, 1297, 350, 1], [-1.8, 722, 295, 1.4], [-2.4, 1207, 72, 1.4], [-0.1, 756, 267, 1.4],
  [-2.3, 1213, 337, 0.7], [-1.8, 640, 388, 1.4], [-1.3, 772, 117, 0.7], [-4.9, 1400, 144, 1],
  [-2.5, 1338, 285, 0.7], [-1.6, 1388, 455, 1.4], [-3.5, 208, 339, 1], [-3.4, 459, 458, 0.7],
  [-0.4, 1331, 233, 1.4], [-2.3, 460, 133, 0.7], [-2.6, 390, 332, 1.4], [-0.9, 570, 358, 1.4],
  [-0.4, 1268, 363, 1.4], [-0.6, 597, 540, 1], [-2.3, 1298, 436, 1], [-2.1, 838, 46, 1],
  [-0.8, 9, 498, 1.4], [-4.9, 889, 582, 1.4], [-1.1, 935, 541, 1], [-2.7, 465, 79, 1.4],
  [-4.9, 245, 260, 0.7], [-0.2, 1420, 534, 0.7], [-4.5, 880, 600, 0.7], [-0.1, 247, 185, 1.4],
  [-1.5, 1357, 30, 1.4], [-2.7, 109, 126, 1], [-0.6, 1107, 498, 0.7], [-1.8, 404, 135, 1.4],
  [-4.4, 244, 185, 0.7], [-4.0, 263, 17, 1],
];

const DUST = [
  [-2.9, 604, 322, 2], [-0.4, 546, 307, 2], [-0.5, 969, 229, 1], [-0.8, 878, 155, 1],
  [-0.8, 884, 150, 2], [-1.1, 678, 442, 2], [-5.2, 513, 415, 2], [-3.6, 676, 143, 2],
  [-7.7, 746, 334, 1], [-4.9, 765, 406, 2], [-1.6, 642, 310, 1], [-4.9, 514, 408, 1],
  [-5.6, 958, 468, 2], [-3.8, 771, 358, 2], [-8.3, 820, 273, 1], [-7.1, 699, 161, 2],
  [-2.7, 956, 568, 1.5], [-6.6, 744, 431, 1], [-1.1, 878, 204, 1.5], [-1.4, 950, 335, 1],
  [-8.7, 529, 511, 2], [-5.2, 771, 294, 2], [-3.2, 958, 416, 1.5], [-0.6, 545, 258, 1.5],
  [-6.3, 516, 151, 2], [-6.3, 906, 265, 2], [-3.5, 805, 131, 1.5], [-3.2, 569, 372, 1],
  [-2.0, 744, 186, 2], [-2.2, 850, 589, 1.5], [-0.7, 909, 325, 2], [-2.5, 590, 539, 1.5],
  [-7.8, 735, 481, 1.5], [-8.9, 839, 238, 1], [-0.7, 604, 238, 2], [-2.1, 946, 545, 2],
];

const ROW1_SEATS = [
  [-80, 687], [-2, 690], [76, 693], [153, 696], [231, 698], [309, 700], [387, 702],
  [464, 703], [542, 704], [620, 705], [698, 705], [775, 705], [853, 705], [931, 704],
  [1009, 703], [1086, 701], [1164, 699], [1242, 697], [1320, 695], [1397, 692], [1475, 689],
];

const ROW2_SEATS = [
  [-80, 734], [28, 739], [136, 742], [244, 746], [352, 748], [460, 750], [568, 751],
  [676, 752], [784, 752], [892, 751], [1000, 750], [1108, 748], [1216, 745], [1324, 742], [1432, 738],
];

const ROW3_SEATS = [
  [-80, 807], [71, 813], [222, 818], [374, 822], [525, 824], [676, 825],
  [827, 825], [978, 823], [1130, 820], [1281, 816], [1432, 811],
];

export default function LoginPage({ onSuccess }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.pendingOwnerEmail) {
          setEmail(data.pendingOwnerEmail);
          setMode('register');
          setInfo(`Owner account (${data.pendingOwnerEmail}) holds your 41 2026 visits. Set your password to claim it, or register with another email for a blank diary.`);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Please enter your email.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'forgot') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Could not start password recovery');
        setResetToken(data.reset_token || '');
        setMode('reset');
        setPassword('');
        setInfo(`Recovery token generated (valid ${data.expires_in_minutes || 15} mins). Enter your new password below.`);
        return;
      }

      if (mode === 'reset') {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            new_password: password,
            reset_token: resetToken.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Could not reset password');
        setMode('login');
        setPassword('');
        setResetToken('');
        setInfo('Password updated. You can now log in.');
        return;
      }

      if (!password) {
        setError('Please enter your password.');
        return;
      }

      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body = mode === 'register' ? { email: cleanEmail, password, username } : { email: cleanEmail, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Authentication failed');
      onSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message || 'Could not complete request');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="cine-login-page">
      <svg aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="cine-login-svg">
        <defs>
          <linearGradient id="cine-seat" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#173A6B" />
            <stop offset=".35" stopColor="#0A1A33" />
            <stop offset="1" stopColor="#02040A" />
          </linearGradient>
          <clipPath id="cine-screen-clip">
            <path d="M110 60Q720 112 1330 60V690Q720 640 110 690Z" />
          </clipPath>
          <radialGradient id="cine-screen-grad" cx="50%" cy="85%" r="80%">
            <stop offset="0" stopColor="#BFE4FF" />
            <stop offset=".18" stopColor="#2F86E0" />
            <stop offset=".55" stopColor="#08285A" />
            <stop offset="1" stopColor="#020A1C" />
          </radialGradient>
          <linearGradient id="cine-floor" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1E6FD0" stopOpacity=".55" />
            <stop offset="1" stopColor="#000" stopOpacity="0" />
          </linearGradient>
          <filter id="cine-blur">
            <feGaussianBlur stdDeviation="28" />
          </filter>
        </defs>

        <rect width="1440" height="900" fill="#010205" />
        <path d="M20 11V870M1420 11V870" stroke="#12233D" strokeWidth="5" />
        <path d="M50 28V825M1390 28V825" stroke="#12233D" strokeWidth="5" />
        <path d="M76 42V786M1364 42V786" stroke="#12233D" strokeWidth="5" />
        <path d="M98 54V753M1342 54V753" stroke="#12233D" strokeWidth="5" />

        <path d="M110 60Q720 112 1330 60V690Q720 640 110 690Z" fill="#1E90FF" opacity=".55" filter="url(#cine-blur)" />
        <path d="M110 60Q720 112 1330 60V690Q720 640 110 690Z" fill="url(#cine-screen-grad)" />
        <path d="M110 600Q720 500 1330 600V690Q720 640 110 690Z" fill="#010815" />
        <path d="M110 60Q720 112 1330 60V690Q720 640 110 690Z" fill="none" stroke="#9FD0FF" strokeOpacity=".5" strokeWidth="2" />
        <path d="M110 690Q720 640 1330 690L1440 900H0Z" fill="url(#cine-floor)" />

        <circle cx="28" cy="790" className="cine-lamp" r="6" fill="#3FA2FF" />
        <circle cx="1412" cy="790" className="cine-lamp" r="6" fill="#3FA2FF" />
        <circle cx="58" cy="735" className="cine-lamp" r="5" fill="#3FA2FF" />
        <circle cx="1382" cy="735" className="cine-lamp" r="5" fill="#3FA2FF" />
        <circle cx="82" cy="692" r="4" fill="#3FA2FF" />
        <circle cx="1358" cy="692" r="4" fill="#3FA2FF" />
        <circle cx="100" cy="660" r="3" fill="#3FA2FF" />
        <circle cx="1340" cy="660" r="3" fill="#3FA2FF" />

        <g clipPath="url(#cine-screen-clip)" filter="url(#cine-blur)">
          <ellipse className="cine-a" cx="420" cy="460" rx="300" ry="90" fill="#27E0FF" opacity=".35" />
          <ellipse className="cine-a cine-d" cx="1000" cy="300" rx="340" ry="110" fill="#5A5BFF" opacity=".35" />
        </g>

        <g className="cine-sky">
          {STARS.map(([delay, cx, cy, r], i) => (
            <circle key={i} className="cine-star" style={{ animationDelay: `${delay}s` }} cx={cx} cy={cy} r={r} fill="#EAF4FF" />
          ))}
        </g>

        <path className="cine-beam" d="M700 0H740L1180 650H260Z" fill="#9FD0FF" opacity=".07" />

        {DUST.map(([delay, cx, cy, r], i) => (
          <circle key={i} className="cine-dust" style={{ animationDelay: `${delay}s` }} cx={cx} cy={cy} r={r} fill="#DCEEFF" />
        ))}

        {ROW1_SEATS.map(([x, y], i) => (
          <g key={`r1-${i}`} transform={`translate(${x} ${y})`}>
            <path d="M6 83V26Q6 13 22 13H50Q66 13 66 26V83Z" fill="url(#cine-seat)" stroke="#4C93E0" strokeOpacity=".45" />
            <rect x="16" y="0" width="40" height="23" rx="10" fill="url(#cine-seat)" stroke="#6FB4FF" strokeOpacity=".6" />
            <path d="M22 29V79M50 29V79" stroke="#000" strokeOpacity=".55" strokeWidth="2" />
            <rect x="-4" y="45" width="11" height="40" rx="4" fill="#05080F" />
            <ellipse cx="2" cy="47" rx="4" ry="1" fill="#1D3A63" />
          </g>
        ))}

        {ROW2_SEATS.map(([x, y], i) => (
          <g key={`r2-${i}`} transform={`translate(${x} ${y})`}>
            <path d="M8 115V36Q8 18 30 18H70Q92 18 92 36V115Z" fill="url(#cine-seat)" stroke="#4C93E0" strokeOpacity=".45" />
            <rect x="22" y="0" width="56" height="32" rx="14" fill="url(#cine-seat)" stroke="#6FB4FF" strokeOpacity=".6" />
            <path d="M30 40V110M70 40V110" stroke="#000" strokeOpacity=".55" strokeWidth="2" />
            <rect x="-5" y="62" width="15" height="55" rx="6" fill="#05080F" />
            <ellipse cx="2" cy="65" rx="5" ry="2" fill="#1D3A63" />
          </g>
        ))}

        {ROW3_SEATS.map(([x, y], i) => (
          <g key={`r3-${i}`} transform={`translate(${x} ${y})`}>
            <path d="M11 161V50Q11 25 42 25H98Q129 25 129 50V161Z" fill="url(#cine-seat)" stroke="#4C93E0" strokeOpacity=".45" />
            <rect x="31" y="0" width="78" height="45" rx="20" fill="url(#cine-seat)" stroke="#6FB4FF" strokeOpacity=".6" />
            <path d="M42 56V154M98 56V154" stroke="#000" strokeOpacity=".55" strokeWidth="2" />
            <rect x="-7" y="87" width="21" height="77" rx="8" fill="#05080F" />
            <ellipse cx="4" cy="91" rx="7" ry="3" fill="#1D3A63" />
          </g>
        ))}
      </svg>

      <main className="cine-login-main">
        <div className="cine-login-brand-wrap">
          <img src={cineverseLogo} alt="CINEVERSE logo" className="cine-login-logo" />
          <b className="cine-login-brand">CINEVERSE</b>
        </div>

        {info && <div className="cine-login-alert info">{info}</div>}
        {error && <div className="cine-login-alert error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="cine-login-fields">
            {mode === 'register' && (
              <>
                <label className="cine-login-label" htmlFor="cine-username">Username</label>
                <input
                  id="cine-username"
                  type="text"
                  autoComplete="username"
                  className="cine-login-input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Vamsi"
                />
              </>
            )}

            <label className="cine-login-label" htmlFor="cine-email">Email</label>
            <input
              id="cine-email"
              type="email"
              autoComplete="email"
              required
              className="cine-login-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            {mode === 'reset' && (
              <>
                <label className="cine-login-label" htmlFor="cine-reset-token">Recovery Token</label>
                <input
                  id="cine-reset-token"
                  type="text"
                  className="cine-login-input"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                />
              </>
            )}

            {mode !== 'forgot' && (
              <>
                <label className="cine-login-label" htmlFor="cine-password">
                  {mode === 'reset' ? 'New Password' : 'Password'}
                </label>
                <input
                  id="cine-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  className="cine-login-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </>
            )}
          </div>

          <button type="submit" className="cine-login-btn" disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'register'
              ? 'Create account'
              : mode === 'forgot'
              ? 'Send recovery token'
              : mode === 'reset'
              ? 'Reset password'
              : 'Log in'}
          </button>
        </form>

        <p className="cine-login-links">
          <button
            type="button"
            className="cine-login-link"
            onClick={() => {
              setError('');
              setInfo('');
              setMode(mode === 'forgot' || mode === 'reset' ? 'login' : 'forgot');
            }}
          >
            {mode === 'forgot' || mode === 'reset' ? 'Back to Log in' : 'Forgot password?'}
          </button>
          <button
            type="button"
            className="cine-login-link"
            onClick={() => {
              setError('');
              setInfo('');
              setMode(mode === 'register' ? 'login' : 'register');
            }}
          >
            {mode === 'register' ? 'Already have an account?' : 'Create an account'}
          </button>
        </p>
      </main>
    </div>
  );
}
