# 0020 — A block on the plan opens a sheet; nothing is listed under the plan

Status: accepted (2026-12-01). Changes F19-06, F19-07, F19-16, F19-22, F19-26, F19-27 of [F19](../spec/features/F19-plan.md).

## Context

The plan editor grew by stacking cards under the grid: palette, key list, the card of the selected block, loose places, the room card. On a phone the card of a tapped block was below the fold (#47). On a desktop the grid was capped at 560 px with a long column of cards under it (#53). A shelf was opened with a second tap on "Von vorn ansehen", and its sheet had two ways out and the size card below the fold (#54). The owner: "i'd open a modal per item and skip that stuff below entirely", "i dont need a list of stuff and 'von vorn ansehen'. i'd make it just the front view if i click a shelf", "simplicity and convenience is important".

## Decision

- A tap on a block opens a sheet for that block, in view mode and in edit mode. For a shelf, cabinet or freezer the sheet is the front view. For a stack it is the pile. In edit mode the same sheet also holds name, size (furniture), move to another room, take off the plan and delete.
- The room's own settings (name, size, delete) are a sheet behind one button in the plan header, in edit mode.
- Under the plan only what is needed to build stays: the palette and the places that are not on the plan. On screens from 1024 px they stand beside the plan, and the plan takes the height of the window.
- Dragging a block, and Shift, Ctrl or Cmd + click, select without opening, so keyboard and group work stay as they are.

## Options not taken

- Inspector column beside the plan on desktop, bottom sheet on the phone: two layouts for the same thing, more to build and test.
- Keep the cards and scroll the tapped card into view: fixes #47 only, the page stays long.

## Consequences

- One more tap to rename a new place (tap the block), in exchange for a page that does not scroll.
- A shelf sheet has one way out (close). The embedded plan has no edit button of its own; it follows the mode of the room.
