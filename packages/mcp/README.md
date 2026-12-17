# @clanker-canvas/mcp

Expose a Clanker Canvas board to an agent through the Model Context Protocol.

```sh
npm install @clanker-canvas/core @clanker-canvas/mcp @modelcontextprotocol/sdk
```

```js
import { createBoard } from '@clanker-canvas/core'
import { createBoardTools } from '@clanker-canvas/mcp'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

const board = createBoard({ initialNotes: [{ text: 'Discuss onboarding' }] })
const server = createBoardTools(board)
await server.connect(new StdioServerTransport())
```

The local server provides `get_board`, `set_board`, `mutate_notes` and `arrange_notes`. Each server tracks its own last read. Only connect clients you trust to edit the board.

Both local and hosted servers supply collaboration instructions and four MCP prompts. Use `client.listPrompts()` to discover them or `client.getPrompt({ name: 'retrospective', arguments: { topic: 'Last release' } })` to retrieve a guide. The other prompts are `affinity-mapping`, `card-sorting` and `story-mapping`. Each accepts an optional topic. The [agent skill](https://github.com/jessems/clanker-canvas/tree/main/skills/clanker-canvas) includes the same guides.

Board results include `guidance` for long notes, crowded groups and incoming moves. Unchanged incremental reads stay compact. Guidance is advisory and adds no model calls.

[File-backed example](https://github.com/jessems/clanker-canvas/blob/main/examples/local-mcp.mjs) · [Integration guide](https://github.com/jessems/clanker-canvas/blob/main/packages/README.md) · [MIT license](https://github.com/jessems/clanker-canvas/blob/main/LICENSE)
