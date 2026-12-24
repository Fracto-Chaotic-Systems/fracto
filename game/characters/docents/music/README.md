# docents/music

`world_keys.py` builds the same scale on each world's own tonic and compares them in exact fractions: `python world_keys.py` (plain Python).
**Use this one for how worlds agree.**

`clan_music.py` is the first study, with all clans on one common home. It holds the numbers of the clans' harmonic speech ([I-0027](../../../ideas/I-0027-harmonic-speech.md)) and turns them into sound.
Needs Python with numpy.

- `python clan_music.py` prints each clan's note and hue, and all 21 meetings from smoothest to roughest.
- `python clan_music.py <folder>` also writes `clan_music.wav`. Keep sound files out of git, in `Claude outputs/characters/docents/music/`.

To hear another pair, add a line `("5 meets 7", lambda s: meet(s, 5, 7))` to the list at the end; `hard=True` makes the two search for each other's note,
`friend=3` puts a third clan between them.
