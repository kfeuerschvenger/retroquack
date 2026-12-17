# RetroQuack design

RetroQuack is a virtual pixel art office where a development team holds its sprint retrospective. People create a character, walk around, fill a shared board with anonymous notes, vote, agree on actions, and occasionally release a duck.

Status: approved. [Stage 1](plans/stage-1-visual-proof.md) and [stage 2](plans/stage-2-shared-office.md) are finished. [Stage 3](plans/stage-3-full-retro.md) is in progress. The shared office runs on a Raspberry Pi, as described in [DEPLOY.md](DEPLOY.md).

## Goals

- Replace the Mural board a real team of about 19 people uses today, keeping its dynamic.
- Make the meeting relaxed and funny without getting in the way of it.
- Be good enough to show as a portfolio piece, with a public repository and a public demo.

## Out of scope for the first version

- Automatic backups.
- GIF search through an external API. It is on the roadmap and the image pipeline leaves room for it.
- Phones. A small screen shows a notice.
- Audio and video. The team keeps its usual call open.
- An English interface. The interface is in Spanish, with its strings kept apart from the code so that a second language can be added.

## The retrospective

```mermaid
flowchart LR
    A[Preparation] --> B[Arrival]
    B --> C[Private writing]
    C --> D[Reveal and read]
    D --> E[Discuss ideas and write actions]
    E --> F[Closing review]
    F --> G[Archived board]
    G -. actions kept .-> A
```

Only the facilitator moves between phases, one at a time, and can go back one phase when a move was a mistake. Closing the retro is a separate step with a confirmation, possible only from the closing review. Only one retro is open at a time. The phase and the timer are stored, so a restart resumes the open retro where it was.

| Phase | What happens |
|---|---|
| Preparation | The facilitator enters a title and an optional subtitle. The sprint number after the last one is suggested, and can be changed. Actions kept by the last retro are copied in. |
| Arrival | People create or confirm their character, walk around and play. |
| Private writing | The first three regions accept notes. A timer runs, which the facilitator can extend or stop, and each person marks "ready" or "I need more time". The facilitator sees the names behind the counts. The timer warns when it ends, with a visual cue and a single announcement to screen readers, and never cuts anyone off. |
| Reveal and read | Every note turns over. The facilitator can spotlight a note for everyone and ask whether its author wants to expand on it. |
| Discuss ideas and write actions | The ideas region leads the conversation and the actions region opens. |
| Closing review | Each action is kept or dropped, and new ones are added. Closing the retro makes its board read-only. |

### Board regions

The text below is interface copy, so it stays in Spanish.

| Region | Guiding questions |
|---|---|
| ¿Qué salió bien? | ¿Qué deberíamos seguir haciendo? ¿Qué deberíamos celebrar? ¿Dónde progresamos? |
| ¿Qué salió mal? | ¿Dónde tuvimos problemas? ¿Qué nos frustró? ¿Qué nos frenó? |
| ¿Qué ideas tienen? | ¿Qué ideas tienen para mejorar el día a día de trabajo? ¿Dónde ven oportunidades de mejora? ¿Qué sienten que tiene potencial y no lo aprovechamos? |
| ¿Cómo deberíamos actuar? | ¿Qué creen que deberíamos hacer? ¿Qué cosas específicas deberíamos cambiar? ¿Qué debería trascender esta reunión? |

### Notes

- People place notes freely inside a region. The board stops a note from fully covering another, and the facilitator has a "tidy up" button.
- Dropping a note on another stacks them as similar.
- After the reveal anyone can move and stack notes. Only the author or the facilitator can edit the text.
- The facilitator can expand one region to full screen for everyone.
- During private writing, other people's notes show an incognito duck with a mask, in black and white, instead of their content.
- An action has an optional owner and shows how many retros it has been carried through.

### Reading many notes

In an archived board, a region shows one row of notes. When there are more, arrows in its header turn the pages and a counter shows which page is open. The live board keeps its free layout.

### Anonymity

Notes never show an author, to anyone, the facilitator included.

- Each note gets a random ownership key that lives only in the author's browser. The server stores a hash of it, which lets the author edit or delete the note.
- The server sees which connection creates a note, as any server must, but it never stores or logs that link.
- During private writing the server sends only a note's position and region to other clients, never its text or images.
- An author who clears the browser data loses the ability to edit. The facilitator can still do it.

### Voting

The facilitator starts a vote when one is needed, about one or more notes or a free question. There are two modes: walking to a zone of the office, where everyone sees the answer, or anonymous buttons.

## Character creation

This is the first thing anyone sees, so it has to be fun by itself.

