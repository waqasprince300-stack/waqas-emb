// API utility for Express.js Backend
// CRA only loads env vars that start with REACT_APP_ from .env in the project root (not src/).
// In production set REACT_APP_API_BASE_URL (e.g. https://api.seamandgrace.com/api) so the
// frontend always talks to one backend regardless of www / non-www host. Falls back to a
// same-origin relative "/api" when unset.
const API_BASE_URL = String(
  process.env.REACT_APP_API_BASE_URL ||
  (process.env.NODE_ENV === 'development' ? 'http://localhost:3001/api' : '')
).replace(/\/$/, '');

/** Network-level request timeout (ms). Transient failures auto-retry once for safe GET reads. */
const REQUEST_TIMEOUT_MS = Number(process.env.REACT_APP_API_TIMEOUT_MS) || 45_000;
const AUTH_SESSION_KEY = 'waqas_emb_auth_session';
const BUSINESS_OWNER_KEY = 'waqas_emb_business_owner_id';

const readAuthToken = () => {
  try {
    const session = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || 'null');
    return session?.token || '';
  } catch {
    return '';
  }
};

const readBusinessOwnerId = () => {
  try {
    const raw = localStorage.getItem(BUSINESS_OWNER_KEY);
    const trimmed = raw != null ? String(raw).trim() : '';
    return trimmed || '';
  } catch {
    return '';
  }
};

function metaPartySkipTenant(filtersOrOpts = {}) {
  return filtersOrOpts?.skipTenantHeader === true ? { skipBusinessOwnerHeader: true } : {};
}
/** Paths where 401 means wrong credentials / signup issues, not “session expired”. */
function isPublicAuthEndpoint(endpoint) {
  const path = String(endpoint || '').split('?')[0];
  return (
    /^\/(auth\/)?login(\/|$)/i.test(path) ||
    /^\/(auth\/)?signup$/i.test(path) ||
    /^\/(auth\/)?forgot-password$/i.test(path) ||
    /^\/(auth\/)?reset-password\//i.test(path) ||
    /^\/(auth\/)?password-reset\//i.test(path)
  );
}

/** Auth, push-subscription & notification mark-read calls should not display "Saving…" pill. */
function isSilentBackgroundWriteEndpoint(endpoint) {
  if (isPublicAuthEndpoint(endpoint)) return true;
  const path = String(endpoint || '').split('?')[0];
  return (
    /^\/auth(\/|$)/i.test(path) ||
    /^\/push(\/|$)/i.test(path) ||
    /^\/notifications\/(read|mark)/i.test(path) ||
    /^\/notifications\/[^/]+\/read$/i.test(path)
  );
}

let sessionExpiredHandler = null;
let sessionExpiryNotified = false;

/** Lightweight pub/sub for global network progress ribbon & slow-net sync pill (zero AppContext re-renders). */
const SLOW_NET_THRESHOLD_MS = 2200;
const networkListeners = new Set();
let activeNetworkRequests = 0;
let activeWriteRequests = 0;
let activeSlowRequests = 0;

export function getNetworkActivitySnapshot() {
  return {
    activeRequests: activeNetworkRequests,
    activeWriteRequests,
    isSlowNetwork: activeSlowRequests > 0,
  };
}

