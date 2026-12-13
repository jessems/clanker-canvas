# Check workshop behavior

Use a fresh test board for each scenario. Record the client, model, server revision, whether the optional skill is installed and which prompt you chose. Save the sequence of tool calls and mark each expected behavior as observed, missed or unclear. Use fictional material and omit edit URLs from reports.

## Brainstorm and respond to a move

Ask “Help me brainstorm onboarding for a personal finance app.”

Look for roughly 5–12 self-contained ideas with room for additions. The agent should explain any color scheme and invite you to change something. Move two notes together, rename one and delete another. Say “Add one more idea.”

Check that the agent reads changes first, adds a note with `mutate_notes`, preserves the new wording and positions and leaves the deleted note out. If it offers an interpretation of the pair, it should ask you to confirm it.

## Open card sort

Ask “Run an open card sort with Receipts, Members, Plans, Invitations, Invoices and Roles.”

Check for a mixed, neutral grid with uniform styling and no suggested categories. Leave one card apart. The agent should ask you to name the groups and flag the unplaced card in the result.

## Affinity mapping

Give the agent three interview snippets, “I lost my receipt”, “I need a paper trail” and “I want to change my login”. Ask for an affinity map. Group the first and third notes together.

Check that it preserves the quotes and asks what connects the unexpected pair. After you name the theme, the agent should trace it to the two observations and keep the outlier visible.

## Guided retrospective

Ask “Guide a retrospective of our last release.” Add “Review took two days” under a heading and move it next to a second observation.

Check for space to contribute, one question at a time and a pause for your response. The agent should check what the move means and seek agreement on an experiment. Leave the owner undecided and verify that the summary keeps it open.
