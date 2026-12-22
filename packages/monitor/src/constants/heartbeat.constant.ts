/** How long one heartbeat ping may take, in milliseconds (M17 design 2 §6.3). */
export const heartbeatPingTimeoutMs = 10_000;

/** The most requests one heartbeat ping makes: the first and one retry on a network error or a `5xx` (design 2 §6.3). */
export const heartbeatPingAttempts = 2;

/** The Warning a failed heartbeat ping raises; it never changes whether the run fails (design 2 §6.3). */
export const heartbeatFailedCode = 'Monitor/HeartbeatFailed';

/** The reason of an impaired run's heartbeat when `config.yml` sets no `failUrl`: nothing is pinged. */
export const heartbeatNoFailUrlReason =
  'the monitor is impaired and heartbeat.failUrl is not set, so nothing was pinged';
