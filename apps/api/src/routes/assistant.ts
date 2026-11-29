import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { langSchema } from '@mainline/shared/schemas';
import { ask } from '../services/assistant';
import { aiCaller } from '../lib/ai';
import { limit } from '../lib/rateLimit';
import { currentUser } from '../lib/session';

const body = z.object({
  question: z.string().trim().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(6000) })).max(20).optional(),
  context: z.string().max(30000).optional(),
  lang: langSchema.optional(),
});

export async function assistantRoutes(app: FastifyInstance) {
  app.post('/api/assistant', { ...limit(12), bodyLimit: 128 * 1024 }, async (req) => ask(body.parse(req.body), aiCaller(await currentUser(req), req.ip)));
}