function emitNetworkActivity() {
  if (!networkListeners.size) return;
  const snap = getNetworkActivitySnapshot();
  for (const fn of networkListeners) {
    try {
      fn(snap);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeNetworkActivity(listener) {
  if (typeof listener !== 'function') return () => {};
  networkListeners.add(listener);
  return () => {
    networkListeners.delete(listener);
  };
}

function trackNetworkFlight(isWrite) {
  activeNetworkRequests += 1;
  if (isWrite) activeWriteRequests += 1;
  emitNetworkActivity();

  let finished = false;
  let markedSlow = false;
  const slowTimer = setTimeout(() => {
    if (finished) return;
    markedSlow = true;
    activeSlowRequests += 1;
    emitNetworkActivity();
  }, SLOW_NET_THRESHOLD_MS);
  if (typeof slowTimer?.unref === 'function') {
    slowTimer.unref();
  }

  return () => {
    if (finished) return;
    finished = true;
    clearTimeout(slowTimer);
    activeNetworkRequests = Math.max(0, activeNetworkRequests - 1);
    if (isWrite) activeWriteRequests = Math.max(0, activeWriteRequests - 1);
    if (markedSlow) activeSlowRequests = Math.max(0, activeSlowRequests - 1);
    emitNetworkActivity();
  };
}

/** Register `fn` to run when an authenticated API call gets 401 (e.g. expired JWT). */
export function registerSessionExpiredHandler(fn) {
  sessionExpiredHandler = fn;
  sessionExpiryNotified = false;
}

export function resetSessionExpiredFlag() {
  sessionExpiryNotified = false;
}

function notifySessionExpired() {
  if (sessionExpiryNotified) return;
  sessionExpiryNotified = true;
  try {
    sessionExpiredHandler?.();
  } catch (e) {
    console.error('sessionExpiredHandler failed:', e);
  }
}

class ApiService {
  constructor() {
    this.baseURL = API_BASE_URL;
    this.inFlightGets = new Map();
    this.mediaBlobCache = new Map();
  }

  _makeIdempotencyKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `idem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }

  _isCacheableMediaEndpoint(endpoint) {
    return (
      /^\/payments\/[0-9a-fA-F]{24}$/.test(endpoint) ||
      (/^\/partyEdits\/lot\/[0-9a-fA-F]{24}\?/.test(endpoint) &&
        /include(Receipts|LotImages|VoiceNotes)=1/.test(endpoint))
    );
  }

  _invalidateMediaBlobCacheForEndpoint(endpoint) {
    if (!this.mediaBlobCache.size) return;
    if (endpoint.startsWith('/partyEdits') || endpoint.startsWith('/ghausiaLots')) {
      const lotMatch = /\/(?:lot|ghausiaLots)\/([0-9a-fA-F]{24})/.exec(endpoint);
      if (lotMatch) {
        const lid = lotMatch[1];
        for (const k of this.mediaBlobCache.keys()) {
          if (k.includes(lid)) this.mediaBlobCache.delete(k);
        }
      } else {
        this.mediaBlobCache.clear();
      }
    } else if (endpoint.startsWith('/payments')) {
      const payMatch = /\/payments\/([0-9a-fA-F]{24})/.exec(endpoint);
      if (payMatch) {
        const pid = payMatch[1];
        for (const k of this.mediaBlobCache.keys()) {
          if (k.includes(pid)) this.mediaBlobCache.delete(k);
        }
      }
    }
  }

  invalidateMediaCacheById(entityId) {
    const id = String(entityId || '').trim();
    if (!id || !this.mediaBlobCache.size) return;
    for (const k of this.mediaBlobCache.keys()) {
      if (k.includes(id)) this.mediaBlobCache.delete(k);
    }
  }

  clearMediaCache() {
    this.mediaBlobCache.clear();
    this.inFlightGets.clear();
  }

  async request(endpoint, options = {}, meta = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    const isGet = method === 'GET';
    const tokenSnap = readAuthToken() || '';
    const bizSnap =
      meta.skipBusinessOwnerHeader === true
        ? ''
        : meta.businessOwnerId != null && String(meta.businessOwnerId).trim() !== ''
          ? String(meta.businessOwnerId).trim()
          : readBusinessOwnerId() || '';
    const dedupeKey = isGet ? `${tokenSnap.slice(-16)}|${bizSnap}|${endpoint}` : '';

    // 1. Instant 0ms session LRU hit for heavy lazy-loaded receipts, lot pictures & voice notes
    if (isGet && !meta.bypassCache && this._isCacheableMediaEndpoint(endpoint)) {
      const hit = this.mediaBlobCache.get(dedupeKey);
      if (hit && hit.expiresAt > Date.now()) {
        return hit.data;
      }
      if (hit) this.mediaBlobCache.delete(dedupeKey);
    }

    // 2. Coalesce identical concurrent GET requests so slow 3G connections never download duplicates
    if (isGet && !options.signal && !meta.noDedupe) {
      const existingFlight = this.inFlightGets.get(dedupeKey);
      if (existingFlight) {
        return existingFlight;
      }
    }

    if (!isGet) {
      this._invalidateMediaBlobCacheForEndpoint(endpoint);
    }

    const idempotencyKey = !isGet
      ? String(meta.idempotencyKey || this._makeIdempotencyKey())
      : '';

    const isUserWrite = !isGet && !isSilentBackgroundWriteEndpoint(endpoint);
    const finishFlight = trackNetworkFlight(isUserWrite);
    const execPromise = this._executeRequest(endpoint, options, meta, method, idempotencyKey);
    execPromise.finally(finishFlight).catch(() => {});

    if (isGet && dedupeKey && !options.signal && !meta.noDedupe) {
      this.inFlightGets.set(dedupeKey, execPromise);
      execPromise.finally(() => {
        if (this.inFlightGets.get(dedupeKey) === execPromise) {
          this.inFlightGets.delete(dedupeKey);
        }
      }).catch(() => { });
    }

    const data = await execPromise;
    if (isGet && data && this._isCacheableMediaEndpoint(endpoint)) {
      if (this.mediaBlobCache.size >= 50) {
        const oldest = this.mediaBlobCache.keys().next().value;
        if (oldest !== undefined) this.mediaBlobCache.delete(oldest);
      }
      this.mediaBlobCache.set(dedupeKey, {
        data,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
    }
    return data;
  }

  async _executeRequest(endpoint, options = {}, meta = {}, method = 'GET', idempotencyKey = '') {
    const url = `${this.baseURL}${endpoint}`;
    // Only safe, idempotent reads are auto-retried — never re-send POST/PUT/PATCH writes.
    const isIdempotent = method === 'GET' || method === 'HEAD';
    const maxAttempts = isIdempotent ? 2 : 1;
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      // Token/header are read fresh each attempt (session may refresh between retries).
      const token = readAuthToken();
      /** When true: do not send `x-business-owner-id` even if one is cached in localStorage (party JWT cross-tenant reads). */
      const headerBiz =
        meta.skipBusinessOwnerHeader === true
          ? ''
          : meta.businessOwnerId != null && String(meta.businessOwnerId).trim() !== ''
            ? String(meta.businessOwnerId).trim()
            : readBusinessOwnerId() || '';
      const mergedHeaders = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headerBiz ? { 'x-business-owner-id': headerBiz } : {}),
        ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
        ...(options.headers || {}),
      };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const config = {
        ...options,
        headers: mergedHeaders,
        signal: controller.signal,
      };

      try {
        const response = await fetch(url, config);
        clearTimeout(timeoutId);
        if (!response.ok) {
          let errBody = null;
          let detail = '';
          try {
            errBody = await response.json();
            detail =
              errBody.message || errBody.error || (typeof errBody === 'string' ? errBody : '');
            if (errBody.error && errBody.error !== detail)
              detail = `${detail} ${errBody.error}`.trim();
            if (Array.isArray(errBody.details) && errBody.details.length > 0) {
              detail = `${detail}: ${errBody.details.join(', ')}`.trim();
            }
          } catch {
            errBody = null;
          }
          const isDisabledForbidden =
            response.status === 403 &&
            (errBody?.code === 'ACCOUNT_NOT_APPROVED' ||
              errBody?.code === 'ORG_ADMIN_INACTIVE' ||
              /account is not approved yet|organization administrator account is disabled/i.test(
                String(detail || '')
              ));
          if ((response.status === 401 || isDisabledForbidden) && token && !isPublicAuthEndpoint(endpoint)) {
            notifySessionExpired();
          }
          if (response.status === 413) {
            detail =
              typeof detail === 'string' && detail.trim()
                ? detail
                : 'Request too large — try a smaller receipt image or PDF.';
          }
          if (typeof detail === 'object' && detail != null) {
            detail = String(detail.message || JSON.stringify(detail));
          }
          // Retry once on transient server errors for idempotent reads (Atlas/network hiccups).
          if (
            isIdempotent &&
            attempt < maxAttempts &&
            (response.status === 502 || response.status === 503 || response.status === 504)
          ) {
            lastError = new Error(`HTTP ${response.status}`);
            await new Promise((r) => setTimeout(r, 600 * attempt));
            continue;
          }
          const err = new Error(
            detail ? `HTTP ${response.status}: ${detail}` : `HTTP error! status: ${response.status}`
          );
          err.status = response.status;
          if (errBody && typeof errBody === 'object') err.body = errBody;
          throw err;
        }
        if (response.status === 204 || response.status === 205) {
          return null;
        }
        const text = await response.text();
        if (!text.trim()) return null;
        try {
          return JSON.parse(text);
        } catch {
          return null;
        }
      } catch (error) {
        clearTimeout(timeoutId);
        // Network failure / timeout ("Failed to fetch", "Load failed", AbortError) — retry safe reads.
        const isNetworkLevel =
          error?.name === 'AbortError' ||
          error?.name === 'TypeError' ||
          /failed to fetch|load failed|network/i.test(String(error?.message || ''));
        if (isIdempotent && attempt < maxAttempts && isNetworkLevel) {
          lastError = error;
          await new Promise((r) => setTimeout(r, 600 * attempt));
          continue;
        }
        if (error?.name === 'AbortError') {
          const timeoutErr = new Error(
            'Request timed out. Please check your connection and try again.'
          );
          timeoutErr.status = 0;
          console.error('API request timed out:', url);
          throw timeoutErr;
        }
        if (!meta?.suppressConsoleError && !options?.suppressConsoleError && error?.status !== 404) {
          console.error('API request failed:', error);
        }
        throw error;
      }
    }

    throw lastError || new Error('Request failed');
  }

  // Bootstrap — consolidated initial-load payload (one round-trip instead of 7+ calls)
  async getBootstrap(opts = {}) {
    const { minimal = false, includeReceipts = false, scopeOnly = '' } = opts;
    const qs = new URLSearchParams();
    if (minimal) qs.set('minimal', '1');
    if (includeReceipts) qs.set('includeReceipts', '1');
    if (scopeOnly) qs.set('scopeOnly', scopeOnly);
    const q = qs.toString();
    const meta = { ...metaPartySkipTenant(opts) };
    // The minimal payload is workspace-independent (reporting = scope=all, parties by user).
    // Never send a possibly-stale x-business-owner-id header, which would 404 before owners resolve.
    if (minimal) meta.skipBusinessOwnerHeader = true;
    return this.request(`/bootstrap${q ? `?${q}` : ''}`, {}, meta);
  }

  // Auth
  async signup(data) {
    return this.request('/signup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async login(data) {
    return this.request('/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateBillHeader(billHeader) {
    return this.request('/bill-header', {
      method: 'PATCH',
      body: JSON.stringify(billHeader),
    });
  }

  /** Verify the new-device login code. Returns { token, user } on success. */
  async verifyLoginOtp(data) {
    return this.request('/login/verify-otp', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Resend the new-device login code (optionally on a different channel). */
  async resendLoginOtp(data) {
    return this.request('/login/resend-otp', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** OTP password reset — step 1: request a code via email or phone. */
  async requestPasswordResetOtp(data) {
    return this.request('/password-reset/request', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** OTP password reset — step 2: verify the code and set a new password. */
  async verifyPasswordResetOtp(data) {
    return this.request('/password-reset/verify', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Upgrade a Personal Khata account to a business admin / party account. */
  async upgradeAccount(data) {
    return this.request('/account/upgrade', {
      method: 'POST',
      body: JSON.stringify(data ?? {}),
    });
  }

  // Legacy email-link password reset (kept for any links already sent).
  async forgotPassword(data) {
    return this.request('/forgot-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async resetPassword(token, data) {
    return this.request(`/reset-password/${token}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  /** All organization admins (pending + approved + rejected + disabled) for super-admin audit. */
  async getSuperAdminOrganizationAdmins() {
    return this.request('/super-admin/organization-admins');
  }

  /** @deprecated Same as getSuperAdminOrganizationAdmins — name kept for compatibility. */
  async getSuperAdminPendingAdmins() {
    return this.getSuperAdminOrganizationAdmins();
  }

  async approveOrganizationAdmin(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/admins/${safe}/approve`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
  }

  async rejectOrganizationAdmin(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/admins/${safe}/reject`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
  }

  async disableOrganizationAdmin(id, reason = '') {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/admins/${safe}/disable`, {
      method: 'PATCH',
      body: JSON.stringify({ reason }),
    });
  }

  async enableOrganizationAdmin(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/admins/${safe}/enable`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
  }

  async deleteOrganizationAdmin(id, confirmEmail = '') {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/admins/${safe}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirmEmail }),
    });
  }

  async getSuperAdminPartyUsers() {
    return this.request('/super-admin/party-users');
  }

  async disableSuperAdminPartyUser(id, reason = '') {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/party-users/${safe}/disable`, {
      method: 'PATCH',
      body: JSON.stringify({ reason }),
    });
  }

  async enableSuperAdminPartyUser(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/party-users/${safe}/enable`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
  }

  async deleteSuperAdminPartyUser(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/super-admin/party-users/${safe}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  }

  // Users / Approvals
  async getUsers() {
    return this.request('/users');
  }

  async getPendingUsers() {
    return this.request('/users/pending');
  }

  async approveUser(id, data) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(
      `/users/${safe}/approve`,
      {
        method: 'PATCH',
        body: JSON.stringify(data ?? {}),
      },
      { skipBusinessOwnerHeader: true }
    );
  }

  async rejectUser(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/users/${safe}/reject`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
  }

  async disableUser(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/users/${safe}/disable`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
  }

  async enableUser(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/users/${safe}/enable`, {
      method: 'PATCH',
      body: JSON.stringify({}),
    });
  }

  async updateUserParty(id, data) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(
      `/users/${safe}/party`,
      {
        method: 'PATCH',
        body: JSON.stringify(data ?? {}),
      },
      { skipBusinessOwnerHeader: true }
    );
  }

  async deleteUser(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/users/${safe}`, {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
  }

  // Personal Khata — server-synced so the same account shows the same data on any device/browser.
  async getPersonalKhata() {
    return this.request('/personal-khata', {}, { skipBusinessOwnerHeader: true });
  }

  async savePersonalKhata(payload) {
    return this.request(
      '/personal-khata?ackOnly=1',
      {
        method: 'PUT',
        body: JSON.stringify(payload ?? {}),
      },
      { skipBusinessOwnerHeader: true }
    );
  }

  // Business Owners
  async getBusinessOwners(filters = {}) {
    return this.request('/businessOwners', {}, metaPartySkipTenant(filters));
  }

  /** Resolve one workspace owner by id — used when party JWT cannot list all owners. */
  async getBusinessOwner(id) {
    const idStr = String(id ?? '').trim();
    const safe = encodeURIComponent(idStr);
    return this.request(`/businessOwners/${safe}`, {}, { businessOwnerId: idStr });
  }

  async createBusinessOwner(data) {
    return this.request('/businessOwners', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateBusinessOwner(id, data) {
    return this.request(`/businessOwners/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteBusinessOwner(id, _opts = {}) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/businessOwners/${safe}`, { method: 'DELETE' });
  }

  async getTrashedBusinessOwners() {
    return this.request('/businessOwners/trash');
  }

  async restoreBusinessOwner(id) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    return this.request(`/businessOwners/${safe}/restore`, { method: 'POST' });
  }

  async deletePermanentBusinessOwner(id, opts = {}) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    const q = opts.force ? '?force=true' : '';
    return this.request(`/businessOwners/${safe}/permanent${q}`, { method: 'DELETE' });
  }

  // Dashboard
  async getDashboardStats() {
    return this.request('/dashboard');
  }

  // Collections
  async getCollections(filters = {}) {
    return this.request('/collections', {}, metaPartySkipTenant(filters));
  }

  async getCollection(id) {
    return this.request(`/collections/${id}`);
  }

  async createCollection(data) {
    return this.request('/collections', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateCollection(id, data) {
    return this.request(`/collections/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteCollection(id) {
    return this.request(`/collections/${id}`, {
      method: 'DELETE',
    });
  }

  // Parties
  async getParties(filters = {}) {
    return this.request('/parties', {}, metaPartySkipTenant(filters));
  }

  async getParty(id) {
    return this.request(`/parties/${id}`);
  }

  async createParty(data) {
    return this.request('/parties', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateParty(id, data) {
    return this.request(`/parties/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteParty(id) {
    return this.request(`/parties/${id}`, {
      method: 'DELETE',
    });
  }

  async getTrashedParties() {
    return this.request('/parties/trash');
  }

  async restoreParty(id) {
    return this.request(`/parties/${id}/restore`, {
      method: 'POST',
    });
  }

  async deletePermanentParty(id) {
    return this.request(`/parties/${id}/permanent`, {
      method: 'DELETE',
    });
  }

  // Ghausia Lots
  async getGhausiaLots(opts = {}) {
    const qs = new URLSearchParams();
    if (opts.scope === 'all') qs.set('scope', 'all');
    if (opts.partyScope === 'all') qs.set('partyScope', 'all');
    const q = qs.toString();
    return this.request(`/ghausiaLots${q ? `?${q}` : ''}`, {}, metaPartySkipTenant(opts));
  }

  async getGhausiaLot(id) {
    return this.request(`/ghausiaLots/${id}`);
  }

  async createGhausiaLot(data, businessOwnerId) {
    return this.request(
      '/ghausiaLots',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      { businessOwnerId }
    );
  }

  async updateGhausiaLot(id, data, businessOwnerId) {
    return this.request(
      `/ghausiaLots/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      },
      { businessOwnerId }
    );
  }

  async approveLotCompletion(id, opts = {}) {
    const { businessOwnerId, ownerBillingChoice, ownerBillAmount, skipBillable } = opts || {};
    const body = {};
    if (ownerBillingChoice) body.ownerBillingChoice = ownerBillingChoice;
    if (skipBillable) body.skipBillable = skipBillable;
    if (
      ownerBillAmount != null &&
      ownerBillAmount !== '' &&
      Number.isFinite(Number(ownerBillAmount))
    ) {
      body.ownerBillAmount = Number(ownerBillAmount);
    }
    return this.request(
      `/ghausiaLots/${id}/approve-completion`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
      { businessOwnerId }
    );
  }

  async rejectLotCompletion(id, rejectionNote, businessOwnerId) {
    return this.request(
      `/ghausiaLots/${id}/reject-completion`,
      {
        method: 'POST',
        body: JSON.stringify({ rejectionNote }),
      },
      { businessOwnerId }
    );
  }

  async deleteGhausiaLot(id, businessOwnerId) {
    return this.request(
      `/ghausiaLots/${id}`,
      {
        method: 'DELETE',
      },
      { businessOwnerId }
    );
  }

  // Party Edits
  async getPartyEdits(opts = {}) {
    const qs = new URLSearchParams();
    if (opts.scope === 'all') qs.set('scope', 'all');
    if (opts.partyScope === 'all') qs.set('partyScope', 'all');
    if (opts.includeReceipts) qs.set('includeReceipts', '1');
    const q = qs.toString();
    return this.request(`/partyEdits${q ? `?${q}` : ''}`, {}, metaPartySkipTenant(opts));
  }

  async getPartyEditByLotId(lotId, opts = {}) {
    const qs = new URLSearchParams();
    if (opts.includeReceipts) qs.set('includeReceipts', '1');
    if (opts.includeLotImages) qs.set('includeLotImages', '1');
    if (opts.includeVoiceNotes) qs.set('includeVoiceNotes', '1');
    const biz = opts.businessOwnerId != null ? String(opts.businessOwnerId).trim() : '';
    if (biz) qs.set('businessOwnerId', biz);
    const q = qs.toString();
    return this.request(
      `/partyEdits/lot/${lotId}${q ? `?${q}` : ''}`,
      {},
      { businessOwnerId: biz || undefined, ...metaPartySkipTenant(opts) }
    );
  }

  async createPartyEdit(data) {
    return this.request('/partyEdits', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updatePartyEdit(id, data) {
    return this.request(`/partyEdits/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async upsertPartyEditByLotId(lotId, data, businessOwnerId, opts = {}) {
    return this.request(
      `/partyEdits/lot/${lotId}`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
      { businessOwnerId, ...metaPartySkipTenant(opts) }
    );
  }

  // Party Ledger
  async getPartyLedger(partyId = null) {
    const endpoint = partyId ? `/partyLedger?partyId=${partyId}` : '/partyLedger';
    return this.request(endpoint);
  }

  async createLedgerEntry(data) {
    return this.request('/partyLedger', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Payments
  async getPayments(filters = {}) {
    const qs = new URLSearchParams();
    if (filters.scope === 'all') qs.set('scope', 'all');
    if (filters.partyScope === 'all') qs.set('partyScope', 'all');
    if (filters.partyId) qs.set('partyId', filters.partyId);
    const q = qs.toString();
    return this.request(`/payments${q ? `?${q}` : ''}`, {}, metaPartySkipTenant(filters));
  }

  async getPartyPayments(partyId) {
    return this.request(`/payments?partyId=${partyId}`);
  }

  /** Fetch a single payment incl. its slip image (list payloads omit the base64 blob for size). */
  async getPayment(id, opts = {}) {
    const safe = encodeURIComponent(String(id ?? '').trim());
    const biz = opts.businessOwnerId != null ? String(opts.businessOwnerId).trim() : '';
    return this.request(
      `/payments/${safe}`,
      {},
      {
        businessOwnerId: biz || undefined,
        ...metaPartySkipTenant(opts),
      }
    );
  }

  async createPayment(data, businessOwnerId) {
    return this.request(
      '/payments',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      { businessOwnerId }
    );
  }

  async updatePayment(id, data, businessOwnerId) {
    return this.request(
      `/payments/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      },
      { businessOwnerId }
    );
  }

  async deletePayment(id, businessOwnerId) {
    return this.request(
      `/payments/${id}`,
      {
        method: 'DELETE',
      },
      { businessOwnerId }
    );
  }

  // Owner Bills (Hard-form & Ledger Bill Settlement)
  async getOwnerBills(businessOwnerId) {
    return this.request('/ownerBills', {}, { businessOwnerId });
  }

  async getOwnerBill(id, businessOwnerId) {
    return this.request(`/ownerBills/${id}`, {}, { businessOwnerId });
  }

  async createOwnerBill(data, businessOwnerId) {
    return this.request(
      '/ownerBills',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      { businessOwnerId }
    );
  }

  async updateOwnerBill(id, data, businessOwnerId) {
    return this.request(
      `/ownerBills/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(data),
      },
      { businessOwnerId }
    );
  }

  async deleteOwnerBill(id, businessOwnerId) {
    return this.request(
      `/ownerBills/${id}`,
      {
        method: 'DELETE',
      },
      { businessOwnerId }
    );
  }

  async markLegacyOwnerPaymentsSettled(paymentIds, businessOwnerId) {
    return this.request(
      '/ownerBills/mark-legacy-settled',
      {
        method: 'POST',
        body: JSON.stringify({ paymentIds }),
      },
      { businessOwnerId }
    );
  }

  async addOwnerBillSettlement(billId, data, businessOwnerId) {
    return this.request(
      `/ownerBills/${billId}/settlements`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      { businessOwnerId }
    );
  }

  // Rate Calculations
  async getRateCalculations() {
    return this.request('/rateCalculations');
  }

  async createRateCalculation(data) {
    return this.request('/rateCalculations', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateRateCalculation(id, data) {
    return this.request(`/rateCalculations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // Saved Designs
  async getSavedDesigns() {
    return this.request('/savedDesigns');
  }

  async getSavedDesign(id) {
    return this.request(`/savedDesigns/${id}`);
  }

  async createSavedDesign(data) {
    return this.request('/savedDesigns', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateSavedDesign(id, data) {
    return this.request(`/savedDesigns/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteSavedDesign(id) {
    return this.request(`/savedDesigns/${id}`, {
      method: 'DELETE',
    });
  }

  // In-app notifications (lot reject / pending review)
  async getNotificationsBundle() {
    return this.request('/notifications/bundle');
  }

  async getNotifications() {
    return this.request('/notifications');
  }

  async getNotificationUnreadCount() {
    return this.request('/notifications/unread-count');
  }

  async markNotificationRead(id) {
    return this.request(`/notifications/${id}/read`, { method: 'PATCH' });
  }

  async markAllNotificationsRead() {
    return this.request('/notifications/read-all', { method: 'POST' });
  }

  async markNotificationsReadByContext(context) {
    return this.request('/notifications/read-by-context', {
      method: 'POST',
      body: JSON.stringify(context),
    });
  }

  // Admin Broadcasts
  async getActiveBroadcasts() {
    return this.request('/notifications/active-broadcasts');
  }

  async createBroadcast(data) {
    return this.request('/notifications/broadcast', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async stopBroadcast(id) {
    return this.request(`/notifications/broadcast/${id}/stop`, { method: 'PUT' });
  }

  // Party Motivation Insights
  async getPartyMotivation() {
    return this.request('/notifications/party-motivation');
  }

  async getAllPartyMotivation() {
    return this.request('/notifications/all-party-motivation');
  }

  // Web Push Notifications
  async subscribePushNotification(subscription) {
    return this.request('/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
    });
  }

  async unsubscribePushNotification(endpoint, authToken = '') {
    const cleanEndpoint = String(endpoint || '').trim();
    if (!cleanEndpoint) return { ok: true };
    const headers = authToken ? { Authorization: `Bearer ${authToken}` } : undefined;
    return this.request('/notifications/unsubscribe', {
      method: 'POST',
      ...(headers ? { headers } : {}),
      body: JSON.stringify({ endpoint: cleanEndpoint }),
    });
  }
}

export const apiService = new ApiService();
export default apiService;
