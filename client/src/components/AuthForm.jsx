import { useState } from 'react';
import { loginUser, registerUser } from '../api/auth.js';

export function AuthForm({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isRegister = mode === 'register';

  function switchMode(nextMode) {
    setMode(nextMode);
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please fill in all required fields.');
      return;
    }

    if (isRegister && name.trim().length < 2) {
      setError('Name must be at least 2 characters.');
      return;
    }

    if (isRegister && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isRegister
        ? await registerUser({ name: name.trim(), email: trimmedEmail, password })
        : await loginUser({ email: trimmedEmail, password });

      onAuthenticated(result.token, result.user);
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="center-narrow">
      <div className="planner-card">
        <div className="planner-card-header">
          <p className="planner-eyebrow">Step 1: Account</p>
          <h1>{isRegister ? 'Create your account' : 'Sign in'}</h1>
          <p className="muted-text" style={{ marginBottom: 0 }}>
            {isRegister
              ? 'Register to create projects, manage tasks, and chat with your assistant.'
              : 'Use your email and password to open your task planner.'}
          </p>
        </div>

        <div className="tab-row" role="tablist" aria-label="Account actions">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            className={`tab-btn ${!isRegister ? 'active' : ''}`}
            onClick={() => switchMode('login')}
            disabled={submitting}
          >
            Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            className={`tab-btn ${isRegister ? 'active' : ''}`}
            onClick={() => switchMode('register')}
            disabled={submitting}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="banner-error" role="alert">
            {error}
          </div>
        )}

        <form className="form-stack" onSubmit={handleSubmit} noValidate>
          {isRegister && (
            <div className="field">
              <label htmlFor="auth-name">Full name</label>
              <input
                id="auth-name"
                className="input"
                type="text"
                autoComplete="name"
                placeholder="e.g. Priya Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
                required
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="auth-email">Email address</label>
            <input
              id="auth-email"
              className="input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password">Password</label>
            <div className="password-row">
              <input
                id="auth-password"
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                placeholder={isRegister ? 'At least 8 characters' : 'Enter your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                required
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={submitting}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {isRegister && (
              <span className="helper-text">
                Stored securely as a bcrypt hash. Minimum 8 characters.
              </span>
            )}
          </div>

          <button type="submit" className="btn btn-full" disabled={submitting}>
            {submitting
              ? isRegister
                ? 'Creating account...'
                : 'Signing in...'
              : isRegister
                ? 'Create account'
                : 'Sign in'}
          </button>
        </form>

        <div className="card-footer-link">
          {isRegister ? (
            <>
              Already have an account?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('login')}>
                Sign in
              </button>
            </>
          ) : (
            <>
              Need an account?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('register')}>
                Register
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
