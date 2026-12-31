// Cloudflare Workers AI, shared by Fix English and the promise converter.
// Free plan: 10,000 neurons a day, then requests fail until midnight UTC (never billed on the free plan).
// Cloudflare retires models now and then: the next one in the list takes over; replace names from `wrangler ai models list`.
import type { Env } from './env';

const MODELS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/mistralai/mistral-small-3.1-24b-instruct'];

/** Asks the models in turn until `accept` takes an answer (it throws "The AI …" to refuse one). Answers with `accept`'s result as JSON, or an error. */
export async function askAi(env: Env, name: string, system: string, user: string, accept: (reply: unknown) => object): Promise<Response> {
  if (!env.AI) return Response.json({ error: 'The AI is not connected.' }, { status: 503 });
  let error = 'The AI is not available right now. Try again later.';
  for (const model of MODELS) {
    try {
      const r = (await env.AI.run(model as never, {
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        max_tokens: 4_096, temperature: 0.1, chat_template_kwargs: { enable_thinking: false },
      } as never)) as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
      return Response.json(accept(r.response ?? r.choices?.[0]?.message?.content));
    } catch (e) {
      const m = (e as Error).message;
      if (/3036|daily free allocation/.test(m)) return Response.json({ error: "Today's free AI allowance is used up. It starts again at midnight UTC." }, { status: 429 });
      if (m.startsWith('The AI ')) error = m;
      else console.error(name, model, m);
    }
  }
  return Response.json({ error }, { status: 502 });
}
