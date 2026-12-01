/**
 * Eufy account login → a logged-in Tuya cloud client.
 *
 * Ported from martijnpoppen/eufy-clean (MIT): authenticate to the eufy cloud
 * (v2 app endpoint, falling back to v1), take the returned user_id, and use it
 * for the Tuya enhanced (uid) login. Uses Node's built-in `fetch`.
 */

import crypto from 'crypto';
import fs from 'fs';

import type { Logger } from '../robovac-api';
import { LOGIN_RETRY_MAX_MS, LOGIN_RETRY_MIN_MS } from '../settings';
import { EUFY_DOMAIN_CONFIGS, TUYA_APP } from './constants';
import { TuyaCloud, type TuyaSession } from './tuya-cloud';

/**
 * Does this cloud error mean our session is dead (so logging in again can
 * help)? Deliberately an allow-list: anything else - the robot being offline,
 * a rate limit, a network hiccup - is NOT cured by a new login, and logging in
 * needlessly burns the account's small daily login allowance.
 */
export function isSessionError(message: string): boolean {
    if (/USER_SESSION_LIMIT|too many|FREQUENCY/i.test(message)) {
        return false; // rate limited - a new login would only make it worse
    }
    return /SESSION_?(INVALID|LOSS|LOST|EXPIRED?|TIMEOUT)|SID_INVALID|NEED_LOGIN|NOT_LOGIN|Must call login/i.test(message);
}

export class EufyCloudSession {
    private readonly openudid = crypto.randomBytes(16).toString('hex');
    private tuya?: TuyaCloud;
    private loginInFlight?: Promise<void>;
    private loginFailures = 0;
    private loginBlockedUntil = 0;
    /** A session resumed from disk that a successful call has not yet proven good. */
    private resumedUnverified = false;

    constructor(
        private readonly username: string,
        private readonly password: string,
        private readonly log: Logger,
        /** File to persist the Tuya session so restarts don't re-login (daily-rate-limited). */
        private readonly sessionFile?: string,
    ) {}

    /**
     * Log in (or resume a saved session). Concurrent callers share one attempt,
     * and after a failed attempt further ones are refused for a growing while,
     * so a broken login can never turn into a login storm.
     */
    async login(): Promise<void> {
        if (this.tuya) {
            return;
        }
        if (!this.loginInFlight) {
            this.loginInFlight = this.doLogin().finally(() => {
                this.loginInFlight = undefined;
            });
        }
        return this.loginInFlight;
    }

    /**
     * Run a Tuya cloud call, logging in first if needed. Only when the failure
     * shows the session itself is dead (see `isSessionError`) does it log in
     * again and retry once; every other error is passed straight on.
     */
    async call<T>(fn: (tuya: TuyaCloud) => Promise<T>): Promise<T> {
        await this.login();
        try {
            const result = await fn(this.getTuya());
            this.resumedUnverified = false; // the session just worked
            return result;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            // Re-login and retry once when the session itself looks dead. A session
            // resumed from disk was never verified against the cloud and may have
            // expired server-side while we were down, and the cloud does not always
            // name that in a way `isSessionError` recognises — so the first failure
            // on such a session also forces one re-login. This is bounded (the flag
            // clears below and after any successful call), so it cannot storm.
            if (!isSessionError(message) && !this.resumedUnverified) {
                throw error;
            }
            this.resumedUnverified = false;
            this.log.debug(`cloud session rejected (${message}); logging in again once`);
            this.invalidate();
            await this.login();
            return await fn(this.getTuya());
        }
    }

