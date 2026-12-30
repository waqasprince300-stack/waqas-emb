import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import AuthCard from '../components/AuthCard';
import PasswordField from '../components/PasswordField';
import OtpVerify from '../components/OtpVerify';
import { useAuth, normalizeAuthResponse } from '../context/AuthContext';
import { formatApiError } from '../utils/formatApiError';
import {
  identifiersForPersonalKhataSignup,
  validatePersonalKhataIdentifier,
} from '../utils/personalKhataAccount';

const brandLogoSrc = `${process.env.PUBLIC_URL || ''}/seam-grace-logo.png`;

export default function PersonalKhataAccount() {
  const { isAuthenticated, user, login, signup, refreshSession, verifyLoginOtp, resendLoginOtp } =
    useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState('signin');
  const [idMethod, setIdMethod] = useState('email');
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [otpStage, setOtpStage] = useState(false);
  const [otp, setOtp] = useState(null);
  const [otpError, setOtpError] = useState('');
  const [otpSubmitting, setOtpSubmitting] = useState(false);

  React.useEffect(() => {
    const prev = document.title;
    document.title = 'Personal Khata account · Seam & Grace Embroidery';
    return () => {
      document.title = prev;
    };
  }, []);

  if (isAuthenticated) {
    const to =
      user?.role === 'super_admin'
        ? '/super-admin/pending-admins'
        : user?.role === 'personal_khata'
          ? '/personal-khata'
          : '/';
    return <Navigate to={to} replace />;
  }

  const runSignIn = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    const idErr = validatePersonalKhataIdentifier(idMethod, form.email, form.phone);
    if (idErr) {
      setError(idErr);
      return;
    }
    if (!form.password) {
      setError('Password is required.');
      return;
    }
    setIsSubmitting(true);
    try {
      const { email, phone } = identifiersForPersonalKhataSignup(idMethod, form.email, form.phone);
      const result = await login({ email, phone, password: form.password });
      if (result?.otpRequired) {
        setOtp(result);
        setOtpStage(true);
        setOtpError('');
        return;
      }
      navigate('/personal-khata', { replace: true });
    } catch (err) {
      setError(formatApiError(err, 'Unable to sign in'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (code) => {
    setOtpError('');
    setOtpSubmitting(true);
    try {
      await verifyLoginOtp({ otpId: otp.otpId, code });
      navigate('/personal-khata', { replace: true });
    } catch (err) {
      setOtpError(formatApiError(err, 'Unable to verify code'));
    } finally {
      setOtpSubmitting(false);
    }
  };

  const handleResendOtp = async (channel) => {
    const res = await resendLoginOtp({ otpId: otp.otpId, channel });
    const payload = res?.data || res || {};
    setOtp((prev) => ({ ...prev, ...payload }));
    return payload;
  };

  const runRegister = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!String(form.name || '').trim()) {
      setError('Enter your name.');
      return;
    }
    const idErr = validatePersonalKhataIdentifier(idMethod, form.email, form.phone);
    if (idErr) {
      setError(idErr);
      return;
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      const { email, phone } = identifiersForPersonalKhataSignup(idMethod, form.email, form.phone);
      const raw = await signup({
        name: form.name.trim(),
        email,
        phone,
        password: form.password,
        role: 'personal_khata',
      });
      const payload = raw?.data || raw || {};
      const token = payload.token || payload.accessToken;

      if (token) {
        refreshSession(normalizeAuthResponse(raw));
        navigate('/personal-khata', { replace: true });
        return;
      }

      const u = payload.user;
      const baseMsg = payload.message;
      if (u?.status === 'pending') {
        setMessage(
          baseMsg ||
            'Account created. You can sign in once it is approved — if your administrator enabled instant access for Personal Khata, try signing in now.'
        );
      } else {
        setMessage(baseMsg || 'Account created. You can sign in.');
      }
      setForm((f) => ({
        ...f,
        password: '',
        confirmPassword: '',
      }));
    } catch (err) {
      setError(formatApiError(err, 'Unable to create account'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthCard
      brandLogoSrc={brandLogoSrc}
      brandKicker="Personal Khata"
      sideTitle="Save your ledger with email or mobile."
      sideText="Separate from business workspace login — this is your personal ledger only. Data is saved to your account after registration."
      title={mode === 'signin' ? 'Personal Khata — sign in' : 'Personal Khata — register'}
      subtitle={
        mode === 'signin'
          ? 'Sign in with email or phone and password.'
          : 'Name, email or phone, and password — then sign in on any browser to manage your ledger.'
      }
      footer={
        <>
          <button
            type="button"
            className="auth-inline-link"
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              font: 'inherit',
            }}
            onClick={() => {
              setMode(mode === 'signin' ? 'register' : 'signin');
              setError('');
              setMessage('');
            }}
          >
            {mode === 'signin' ? 'Create account' : 'Already have an account? Sign in'}
          </button>
          <span style={{ margin: '0 6px', color: 'var(--text-muted)' }}>·</span>
          <Link className="auth-inline-link" to="/login">
            Business login
          </Link>
        </>
      }
    >
      {otpStage ? (
        <div key="pka-otp" className="auth-stage-swap">
          <OtpVerify
            title="Enter your sign-in code"
            destinationMasked={otp?.destinationMasked}
            channel={otp?.channel}
            channels={otp?.channels}
            devCode={otp?.devCode}
            deliveryNote={otp?.deliveryNote}
            error={otpError}
            submitting={otpSubmitting}
            submitLabel="Verify & continue"
            onSubmit={handleVerifyOtp}
            onResend={handleResendOtp}
            onBack={() => {
              setOtpStage(false);
              setOtpError('');
            }}
          />
        </div>
      ) : (
        <div key={`pka-form-${mode}`} className="auth-stage-swap">
          <div className="auth-method-row" style={{ marginBottom: 14 }}>
            <span className="auth-method-label">Sign in with</span>
            <div className="auth-segmented-track" role="tablist" aria-label="Sign in method">
              <span
                className="auth-segmented-thumb"
                aria-hidden="true"
                style={{
                  transform: idMethod === 'phone' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)',
                }}
              />
              <button
                type="button"
                role="tab"
                aria-selected={idMethod === 'email'}
                className={`auth-segmented-btn${idMethod === 'email' ? ' is-active' : ''}`}
                onClick={() => {
                  setIdMethod('email');
                  setError('');
                }}
              >
                Email
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={idMethod === 'phone'}
                className={`auth-segmented-btn${idMethod === 'phone' ? ' is-active' : ''}`}
                onClick={() => {
                  setIdMethod('phone');
                  setError('');
                }}
              >
                Phone
              </button>
            </div>
          </div>

          <form className="auth-form" onSubmit={mode === 'signin' ? runSignIn : runRegister}>
            {message && <div className="alert alert-success">{message}</div>}
            {error && (
              <div key={error} className="alert alert-warning auth-alert-shake">
                {error}
              </div>
            )}

            {mode === 'register' && (
              <label className="auth-label">
                <span className="auth-label-text">Full name</span>
                <input
                  className="form-input"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Your name"
                  autoComplete="name"
                />
              </label>
            )}

            {idMethod === 'email' ? (
              <label key="pka-email" className="auth-label auth-field-swap">
                <span className="auth-label-text">Email</span>
                <input
                  className="form-input"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="you@example.com"
                  autoComplete="email"
                  autoFocus
                />
              </label>
            ) : (
              <label key="pka-phone" className="auth-label auth-field-swap">
                <span className="auth-label-text">Mobile number</span>
                <input
                  className="form-input"
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="e.g. 03001234567 or +923001234567"
                  autoComplete="tel"
                  autoFocus
                />
              </label>
            )}

            <label className="auth-label">
              <span className="auth-label-text">Password</span>
              <PasswordField
                name="password"
                placeholder={mode === 'register' ? 'At least 8 characters' : 'Password'}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                required
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              />
            </label>

            {mode === 'register' && (
              <label className="auth-label">
                <span className="auth-label-text">Confirm password</span>
                <PasswordField
                  name="confirmPassword"
                  placeholder="Repeat password"
                  value={form.confirmPassword}
                  onChange={(e) => setForm((f) => ({ ...f, confirmPassword: e.target.value }))}
                  required
                  autoComplete="new-password"
                />
              </label>
            )}

            {mode === 'signin' && idMethod === 'email' && (
              <p style={{ margin: '-4px 0 8px', fontSize: 12.5 }}>
                <Link className="auth-inline-link" to="/forgot-password">
                  Forgot password?
                </Link>
              </p>
            )}

            <button
              className={`btn btn-primary auth-submit-btn${isSubmitting ? ' is-submitting' : ''}`}
              type="submit"
              disabled={isSubmitting}
              style={{ width: '100%', justifyContent: 'center' }}
            >
              {isSubmitting ? (
                <span className="auth-submit-busy">
                  <span className="auth-btn-spinner" aria-hidden="true" />
                  <span>Please wait…</span>
                </span>
              ) : mode === 'signin' ? (
                'Sign in to Personal Khata'
              ) : (
                'Create Personal Khata account'
              )}
            </button>
          </form>
        </div>
      )}
    </AuthCard>
  );
}
