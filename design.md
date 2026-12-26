# Poetree Design Specification

## Scope & Sources

Poetree is a literary community for publishing poems, stories, blogs, and social posts, discovering writers, and having conversations. Publishing is intended to remain free. The tagline is **Rooted in words, connected by stories.**

- [Figma account screens](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-22), on `Page 1` (`0:1`). Reviewed 2026-12-26 UTC.
- [Poetree repository](https://github.com/Capt-Swapnil/Poetree).
- The website source lives in `poetree/dist/`. Account code lives in `src/app.js` and `src/auth.js`, with styles in `src/style.css`.
- [Local setup](poetree/README.md), [AWS architecture](aws-backend.md), and [contributor guide](AGENTS.md).

The Figma file contains ten mobile account screens and a component board. The broader community views are implemented in the website.

## Figma Screen Inventory

All ten screens measure **390 × 660 px**.

| Screen | Frame | Visible content |
| --- | --- | --- |
| Welcome | [3:22](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-22) | Wordmark, tagline, Create account, Log in. |
| Create account | [3:33](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-33) | Email and password inputs, 12-character password hint, signup action, login alternative. |
| Email confirmation | [3:53](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-53) | Code input with a six-digit hint, Confirm email, Resend code. |
| Verification code resent | [3:68](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-68) | Latest-email guidance, code input, Confirm email. |
| Log in | [3:81](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-81) | Email and password inputs, Log in, registration alternative. |
| Country verification | [3:100](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-100) | Country selector, network-location explanation, Verify country, privacy note. |
| Choose a country | [4:17](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=4-17) | Two choices demonstrate a country match and a mismatch. |
| Country did not match | [3:114](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-114) | Country selector, inline mismatch alert, Try again. |
| Optional profile setup | [3:129](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-129) | Default avatar, Upload picture, optional 240-character bio, Save profile, Skip for now. |
| After onboarding | [3:150](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-150) | Reading-room introduction, sample poem card and Back to welcome. This frame serves as the prototype’s landing screen. |

## Components & Layout

The [Account components board](https://www.figma.com/design/Ln2FkWplrJ6RVYQOXOGUBI/captain-swapnil?node-id=3-14) contains three reusable components.

- **Button / Primary** (`3:16`): forest fill, white semibold label.
- **Button / Secondary** (`3:18`): white fill, line-colored border, forest label.
- **Button / Text** (`3:20`): transparent surface with a forest label.

Buttons are 220 × 46 px on the board, with a 10 px radius. Screen instances generally fill the panel's content width. Upload picture is 150 px wide.

Screen wrappers use vertical auto-layout, 24 px padding, a 22 px gap, an 18 px radius, and a 1 px border. White account panels fill the available width and use 22 px padding, a 16 px gap and radius, and a 1 px border. The accent rule is 38 × 2 px. Intro text uses a 6 px gap.

Field groups use a 7 px label-to-input gap. Inputs have 12 px padding and a 10 px radius. The avatar is 48 × 48 px with a sage fill and a centered Lora “P.” The mismatch alert uses 12 px padding and an 8 px radius. Inputs, panel, avatar, and alert use editable frames.

## Color Tokens

Values come from the named Figma variables.

| Figma token | Hex | Role |
| --- | --- | --- |
| `color/canvas` | `#F7F8F4` | Screen background. |
| `color/paper` | `#FFFFFF` | Panels, inputs, primary-button text. |
| `color/forest` | `#335F48` | Wordmark, primary actions, secondary labels. |
| `color/ink` | `#242E28` | Headings and labels. |
| `color/muted` | `#5C685F` | Descriptions, placeholders, helper text. |
| `color/line` | `#D6DFD5` | Input, panel, and secondary-button borders. |
| `color/sage` | `#E6EEE4` | Default avatar background. |
| `color/gold` | `#986622` | Antique-gold accent rule. |
| `color/blush` | `#FAEEEB` | Mismatch alert background. |
| `color/error` | `#933C32` | Mismatch alert text. |

The website now shares these palette values. Its `--sub` is `#5C685F` and `--line` is `#D6DFD5`; paper, blush, and error also have semantic CSS variables.

## Typography

| Role | Family / weight | Size | Line height |
| --- | --- | --- | --- |
| Wordmark | Lora / 600 | 27 px | 1.23 |
| Account heading | Lora / 600 | 28 px | 1.23 |
| Component-board title and avatar initial | Lora / 600 | 22 px | 1.23 |
| Body and input text | DM Sans / 400 | 15 px | 1.45 |
| Button label | DM Sans / 600 | 15 px | 1.45 |
| Field label and alert | DM Sans / 600 | 14 px | 1.45 |
| Helper text | DM Sans / 400 | 13 px | 1.45 |

The website bundles Lora, Lora italic, and DM Sans in `dist/assets/`; CSS names DM Sans `DM`. Its general body style remains 16 px / 1.5. Account dialogs use the Figma measurements above, including 28 px Lora headings with normal tracking, 15 px body and button text, 14 px labels, and 13 px helper text.

Website account panels use a maximum width of 340 px, shrinking below that when necessary, with 22 px padding, a 16 px radius, 48 px inputs, and 46 px actions. Bio starts as a single row and remains vertically resizable. The upload control is 150 × 46 px. A close button remains available for modal accessibility; the Figma frames show standalone screens.

## Interactions & Implementation Status

The Figma prototype has 17 instant click connections. The welcome screen connects to signup and login. Signup opens email confirmation, and Resend code opens the resend confirmation. Both confirmation screens lead to country verification. The country field opens the chooser, whose two examples lead to profile setup and the mismatch screen. Try again returns to country verification. Saving or skipping profile setup opens the reading room, where Back to welcome restarts the prototype. The login path demonstrates a returning member landing in the reading room.

In the website, Create account and Log in redirect to Cognito forms styled with Poetree’s palette. After authentication, account loading opens country verification when needed, then profile setup. The API compares the chosen country with the connection's apparent country. Errors appear inline and submission controls disable while requests run. Profile saving closes the dialog. Skipping leaves the sage “P” avatar and an empty bio. Uploading a picture exposes Use default; resetting restores the same avatar. Travel and VPNs can affect the country check.

The live signup test received the six-digit Cognito code in a real test inbox and used it to confirm the account. Country verification and skipping the photo and bio persisted after a reload.

The country-mismatch state now uses the Figma instruction, concise alert, and Try again label. It retains the selected country and returns focus to the selector so the user can correct and resubmit it.

## Community Website Views

The reading room has a Latest poems feed backed by AWS and a separate Community demo. Writing studio offers a preview that retains spacing and stanza breaks, then publishes for free. The full poem reader offers larger text, bookmarks and share links. Each poem links to its author’s profile info, including their verified country. The verification dialog now explains that the country is visible on the profile.

Published poems show live like and comment counts. The reader shows public comments with author links and displays the 5 Leaves reward for a first comment on someone else’s poem. The live wallet shows recent gifts and unlocks. Poets can send Leaves from a profile or poem, and choose a banner or preset layout in the wallet. The public profile shows the selected style and the poet’s latest publications. The Community demo uses browser-local data for sample posts, chat and competitions. Bookmarks for live poems also stay in the browser.

Desktop CSS uses three columns capped at 1360 px. At 1070 px the left navigation becomes an icon rail. At 914 px the right sidebar hides. At 779 px the site switches to one column with bottom navigation. Further adjustments occur at 1270, 555, and 370 px. The Figma account screens are 390 px wide.

## Visual Verification

On 2026-12-26, local browser checks passed at 320, 390, and 1440 px using isolated account API fixtures. These checks cover welcome/Escape, country mismatch and retry, selection and focus retention, profile photo upload/reset/save, skip persistence, and absence of horizontal overflow or runtime errors. They do not validate live signup or email delivery.

At 390 px, the profile panel measures 340 × 453 px, matching Figma. The bio field is 294 × 48 px, avatar 48 × 48 px, upload control 150 × 46 px, and primary action 294 × 46 px. Mobile profile and country-error screenshots were visually compared with the retrieved Figma renders. All four community state tests, JavaScript syntax checks, and formatting checks passed.

## Remaining Review Items

- Record desktop account layouts and keyboard, focus, loading, disabled, and validation states not yet represented in Figma.
