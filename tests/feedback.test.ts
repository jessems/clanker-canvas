import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/worker/env.js';
import { handleFeedback, parseFeedback } from '../src/worker/feedback.js';

const mailer = (send = vi.fn(async (_mail: EmailMessageBuilder) => ({ messageId: '1' }))) => ({
  send,
  env: { EMAIL: { send } as unknown as SendEmail, FEEDBACK_TO: 'owner@example.com', FEEDBACK_FROM: 'app@example.com' } as Env,
});
const post = (body: unknown) => new Request('https://example.com/api/feedback', {
  method: 'POST', headers: { 'User-Agent': 'TestBrowser' }, body: JSON.stringify(body),
});
afterEach(() => { vi.restoreAllMocks(); });

describe('feedback', () => {
  it('emails the owner so that replying answers the person', async () => {
    const { env, send } = mailer();
    const response = await handleFeedback(post({ message: 'Love it\nbut…', email: ' ann@example.com ', screenshot: '/9j/AAAA', page: 'board', screen: '390 × 844' }), env);
    expect(response.status).toBe(200);
    expect(send.mock.calls[0][0]).toMatchObject({
      to: 'owner@example.com',
      from: { email: 'app@example.com' },
      replyTo: 'ann@example.com',
      subject: 'Feedback: Love it but…',
      attachments: [{ content: new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0]), type: 'image/jpeg' }],
    });
    expect(send.mock.calls[0][0].text).toMatch(/^Love it\nbut…[^]*a board[^]*390 × 844[^]*TestBrowser/);
  });

  it('needs only a message', async () => {
    const { env, send } = mailer();
    expect((await handleFeedback(post({ message: 'Hi', email: '' }), env)).status).toBe(200);
    expect(send.mock.calls[0][0]).not.toHaveProperty('replyTo');
    expect(send.mock.calls[0][0]).not.toHaveProperty('attachments');
  });

  it('says what to fix', () => {
    expect(parseFeedback(null)).toBe('Write a message first.');
    expect(parseFeedback({ message: 'x'.repeat(5001) })).toContain('5000');
    expect(parseFeedback({ message: 'Hi', email: 'a@b.co, c@d.co' })).toBe('Check your email address.');
    expect(parseFeedback({ message: 'Hi', screenshot: 'PGh0bWw+' })).toBe('The screenshot could not be read.');
  });

  it('reports when it cannot send', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { env, send } = mailer(vi.fn(async () => { throw new Error('E_RECIPIENT_NOT_ALLOWED'); }));
    expect((await handleFeedback(post({ message: 'Hi' }), {} as Env)).status).toBe(503);
    const limited = { ...env, FEEDBACK_LIMIT: { limit: async () => ({ success: false }) } } as Env;
    expect((await handleFeedback(post({ message: 'Hi' }), limited)).status).toBe(429);
    expect(send).not.toHaveBeenCalled();
    expect((await handleFeedback(post({ message: 'Hi' }), env)).status).toBe(502);
  });
});
