import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.GEMINI_API_KEY = 'test-key';
process.env.AI_DAILY_BUDGET = '5';
process.env.AI_USER_DAILY = '4';
process.env.AI_GUEST_DAILY = '2';
delete process.env.DATABASE_URL;
const ai = await import('./ai');

const guest = (ip: string) => ai.aiCaller(undefined, ip);
const user = (id: string) => ai.aiCaller({ id }, '1.1.1.1');
const req = { system: 's', prompt: 'p' };

beforeEach(() => {
  vi.spyOn(ai.providers[0]!, 'generate').mockResolvedValue({ text: 'ok', model: 'm' });
});

describe('AI shares', () => {
  it('gives a guest a small share and keeps their spending off everyone else', async () => {
    const a = guest('203.0.113.1');
    await ai.generate(req, a);
    await ai.generate(req, a);
    const own = await ai.generate(req, a).catch((e: unknown) => e);
    expect(own).toBeInstanceOf(ai.AiResting);
    expect((own as InstanceType<typeof ai.AiResting>).own).toBe(true);
    // The refused request did not touch the overall ceiling (2 of 5 used), and another guest still gets answers.
    expect(await ai.budgetLeft()).toBe(3);
    await expect(ai.generate(req, guest('203.0.113.2'))).resolves.toMatchObject({ text: 'ok' });
  });

  it('gives a signed-in user a bigger share than a guest, and the overall ceiling still applies', async () => {
    // Used so far: 3 of 5. The user takes 2 more (their share is 4)...
    await ai.generate(req, user('u1'));
    await ai.generate(req, user('u1'));
    // ...and the ceiling is now spent, whoever asks.
    const rest = await ai.generate(req, user('u2')).catch((e: unknown) => e);
    expect(rest).toBeInstanceOf(ai.AiResting);
    expect((rest as InstanceType<typeof ai.AiResting>).own).toBe(false);
    expect(await ai.budgetLeft()).toBe(0);
  });
});

describe('guest network key', () => {
  it('leaves IPv4 alone and counts IPv4-mapped IPv6 as the IPv4 address', () => {
    expect(ai.guestNetwork('203.0.113.9')).toBe('203.0.113.9');
    expect(ai.guestNetwork('::ffff:203.0.113.9')).toBe('203.0.113.9');
  });

  it('keys IPv6 by its /64, however the address is written', () => {
    const net = '2001:0db8:0000:0042::/64';
    expect(ai.guestNetwork('2001:db8:0:42::1')).toBe(net);
    expect(ai.guestNetwork('2001:db8:0:42:aaaa:bbbb:cccc:dddd')).toBe(net);
    expect(ai.guestNetwork('2001:DB8:0:42:0:0:0:ffff')).toBe(net);
    expect(ai.guestNetwork('2001:db8:0:43::1')).not.toBe(net);
    expect(ai.guestNetwork('::1')).toBe('0000:0000:0000:0000::/64');
  });

  it('gives every address in a /64 the same caller, and another /64 a different one', () => {
    const a = guest('2001:db8:5:6:1::1');
    expect(guest('2001:db8:5:6:2::2')).toEqual(a);
    expect(guest('2001:db8:5:6:ffff:ffff:ffff:ffff').key).toBe(a.key);
    expect(guest('2001:db8:5:7::1').key).not.toBe(a.key);
    expect(a.share).toBe(2);
  });
});
