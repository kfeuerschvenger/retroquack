# Stage 3: full retro

This stage turns the shared office into a place where a whole retrospective happens: preparation, private writing, reveal, discussion, voting, actions, closing and the archive. It also adds the changelog and the feedback box.

The design it belongs to is in [DESIGN.md](../DESIGN.md). The office it builds on was finished in [stage 2](stage-2-shared-office.md).

Every retro in this stage uses invented data. Real retros wait for the company's permission.

## Order of work

```mermaid
flowchart LR
    T1[1. Version and changelog] --> T2[2. Storage and facilitator]
    T2 --> T3[3. Retro phases]
    T2 --> T4[4. Board]
    T3 --> T5[5. Notes and anonymity]
    T4 --> T5
    T5 --> T6[6. Rich text]
    T5 --> T7[7. Images]
    T5 --> T8[8. Voting]
    T5 --> T9[9. Actions, closing and archive]
    T2 --> T10[10. Feedback]
    T6 --> T11[11. A full retro on the Raspberry Pi]
    T7 --> T11
    T8 --> T11
    T9 --> T11
    T10 --> T11
```

## How each task ends

A task is finished when the checks pass, a fresh review finds nothing important, and the new version is live on the Raspberry Pi:

1. Raise the version in the root `package.json`.
2. Write its changelog entry in Spanish, in the words of someone who uses the app, and have Kevin review it.
3. Commit, push and run the redeploy command from [DEPLOY.md](../DEPLOY.md).

## Tasks

### 1. Version and changelog

- Serve the version of the root `package.json` from the server, and show it in the interface.
- Add the changelog file with one entry per version. Start it with what already exists: 0.1.0 for the visual proof, and 0.2.0 for the shared office with entry by team key, character creation, the wardrobe, shared movement, emotes and the duck.
- Add a news board to the office that opens the changelog as a window coming out of it. The browser remembers the last version it showed, and the board is marked while there is a newer one.

Done when 0.2.0 is live on the Raspberry Pi and its news board shows both entries.

Result: done in 0.2.0. The news board is an open notebook in the middle of the meeting table rather than a board on the wall, which already holds the wall board, the clock and the filing cabinet. The window keeps a fixed maximum height and scrolls, so it stays the same size as the changelog grows.

### 2. Storage and facilitator

- Add SQLite with numbered migrations. Prefer `node:sqlite`, which comes with Node and needs no native build in the image; use `better-sqlite3` only if it falls short.
- Keep the database and the image files in a Docker volume, so a redeploy never loses them. Document where the volume lives and how to copy it.
- Add `FACILITATOR_KEY_HASH`, checked like the team key and with the same limit on failed attempts.
- Let the facilitator hand the role to someone else in the room. The role is held by a connection, never stored as an identity.

Done when the data survives a redeploy, and tests cover a wrong facilitator key and a handover.

Result: done in 0.3.0. The database uses `node:sqlite`, which runs on Node 24 without flags. On the Raspberry Pi, data survived a forced recreation of the container, and both backups and the restore in [DEPLOY.md](../DEPLOY.md) were run once. Failed facilitator keys are counted apart from the team key's, so guessing one never locks the team out of the office.

### 3. Retro phases

- Implement preparation, arrival, private writing, reveal and read, discussion and actions, and closing review, with only the facilitator moving between them.
- In preparation, suggest the sprint number after the last one. Copying in the actions kept by the last retro waits for task 9, which has notes to copy.
- Add the timer of private writing, with "ready" and "I need more time" per person. It warns when it ends and never cuts anyone off.
- Keep the phase and the timer on the server, so a reconnection lands in the right place.

Done when tests walk a retro through every phase, and a client that is not the facilitator cannot change one.

Result: done in 0.4.0. The facilitator can go back one phase from any phase but preparation, and closing cannot be undone. Everyone receives the counts of ready marks, and only the facilitator receives the names, by a private message that follows the role on a handover. From this task on, every change goes through a pull request into `develop` and a promotion into `main`, with CI on both.

### 4. Board

- Make the board object open the board by walking to it, by clicking it, or from a button that is always visible. The office stays visible around its edge.
- Draw the four regions with their titles and guiding questions in Spanish.
- Let the facilitator expand one region to full screen for everyone.
- Add the three onboarding hints: move, interact and write a note. They can be skipped and do not come back.

Done when two browsers open the same board, and an expanded region expands for both.

### 5. Notes and anonymity

- Create, move, edit and delete notes, placed freely inside a region. The board stops a note from fully covering another, and the facilitator has a "tidy up" button.
- Give each note a random ownership key that stays in the author's browser. The server stores only its hash and never stores or logs which connection wrote a note.
- During private writing, send other clients only a note's position and region. They show the incognito duck in black and white instead of its content.
- Turn every note over at the reveal. Let the facilitator spotlight a note for everyone.
- After the reveal, let anyone move notes and drop one on another to stack them as similar. Only the author or the facilitator can edit the text.

Done when tests show that no message carries the text of a hidden note, and that only the author's key or the facilitator can edit one.

### 6. Rich text

- Use Tiptap for notes, titles and subtitles: bold, italic, underline, strikethrough, lists, line breaks and emoji, with Markdown shortcuts. Titles add sizes and alignment.
- Store the editor's JSON, and validate it on the server against a list of allowed nodes and marks.

Done when a document with a node that is not on the list is refused, and every allowed format survives a round trip.

### 7. Images

- Accept file upload, drag and drop, paste, and links from a fixed list of GIF sites. The server never downloads from any other address.
- Reduce each image to about 1200 px on its longest side and convert it to WebP, or animated WebP for a GIF, with sharp. Discard the original and its metadata.
- Name files by a hash of their content, so a repeated image is stored once.
- Convert in a worker, outside the process that serves the room.
- Put each source behind one interface, where a GIF search would plug in later.

Done when a long GIF converts without delaying movement in the room, and a link to an address that is not on the list is refused.

### 8. Voting

- Let the facilitator start a vote about one or more notes or a free question.
- Offer both modes: walking to a zone of the office, where everyone sees the answer, and anonymous buttons.
- Store the totals with the retro.

Done when tests cover both modes and an anonymous vote stores no link between a person and an answer.

### 9. Actions, closing and archive

- Give each action an optional owner and show how many retros it has been carried through.
- In the closing review, keep or drop each action and add new ones. Closing the retro makes its board read-only.
- Copy the actions that the last retro kept into the next one when it is created. The creation of a retro in task 3 leaves a marked place for this, because it needs notes.
- Open past boards from the filing cabinet, read-only, with one folder tab per retro. A region shows one row of notes, with arrows and a counter when there are more.
- Export a board to Markdown, with underline written as `<u>`.

Done when a closed retro opens from the filing cabinet exactly as it was closed, and the next retro starts with the actions it kept.

### 10. Feedback

- Add a suggestion box to the office that opens a feedback form: free text and an optional name.
- Store each opinion with the app version it was written in.
- Give Kevin a way to read them without opening the database, such as a command that prints them.

Done when an opinion is stored with its version and can be read back.

### 11. A full retro on the Raspberry Pi

- Add a script that fills the board with invented notes, images, votes and actions, without names from any real team.
- Extend the load test with board traffic: notes created, moved and revealed while 25 people walk.
- Run a complete retro with invented data on the Raspberry Pi, from preparation to the archive.

Done when the retro runs end to end on the Raspberry Pi, and the load test through the proxy stays close to the stage 2 numbers.

## Not in this stage

The goose, throwables, the red button, the gong, coffee, the rolling chair and focus mode belong to stage 4. The public demo belongs to stage 5.
