import React from 'react';
import { Link } from 'react-router-dom';

const DEFAULT_SIDE_TITLE = 'Production, parties, and payments in one place.';
const DEFAULT_SIDE_TEXT =
  'Secure access for managing embroidery work, ledgers, and financial activity.';

export default function AuthCard({
  title,
  subtitle,
  children,
  footer,
  sideTitle,
  sideText,
  brandLogoSrc,
  brandKicker,
  brandHomeAriaLabel,
  brandMarkLetter = 'G',
}) {
  const kicker = brandKicker ?? 'Textile Manager';

  return (
    <div className={`auth-page${brandLogoSrc ? ' auth-page--seam-grace' : ''}`}>
      <div className="auth-ambient-bg" aria-hidden="true">
        <span className="auth-ambient-orb auth-ambient-orb--1" />
        <span className="auth-ambient-orb auth-ambient-orb--2" />
      </div>
      <div className={`auth-shell${brandLogoSrc ? ' auth-shell--seam-grace' : ''}`}>
        <section className="auth-brand-panel">
          <svg
            className="auth-stitch-decor"
            viewBox="0 0 360 110"
            fill="none"
            aria-hidden="true"
          >
            <path
              className="auth-stitch-thread"
              d="M-10 82 C 68 24, 148 106, 232 48 C 288 10, 330 42, 372 22"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              className="auth-stitch-dashes"
              d="M-10 92 C 72 34, 152 114, 236 56 C 292 18, 332 50, 372 30"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray="6 7"
            />
          </svg>

          {brandLogoSrc ? (
            <div className="auth-brand-logo-shell">
              <img className="auth-brand-logo-img" src={brandLogoSrc} alt="" width={608} height={472} loading="eager" decoding="async" />
            </div>
          ) : (
            <div className="auth-brand-mark">{brandMarkLetter}</div>
          )}
          <div className="auth-brand-copy">
            <div className="auth-kicker">{kicker}</div>
            <h1>{sideTitle || DEFAULT_SIDE_TITLE}</h1>
            <p>{sideText || DEFAULT_SIDE_TEXT}</p>
          </div>
          <div className="auth-brand-grid">
            <div className="auth-feature-tile">
              <strong>Lots</strong>
              <span>Track every job</span>
            </div>
            <div className="auth-feature-tile">
              <strong>Ledger</strong>
              <span>Clear balances</span>
            </div>
            <div className="auth-feature-tile">
              <strong>Payments</strong>
              <span>Owner and party flow</span>
            </div>
          </div>
        </section>

        <section className="auth-card">
          {brandLogoSrc ? (
            <Link
              className="auth-home-link auth-home-link--logo"
              to="/login"
              aria-label={brandHomeAriaLabel || 'Seam & Grace Embroidery home'}
            >
              <img src={brandLogoSrc} alt="" width={608} height={472} loading="eager" decoding="async" />
            </Link>
          ) : (
            <Link className="auth-home-link" to="/login">
              Business
            </Link>
          )}
          <div className="auth-card-header">
            <div className="auth-card-badge">
              <span className="auth-badge-dot" aria-hidden="true" />
              Secure access
            </div>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          {children}
          {footer && <div className="auth-footer">{footer}</div>}
        </section>
      </div>
    </div>
  );
}
