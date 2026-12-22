import { claudeConfigured, generateClaude } from './claude.ts';
import { geminiConfigured, generateGemini, HttpError, type GenerateOpts } from './gemini.ts';
import { getEnv } from './util.ts';

export { HttpError, parseJson, type ChatTurn, type GenerateOpts } from './gemini.ts';

/**
 * Uses Claude when ANTHROPIC_API_KEY is set, otherwise Gemini.
 * If both keys exist and the first provider is busy/down, the other one answers instead.
 * AI_PROVIDER=gemini|claude forces the order.
 */
export async function generate(opts: GenerateOpts): Promise<{ text: string; model: string }> {
  const preferGemini = getEnv('AI_PROVIDER')?.toLowerCase() === 'gemini';
  const order: Array<'claude' | 'gemini'> = [];
  if (claudeConfigured()) order.push('claude');
  if (geminiConfigured()) order[preferGemini ? 'unshift' : 'push']('gemini');
  if (!order.length) {
    throw new HttpError(500, 'No AI key set. Add ANTHROPIC_API_KEY (or GEMINI_API_KEY) in Netlify → Project configuration → Environment variables, then redeploy.');
  }

  let lastError: unknown;
  const started = Date.now();
  for (const provider of order) {
    try {
      return provider === 'claude' ? await generateClaude(opts) : await generateGemini(opts);
    } catch (e) {
      lastError = e;
      const transient = e instanceof HttpError && [429, 502, 503, 504].includes(e.status);
      if (!transient || Date.now() - started > 15000) throw e; // bad key, refusal, or no time left: don't try the other provider
    }
  }
  throw lastError;
}