- **Name**: required, and filled in automatically on the next visit.
- **Body**: body type and skin tone.
- **Face**: eyes, eyebrows, beard or moustache, and expression.
- **Hair**: style and colour.
- **Clothes**: top, bottom, shoes and outerwear, with colours. Office clothes sit beside armour, tunics and capes, and any mix is allowed.
- **Extras**: hats, glasses, masks, backpacks, wings and similar.
- **Randomise**: a dice button produces a full and probably ridiculous character. Each category can be locked before rolling.
- **Live preview**: the character turns in four directions and plays walking, sitting and emote animations.

The office has a wardrobe that opens the same editor at any time. The name and the character are stored in the browser. An IP address would not work as an identity, because people behind one office network or VPN share it.

The offered layers come from a fixed list. A layer enters the list only when it covers the required animations: idle, walk, run, sit and emote. The character travels between clients as a short list of layer identifiers and colours, and each browser composes the sprite once and caches it.

## The office

| Element | Behaviour |
|---|---|
| Duck | Restless: wanders, dashes, hops, spins and quacks. It also follows people and wears hats. The number of ducks is capped. |
| Goose | Arrives angry when someone goes over the duck limit, and chases the ducks out. |
| Emotes and throwables | Dancing, clapping, paper balls and rubber tomatoes. |
| Coffee machine | Coffee makes a character faster. The third cup makes it shake. |
| Rolling chair | A character rides it and bumps into others. |
| Red button | Triggers a random event: blackout with torches, low gravity, duck rain or disco. |
| Gong | The facilitator freezes the chaos and turns focus mode on. |
| Filing cabinet | Opens the boards of past retros, read-only, with one folder tab per retro. |
| Board | Opens the retro board. |
| Wardrobe | Opens the character editor. |
| News board | Opens the changelog. It is marked while there is a version the person has not seen. |
| Suggestion box | Opens a form to leave feedback about the app. |

The office fills the whole window. The zoom is always a whole number, so that pixels stay even, and the camera follows the character over whatever does not fit.

People move with WASD, the arrow keys or a click on the floor. The board opens by walking to it, by clicking it, or from a button that is always visible. The office stays visible around the edge of an open board.

### Changelog and feedback

The changelog has one entry per deployed version, written by hand in Spanish for the people who use the app, not generated from commits: a commit message describes code, and an entry says what a person can now do. Entries live in a file in the repository and are written before each redeploy. The version is the one in the root `package.json`, which the image serves, so the changelog, the feedback and the running server always name the same version. The changelog starts with what was built before it existed: 0.1.0 for the visual proof, and 0.2.0 for the shared office with entry by team key, character creation, the wardrobe, shared movement, emotes and the duck. The browser remembers the last version it showed, and the news board is marked until the person reads the newer ones.

Feedback is free text, optionally signed with the person's name, and is stored on the server with the app version it was written in, so each opinion can be read against what the app had at the time. It is about the app, not about the team, so it is not retro content.

## Interface

The style is office stationery: folders, paper, cork, tape, stamps and clips, with readable type and pixel details on borders and icons.

- **Every window comes from an object.** A past board slides out of the filing cabinet and is filed back on closing. Phaser reports where the object is on screen and Motion animates the window from that point.
- **Animations stay out of the way.** They are short, can be interrupted, and respect the system setting for reduced motion.
- **Glow means usable.** Interactive objects glow on hover or when a character comes close, and show a label with what they do. Decoration never glows. Important objects pulse brightly under a bouncing arrow until their first use.
- **Onboarding is three hints in context**: move, interact, write a note. They can be skipped and do not come back.

### Rich text

Titles, subtitles and notes support bold, italic, underline, strikethrough, lists, line breaks and emoji. Titles add sizes and alignment. The editor is Tiptap, which formats while typing and accepts Markdown shortcuts.

The stored format is the editor's own JSON, because standard Markdown has no underline. The server validates it against a list of allowed nodes and marks. Boards export to Markdown, with underline written as `<u>`.

### Images

- Sources: file upload, drag and drop, paste, and links from a fixed list of GIF sites. The server never downloads from any other address, which would let a visitor make it reach the private network.
- Each image is reduced to about 1200 px on its longest side and converted to WebP, or animated WebP for GIFs. The original is discarded and metadata is removed.
- Files are named by a hash of their content, so a repeated meme is stored once.
- Conversion runs outside the process that serves the room, so a long GIF does not slow the meeting.
- Each source implements one interface, which is where a GIF search would plug in.

## Architecture

