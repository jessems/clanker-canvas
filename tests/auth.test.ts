import { describe, expect, it } from 'vitest';
import { isAuthorizedMcpRequest, getPublicOrigin, type Env } from '../src/worker/env.js';
import { parseBoardId } from '../src/worker/mcp.js';

function fakeEnv(overrides: Partial<Env> = {}): Env {
  return {
    BOARDS: {} as Env['BOARDS'],
    ASSETS: {} as Env['ASSETS'],
    ...overrides,
  };
}

describe('MCP auth & URL parsing', () => {
  it('allows unauthenticated MCP requests when MCP_AUTH_TOKEN is unset', () => {
    const req = new Request('https://clankercanvas.com/mcp', { method: 'POST' });
    expect(isAuthorizedMcpRequest(req, fakeEnv())).toBe(true);
  });

  it('enforces Bearer token when MCP_AUTH_TOKEN is configured', () => {
    const env = fakeEnv({ MCP_AUTH_TOKEN: 'secret-token-123' });

    expect(
      isAuthorizedMcpRequest(new Request('https://clankercanvas.com/mcp', { method: 'POST' }), env)
    ).toBe(false);

    expect(
      isAuthorizedMcpRequest(
        new Request('https://clankercanvas.com/mcp', {
          method: 'POST',
          headers: { Authorization: 'Bearer wrong-token' },
        }),
        env
      )
    ).toBe(false);

    expect(
      isAuthorizedMcpRequest(
        new Request('https://clankercanvas.com/mcp', {
          method: 'POST',
          headers: { Authorization: 'Bearer secret-token-123' },
        }),
        env
      )
    ).toBe(true);
  });

  it('derives public origin from request or PUBLIC_URL override', () => {
    const req = new Request('http://localhost:8787/mcp');
    expect(getPublicOrigin(req, fakeEnv())).toBe('http://localhost:8787');
    expect(getPublicOrigin(req, fakeEnv({ PUBLIC_URL: 'https://clankercanvas.com/' }))).toBe(
      'https://clankercanvas.com'
    );
  });

  it('parses bare slugs and full board URLs safely while rejecting invalid slugs', () => {
    expect(parseBoardId('dADSgASSAa')).toBe('dADSgASSAa');
    expect(parseBoardId('https://clankercanvas.com/dADSgASSAa')).toBe('dADSgASSAa');
    expect(parseBoardId('http://127.0.0.1:8787/my_board-1/')).toBe('my_board-1');
    expect(() => parseBoardId('../etc/passwd')).toThrow();
    expect(() => parseBoardId('ab')).toThrow();
  });
});
