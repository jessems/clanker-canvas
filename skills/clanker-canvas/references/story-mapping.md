# Story mapping

Map a user's journey through a product, then slice the stories into releases.

1. Agree on the user and the goal, then start the board with `create_board` and `template: "story-map"`, or read the user's existing map. The template's grocery app is sample content. Replace it rather than adding to it.
2. Build the backbone left to right in the order the user experiences it. Activities (coral) are the big things the user does. Steps (sky) sit under their activity in the row below. Ask what is missing or out of order before going further.
3. Under each step, add user stories (yellow) as short verb phrases, most essential at the top. Keep each story in its step's column. Give the user a turn to add, move and reword.
4. Slice releases with the lines. Each line's label names the release made of the stories below it, down to the next line. Ask what the smallest release is that still lets the user reach their goal end to end, and move or add lines (`kind: "line"`) to match.
5. Read the map back from coordinates: for each release, list the stories per activity. Note steps with no story in the first release as gaps, and confirm the release goals with the user.
