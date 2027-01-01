<img src="public/favicon.svg" width="64" height="64" alt="">

# Clanker Canvas

[Try Clanker Canvas](https://clankercanvas.com) · [Embed the editor](packages/README.md) · [MIT license](LICENSE)

Clanker Canvas is a sticky-note whiteboard you can edit alongside an AI agent. Ask the agent to lay out a set of ideas, move related notes together, then ask what changed. The agent can read the text, positions, edits and spatial groups through the Model Context Protocol (MCP).

Connect an MCP client to `https://clankercanvas.com/mcp`. Ask it to create a board and share the link. The server asks the agent to call `get_board` at the start of each turn. Your edits stay on the board until the agent reads them.

**Board links grant edit access.** Anyone with a hosted board URL can read and change its contents. Keep private board URLs out of issues and screenshots. For local-only use, embed the React component or use the file-backed example below.

## Homepage demo

The homepage uses a dedicated board for a scripted demo of a swarm of agents adding and moving notes. Visitors can move, add and edit notes in a temporary local copy. [Connect a bot and configure the homepage](docs/homepage.md).

## Link previews

The Worker adds Open Graph and X card metadata to the initial HTML for the [homepage](public/social/think-v1.png) and [board invitations](public/social/invite-v1.png). Board previews use a generic invitation image. The Worker serves these pages without reading board data. Sharing a board link still gives the recipient and any service that processes it an edit-capable URL.

The PNGs ship with the app. To change the artwork, edit `scripts/social-art.mjs` and run `node scripts/social-art.mjs` with `rsvg-convert`, Lato and Liberation Serif installed. Bump the image filenames in the script and `src/worker/social.ts` together when replacing cached artwork.

## Run a workshop

Connect to the hosted or local MCP server and ask “Guide me through a retrospective of our last release. Let me add the observations.” The server gives the agent [collaboration and layout guidance](skills/clanker-canvas/SKILL.md) when it connects. No skill installation is required for this.

If your client has an MCP prompt picker, choose a workshop and optionally supply a `topic`. Opening a prompt retrieves instructions without reading or changing the board.

- [`affinity-mapping`](skills/clanker-canvas/references/affinity-mapping.md) starts with observations, invites people to group them and checks what the groups mean.
- [`retrospective`](skills/clanker-canvas/references/retrospective.md) takes a team from events to a small experiment with an owner and review date.
- [`card-sorting`](skills/clanker-canvas/references/card-sorting.md) starts an open sort with a neutral grid and lets the participant name the categories.
- [`story-mapping`](skills/clanker-canvas/references/story-mapping.md) starts from the story map template, builds the backbone with the user and slices stories into releases.

Board results include a `guidance` array with suggestions about long notes, crowding and recent moves. Clanker Canvas computes these from text length, positions and changes without making extra model calls. Suggestions leave notes untouched. Clients decide how to surface instructions and prompts.

### Optional agent skill

Install the [Clanker Canvas skill](skills/clanker-canvas) to make the full guides available to an agent even when its client lacks a prompt picker. In Codex, ask the skill installer to install `https://github.com/jessems/clanker-canvas/tree/main/skills/clanker-canvas`. Or copy the entire `skills/clanker-canvas` folder from a checkout into your agent's skills directory. Restart the agent and ask “Use $clanker-canvas to run an open card sort for our navigation.” Connect the MCP server separately for live board access.

The skill files are the source for the server instructions and workshop prompts. Run `npm run build:packages` after editing them, then reconnect. Use the [workshop scenarios](docs/workshop-scenarios.md) to evaluate what a particular agent does with the guidance.

## Walkthroughs

A walkthrough is a narrated tour that sits on top of a board. Ask the agent to “make a two-minute walkthrough of this board”. It calls `set_walkthrough` with a title, an optional intro and steps. Each step pairs a caption with the elements to show. Send someone the returned `https://clankercanvas.com/<board>/walkthrough` link. The board opens, the intro plays and each step flies the camera to its elements while the rest of the board fades. The caption lights up word by word.

Viewers can pause (tap the board or press Space), skip (swipe or use the arrow keys) and leave at any time (✕ or Esc) to explore the board. Phones get a bottom sheet with large captions. Desktops get a centered panel. The board header shows a **Walkthrough** button whenever the board has one. Only agents can save walkthroughs. Edits in the browser keep the walkthrough, and steps skip elements that were deleted. A walkthrough link is the board link, so whoever receives it can also edit the board.

## Links

Write `[label](https://…)` in a note, label, decision or box title to link to a web page. The board shows the underlined label, and clicking it opens the page in a new tab. Drag it to move the note as usual. Double-click elsewhere in the note to edit the address (on a phone, use the note's editor). Agents can add links the same way.

## Arrows

A decision is a note shaped as a diamond, for a question with several ways on. Press **Decision** to add one, or to turn the selected notes into decisions and back. On a phone, the button is in the note's editor.

Boxes group other elements in a titled rectangle. Press **Box** and drag on the canvas, or select notes first to draw one around them (on a phone, the box button adds one to resize). Moving a box takes along everything completely inside it, and so does duplicating it. Deleting it keeps the contents. Double-click the title to change it, or anywhere else in the box to add a note.

Arrows join two elements and follow them when they move, resize or get rearranged. To draw one, drag from a dot on a note's edge to another element, or press **Arrow** and pick the two elements (tap them on a phone). With an arrow selected, the toolbar switches it between straight and right-angled turns, reverses it, labels it or deletes it. Drag an end to attach it to another element or to a specific side, or slide it along the edge. Arrows on the same side otherwise space themselves out; drop an end back in the middle for that. Drag the square handle to move a turn. Right-angled arrows go around the two elements they join, but not around other notes. Deleting an element deletes its arrows, and undo brings both back.

Agents add arrows with `connectors` in `create_board` and `set_board`, and with `addConnectors`, `updateConnectors` and `deleteConnectorIds` in `mutate_notes`.

## Export

Press the download button to copy the board as an image or save it as a PNG or PDF. With elements selected, only those are exported. The PDF is one page holding a sharp image, so its text can't be selected.

## Reuse the whiteboard

[Embed Clanker Canvas in another app](packages/README.md) with `@clanker-canvas/core` for local state, layout and agent context, `@clanker-canvas/react` for the editor, and optional `@clanker-canvas/mcp` for agent tools. Run `npm run pack:packages` to build installable tarballs. The [local MCP example](examples/local-mcp.mjs) saves a board to a JSON file.

## Architecture

- **Single Cloudflare Worker** (`src/worker/index.ts`) serving:
  - React + Vite + Tailwind SPA via **Workers Static Assets** (`dist/client`)
  - Remote **Streamable HTTP MCP** server at `/mcp` (`@modelcontextprotocol/sdk`)
  - Live WebSocket sync at `/ws/:boardId`
  - REST helpers at `/api/boards`, `/api/feedback` and `/api/health`
- **SQLite-backed Durable Object** (`src/worker/board-do.ts`):
  - One `BoardDO` per board slug persisting notes, title, revision, diff baseline, and durable handoff submissions indefinitely in SQLite (`src/worker/board-store.ts`)
  - WebSocket Hibernation API for real-time agent-to-browser updates without page reloads
  - Pull-per-turn sync: `get_board` returns only what the user changed since the agent's last read (or a one-line "no changes"), and marks it read
  - Optional blocking handoff (`wait_for_user` + an "Agent waiting · Send" button shown only while an agent waits) for when the user asks the agent to wait
- **Agent edits** go through `applyAgentEdit` (`packages/core/src/agentEdits.ts`), which also reports what the agent missed, what failed and what overlaps
- **MCP tools** live in `packages/mcp/src/tools`, one file per tool, and serve both the hosted and the local server

`tests/repository.test.ts` checks these boundaries. Its failure messages say where new code belongs.

## MCP Tools

For user journeys, agents default to `flow`. Steps run left to right in a horizontal row. Use one note per meaningful step and let each row end when its journey ends. To compare multiple journeys, give each its own `group` and list the steps in order. Leave `color` unset on new notes for a distinct color per row. The seven-color palette repeats after seven journeys. Arranging existing notes preserves their colors.

| Tool | Purpose |
| --- | --- |
| `create_board` | Create a new live whiteboard with optional title, initial sticky notes, and constellation layout (`clusters`, `columns`, `grid`, `flow`, `radial`, `freeform`). |
| `get_board` | Call at the start of every user message. Returns what the user changed since the agent's last read plus spatial clusters, or "no changes". `view: "full"` returns every note. |
| `set_board` | Replace the board with a new constellation and animate updates live in the open browser. Refused while the user has changes the agent hasn't read. |
| `mutate_notes` | Incrementally add, edit, move, recolor, resize, or delete notes (or rename the board) live. Adds, edits and deletes arrows too. |
| `arrange_notes` | Re-arrange existing notes into a clean non-overlapping constellation without rewriting their text. |
| `wait_for_user` | Only when the user asks the agent to wait. Blocks until the user clicks **Send** (shown while the agent waits); returns `{ status: "submitted", diff, spatial, notes }` or `{ status: "still_editing" }` after ~45s so the agent can seamlessly re-wait. |
| `set_walkthrough` | Save a narrated tour of the board: a title, an optional intro and up to 40 steps, each with caption text and the element IDs to zoom to. Returns the `/<board>/walkthrough` link. `remove: true` deletes it. |

Every edit returns only what it changed, plus `problems` (parts that failed, such as unknown IDs), `layoutIssues` (overlaps, cut-off text, arrows crossing notes) and `userChanges` (what the user did that the agent hadn't read yet). People can undo an agent's edit with Cmd/Ctrl+Z.

## Run locally

Use Node.js 22 with npm. From a fresh clone, run

```sh
npm ci
cp .dev.vars.example .dev.vars
npm run preview
```

Open [localhost:8787](http://localhost:8787) and connect your agent to `http://localhost:8787/mcp`. The local settings keep generated links on your machine. For hot reload, run `npm run dev` and open [localhost:5173](http://localhost:5173).

## Deploy your own instance

The checked-in `wrangler.jsonc` describes the hosted Clanker Canvas instance. Before deploying a fork, choose a unique Worker `name`, remove the `routes` and `send_email` arrays, and remove `vars.PUBLIC_URL` and `vars.FEEDBACK_FROM` to use your own `workers.dev` address. For a custom domain, configure your own routes and set `PUBLIC_URL` to your origin.

```sh
npx wrangler login
npm run deploy
```

To require a bearer token on `/mcp`, set it with `npx wrangler secret put MCP_AUTH_TOKEN`. The REST endpoints and WebSocket connections still use board links for access. The app stores hosted notes in Cloudflare Durable Objects until they are deleted.

### Feedback

The **Feedback** button emails you through [Cloudflare Email Service](https://developers.cloudflare.com/email-service/), which is free for addresses you verified in your account. Until it is set up, the form tells people so.

1. Run `npx wrangler email sending enable <your domain>`.
2. Add your address with `npx wrangler email routing addresses create <address>` and click the link Cloudflare sends you.
3. Put a sender on your domain in `vars.FEEDBACK_FROM` and in `send_email` in `wrangler.jsonc`.
4. Store your address with `npx wrangler secret put FEEDBACK_TO`.

Replying to the email answers the person, if they left their address. The email never includes the board link, because it grants edit access.

## Contribute

Issues and pull requests are welcome. Include a short reproduction for bugs and add tests for behavior changes. Run these checks before submitting a change.

```sh
npm run typecheck
npm test
```

The test command builds the client and runs the unit and integration suites, including the local Worker.

## License

Clanker Canvas is available under the [MIT License](LICENSE).
