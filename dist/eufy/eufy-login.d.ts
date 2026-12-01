/**
 * Eufy account login → a logged-in Tuya cloud client.
 *
 * Ported from martijnpoppen/eufy-clean (MIT): authenticate to the eufy cloud
 * (v2 app endpoint, falling back to v1), take the returned user_id, and use it
 * for the Tuya enhanced (uid) login. Uses Node's built-in `fetch`.
 */
import type { Logger } from '../robovac-api';
import { TuyaCloud } from './tuya-cloud';
/**
 * Does this cloud error mean our session is dead (so logging in again can
 * help)? Deliberately an allow-list: anything else - the robot being offline,
 * a rate limit, a network hiccup - is NOT cured by a new login, and logging in
 * needlessly burns the account's small daily login allowance.
 */
export declare function isSessionError(message: string): boolean;
export declare class EufyCloudSession {
    private readonly username;
    private readonly password;
    private readonly log;
    /** File to persist the Tuya session so restarts don't re-login (daily-rate-limited). */
    private readonly sessionFile?;
    private readonly openudid;
    private tuya?;
    private loginInFlight?;
    private loginFailures;
    private loginBlockedUntil;
    /** A session resumed from disk that a successful call has not yet proven good. */
    private resumedUnverified;
    constructor(username: string, password: string, log: Logger, 
    /** File to persist the Tuya session so restarts don't re-login (daily-rate-limited). */
    sessionFile?: string | undefined);
    /**
     * Log in (or resume a saved session). Concurrent callers share one attempt,
     * and after a failed attempt further ones are refused for a growing while,
     * so a broken login can never turn into a login storm.
     */
    login(): Promise<void>;
    /**
     * Run a Tuya cloud call, logging in first if needed. Only when the failure
     * shows the session itself is dead (see `isSessionError`) does it log in
     * again and retry once; every other error is passed straight on.
     */
    call<T>(fn: (tuya: TuyaCloud) => Promise<T>): Promise<T>;
    private doLogin;
    /** Drop the current session (e.g. after it's rejected) so the next login re-authenticates. */
    invalidate(): void;
    private loadSession;
    private saveSession;
    private eufyLogin;
    getTuya(): TuyaCloud;
    get loggedIn(): boolean;
}
