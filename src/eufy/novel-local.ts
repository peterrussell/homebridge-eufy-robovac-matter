/**
 * LAN link to a "novel"-protocol RoboVac (e.g. the L60 SES).
 *
 * These robots still speak the Tuya LAN protocol (3.3, TCP 6668), but with the
 * same protobuf-encoded DPS they report to the cloud (152 mode control,
 * 153 work status, ...) instead of the legacy DPS used by `RoboVac`. A DP query
 * only returns the plain (non-protobuf) DPS; the protobuf ones are pushed by
 * the robot whenever they change, so the socket is kept open and every push is
 * handed to the owner as a partial DPS map.
 *
 * The link is best-effort: the owner (the cloud backend) keeps working over the
 * cloud whenever this link is down, and the link reconnects by itself with a
 * backoff. The robot only accepts a few concurrent LAN connections, so exactly
 * one socket is used and a refused connection is simply retried later.
 */

import TuyAPI from 'tuyapi';

import type { Logger } from '../robovac-api';
import { LOCAL_COMMAND_TIMEOUT_MS, LOCAL_RECONNECT_MAX_MS, LOCAL_RECONNECT_MIN_MS } from '../settings';

export type DpsMap = Record<string, unknown>;
export type DpsWrite = Record<string, string | number | boolean>;

export interface NovelLocalOptions {
    name: string;
    deviceId: string;
    /** Robot's LAN IP. When omitted the robot is located by Tuya UDP discovery. */
    ip?: string;
    /** Tuya LAN protocol version (default 3.3). */
    protocolVersion?: string;
    /**
     * Returns the robot's local key (from the cloud device record). Called with
     * `refresh = true` after the robot rejected the cached key, which happens
     * when it has been reset / re-paired (that issues a new key).
     */
    getLocalKey(refresh: boolean): Promise<string | undefined>;
    /** A (partial) DPS update arrived from the robot. */
    onDps(dps: DpsMap): void;
    /** The link went up or down. */
    onConnectionChange(connected: boolean): void;
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

function isDpsObject(value: unknown): value is { dps: DpsMap } {
    return typeof value === 'object' && value !== null && typeof (value as { dps?: unknown }).dps === 'object' && (value as { dps?: unknown }).dps !== null;
}

export class NovelLocalLink {
    private device?: TuyAPI;
    private up = false;
    private stopped = true;
    private connecting = false;
    private retryTimer?: NodeJS.Timeout;
    private retryDelay = LOCAL_RECONNECT_MIN_MS;
    /** Set after the robot rejected our key, so the next attempt re-fetches it. */
    private keyRejected = false;
    private loggedDown = false;

    constructor(private readonly options: NovelLocalOptions, private readonly log: Logger) {}

    get connected(): boolean {
        return this.up;
    }

    /** Begin connecting (and keep reconnecting) in the background. */
    start(): void {
        if (!this.stopped) {
            return;
        }
        this.stopped = false;
        void this.connect();
    }

    async stop(): Promise<void> {
        this.stopped = true;
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = undefined;
        }
        this.teardown();
    }

    /** Write DPS to the robot over the LAN. Rejects when the link is down or the robot does not acknowledge. */
    async set(dps: DpsWrite): Promise<void> {
        const device = this.device;
        if (!this.up || !device) {
            throw new Error('local link is down');
        }
        const reply = await withTimeout(
            device.set({ multiple: true, data: dps, shouldWaitForResponse: true }),
            LOCAL_COMMAND_TIMEOUT_MS,
            'local command',
        );
        // A robot that cannot decrypt our frame answers with a plain error string.
        if (typeof reply === 'string') {
            throw new Error(`robot rejected the local command: ${reply}`);
        }
    }

    private scheduleReconnect(): void {
        if (this.stopped || this.retryTimer) {
            return;
        }
        const delay = this.retryDelay;
        this.retryDelay = Math.min(this.retryDelay * 2, LOCAL_RECONNECT_MAX_MS);
        this.retryTimer = setTimeout(() => {
            this.retryTimer = undefined;
            void this.connect();
        }, delay);
        this.retryTimer.unref();
    }

    private teardown(): void {
        const device = this.device;
        this.device = undefined;
        if (device) {
            device.removeAllListeners();
            // tuyapi emits 'error' from late socket callbacks; keep a sink so a
            // discarded device can never raise an unhandled 'error' event.
            device.on('error', () => undefined);
            try {
                device.disconnect();
            } catch {
                /* already closed */
            }
        }
        if (this.up) {
            this.up = false;
            this.options.onConnectionChange(false);
        }
    }

    private fail(reason: string): void {
        if (!this.loggedDown) {
            // Log the first failure of an outage at info level, the retries at debug.
            this.log.info(`[${this.options.name}] local (LAN) link unavailable: ${reason}. Using the cloud; will keep retrying.`);
            this.loggedDown = true;
        } else {
            this.log.debug(`[${this.options.name}] local link retry failed: ${reason}`);
        }
        this.teardown();
        this.scheduleReconnect();
    }

    private async connect(): Promise<void> {
        if (this.stopped || this.connecting || this.up) {
            return;
        }
        this.connecting = true;
        try {
            const key = await this.options.getLocalKey(this.keyRejected);
            if (!key) {
                this.fail('no local key available from the cloud yet');
                return;
            }

            const device = new TuyAPI({
                id: this.options.deviceId,
                key,
                ip: this.options.ip,
                version: this.options.protocolVersion ?? '3.3',
                // We issue our own query below so we can validate the answer.
                issueGetOnConnect: false,
                issueRefreshOnConnect: false,
            });
            this.device = device;

            device.on('error', (error: Error) => {
                this.log.debug(`[${this.options.name}] local link error:`, error instanceof Error ? error.message : error);
            });
            const onData = (data: unknown): void => {
                if (this.device === device && isDpsObject(data)) {
                    this.options.onDps(data.dps);
                }
            };
            device.on('data', onData);
            device.on('dp-refresh', onData);
            device.on('disconnected', () => {
                if (this.device !== device) {
                    return;
                }
                const wasUp = this.up;
                this.teardown();
                if (wasUp) {
                    this.log.info(`[${this.options.name}] local (LAN) link lost; using the cloud until it is back.`);
                    this.loggedDown = true;
                }
                this.scheduleReconnect();
            });

            if (!this.options.ip) {
                await device.find({ timeout: 10 });
            }
            if (this.stopped) {
                return;
            }
            await device.connect();

            // Validate the key with a query: a robot that cannot decrypt our
            // frames replies with a plain error string (or not at all).
            const reply = await withTimeout(device.get({ schema: true }), LOCAL_COMMAND_TIMEOUT_MS, 'local status query');
            if (this.stopped || this.device !== device) {
                return;
            }
            if (!isDpsObject(reply)) {
                this.keyRejected = true;
                this.fail('the robot did not accept the local key (it changes when the robot is reset); fetching a fresh one');
                return;
            }

            this.keyRejected = false;
            this.retryDelay = LOCAL_RECONNECT_MIN_MS;
            this.loggedDown = false;
            this.up = true;
            this.log.info(`[${this.options.name}] local (LAN) link connected; status now updates instantly.`);
            this.options.onConnectionChange(true);
            this.options.onDps(reply.dps);
        } catch (error) {
            if (!this.stopped) {
                this.fail(error instanceof Error ? error.message : String(error));
            }
        } finally {
            this.connecting = false;
        }
    }
}
