// NK15068 Desk: the one file that talks to the AI service. It is loaded only when the owner asks for a reading and a key is set (the
// Worker secret ANTHROPIC_API_KEY), so the tests, which hand in a stand-in, never load it. It uses the official Anthropic SDK. The model's
// answer is held to the shape below (structured outputs), and src/ai.js settles it by fixed rules afterwards.
// Run on 2026-11-30 against @anthropic-ai/sdk 1.15.0 and zod 4.6.7 under Node with a stand-in for the network (the request it builds, a good
// answer, a refusal, a cut-off answer, a malformed answer, and the errors 400, 401, 429, 500 and 529), and bundled by wrangler for a Worker.
// NOT run against the real service (no key was used): the first reading with the owner's key is the last test of this file.
// messages.create with the shape, and the shape's own parse(), are used in place of messages.parse(): parse() throws on a cut-off answer
// before its stop_reason can be read, and the owner would then be told "failed" where "did not finish" is the truth.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { AI } from './ai.js';

const Reading = z.object({
  category: z.string(),
  ruling: z.enum(['allow', 'review', 'deny']),
  reasons: z.array(z.string()),
  needs: z.array(z.string()),
  draft: z.object({ name: z.string(), message: z.string(), emoji: z.string(), color: z.string() }).nullable(),
  reply_if_no: z.string()
});

// apiKey is the owner's own key, read from the Worker's secrets by the caller. It is never logged and never put into an answer.
export function makeAsk(apiKey) {
  const client = new Anthropic({ apiKey, timeout: 45000, maxRetries: 1 });
  const format = zodOutputFormat(Reading);
  return async function ask({ system, user }) {
    try {
      const response = await client.messages.create({
        model: AI.model,
        max_tokens: 16000,
        // the standing text is the same for every request: marked so the service can keep it ready
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
        output_config: { effort: 'medium', format }
      });
      // the service's own safety check declined: the owner reads this one himself
      if (response.stop_reason === 'refusal') return { ok: false, problem: 'refused' };
      // (checked before the answer is parsed: an answer that was cut off is half a JSON text, and parsing it would only say "failed")
      if (response.stop_reason === 'max_tokens') return { ok: false, problem: 'cut' };
      const block = response.content.find(b => b.type === 'text');
      let output = null;
      try { output = block ? format.parse(block.text) : null; } catch (e) { output = null; }
      if (!output) return { ok: false, problem: 'cut' };
      return { ok: true, output, model: response.model };
    } catch (error) {
      // (for the Worker's log: what kind of failure it was. Never the key, and never a word of the request.)
      try { console.warn('[desk] the AI reader failed: ' + (error && typeof error.name === 'string' ? error.name : 'error') + (error && typeof error.status === 'number' ? ' ' + error.status : '')); } catch (e) { /* no log, no harm */ }
      if (error instanceof Anthropic.AuthenticationError) return { ok: false, problem: 'key' };
      if (error instanceof Anthropic.RateLimitError) return { ok: false, problem: 'busy' };
      if (error instanceof Anthropic.BadRequestError) return { ok: false, problem: 'failed' };
      if (error instanceof Anthropic.APIError) return { ok: false, problem: typeof error.status === 'number' && error.status >= 500 ? 'busy' : 'failed' };
      return { ok: false, problem: 'failed' };
    }
  };
}
