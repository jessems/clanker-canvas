import { MAX_FEEDBACK_LENGTH, MAX_SCREENSHOT_LENGTH, type FeedbackRequest } from '../shared/feedback.js';
import type { Env } from './env.js';

const MAX_BODY_BYTES = MAX_SCREENSHOT_LENGTH + 50_000;

const reply = (status: number, error?: string) => Response.json(error ? { error } : { ok: true }, { status });
const line = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// Email Service attaches a string as the file's text, without decoding it.
const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** Returns the feedback, or what the person should fix. */
export function parseFeedback(body: unknown): FeedbackRequest | string {
  const input = (body && typeof body === 'object' ? body : {}) as Partial<Record<keyof FeedbackRequest, unknown>>;
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (!message) return 'Write a message first.';
  if (message.length > MAX_FEEDBACK_LENGTH) return `Keep the message under ${MAX_FEEDBACK_LENGTH} characters.`;
  const email = typeof input.email === 'string' ? input.email.trim() : '';
  if (email && (email.length > 254 || !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email))) return 'Check your email address.';
  const { screenshot } = input;
  if (screenshot !== undefined) {
    if (typeof screenshot !== 'string' || !screenshot.startsWith('/9j/') || !/^[A-Za-z0-9+/]+={0,2}$/.test(screenshot)) return 'The screenshot could not be read.';
    if (screenshot.length > MAX_SCREENSHOT_LENGTH) return 'The screenshot is too large.';
  }
  return { message, email, screenshot, page: input.page === 'board' ? 'board' : 'home', screen: line(input.screen, 40) };
}

export function feedbackEmail(feedback: FeedbackRequest, { to, from, browser }: { to: string; from: string; browser: string }): EmailMessageBuilder {
  const { message, email, screenshot, page, screen } = feedback;
  const details = [
    `From: ${email || 'no email left, so you can’t reply'}`,
    `Page: ${page === 'board' ? 'a board' : 'the homepage'}`,
    `Window: ${screen || 'unknown'}`,
    `Browser: ${browser || 'unknown'}`,
  ];
  return {
    to,
    from: { email: from, name: 'Clanker Canvas feedback' },
    ...(email ? { replyTo: email } : {}),
    subject: `Feedback: ${line(message, 70)}`,
    text: `${message}\n\n--\n${details.join('\n')}`,
    ...(screenshot ? {
      attachments: [{ content: bytes(screenshot), type: 'image/jpeg', filename: 'screenshot.jpg', disposition: 'attachment' }],
    } : {}),
  };
}

export async function handleFeedback(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const { EMAIL: mailer, FEEDBACK_TO: to, FEEDBACK_FROM: from } = env;
  if (!mailer || !to || !from) return reply(503, 'Feedback isn’t set up on this site yet.');
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) return reply(413, 'The screenshot is too large.');

  const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (env.FEEDBACK_LIMIT && !(await env.FEEDBACK_LIMIT.limit({ key: visitor })).success) {
    return reply(429, 'That’s a lot of feedback at once. Try again in a minute.');
  }

  const feedback = parseFeedback(await request.json().catch(() => null));
  if (typeof feedback === 'string') return reply(400, feedback);

  try {
    await mailer.send(feedbackEmail(feedback, {
      to: to.trim(), from: from.trim(), browser: line(request.headers.get('User-Agent'), 300),
    }));
  } catch (error) {
    console.error('Could not send feedback', error);
    return reply(502, 'Your feedback couldn’t be sent. Try again in a moment.');
  }
  return reply(200);
}
