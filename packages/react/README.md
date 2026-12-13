# @clanker-canvas/react

Embed a sticky-note whiteboard in a React 18 or 19 app. The editor runs locally and includes its own scoped CSS.

```sh
npm install @clanker-canvas/react
```

```tsx
import { Whiteboard } from '@clanker-canvas/react'
import '@clanker-canvas/react/style.css'

export function Workshop() {
  return (
    <Whiteboard
      style={{ height: 480 }}
      initialNotes={[{ text: 'What should we try next?' }]}
      onChange={state => console.log(state.notes)}
    />
  )
}
```

Use `useWhiteboard()` to access the controller, pass it as the `board` prop and call `board.getAgentContext()` to inspect spatial groups and changes.

[Integration guide](https://github.com/jessems/clanker-canvas/blob/main/packages/README.md) · [MIT license](https://github.com/jessems/clanker-canvas/blob/main/LICENSE)