```mermaid
flowchart TB
    subgraph Browser
        R[React interface] <--> B[Event bridge]
        B <--> P[Phaser office]
    end
    Browser <-->|HTTPS and WebSocket| X[Existing reverse proxy]
    X <--> N[Node server]
    subgraph Pi[Raspberry Pi container]
        N --> C[Colyseus room]
        N --> I[Image worker]
        N --> S[(SQLite)]
        I --> F[(Image files)]
    end
```

| Concern | Choice |
|---|---|
| Language | TypeScript on client and server |
| Interface | React, Tailwind, Radix, Motion, Tiptap |
| Office | Phaser |
| Real time | Colyseus |
| Validation | zod, with schemas shared by client and server |
| Storage | SQLite, plus a folder of images |
| Images | sharp |
| Art | LPC layers and Python scripts with Pillow |

Positions, ducks and events travel as synchronised room state. Notes travel as explicit messages, so that private text can only leave the server through code written for it.

The server decides everything that matters: phases, limits, permissions and random events. A client sends intentions.

### Repository layout

```text
retroquack/
  client/           React and Phaser
  server/           Colyseus, storage and images
  shared/           schemas and types
  tools/pixelart/   Python scripts that import and draw the art
  docs/
```

### Data

```mermaid
erDiagram
    RETRO ||--o{ NOTE : contains
    RETRO ||--o{ VOTE : holds
    NOTE }o--o{ IMAGE : shows
    NOTE |o--o{ NOTE : "carried from"
    RETRO {
        text id
        json title
        json subtitle
        int sprint
        text phase
        int timer_ends_at
        date closed_at
    }
    NOTE {
        text id
        text region
        json content
        text owner_key_hash
        text stack_id
        text responsible
        text review_status
        int times_carried
    }
    VOTE {
        text id
        text question
        text mode
        json totals
    }
    IMAGE {
        text hash
        int bytes
    }
    FEEDBACK {
        text id
        text body
        text author
        text app_version
        date created_at
    }
```

### Access

There are no accounts. A team key lets people in and is asked once per browser. A facilitator key allows creating retros, moving between phases and closing. Both are compared against hashes, and failed attempts are rate limited. The facilitator role can be handed to someone else in the room.

### Deployment

One ARM64 image runs on a Raspberry Pi with Ubuntu Server, Docker and an M.2 SSD, at `retroquack.feuerschvenger.com`. The container publishes no ports and joins the Docker network of the existing reverse proxy, which has to allow WebSocket upgrades.

The database and the image files live in a named Docker volume, so a redeploy never loses them. The facilitator role is held by a connection and cleared when it ends, so it is not part of the stored data.

Every stable step is redeployed, so the Raspberry Pi always runs the latest stable version. The commands are in [DEPLOY.md](DEPLOY.md).

The public demo is a separate deployment on a different host, with invented data that resets itself. It never shares storage with the team's instance.

## Art

- The grid is 32 px and characters use the 64 px LPC frame. Nothing is scaled to a different pixel density, because mixed pixel sizes make a scene look like a collage.
- The setting is a modern office. Only characters and the deliberately bizarre elements may break that.
- Every asset uses one shared palette.
- Only free or open assets are used. Packs that forbid redistribution are excluded, because the repository is public.
- The code is MIT. Art derived from LPC keeps its own licences and lives in its own folder. Its credits are generated from the project's `CREDITS.csv` and shown in the app.

## Stages

| Stage | Result | Done when |
|---|---|---|
| 1. Visual proof | A corner of the office, three characters, a duck, and a window that comes out of the filing cabinet | Kevin approves the look |
| 2. Shared office | Entry, character creation, movement and a shared duck | 25 simulated clients run smoothly against the Raspberry Pi through the proxy |
| 3. Full retro | Changelog first, then board, private writing, timer, images, voting, actions, archive and feedback | A complete retro with invented data runs end to end on the Raspberry Pi |
| 4. Full chaos | Goose, throwables, red button, gong, coffee and chair | Focus mode stops all of it at once |
| 5. Portfolio | Demo, README and captures | The demo is public with invented data |

## Risks

| Risk | Answer |
|---|---|
| The furniture we draw does not match the LPC characters | Stage 1 exists to find out before anything depends on it |
| The Raspberry Pi or the proxy struggles with 25 people | Measured in stage 2, before the board is built |
| Internal content sits on a personal server | Development continues with invented data only. Real retros wait for the company's permission, which Kevin asks for by showing the finished product. Without it, the project still serves as a portfolio. |
| Jokes get in the way of the meeting | Limits on every element, plus the gong |
| A disk failure loses the history | Accepted for now, because backups are out of scope |
