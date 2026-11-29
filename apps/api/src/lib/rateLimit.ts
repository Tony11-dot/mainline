/**
 * The one way a route asks for a per-IP limit: `app.post(url, limit(30), handler)`. The plugin is registered
 * once in app.ts; the key is the client address, which is the real one only because of `trustProxy: 1`.
 */
export const limit = (max: number, timeWindow = '1 minute') => ({ config: { rateLimit: { max, timeWindow } } });
