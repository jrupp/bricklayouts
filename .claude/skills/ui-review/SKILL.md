---
name: ui-review
description: Check UI changes (index.html, styles.css, dialogs built in JS, panels, menus,
  tiles) against BrickLayouts UI conventions. Use before reporting any UI work as done.
---

# UI review

Check every UI element the current change adds or modifies against the rules below.

1. Run `git diff main...HEAD` plus `git diff` (uncommitted work), limited to
   `index.html`, `styles.css` and `src/**/*.js`. In JS, look for `innerHTML`,
   `createElement('dialog')`, `classList` and inline `style` changes.
2. Check each rule. Compare against the reference markup named in the rule; don't
   rely on memory.
3. Report each violation as `file:line`, the rule broken, and the fix. Group anything you
   can't judge from code (overlap, readability, touch behavior) under **Needs visual check**,
   and say exactly what to look at. If you can run the app (the `run` skill), check those
   items yourself instead.
4. Only report. Don't fix unless asked.

Each rule cites where it came from. Use that to judge edge cases rather than applying the
rule blindly.

## Dialogs

Reference markup: `#newLayoutConfirmDialog` (confirmation) and `#layoutNameDialog` (input)
in `index.html`. JS-built dialogs must produce the same structure as these.

- **D1. Every dialog has an X close button** in the header, top right:
  `<button class="circle medium transparent" data-ui="#<dialogId>"><i class="medium bold">close</i></button>`
  inside `<header class="fill top-round small-round small-padding right-padding" style="min-block-size: 3.2rem;"><nav><h6 class="max">Title</h6>…`.
  Escape and backdrop click are not a substitute. The X must do the same thing as Cancel
  (or the dialog's "decline" choice), including any cleanup the Cancel handler does.
  *(UAT S2-2: Select Region had no X.)*
- **D2. Dialog element classes:** `no-padding border surface-container-high small-round`,
  plus `large-width` for short confirmation/text dialogs. Body content in a
  `<div class="small-padding horizontal-padding extra-text">` (add `center-align` for a
  one-line confirmation question).
- **D3. Footer buttons.** An `<hr>`, then
  `<nav class="no-padding no-space no-margin">` with full-width buttons:
  - Left (primary/affirmative action):
    `class="no-round max extra-text left-button primary-text"`.
  - Right, when it backs out of the action (Cancel, No):
    `class="no-round max extra-text right-button error"`.
  - Right, when it is a second neutral action (Print, OK, Exit):
    `class="no-round max extra-text right-button primary-text"`. `styles.css` adds the
    divider between the two buttons only in this case
    (`button.left-button:has(~ button.right-button:not(.error))`).
  - Button label goes in a `<span>`. An icon, if any, goes in an `<i>` before it.
  - Affirmative on the left, cancel on the right. Never swap them.
  - Known exceptions, which predate this style and are still to be fixed:
    `#editLayerDialog`, `#newCustomComponentDialog` and `#photoComponentDialog` use
    `primary-text` for Cancel. Don't copy them. If a change touches one of them, mention
    that its Cancel should become `error`.
- **D4. Escape and backdrop click behave like Cancel/X** and run the same cleanup. A
  dialog that is removed from the DOM on close must not leave listeners, timers or
  PixiJS apps behind.
- **D5. Theme and stacking come from the `dialog` element.** `styles.css` gives every
  `<dialog>` the light/dark theme variables and `z-index: 1100`. A dialog built from an
  element other than `<dialog>` (an `article`, `div` or menu) must be added by id to
  **both** theme lists in `styles.css` (light and `[data-dark-mode=true]`) and given a
  z-index above the account menu, top-right controls and layer panel.
  *(Commit 2db3ee9: new dialogs were missing theme colors.)*
- **D6. One dialog per id.** JS-built dialogs remove any existing element with the same id
  before creating a new one (see `editorController.js`, `#editorExitDialog`).

## Text

- **T1. Body, instruction and help text use `extra-text`** (1.4rem). Don't use
  `small-text`, or a font size below 1rem, for anything the user has to read to complete
  the task: instructions, warnings, explanations. *(UAT S2-1: the Select Region
  instructions used `small-text` and were unreadable.)*
- **T2. User-supplied or variable strings go in with `textContent`**, never interpolated
  into `innerHTML`. Build the static markup first, then set text on the element (see
  `cloudMocDialogs.js`, `#uploadMocsMessage`). *(UAT S12-2: injection check.)*
- **T3. Wording:** dialog titles are short title-case nouns or phrases ("Unsaved Changes",
  "Cloud Storage Full"). Messages say what happened and what the user can do next. A
  silent failure (only a console error) is a violation unless the plan explicitly
  accepts it.
- **T4. American English spelling and grammar.** Use American English consistently throughout the UI (color, center, counterclockwise, behavior, gray, initialize). Avoid British spellings like colour, centre, anticlockwise, behaviour, grey, initialise.

## Form fields and validation

Reference markup: `#editLayerDialog` (`#layerNameField`) in `index.html`.

- **F1. Field structure:**
  `<div class="field label middle-align large-space border medium vertical-margin">`
  holding the `input`/`select`, a `<label>`, and `<output class="invalid">` for the
  error. Errors are shown by adding `invalid` to the `.field`.
- **F2. Error text must not overlap the next element.** A field that can show an
  `output.invalid` needs room below it. Check the spacing classes of the field **and of
  the field after it** (`no-margin` on the next field is the usual cause). Always list
  this under **Needs visual check**: trigger the error and look.
  *(UAT S1-3: "Name is required" overlapped the Category label in the MOC editor.)*
- **F3.** Text inputs have a `maxlength`, and numeric inputs have `min`/`step` where
  that makes sense. Enter submits the dialog's primary action.

## Touch, mobile and input

- **M1. No hover-only features.** Anything revealed on hover must also be reachable by
  touch (long press, a visible button, or a menu). The touch path must be discoverable.
  If it isn't, say so. *(UAT S4-1: the MOC 3-dot menu.)*
- **M2. Desktop and mobile variants stay in sync.** If a desktop control is hidden,
  disabled or added, check its mobile counterpart too (for example `#buttonX` and
  `#mobileButtonX`, the layer panel and `#mobileLayersButton`).
- **M3. Keyboard input inside a dialog stays in the dialog.** Arrow keys, +/−, Delete,
  Ctrl+Z and so on must not reach the layout behind it.
- **M4. Arrow keys move the selection, not the content.** In a crop or pan view, → moves
  the selected region right over the image, so the image itself moves left. This is the
  opposite of dragging. Report arrow keys that move the content the arrow's way as a
  violation. *(UAT S2-1: the old direction felt backwards; decided with Jessica, Dec 2026.)*
- **M5. Context menus become bottom sheets on small screens.** On desktop, a menu opens
  at the element that was clicked. At `max-width: 50rem` it must instead be a
  full-width sheet fixed to the bottom of the screen, so it is larger, easier to read
  and within reach of the user's thumb. Reference: the `#selToolMenu` rules inside
  `@media (max-width: 50rem)` in `styles.css`:
  - `position: fixed; left: 0; right: 0; bottom: 0; inline-size: 100%;
    transform: none !important; border-radius: 0;`
  - `background-color: var(--surface-variant)` with `color: var(--on-surface-variant)`.
  - A z-index that keeps it above the layout and the element that opened it.
  - Items use `extra-text` with `large` icons, as in the desktop menu.

  Any new menu, or a change to how an existing menu opens or is positioned, must add its
  id to that media query (or an equivalent rule). JS that positions a menu at the
  pointer or touch point must not override the bottom-sheet position on small screens.
  Add this to **Needs visual check**: open the menu on a phone-sized screen and confirm it
  appears as a bottom sheet.
  Known gap, still to be converted: `#fileOpenMenu` has no small-screen rules. Don't copy
  it. If a change touches it, mention the gap. (`#mocMenu` has been converted.)
  *(User direction, Dec 2026.)*
- **M6. Viewport sizes:** dialogs and panels must fit a 375px-wide phone and a
  short landscape screen. Use `max-block-size` plus `scroll` for long content (see
  `#partInventoryDialog`).

## Modes and state

- **S1. Actions that would discard work in a special mode are blocked or prompt first.**
  When adding a menu item, tile, shortcut or button, check what it does while the
  component editor is open (and in read-only/share view). Either hide it, refuse it with
  the "Exit the Editor" dialog, or prompt. Check the hamburger menu and mobile menu items
  as well as toolbar buttons. *(UAT S4-6 and the S4 finding: Open Layout in the editor
  discards the MOC without a prompt.)*
- **S2. New content is findable where users expect it.** If items are added to a
  browser category, check whether they should also appear under "All". *(UAT S1-3: MOCs
  should be at the end of "All", before the Custom Baseplate/Shape/Text tiles.)*

## Repo rules that affect UI

- **R1. `404.html` must be identical to `index.html`.** Run `diff index.html 404.html`.
- **R2. Browser support:** desktop Chrome, Firefox, Safari and Edge; iOS Safari; Chrome on
  iOS and Android. Flag CSS or APIs with known gaps (for example `:has()` on older
  Safari, or very large canvases on iOS).
