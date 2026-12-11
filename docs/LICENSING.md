# Attribution and distribution status

Cirk (called C Studio until V6.6.0) is an independent educational project for VIT students. This file records what each part of Cirk is built from, the permission or licence that covers it, and what is still open. It is a working record, not legal advice. No project-wide licence is applied to Cirk yet.

## LarC

**Public repository:** `public/compiler/index.js` is not included in the public portfolio repository. The verbal permission covers use and redistribution in Cirk; it has not been confirmed for a public GitHub repository, where GitHub's terms let any user view and fork the code. Cirk's licence is not applied to LarC's code.

- The owner of Cirk is a co-founder of LarC.
- Permission: the owner has explicit **verbal** permission to reuse, modify and redistribute LarC's code and its compiler integration in Cirk. The owner reported this on 2026-12-08. There is no written authorization, and this file does not describe it as one.
- Attribution kept: `public/THIRD-PARTY-NOTICES.txt` credits LarC, and the About page links to that notice. The original C Studio V5 notice is kept verbatim at the end of the same file; its "personal learning only" line was written before the permission above was recorded.
- What came from LarC: the compiler integration only (`compiler/index.js`, modified, plus the compiler, linker, sysroot and WASI runtime files it was supplied with). No LarC curriculum, graphics, branding or navigation was copied. `engine.mjs`, `worker.mjs` and the Cirk controller are new code.
- Recommended, not required: verbal permission is hard to show later. If LarC has other co-founders or contributors who wrote the integration, a short message from them confirming the same scope would make the record easier to rely on. Record it here if it is ever given.

LarC's permission covers LarC's own code. It does not replace the upstream licences below, which apply whatever LarC allows.

## Compiler components and their licences

The compiler, linker and sysroot binaries are unmodified. All are served to signed-out visitors (for example `/compiler/clang.wasm` and `/compiler/sysroot.tar` answer 200 without a session), so serving them counts as distribution even during staging. The licences below are all permissive: none requires offering source code.

