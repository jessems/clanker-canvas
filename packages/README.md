# Embed Clanker Canvas

Clanker Canvas ships as three MIT-licensed ESM packages with TypeScript declarations. To build from source, use Node 22 and run `npm ci` followed by `npm run pack:packages` at the repository root. Install the resulting tarballs together in a React 18 or 19 app.

```sh
npm install /path/to/dist/packages/clanker-canvas-core-0.1.0.tgz /path/to/dist/packages/clanker-canvas-react-0.1.0.tgz
```

For a headless app, install just the core tarball. For an external agent, also install the MCP tarball. All packages can be imported by name directly inside this workspace.

## Save a board locally

The editor fills its parent. Import the compiled stylesheet once. It includes the editor's utilities and theme scoped to the board. No Tailwind configuration is required.

```tsx
import { useState } from 'react'
import { Whiteboard } from '@clanker-canvas/react'
import '@clanker-canvas/react/style.css'

export function Brainstorm() {
  const [saved] = useState(() => JSON.parse(localStorage.getItem('ideas') ?? 'null'))
  return (
    <div style={{ height: 520 }}>
      <Whiteboard
        initialState={saved ?? undefined}
        initialNotes={[{ text: 'What should we try next?', color: 'mint' }]}
        onChange={state => localStorage.setItem('ideas', JSON.stringify(state))}
      />
    </div>
  )
}
```

This browser example opts into local storage. By default, the board only lives in memory. `initialState` restores an entire trusted snapshot, including IDs, coordinates and revision. It takes precedence over `initialNotes` and `layout`. Initial props seed the board once. Change the React `key` to start a different board.

`onChange` receives the full snapshot on each committed edit, including undo and redo. Drag and resize previews stay in memory until release. Use `darkMode` to choose the theme and `cameraStorageKey` to opt into storing pan and zoom separately.

## Read results in the host application

```tsx
import { Whiteboard, useWhiteboard, useBoardState } from '@clanker-canvas/react'
import '@clanker-canvas/react/style.css'

export function Workshop() {
  const board = useWhiteboard({ title: 'Workshop' })
  const state = useBoardState(board)
  return (
    <>
      <Whiteboard board={board} style={{ height: 480 }} />
      <button onClick={() => console.log(board.getAgentContext())}>
        Inspect {state.notes.length} notes
      </button>
    </>
  )
}
```

The hook returns a stable controller. Use `useBoardState` for reactive UI, or `board.getState()` to read the latest immutable snapshot in an event handler. Outside React, use the same controller directly.

```ts
import { createBoard } from '@clanker-canvas/core'

const board = createBoard({ initialNotes: [{ id: 'one', text: 'Search' }] })
const before = board.captureBaseline()
board.updateNote('one', { x: 500, color: 'sky' })
board.mutateNotes({ add: [{ text: 'Filters', nearNoteId: 'one' }] })
const { board: snapshot, diff, spatial, guidance, summary } = board.getAgentContext(before)
```

Context includes note text, positions, colors, changes and groups inferred from proximity. The `guidance` array flags notes over 30 whitespace-separated words, tightly packed groups and moves since the baseline. A group of six or more notes is considered crowded when their combined area exceeds 85% of its bounding box. Overlapping areas count for each note. Use these hints to ask questions before making changes. Reads are local and repeatable. Without a baseline, changes are measured from initialization or the latest `receive`. Keep one baseline per reader and advance it after a successful read.

`board.subscribe` observes every state change. `board.onCommit` receives an edit and snapshot for persistence. Both return an unsubscribe function. `board.receive(snapshot)` loads authoritative remote state, clears local history and avoids sending the update back. For live updates use `board.receiveEdit(snapshot, by)`. An edit `by` an `'agent'` becomes one undo step, and an edit by another `'person'` leaves the local undo history in place.

## Connect elements

```ts
const arrow = board.createConnector({ from: 'one', to: 'two', route: 'elbow', label: 'Yes' })
board.updateConnector(arrow.id, { toSide: 'top' })
board.deleteConnectors([arrow.id])
```

Seed arrows with `initialConnectors`, using the `id` of each initial note. `state.connectors` is absent on a board without arrows. A connector stores the IDs it joins, never coordinates. To draw arrows outside the React editor, get `connectorPlaces(notes, connectors)`, which spaces out the ones that share a side, and pass each place to `connectorGeometry(from, to, connector, place)`.

Notes with `kind: 'decision'` are drawn as diamonds, and arrows meet them at their points.

## Group elements in a box

A note with `kind: 'box'` is a titled rectangle behind other elements. In `initialNotes`, `replaceBoard` and `mutateNotes`, `around` fits it to the elements with those IDs. Membership is not stored: whatever is completely inside a box moves with it. `boxContents(notes, new Set([boxId]))` lists it. `updateNote` and `batchUpdateNotes` move only the elements you name.

## Attach an agent

```ts
import { createBoardTools } from '@clanker-canvas/mcp'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

const server = createBoardTools(board)
await server.connect(new StdioServerTransport())
```

Install the SDK in a host that imports its transports. The server exposes `get_board`, `mutate_notes`, `set_board`, `arrange_notes` and `set_walkthrough` on one board. Each server tracks its own last read. The first read returns all notes. Later reads return changes unless the caller requests `view: "full"`. Attaching the server grants write access. The host controls which agents can connect.

For a local file, configure a stdio client to run `node /absolute/path/to/examples/local-mcp.mjs /absolute/path/to/ideas.json` after building the packages. The example reads the file on startup and saves each committed change. Use one writer per file. A browser and a separate Node process need a transport to share live edits. The hosted app demonstrates that setup with `createHostedBoardTools`, WebSockets and Durable Objects.
