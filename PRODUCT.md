# CleverPlay: Product Overview

Written for: product stakeholders and engineers joining the project. It describes what the product is, how it works, and why it is built this way.

## 1. What it is

CleverPlay is a 2D side-scrolling platformer built around hard, trap-filled levels. Players run, jump and dodge moving hazards. There are two parts:

- **The game (player side).** A single level is played in a browser. The level is a 75 × 18 cell playable area, with walls at its edges.
- **The level editor (creator side).** Users design levels by placing and configuring objects. They can then play-test the level, save it locally, and share it as a link.

A level is never stored on a server. The whole level travels inside a link, so anyone with the link can play it.

## 2. Who it is for

- **Level creators (User A):** people who want to build hard, surprising levels and share them.
- **Players (User B):** people who open a shared link and play the level right away, with no account or install.

## 3. Core experience

- **Movement:** the character walks and jumps. Walk and air speed are 260 px/s. A jump rises 1 cell. Movement has acceleration and deceleration. A short coyote time (90 ms) lets the player jump just after leaving a ledge. A jump pressed slightly early (120 ms buffer) still counts.
- **Controls:** left and right with the arrow keys or A/D, jump with Space or Up, and R to restart.
- **Death and respawn:** spikes, axes, falling into a pit, or being crushed by an object kill the character. It respawns after 700 ms at the start, and all triggered objects reset.
- **Goal:** reach the exit door.

## 4. Level building blocks

Each level is made of these parts:

| Part | What it does |
| --- | --- |
| **Block** | Solid ground or wall. Adjacent blocks merge into one physics body. |
| **Spikes** | A hazard strip along the bottom of a cell. Touching the spiky part kills. |
| **Spinning axe** | A jagged disc, one cell across, that can move or appear. |
| **Spring jumper** | A T-shaped spring that launches the character. Landing on it launches the character to twice the normal jump height. |
| **Lifter** | A thin platform, one cell wide, cut into three parts by two 3 px gaps the player can fall through. |
| **Start** and **Exit door** | Where the character begins and where the level ends. Both must be inside the playable area. |
| **Zone** | A named rectangle drawn by the creator. It is used as a trigger. |
| **Block group** | A tagged set of blocks that act together, with one shared behaviour. |

## 5. Behaviour model

Any object or block group has one shared behaviour. This is the only way objects are configured, which keeps the editor simple.

- **Name:** optional label.
- **Initially:** visible or invisible at the start. Invisible objects still act, but they are shown faintly in the editor.
- **Should:** what the object does. Options are:
  - **Expand:** the far edge moves out.
  - **Collapse:** the chosen edge moves in. The object disappears once it has no size left.
  - **Move:** the object slides.
  - **Diminish:** like collapse, but it never gets smaller than a quarter cell.
  - **Appear:** it is shown or hidden. Axes and spring jumpers can only move or appear.
- **How:** the direction. Left, right, up or down. Horizontal and vertical actions use the matching edge.
- **By how much:** 1 to 10 cells.
- **Speed:** slow (60 px/s), medium (120 px/s) or fast (1200 px/s).
- **Delay:** seconds to wait before the action starts (default 0). With a trigger, the wait starts when the character enters the zone.
- **When:** either the action repeats on its own (it ping-pongs when there is no trigger), or it starts when the character enters a chosen zone.
- **Sits one cell lower:** an option for non-block objects. The object is drawn and played one cell below the cell it is placed on. This lets a hazard share a grid cell with a block in the editor.

### Block groups

A group acts as one unit. Its bounding box performs the action, and each block keeps its place inside the unit, scaled with it. So a group of five blocks collapsed by three cells becomes a unit two cells wide. None of its blocks disappear.

### Pushing and carrying

Moving objects push the character, and crush it when there is no room. Objects that move under the character carry it along. Each frame, the game works out how far each piece moved. This keeps the character on moving platforms.

## 6. The level editor

