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
import type { Logger } from '../robovac-api';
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
export declare class NovelLocalLink {
    private readonly options;
    private readonly log;
    private device?;
    private up;
    private stopped;
    private connecting;
    private retryTimer?;
    private retryDelay;
    /** Set after the robot rejected our key, so the next attempt re-fetches it. */
    private keyRejected;
    private loggedDown;
    constructor(options: NovelLocalOptions, log: Logger);
    get connected(): boolean;
    /** Begin connecting (and keep reconnecting) in the background. */
    start(): void;
    stop(): Promise<void>;
    /** Write DPS to the robot over the LAN. Rejects when the link is down or the robot does not acknowledge. */
    set(dps: DpsWrite): Promise<void>;
    private scheduleReconnect;
    private teardown;
    private fail;
    private connect;
}
