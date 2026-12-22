# worlds

Working documents about the worlds and their destinations.

| File | Purpose |
| --- | --- |
| [MANIFEST.md](MANIFEST.md) | Generated. Summary of each configuration being compared: torch rooms per number and totals. |
| [MANIFEST-A.md](MANIFEST-A.md), [MANIFEST-B.md](MANIFEST-B.md), [MANIFEST-C.md](MANIFEST-C.md) | Generated. Per configuration and number: the selected bailiwicks and the next six in line. A: odd torches, numbers 1 to 16. B: torches 1 to 8. C: the hybrid, odd torches, every number 1 to 16 with about 12 rooms (I-0013). |
| `WORLD-01.md` … `WORLD-15.md`, with `.svg` | Generated from the configuration named in `layout_configuration`. One per torch world: the base number and its octaves, each emblem with a proposed angle in its ring, its mirror, core point and thumbnail, and a plan drawing of the emblem rings (floor-standing emblems, I-0015). |
| `selection.json` | The selections: per configuration and number, `entries` (how many to take by magnitude within that number) and `inline` (how many inline minibrots to include even if smaller); `fixed` for numbers with no entries; for the hybrid, `nodes`, `inline`, `freeform_min` and `target`; `derived` holds the computed inline nodes 2, 4, 8, 16. Edit this, not the manifests. |
| `build_manifest.py` | Rebuilds `MANIFEST.md`. Run from the repository root: `python game/worlds/build_manifest.py`. Document tooling only. |

Rules for choosing destinations are in [I-0012](../ideas/I-0012-choosing-destinations.md).
The source is a database dump (`backup/free_bailiwicks.sql`); point `selection.json` at a
fresh dump to update. Still to come here: one table of the eight worlds with theme, colour,
symbols and coat of arms (I-0003).
