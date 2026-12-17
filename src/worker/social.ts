import { getPublicOrigin, type Env } from './env.js';

// Board links grant edit access. The crawler receives the link it already requested,
// never a second capability URL, a board title, note text or an edit history.
export async function sharePage(request: Request, env: Env, boardId?: string, walkthrough = false) {
  const origin = new URL(getPublicOrigin(request, env)).origin;
  const canonical = origin + '/' + (boardId ?? '') + (boardId && walkthrough ? '/walkthrough' : '');
  const image = origin + (boardId ? '/social/invite-v1.png' : '/social/think-v1.png');
  const title = walkthrough
    ? 'Watch a walkthrough on Clanker Canvas'
    : boardId ? 'Join a shared whiteboard on Clanker Canvas' : 'Clanker Canvas — Think together with AI';
  const description = walkthrough
    ? 'A narrated tour of a shared whiteboard. It zooms to each part of the board as it goes. No account needed.'
    : boardId
    ? 'Open the board to add sticky notes, move ideas around and collaborate in real time. No account needed.'
    : 'Brainstorm on a shared whiteboard with your AI agent. Move a sticky note and your agent can see what changed.';
  const alt = boardId
    ? 'Join the whiteboard. Add a note. Move an idea. Jump in.'
    : 'Clanker Canvas — Think together. A whiteboard for you and your AI.';
  const tags = [
    `<meta name="description" content="${description}">`,
    `<link rel="canonical" href="${canonical}">`,
    boardId ? '<meta name="robots" content="noindex, nofollow">' : '',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Clanker Canvas">',
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:url" content="${canonical}">`,
    `<meta property="og:image" content="${image}">`,
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta property="og:image:alt" content="${alt}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${description}">`,
    `<meta name="twitter:image" content="${image}">`,
    `<meta name="twitter:image:alt" content="${alt}">`,
  ].join('\n');

  // Fetch the shell directly, including for unfurlers that omit browser navigation headers.
  const shell = await env.ASSETS.fetch(new URL('/', request.url));
  if (!shell.ok) return shell;
  const response = new HTMLRewriter().on('title', {
    element(el) {
      el.setInnerContent(title);
      el.after(tags, { html: true });
    },
  }).transform(shell);
  // Static asset validators describe the unmodified shell, shared by every route.
  response.headers.delete('ETag');
  response.headers.set('Cache-Control', boardId ? 'private, no-store' : 'public, max-age=300');
  if (boardId) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return request.method === 'HEAD' ? new Response(null, response) : response;
}