- **Tools:** select, zone, block, spikes, spinning axe, spring jumper, lifter, start, exit door, erase.
- **One object per cell.** Each grid cell holds at most one object. Blocks can be grouped by drawing a selection box and then grouping.
- **Border:** the editor has a one-cell border on every side of the playable area. Creators can place objects there. The player never sees or reaches it, and the player's world ends at the playable edge.
- **Panels:** the right-hand panel shows settings for the selected object, group, zone or multiple selection. It keeps the same order for every object type.
- **Preview:** the editor draws the end state of each behaviour as a faint outline, so creators can see where things will finish.
- **Saving:** the editor keeps a working draft on every change (`cleverplay-draft` in localStorage). Named levels are saved to `cleverplay-levels`. Levels can be deleted and reloaded.
- **Play test:** a play test runs the current draft immediately.
- **Share:** "Get challenge link" creates a link with the whole level inside it.
- **Editor view:** the editor zooms so the whole grid height fits the screen. Horizontal scrolling uses the arrow keys or the mouse wheel.

## 7. Level format and sharing

- Every level is a JSON object with a version number (`v: 1`), a name, an author, a start, an exit door, objects, zones and block groups.
- A shared link is the level JSON, URI-encoded and base64-encoded, placed in the URL hash (`#/play/<data>`). The editor is at `#/`.
- Everything read from a link or from storage is validated and clamped before use. Invalid objects are dropped, and bad values fall back to safe defaults. Axes and springs lose any invalid settings.
- Existing saved levels are ignored when the border change was made. Only the new grid layout is supported.

## 8. Technical architecture

- **Stack:** Phaser 3.80 (Arcade physics) for the game, React and TypeScript for the screens, and Vite for the dev server (port 5173).
- **Shared code:**
  - `src/game/format.ts`: the level format, constants, and all validation.
  - `src/game/motion.ts`: pure motion maths for objects and groups. It is used by both play and the editor preview, so they always agree.
  - `src/game/render.ts`: shared drawing helpers for spikes, axes, springs, lifters, doors and block runs.
- **Play:** `src/game/PlayScene.ts`. Each object or group is a "thing" with pieces. Every frame, its progress advances, its shape is updated, and it pushes or carries the character. Triggers fire when the character enters a zone. The world bounds are one cell larger than the playable area, but the camera and the walls keep the character inside the playable area.
- **Editor:** `src/game/EditorScene.ts` (canvas) and `src/screens/Editor.tsx` (panels). The two talk through a small event bus.
- **Routing:** a hash router in `App.tsx` switches between the editor and the player.
- **Game setup:** `src/game/config.ts` creates the Phaser game. It uses FIT scaling in a 1200 × 720 view.

## 9. Design decisions and why

- **No backend yet.** Levels travel in links, so sharing works without accounts or a server. Storage stays in the browser.
- **One behaviour model.** Objects and groups use the same settings. This keeps the panel short and the rules easy to learn.
- **Shared motion code.** Play and the editor preview use the same maths, so a preview never differs from what the player sees.
- **Group as one unit.** Collapsing a group should never shrink blocks to nothing. The whole group shrinks together.
- **Editor-only border.** It gives creators room to hide triggers and helper objects just outside the view, without the player ever seeing them.
- **Validation at every boundary.** Any level read from a link or storage is treated as untrusted data.

## 10. Known limits and open items

- Levels are capped at 75 × 18 playable cells.
- There is no level select, scoring or level progression yet.
- Collapse and diminish on lifters and axes have not been fully tested in play.
- The speed presets have been checked in the editor but not in extended play sessions.
- Save and load have been tested only with the current grid layout.
- Sharing is by link only. There is no public gallery, no accounts, and no way to change who can see a level.

## 11. Testing

- The TypeScript typecheck passes (`npx tsc -b`).
- Headless browser checks (puppeteer-core with Google Chrome) cover:
  - Play: the character stops at the playable wall and cannot reach the border.
  - Groups: a collapsed group keeps its blocks.
  - Editor: the full grid height is visible, and the start and exit door are placed only inside the playable area.
  - Saved draft: the default layout is saved correctly.