| Component | Identified from | Licence | What the licence asks | Status |
|---|---|---|---|---|
| Clang and LLD 20.1.2 (`clang.wasm`, `lld.wasm`) | Driver version string, commit `58df0ef8` | Apache-2.0 with LLVM Exceptions | Give recipients a copy of the licence (Apache §4a); keep notices; no NOTICE file exists upstream | Done: `public/licenses/LLVM-LICENSE.txt`, listed in the notice |
| libc++, libc++abi, compiler-rt builtins in `sysroot.tar` | `clang version 19.1.5-wasi-sdk` in the archives' producer data | Apache-2.0 with LLVM Exceptions (same text as 20.1.2) | Same as above for the archives themselves. Programs students build are covered by the LLVM Exception and need no notice | Done, same file |
| wasi-libc headers and archives in `sysroot.tar` | `__header_*.h` layout, `wasi/` headers, wasi-sdk build with clang 19.1.5 (likely wasi-sdk 25) | Apache-2.0 with LLVM Exceptions, Apache-2.0 or MIT; Cirk uses the MIT option | Include the MIT notice | Done: `wasi-libc-LICENSE.txt`, `wasi-libc-LICENSE-MIT.txt` |
| musl (part of wasi-libc) | wasi-libc LICENSE | MIT | Include copyright and permission notice | Done: `musl-COPYRIGHT.txt` |
| cloudlibc (part of wasi-libc) | wasi-libc LICENSE | BSD-2-Clause | Binary redistribution must reproduce the notice in documentation | Done: `cloudlibc-LICENSE.txt` |
| musl-fts (part of wasi-libc; `fts_open` is in `libc.a`) | Symbol in `libc.a`, wasi-libc LICENSE | BSD-3-Clause | Reproduce the notice; do not use the authors' names to endorse | Done: `musl-fts-COPYING.txt` |
| dlmalloc (part of wasi-libc) | Symbol in `libc.a` | CC0 | Nothing | Noted in the notice |
| `clang.js`, `lld.js` loaders | Emscripten-generated module code | MIT or University of Illinois/NCSA | Include the notice | Done: `Emscripten-LICENSE.txt` |
| WASI browser runtime (`wasi/*.js`) | `@bjorn3/browser_wasi_shim` 0.4.2 (github.com/bjorn3/browser_wasi_shim), author bjorn3. All five files are byte-identical to the package's `dist/` | MIT OR Apache-2.0 | Keep the licence text and credit the project | Done: `wasi/LICENSE-MIT` and `wasi/LICENSE-APACHE` are byte-identical to upstream; the notice names the project and author. Upstream's MIT text has no copyright line either, so there is none to copy |
| `compiler/LICENSE` | Supplied with LarC | Generic MIT text, byte-identical to both wasi-libc's and browser_wasi_shim's `LICENSE-MIT` | None of its own | Closed: what it covered was never recorded, but every file under `compiler/` already has its own notice (LLVM for the `.wasm` files, Emscripten for the loaders, wasi-libc for `sysroot.tar`, LarC's permission for `index.js`). Kept verbatim |

The licence texts were fetched on 2026-12-08 from the upstream repositories at pinned tags (`llvmorg-20.1.2`, `llvmorg-19.1.5`, wasi-libc and wasi-sdk `wasi-sdk-25`) and are checksummed in `public/COMPILER-SHA256.txt`. Adding them did not change `COMPILER_CACHE`, so students do not re-download the compiler.

## Educational sources

- Jens Gustedt, *Modern C*, supplied preliminary 2016 edition (Levels 0–4). Earlier version labels and historical proposals are not treated as current C17 requirements.
- Kruse and credited coauthors, *Data Structures and Program Design in C*, supplied Markdown parts (chapters 1–11, appendices).

Licence status of the sources:

- *Modern C*, 2016 preliminary edition: the manuscript says "All rights reserved, Jens Gustedt, 2016" and asks readers not to redistribute the file. Later published editions use a Creative Commons licence, but Cirk's lessons were built from this edition, so no reuse licence applies.
- Kruse et al.: Prentice Hall copyright; no reuse licence.

Copyright protects the wording and code of these books, not the C facts, techniques or problem ideas they teach. So the test is whether Cirk copies their expression.

**Source review (2026-12-09).** All 96 lessons, the reference cards and the projects in `src/curriculum.json` and `src/projects.json` were compared with the full text of both books (Markdown extracts of the supplied copies, about 357,000 words). Three checks, scripts in `scripts/source-review/`:

1. Verbatim wording (`overlap.py`, runs of 8 words): no shared prose. The only matches were number sequences in test data.
2. Close paraphrase (`para.py`, each sentence against its nearest book sentence): no paraphrased passages. The closest is the AVL recurrence in V301 and R13 ("Let N(h) be the minimum number of nodes in an AVL tree of height h"). That is a standard mathematical definition stated in the usual way, not Kruse's sentence.
3. Code (`code.py`, 40-character runs with whitespace removed, because the Modern C extract letter-spaces its code): no shared code beyond `#include` lines.

Each check was proven able to fail: book passages planted in a test lesson were flagged by all three (Modern C code run of 292 characters, Kruse preface 54 words).

Result: no lesson needs rewriting, and the curriculum is kept as it is. Both books stay credited in each lesson's sources line and on the Library page. Limits: the checks compare wording and code, not the order of topics or the choice of classic exercises (Towers of Hanoi, Life, polynomial arithmetic, airport simulation), which are common to many C textbooks. OCR errors in the Kruse extract can hide a match a few words long. The review uses the owner's copies of the books, which are not in this repository and must not be published.

**What the automated checks do not prove.** They are evidence, not copyright clearance. They find shared wording and code. They cannot judge close paraphrase that changes most words, translated structure, or the selection and arrangement of material, and OCR errors in the Kruse extract can hide short matches. Only a lawyer or the rights holders can give a definitive answer.

**Focused manual review (2026-12-09).** The material most likely to carry a book's own expression was read by hand against the books:

| Item | Book source | Finding |
|---|---|---|
| P03 Conway's Life, P14 Sparse Life | Kruse 1.2, 1.4, 2.3, 6.8 | Life is Conway's public game. Cirk's version is a bounded 5×5 grid read from standard input with a 0/1 output format. P14 is Cirk's own sparse variant. Kruse's program names (`maxrow`, `maxcol`, `NeighborCount`, `WriteMap`, `CopyMap`, `UserSaysYes`) occur 67 times in the Kruse extract and never in Cirk. |
| P15 Airport simulation, P20 Poisson load experiment, L34 | Kruse 3.4 | Same scenario (one runway, landing priority), which is a common queueing example. Cirk's model is different and says so: Bernoulli arrivals, fixed capacities, a seeded 32-bit generator and a statistics-only output. Kruse's function names (`NewPlane`, `Refuse`, `Land`, `Fly`, `Idle`, `Conclude`, `RandomNumber`) are absent. |
| P16 Sparse polynomial calculator, L36, N11 | Kruse 4.4 | Kruse builds an interactive reverse-Polish calculator. Cirk reads two polynomials and prints the sum and product. Different program, own format. |
| P17 Take-away game | Kruse 8.3 | Misère take-1-to-3 game with minimax and alpha-beta; textbook-standard technique, Cirk's own game rules and output. |
| P13 Pruning dictionary, P18 infix-to-postfix, P09, P10, P11, P12, P19 | Kruse 9–11, Appendix B | Standard data-structure exercises (trie, Shunting-yard style translation, Dijkstra, AVL, B-tree, threaded tree, optimal BST) with Cirk's own command formats, bounds and test cases. |
| L45 Towers of Hanoi and eight queens, N18, N19 | Kruse 8 | Classic public problems found in most recursion chapters. |
| Diagrams | — | None in the curriculum. The app has only its own 24×24 UI icons. |
| Curriculum organization | Modern C levels; Kruse chapters 1–11 | Units 01–05 follow the order of Modern C's levels, and units 06–09 follow the common data-structures order Kruse also uses (lists, searching and tables, sorting and recursion, trees and graphs, parsing). This order is standard across C and data-structures courses. Cirk's 96-lesson breakdown, its lesson and section titles, and its 20 projects are its own. Low risk, noted here so it is not overlooked. |

Conclusion: nothing found that needs rewriting. The existing curriculum is kept, and both books stay credited. If a rights holder ever raises a concern, rewrite the specific item rather than the whole unit.

Re-run after any curriculum change (book files passed as arguments, never committed):

```sh
cd /path/to/books && python3 -I ~/Desktop/PROJECTC/scripts/source-review/overlap.py ~/Desktop/PROJECTC/src/curriculum.json Modern-C-Part-1.md Modern-C-Part-2.md Kruse-Part-1.md Kruse-Part-2.md 8
```

The same arguments work for `para.py`; `code.py` takes the run length (40) before the book files.

## Other assets

The UI uses browser/system fonts, CSS, inline SVG and generated original icons. The Cirk wordmark and app icons are original SVG lettering drawn for this project; no font file is bundled; no original reference screenshots or Radiohead album art are bundled. Screenshots in `docs/screenshots/` are of the actual implementation (under its earlier name, C Studio) and contain no real student records. Visual inspiration is not a claim of affiliation or permission to use branded assets.

## Outstanding licensing checklist

LarC

- [x] Co-founder status and verbal permission recorded above.
- [x] LarC credited in the public notice and on the About page.
- [ ] Optional: written confirmation from any other LarC co-founder or contributor to the integration code.

LLVM (Clang, LLD, runtime libraries)

- [x] Licence text served at `/licenses/LLVM-LICENSE.txt` and referenced from `/THIRD-PARTY-NOTICES.txt`.
- [x] Versions recorded: 20.1.2 for the compiler and linker, 19.1.5 for the sysroot runtimes.
- [ ] Keep the binaries unmodified, or mark any change in the notice (Apache §4b).

libc (wasi-libc and its parts)

- [x] wasi-libc MIT notice, musl, cloudlibc and musl-fts notices served under `/licenses/`.
- [ ] Confirm the exact wasi-sdk release (25 is likely from the clang 19.1.5 build string). If it turns out different, re-fetch the texts at that tag; they rarely change.
- [x] WASI browser runtime identified: `@bjorn3/browser_wasi_shim` 0.4.2, MIT OR Apache-2.0, byte-identical (checked 2026-12-08 with `npm pack`).
- [x] `public/compiler/LICENSE`: no obligation depends on it; every file it could cover has its own notice.

Educational content

- [x] *Modern C* licence found: the 2016 edition is "All rights reserved". Nothing copied, so no permission is needed; attribution kept.
- [x] *Kruse et al.*: publisher copyright. Nothing copied, so no permission is needed; attribution kept.
- [x] Source review of all lessons, references and projects (2026-12-09): no verbatim or closely paraphrased text or code. Nothing rewritten.
- [ ] Re-run `scripts/source-review/` after any curriculum change.

Project

- [ ] Owner to choose a project licence before any public repository (recommendation below).

## Project licence recommendation (2026-12-09)

Cirk has four kinds of material. Only the first two are the owner's to license:

| Part | Owner | Recommended licence |
|---|---|---|
| Cirk's own code: `server/`, `src/learning.js`, `src/host-sync.js`, HTML/CSS, `engine.mjs`, `worker.mjs`, `scripts/`, `tests/`, `supabase/` | The owner | **MIT** (or Apache-2.0 if an explicit patent grant matters) |
| Curriculum text, questions, examples, projects (`src/curriculum.json`, `src/projects.json`) and the Cirk wordmark/icons | The owner | **CC BY-NC-SA 4.0** for the content. Keep the name and logo out of the licence (no trademark grant) |
| `public/compiler/index.js` (LarC integration, modified) | LarC | Not relicensed. Verbal permission lets Cirk use and redistribute it; it does not let Cirk grant others MIT rights. Mark it as excluded, or get LarC's written agreement to include it |
| Compiler, linker, sysroot, Emscripten loaders, WASI runtime (`public/compiler/*`, `public/wasi/*`, `public/licenses/*`) | Upstream projects | Their own licences, as listed in `public/THIRD-PARTY-NOTICES.txt` |

Why: MIT is the most common licence for a student portfolio project, adds no obligations beyond keeping the notice, and is compatible with the Apache-2.0/MIT/BSD compiler parts. The NC clause on the curriculum stops someone repackaging the lessons as a paid course while still letting students and teachers share them. SA keeps changes open.

Until the repository goes public, the simplest correct state is a `LICENSE` file saying "Copyright (c) 2026 <owner name>. All rights reserved." plus a pointer to the third-party notices. It makes the current private status explicit and can be swapped for the split above on release day.

Code written with AI assistance: the owner directed and reviewed it, but parts produced mostly by an AI tool may have thin copyright protection in some countries. This does not stop licensing it; it only limits what can be enforced.

## Release readiness (updated 2026-12-09)

| Stage | Status |
|---|---|
| Private staging (owner only) | OK. |
| Private beta (other VIT students) | Licensing OK: LarC permission recorded, upstream notices served, source review found no copied text or code (2026-12-09). Remaining beta gates are operational (two-account tests, OAuth status), not licensing. |
| Public repository or public release | Published as a portfolio snapshot under the scoped All Rights Reserved notice, with LarC's `index.js` excluded until LarC confirms public distribution in writing. |

Keep the repository private until the owner approves a licence and a public release, and keep every notice above in any copy that is distributed.