    private async doLogin(): Promise<void> {
        // 1. Resume a saved session if we have one — this performs NO network
        //    login, so restarts don't count against Tuya's daily login limit.
        const cached = this.loadSession();
        if (cached) {
            this.tuya = new TuyaCloud({ ...TUYA_APP, region: cached.region, session: cached });
            this.resumedUnverified = true; // not yet proven good against the cloud
            this.log.info('Resumed saved Tuya cloud session (no login needed)');
            return;
        }

        // 2. No cached session — perform a full login and save it.
        const wait = this.loginBlockedUntil - Date.now();
        if (wait > 0) {
            throw new Error(`eufy login postponed for another ${Math.ceil(wait / 60_000)} min after ${this.loginFailures} failed attempt(s)`);
        }
        try {
            const session = await this.eufyLogin();
            const uid = session?.user_id;
            if (!uid) {
                throw new Error('eufy login failed (no user_id returned)');
            }

            const tuya = new TuyaCloud({ ...TUYA_APP, region: 'EU' });
            try {
                await tuya.loginEx(uid, 'EU');
                this.log.info('Tuya cloud login successful (EU)');
            } catch (euError) {
                this.log.debug('Tuya cloud EU login failed, trying US:', euError);
                await tuya.loginEx(uid, 'US');
                this.log.info('Tuya cloud login successful (US)');
            }
            this.tuya = tuya;
            this.loginFailures = 0;
            this.loginBlockedUntil = 0;
            this.saveSession(tuya.exportSession());
        } catch (error) {
            this.loginFailures += 1;
            const delay = Math.min(LOGIN_RETRY_MIN_MS * 2 ** (this.loginFailures - 1), LOGIN_RETRY_MAX_MS);
            this.loginBlockedUntil = Date.now() + delay;
            throw error;
        }
    }

    /** Drop the current session (e.g. after it's rejected) so the next login re-authenticates. */
    invalidate(): void {
        this.tuya = undefined;
        if (this.sessionFile) {
            try {
                fs.rmSync(this.sessionFile, { force: true });
            } catch {
                /* ignore */
            }
        }
    }

    private loadSession(): TuyaSession | null {
        if (!this.sessionFile) {
            return null;
        }
        try {
            const s = JSON.parse(fs.readFileSync(this.sessionFile, 'utf8')) as TuyaSession;
            if (s?.sid && s?.deviceID && s?.endpoint && s?.region) {
                return s;
            }
        } catch {
            /* no usable cache */
        }
        return null;
    }

    private saveSession(s: TuyaSession | null): void {
        if (!this.sessionFile || !s) {
            return;
        }
        try {
            fs.writeFileSync(this.sessionFile, JSON.stringify(s), { mode: 0o600 });
        } catch (e) {
            this.log.debug('Could not persist Tuya session:', e);
        }
    }

    private async eufyLogin(): Promise<{ access_token?: string; user_id?: string } | null> {
        for (const cfg of EUFY_DOMAIN_CONFIGS) {
            try {
                const res = await fetch(cfg.url, {
                    method: 'POST',
                    headers: {
                        category: cfg.category,
                        Accept: '*/*',
                        openudid: this.openudid,
                        'Content-Type': 'application/json',
                        clientType: '1',
                        language: 'nl',
                        'User-Agent': 'EufyHome-Android-3.1.3-753',
                        timezone: 'Europe/Berlin',
                        country: 'NL',
                    },
                    body: JSON.stringify({
                        email: this.username,
                        password: this.password,
                        client_id: cfg.client_id,
                        client_secret: cfg.client_secret,
                    }),
                    signal: AbortSignal.timeout(15000),
                });
                const data = await res.json() as { access_token?: string; user_id?: string };
                if (data?.access_token && data?.user_id) {
                    this.log.info(`eufy login successful (${cfg.label})`);
                    return data;
                }
                this.log.debug(`eufy login via ${cfg.label} returned no token/user_id`);
            } catch (error) {
                this.log.debug(`eufy login via ${cfg.label} failed:`, error);
            }
        }
        return null;
    }

    getTuya(): TuyaCloud {
        if (!this.tuya) {
            throw new Error('Not logged in to the eufy/Tuya cloud');
        }
        return this.tuya;
    }

    get loggedIn(): boolean {
        return !!this.tuya;
    }
}
