# Clean-ups

What is not wrong, or not wrong enough to stop for, and must not be forgotten (user, 2027-01-01: "track the potential clean-ups for either now or later so that all
details are eventually covered"). Anybody who notices something adds a row, people and agents alike ([ADR-0045](decisions/0045-open-things-are-said-while-they-are-easy.md)).

- **now:** easy while the work is fresh. Said to the user in the same conversation, and done or moved to "later" by his word.
- **before publishing:** looked at before every milestone tag and every `npm run push:repos`.
- **later:** has a moment at which it is best done; then it is brought up.
- Done: the row is deleted, and the log says so. Plans and features belong in the backlog, not here.

## Now

| What                                                                                             | Where                 | Since, by                   |
| ------------------------------------------------------------------------------------------------ | --------------------- | --------------------------- |
| "One who has kept every emblem before mine" has only the blank pose with which every sign begins | `signs.json`, `elder` | 2027-01-01, Claude Opus 5.6 |

## Before publishing

| What                                                                                                          | Where        | Since, by                   |
| ------------------------------------------------------------------------------------------------------------- | ------------ | --------------------------- |
| Signs that are drafts, or changed since they were judged: `npm run open:items` in the asset server says which | asset server | 2027-01-01, Claude Opus 5.6 |
| `npm run check` and `npm test` on Windows for the torch rooms, the pose editor and the signs                  | root         | 2026-12-30, Claude Opus 5.6 |

## Later

| What                                                                                                                     | Best done                                         | Where                                         | Since, by                   |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | --------------------------------------------- | --------------------------- |
| Docents turn round on the spot, as on a turntable                                                                        | with the turning motion (user: "another time")    | ui `pose/SignPose.js`, `turned`               | 2027-01-01, Mike Hall       |
| Hands of signs can go into the body, or through each other, unnoticed                                                    | before signs are seen in the game                 | ui `pose/SignPose.js`                         | 2027-01-01, Claude Opus 5.6 |
| The hand shape `a` of the kit is used by no movement since the greeting is made of the letter A                          | with the next change of the kit in Blender        | `kit/kit.json`, `mhr_hands/poses.py`          | 2027-01-01, Claude Opus 5.6 |
| The sliders of the wrist let a hand go farther than its rig does                                                         | when the user judges "I"                          | ui `pose/PoseSigns.jsx`, `signs.json`         | 2027-01-01, Claude Opus 5.6 |
| In "begin" of "I" the folded thumb is up to 1 cm in the clothes, so they give way there too                              | when the user goes on with "I"                    | `signs.json`                                  | 2027-01-01, Claude Opus 5.6 |
| A sign that is a movement alone cannot be adjusted on the rig                                                            | when such a sign has to be adjusted               | ui `pose/SignStage.js`                        | 2027-01-01, Claude Opus 5.6 |
| `PoseSigns.jsx` has 1,400 lines; its panels could be files of their own                                                  | before the next larger feature of the tab "signs" | ui `pose/`                                    | 2027-01-01, Claude Opus 5.6 |
| The manner of a sign cannot be chosen in the torch rooms page                                                            | when docents sign there                           | ui `torchroom/TorchRoomDesign.jsx`            | 2027-01-01, Claude Opus 5.6 |
| The layouts page still says "doorway 1.0 m by 2.1 m, one 0.17 m step"; it is a pi of 1.02 by 1.65 m, and steps of 0.10 m | with the next change of the layouts page          | ui `GamesText.jsx`, `LAYOUTS_TEXT.scale_note` | 2026-12-30, Claude Opus 5.6 |
| A change that a variant does not use, because it says something else itself, still makes it a draft again                | if it happens often                               | asset server `parts_of`                       | 2027-01-01, Claude Opus 5.6 |
