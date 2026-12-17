# Stage 2: shared office

This stage turns the office into a place where several people meet. Each person creates a character, enters with the team key, and sees everyone else move around with the same duck.

The design it belongs to is in [DESIGN.md](../DESIGN.md). The look was approved in [stage 1](stage-1-visual-proof.md).

## Order of work

```mermaid
flowchart LR
    T1[1. Clothes catalogue] --> T3[3. Character editor]
    T2[2. Server and room] --> T4[4. Shared office]
    T3 --> T4
    T4 --> T5[5. Load test]
    T5 --> T6[6. Raspberry Pi]
```

## Tasks

### 1. Clothes catalogue

- Extend the LPC import to a catalogue by category: body, head, eyebrows, beard, hair, top, bottom, shoes, outerwear, hat, glasses and extras.
- Import each piece once in its source colours, with its palettes, and recolour it in the browser. One file per colour would multiply the download.
- Keep the rule that a piece enters only when it covers idle, walk, run, sit and emote, checked against the real files.

Done when every piece in the catalogue composes on every body type that it declares, and the credits cover all of them.

### 2. Server and room

- Add the `shared` package: message schemas, the character description, the office layout and the path finding.
- Add the `server` package with one Colyseus room for up to 25 people.
- Check the team key on entry against a hash, and limit failed attempts by address.
- Validate every message. The server checks speed and walls, so a modified client cannot cross the room in one step.
- Move the duck to the server, so that everyone sees the same one.
- Keep a person's place for a short time after a lost connection.

Done when tests cover entry, a wrong key, a full room, an invalid character, an impossible move and a reconnection.

### 3. Character editor

- Build the entry screen: name, team key and character.
- Offer the categories of the catalogue, with colours, a live preview that turns and plays animations, and a dice button with a lock per category.
- Remember the name and the character in the browser.
- Add a wardrobe to the office that opens the same editor, which comes out of it like the folder comes out of the cabinet.

Done when the editor works with the keyboard alone, and a second visit needs no typing.

### 4. Shared office

- Show every person with their name, and smooth their movement between updates.
- Move the own character at once, and correct it only when the server disagrees.
- Share emotes and the duck.
- Show a clear message when the connection drops, and return to the office when it comes back.

Done when two browsers show the same positions, characters and duck.

### 5. Load test

- Write a script that connects 25 simulated people who walk, change direction and play emotes.
- Report the latency of updates, the traffic per person, and the processor and memory use of the server.

Done when the script runs against a local server and prints its report.

### 6. Raspberry Pi

- Build one ARM64 image that serves the client and the room.
- Join the Docker network of the existing reverse proxy, and check that it accepts WebSocket upgrades.
- Set `TEAM_KEY_HASH`, and set `CLIENT_IP_HEADER` to the header where the proxy writes the address of the client. The limit of failed keys depends on it, so the proxy must overwrite that header or append to it.
- Run the load test against the public address.

Done when 25 simulated people move smoothly through the proxy. This task needs Kevin's access to the Raspberry Pi.

Result: done. The office runs at `https://retroquack.feuerschvenger.com`. Through the proxy, 25 simulated people saw each step with a median delay of 64 ms (79 ms at the 99th percentile), with no corrected steps and no lost connections, while the container used 5 to 7% of one core and about 50 MB. The setup, the redeploy command and the full measurements are in [DEPLOY.md](../DEPLOY.md).

## Not in this stage

The board, phases, notes, voting, the facilitator role, and the rest of the bizarre elements.
