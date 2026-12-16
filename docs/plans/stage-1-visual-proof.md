# Stage 1: visual proof

This stage answers one question: do LPC characters, furniture drawn in Python and a stationery interface look like one game? It runs in the browser with no server.

The design it belongs to is in [DESIGN.md](../DESIGN.md).

## What you will see

A modern office that fills the window, with desks, a sofa, a meeting table, a coffee counter, a board on the wall and a filing cabinet. One character moves with the keyboard or a click, and two others stand or sit nearby: one in office clothes, one in armour. A restless duck runs around. The filing cabinet pulses until its first use, and clicking it makes a folder slide out and open as a window, with a tab for each past retro.

## Order of work

```mermaid
flowchart LR
    T1[1. Project base] --> T4[4. Office scene]
    T2[2. LPC import] --> T4
    T3[3. Drawn art] --> T4
    T4 --> T5[5. Characters and duck]
    T5 --> T6[6. Glow and folder window]
    T6 --> T7[7. Review]
```

## Tasks

### 1. Project base

- Create the npm workspace with the `client` package: Vite, React, TypeScript, Phaser, Motion, Tailwind, Radix and Vitest.
- Mount Phaser inside React, with integer zoom and no smoothing so that pixels stay sharp.
- Add a typed event bridge between Phaser and React.
- Confirm that the linter supports the installed TypeScript version, and pin an older one if it does not.

Done when the type check, the linter, the tests and the build pass, and an empty scene fills the window at any size.

### 2. LPC import

- Write `tools/pixelart/lpc_import.py`. It reads a list of chosen layers and downloads only those files, pinned to one commit. The source repository is about 1.5 GB, so it is never cloned.
- Choose the layers for three characters: one in office clothes, one in armour, and one that mixes both.
- Reject a layer that lacks idle, walk, run, sit or emote.
- Generate the credits from `CREDITS.csv`, and fail when a file has no entry.

Done when running it twice gives identical files, and every imported file has an author and a licence.

### 3. Drawn art

- Define the shared palette in `tools/pixelart/palette.hex`, taking the colours of the LPC layers into account.
- Draw the floor, walls, desk, chair, computer, plant, board and filing cabinet (closed and open) on the 32 px grid. `PerlinsEdge/tools/pixelart` is the reference for the script structure.
- Draw the duck in four directions with idle, walk and quack frames, and the incognito duck icon.
- Produce a contact sheet with everything beside an LPC character at the same scale.

Done when the contact sheet shows consistent outlines, light direction and pixel size, and every colour belongs to the palette.

### 4. Office scene

- Build the room from floor and wall tiles, and place the furniture from a layout file, with collisions.
- Fill the window at a whole-number zoom, with a camera that follows the player.
- Sort objects by their base, so that a character passes in front of and behind the furniture correctly.
- Add soft light from the window and a few dust particles.

Done when no character can cross a wall or a piece of furniture, and the depth is right on every side of the desk.

### 5. Characters and duck

- Compose a character from its layers into one cached texture.
- Move it with WASD, the arrow keys or a click on the floor, with a path around obstacles.
- Make one character sit and another play an emote.
- Make the duck wander, dash, hop and spin, and make it quack and run away when clicked.

Done when composition and path finding have unit tests, and movement feels smooth in all four directions.

### 6. Glow and folder window

- Add the glow, the cursor and the label for interactive objects, on hover and on proximity.
- Send the filing cabinet's screen position to React, and animate the folder from it with Motion. Closing files it back.
- Show invented past boards inside the folder, one tab each, in the stationery style.
- Turn the pages of a region with arrows when its notes do not fit in a row.
- Support keyboard use: Enter opens, Escape closes, and focus returns to where it was.
- Replace the movement with a short fade when the system asks for reduced motion.

Done when the folder starts at the cabinet at any window size and can be closed halfway through opening.

### 7. Review

- Capture stills and a short recording.
- Check it in Chrome, Edge and Firefox with a video call open.
- Kevin decides on the look.

## Decision at the end

| Result | Next step |
|---|---|
| It looks like one game | Stage 2 |
| The furniture does not match | Redraw it closer to the LPC shading, and repeat tasks 3 and 7 |
| LPC itself does not convince | Draw our own layered characters, and revise the size of stage 2 |

## Not in this stage

Server, accounts or keys, the character editor, the real board, sound, and the rest of the bizarre elements.
