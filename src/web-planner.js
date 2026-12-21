import { containsKey } from './key-checks.mjs';

// The build chooses a single destination. No overrides from URLs, projects or prompts.
export function plannerOrigin(value) {
  if (typeof value !== 'string' || !URL.canParse(value)) return '';
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return '';
  return url.origin;
}

export function plannerEndpoint(value) {
  const origin = plannerOrigin(value);
  return origin && value === origin + '/v1/plan' ? value : '';
}

const pinnedOrigin=import.meta.env?.VITE_AGC_PRIVATE_ORIGIN;
export const privateSite=!!pinnedOrigin && pinnedOrigin.startsWith('https://') &&
  pinnedOrigin===plannerOrigin(pinnedOrigin) && globalThis.location?.origin===pinnedOrigin;
export const webPlanURL = pinnedOrigin ? (privateSite?pinnedOrigin+'/v1/plan':'') :
  plannerEndpoint(import.meta.env?.VITE_AGC_PLANNER_URL);
export const validWebToken = token => typeof token === 'string' && /^(?!sk-)[A-Za-z0-9_-]{32,128}$/.test(token);

export function validWebPrompt(prompt) {
  return typeof prompt === 'string' && prompt.length <= 16000 && [...prompt].length <= 8000 &&
    !!prompt.trim() && prompt.isWellFormed() && !containsKey(prompt) &&
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(prompt);
}

// A brief is prose for the local parser only. No actions, HTML, URLs or scripts.
export function readBrief(data) {
  const brief = data?.brief;
  if (typeof brief !== 'string' || Object.keys(data).length !== 1 ||
      brief.length > 2400 || [...brief].length > 1200 || !/\p{Script=Latin}/u.test(brief) ||
      !/^[\p{Script=Latin}\p{M}0-9 .,?!'’%–—-]+$/u.test(brief) ||
      containsKey(brief) || /\bwww\.|\p{L}\.\p{L}{2}/iu.test(brief)) throw new Error('Invalid game brief');
  return brief.trim();
}

// Bound the decoded stream too, including responses without a Content-Length.
export async function readPlannerJSON(response, limit) {
  if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type'))) {
    await response.body?.cancel();
    throw new Error('Planner unavailable');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      limit -= value.byteLength;
      if (limit < 0) throw new Error('Response too large');
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel();
  }
}

export async function webPlan(prompt, token, signal, onMode) {
  if (!webPlanURL || !validWebPrompt(prompt) || (!privateSite && (!validWebToken(token) || prompt.includes(token))))
    throw new Error('Web planner unavailable');
  const timeout = AbortSignal.timeout(18000);
  const response = await fetch(webPlanURL, {
    method: 'POST', mode: privateSite?'same-origin':'cors', credentials: privateSite?'same-origin':'omit', redirect: 'error',
    cache: 'no-store', referrerPolicy: privateSite ? 'origin' : 'no-referrer',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { 'Content-Type': 'application/json', ...(privateSite ?
      {'X-AGC-CSRF':'plan-v1','X-AGC-Request-Id':crypto.randomUUID()} : {Authorization:'Bearer '+token}) },
    body: JSON.stringify({ prompt }),
  });
  try {
    const brief = readBrief(await readPlannerJSON(response, 8192));
    if (privateSite || !brief.includes(token)) {
      onMode?.(response.headers.get('X-AGC-Simulation')==='1'?'simulation':'web');
      return brief;
    }
  } catch {
    // Never surface a provider error, parser excerpt, credential or raw response.
  }
  const error = new Error('Web planner unavailable');
  error.status = response.status;
  throw error;
}
