import Anthropic from '@anthropic-ai/sdk';
import { getEnv } from './util.ts';
import { HttpError, type GenerateOpts } from './gemini.ts';

// Cheapest current Claude model ($0.10 / $0.50 per million tokens); good at vision, JSON and chat.
const DEFAULT_MODEL = 'claude-haiku-5-5';

let client: Anthropic | null = null;
function getClient(): Anthropic {
  const apiKey = getEnv('ANTHROPIC_API_KEY');
  if (!apiKey) throw new HttpError(500, 'ANTHROPIC_API_KEY is not set.');
  // SDK retries a busy/overloaded answer once on its own; each attempt is capped so we reply
  // before Netlify's ~40s edge-function limit.
  return (client ??= new Anthropic({ apiKey, maxRetries: 1, timeout: 30_000 }));
}

export function claudeConfigured(): boolean {
  return !!getEnv('ANTHROPIC_API_KEY');
}

export async function generateClaude(opts: GenerateOpts): Promise<{ text: string; model: string }> {
  const model = getEnv('CLAUDE_MODEL') || DEFAULT_MODEL;

  const userContent: Anthropic.ContentBlockParam[] = [];
  if (opts.image) {
    userContent.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: opts.image.mimeType as Anthropic.Base64ImageSource['media_type'],
        data: opts.image.base64,
      },
    });
  }
  userContent.push({ type: 'text', text: opts.prompt });

  const messages: Anthropic.MessageParam[] = [];
  for (const t of opts.history || []) {
    if (!t.text?.trim()) continue;
    messages.push({ role: t.role === 'model' ? 'assistant' : 'user', content: t.text });
  }
  while (messages.length && messages[0].role !== 'user') messages.shift(); // first turn must be the user's
  messages.push({ role: 'user', content: userContent });

  const system = opts.json
    ? `${opts.system}\n\nRespond with only the JSON object, no prose and no code fences.`
    : opts.system;

  let response: Anthropic.Message;
  try {
    response = await getClient().messages.create({
      model,
      max_tokens: 16000,
      system,
      messages,
      output_config: { effort: opts.effort ?? 'low' },
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new HttpError(401, 'Your ANTHROPIC_API_KEY was rejected. Check it in Netlify environment variables.');
    }
    if (error instanceof Anthropic.PermissionDeniedError) {
      throw new HttpError(403, 'Your Anthropic key cannot use this model. Check billing/credits in the Claude Console.');
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new HttpError(429, 'Claude rate limit reached. Try again in a minute.');
    }
    if (error instanceof Anthropic.BadRequestError && /credit|balance|billing/i.test(error.message)) {
      throw new HttpError(402, 'Your Anthropic account is out of credits. Add credits in the Claude Console (Billing).');
    }
    if (error instanceof Anthropic.APIError) {
      const status = error.status ?? 502;
      throw new HttpError(status >= 500 ? 503 : 502, status >= 500
        ? 'Claude is overloaded right now. Wait a few seconds and try again.'
        : `Claude request failed (${status}): ${error.message.slice(0, 200)}`);
    }
    throw new HttpError(504, 'Claude took too long to answer. Try again.');
  }

  if (response.stop_reason === 'refusal') {
    throw new HttpError(422, 'Claude declined to answer that one. Try rephrasing.');
  }
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  if (!text) throw new HttpError(502, 'AI returned an empty response. Try again.');
  return { text, model: response.model };
}
