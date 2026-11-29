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
