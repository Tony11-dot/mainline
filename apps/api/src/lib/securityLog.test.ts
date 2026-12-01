import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyBaseLogger } from 'fastify';
import { resetSecurityWindows, securityEvent } from './securityLog';

const fakeLog = () => ({ info: vi.fn(), warn: vi.fn() }) as unknown as FastifyBaseLogger & { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn> };

beforeEach(resetSecurityWindows);

describe('securityEvent', () => {
  it('logs each event with its kind and details', () => {
    const log = fakeLog();
    securityEvent(log, 'sign_in', { provider: 'lichess', userId: 'u1' });
    expect(log.info).toHaveBeenCalledWith({ security: 'sign_in', provider: 'lichess', userId: 'u1' }, 'security event');
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('warns once the threshold is reached inside a minute, and again at each multiple', () => {
    const log = fakeLog();
    for (let i = 0; i < 4; i++) securityEvent(log, 'account_deleted', {}, 1000 + i);
    expect(log.warn).not.toHaveBeenCalled();
    securityEvent(log, 'account_deleted', {}, 1005);
    expect(log.warn).toHaveBeenCalledWith({ security: 'burst', event: 'account_deleted', count: 5, windowSec: 60 }, 'security burst');
    for (let i = 0; i < 5; i++) securityEvent(log, 'account_deleted', {}, 1010 + i);
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.warn.mock.calls[1]![0]).toMatchObject({ count: 10 });
  });

  it('starts counting again after the window, and counts each kind on its own', () => {
    const log = fakeLog();
    for (let i = 0; i < 4; i++) securityEvent(log, 'account_deleted', {}, 1000);
    securityEvent(log, 'sign_in_failed', {}, 1000);
    securityEvent(log, 'account_deleted', {}, 1000 + 61_000);
    expect(log.warn).not.toHaveBeenCalled();
  });
});
