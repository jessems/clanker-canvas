# @clanker-canvas/core

A local, in-memory whiteboard for browser and Node.js apps. This package has no runtime dependencies.

```sh
npm install @clanker-canvas/core
```

```ts
import { createBoard } from '@clanker-canvas/core'

const board = createBoard({ initialNotes: [{ id: 'one', text: 'Search' }] })
const before = board.captureBaseline()
board.mutateNotes({ add: [{ text: 'Filters', nearNoteId: 'one' }] })
console.log(board.getAgentContext(before))
```

Save `board.getState()` as JSON and restore it with `createBoard({ initialState })`. Use `onCommit` to observe completed edits and `subscribe` for live previews.

[Integration guide](https://github.com/jessems/clanker-canvas/blob/main/packages/README.md) · [MIT license](https://github.com/jessems/clanker-canvas/blob/main/LICENSE)
