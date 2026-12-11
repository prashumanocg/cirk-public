# Educational review ledger (V6.5, V6.5.1)

This records what was reviewed in the curriculum for V6.5, how, and what changed. It is not a claim that the whole curriculum was reviewed line by line. Lesson IDs, question indexes and activity keys are unchanged.

## 1. Programming activities: do the tests separate right from wrong programs?

**Tool:** `tests/mutation-audit.mjs`. For each of the 294 browser-verified activities (lesson task, second task, practice and debug activities plus browser-mode projects), it compiles and runs on the bundled Clang/LLD/WASI toolchain in Node workers:

- the reference solution, which must pass every case;
- an "impostor" that prints the first expected output and ignores input;
- up to 12 small mutants of the reference (operator swaps such as `<`→`<=` or `&&`→`||`, integer constants ±1), spread across the program. Mutants that fail to compile are excluded.

A mutant that passes every case "survives". That means either the tests miss that mistake or the mutant behaves identically (an equivalent mutant). Survivors are leads for review, not defects.

**Results** (`docs/test-evidence/mutation-audit.json`, 2026-12-07, 200 s on 4 workers):

| | Before V6.5 case changes | After |
|---|---|---|
| Reference failures | 0 | 0 |
| Mutants counted | 2,529 | 2,529 |
| Killed | 1,683 | 1,710 |
| Survived | 846 | 819 |
| Impostor passes | 168 | 168 |

Surviving mutants after the changes, by kind: constant 545, relational 142, logical 93, arithmetic 33, increment 6. 63 activities kill every mutant.

**Triage.** I concentrated on the 127 activities that read input (411 survivors), because that is where a weak test set lets a wrong program through. For each activity with survivors on its input-validation path, I read the prompt and asked one question: *does the prompt promise this behaviour?* Cases were added only where it does. Validation that the reference happens to do but the prompt never asks for (for example L39:debug and L55:debug) was left untested on purpose, because a student cannot be expected to guess it.

**Where expected values came from.** From the prompt, worked out by hand, or for P11 from a separate Python set model. They were not copied from the reference solution. The unchanged reference was then run against them in WASM (`tests/wasm-suite.mjs --all`, 333/333 groups) and natively (`tests/native_suite.py`), and passed.

### Activities changed

| Activity | Prompt clause now tested | Cases added | Revision | Mutants killed / survived |
|---|---|---|---|---|
| L03:task | both operands bounded to [-1000,1000], otherwise `invalid` | `0 1001`, `0 -1001`, `-1001 0` → `invalid`; `5 -1000` → `-995` | kept at 2 (see note) | 9 / 3 → 12 / 0 |
| L03:practice | same contract as the task | `0 1001`, `0 -1001`, `-1001 0` → `invalid`; `-1000 1000`, `1000 -1000` → `0` | 1 → 2 | 6 / 6 → 12 / 0 |
| L11:task | "Return 1 if either input is missing" | `6` → exit 1; empty line → exit 1 | 2 → 3 | 3 / 1 → 4 / 0 |
| L25:debug | range [-100,100], trailing junk, out-of-range | `100`, `-100` accepted; `-101`, `1a`, `99999999999999999999` → `invalid` | 1 → 2 | 6 / 6 → 10 / 2 |
| L41:task | n in 0..8, missing values return 1, ascending sort | `9 …` → exit 1; `3 1 2` → exit 1; reverse-sorted 8 values | 2 → 3 | 6 / 6 → 9 / 3 |
| N01:debug | range [-100,100], trailing spaces allowed | `100`; `-100  ` (trailing spaces); `101`, `-101` → `invalid` | 1 → 2 | 4 / 8 → 9 / 3 |
| P11:project | B-tree insert/delete, sorted unique keys | three command sequences that shrink from the right, from the left, and mixed with a missing-key delete | 1 → 2 | 6 / 6 → 11 / 1 |

**P11 had a real gap.** Measured with LLVM coverage on the reference solution, the three original P11 cases never executed `borrow_left` or `borrow_right` (0% of their regions), so a B-tree whose borrow code was wrong could pass the project. With the new cases both functions, `erase` and `split` reach 100% region coverage.

**Note on L03:task.** Credit for L03:task is re-checked against its revision (`recheckPartialEvidence`), but only while the lesson is not yet mastered; mastered lessons are skipped. Only L03, L44, L53 and L54 `:task` are re-checked this way, so the revision bumps on the other activities above change no stored credit. Bumping L03:task would silently remove credit that students of an unmastered L03 earned under V6.4, often for correct code. The new cases apply to every run from now on; earlier credit stays as history, consistent with the rule that existing credit is never rewritten.

L25:debug's prompt also says "reject empty tokens". The reference exits 1 on empty input rather than printing `invalid`, and the prompt does not say which, so no empty-input case was added.

### Remaining survivors in the changed activities (each checked)

Identified by compiling each mutant natively and running the cases:

- **L25:debug** `char s[32]`→`s[33]`: buffer size only, equivalent. `errno=0`→`errno=1`: equivalent, since only `errno==ERANGE` is tested and `strtol` sets it on overflow.
- **L41:task** `int a[8]`→`a[9]`: equivalent. Outer loop `i<n`→`i<=n`: the extra pass swaps `a[n]` with itself, no visible effect (it touches one element past the input, which is undefined behaviour when n = 8, not something a test can pin down). `a[j]<a[m]`→`<=`: chooses a different one of two equal values, same sorted output.
- **N01:debug** `char s[24]`→`s[25]`: equivalent. `return 1`→`return 0` when `fgets` finds no line: end-of-input behaviour is not in the prompt. `e==s||errno`→`e==s&&errno`: not equivalent under C17, but undetectable here. The bundled WASI C library's `strtol` sets `errno` to `EINVAL` when it converts nothing, so a blank line is rejected either way. C17 §7.22.1.4 does not require that, so a student solution with no `e==s` check passes every case on this toolchain and could fail on another C library. Kept as a known limit of output-based testing: the reference uses the `e==s` check, and the first criterion ("Check conversion and range") asks for it.
- **P11:project** `T=2`→`T=3`: a B-tree of a different minimum degree prints the same sorted keys. The prompt fixes T = 2, but the only observable output is the key set, so this cannot be tested through standard output.

### Reference coverage sweep

`tests/coverage-audit.py` compiles all 294 reference solutions natively with LLVM coverage, runs every case and lists functions the cases never call (`docs/test-evidence/coverage-audit.json`). After the P11 change, one remains: **N10:task** `twice_double`. That is by design: the task asks for the `int` branch of a `_Generic` dispatcher (`TWICE(i++)` must increment `i` once), and the `double` branch is there to show dispatch. This sweep is function-level; it does not report untested branches inside a function, many of which are input-error paths that prompts do not define.

### Known limitation: fixed-output activities

168 activities are passed by a program that ignores input and prints the first expected output. 167 of them have a single case because they read no input at all: they teach a construct (a struct layout, a loop, a pointer update) and the output is fixed. One, **L19:debug**, reads input, but its correct output is `0` for every valid input (the task is to make `reset` set the caller's counter to zero), so a constant program behaves identically on every valid input. For these activities a passing result shows that the program compiles, links and prints the right thing, not that the student used the intended construct. That gap is stated here rather than hidden; closing it would mean rewriting those exercises so their output depends on input, which is a curriculum project of its own.

## 2. Obsolescent C17 macro removed

`ATOMIC_VAR_INIT` is obsolescent in C17 and removed in C23. Clang 21 warns about it (`-Wdeprecated-pragma`). It appeared 11 times in L60 and N31 (examples, extra example, solutions and debug starters). Each use was replaced with plain initialisation (`atomic_int n=10;`), which C17 allows for atomic objects. Test cases and revisions are unchanged. The native suite's diagnostic count fell from 18 entries to 9; the 9 left are the `threads.h` programs (L59, N30, N31:task2) that macOS's C library does not provide. Both debug starters are still rejected by `tests/debug-negative.mjs` (78/78).

## 3. Question bank: mechanical audit of every form a student can see

**Tool:** `tests/questions.test.mjs`, part of `npm test`. It loads the engine's own grader (`norm` and `isCorrect` from `src/learning.js`), so it judges answers exactly the way the app does. It covers all 1,204 forms: 497 primary questions, 497 corrective alternatives, 114 recovery alternatives and 96 revision questions.

| Check | Result |
|---|---|
| Every form has a prompt and a usable answer | PASS |
| Multiple choice: choices distinct after normalisation; exactly one choice graded correct | PASS (920 forms) |
| Typed answers: every listed answer is accepted by the grader | PASS (284 forms) |
| Corrective and recovery text differs from the primary question | PASS |
| Question IDs unique and in the stored format (`L01-Q01`, `L01-Q01-R1`, `V301-Q01`) | PASS |
| Typed answer not given away by the question text | 1 fixed, 5 reviewed and kept |

Each check was shown to fail on seeded defects (a duplicated choice, an unusable answer, a question with no correct choice) before the curriculum was restored.

**Giveaway review.** Six typed questions contain their own answer in the prompt:

- **N20 R1 (revision): reworded.** "Root A's child B has sibling C. Which link should be traversed to reach C from B?" named the answer. New text: "Root A's children are B, then C. B has no children, so its first-child link is null. Name the other link you follow from B to reach C." Accepted answers now include the common spellings (`sibling`, `next sibling`, `next-sibling`, with or without `link`).
- **Kept, deliberately either/or:** L01 Q4 corrective (`counter.h or counter.c?`), L44 Q5 corrective (`k+1 or k?`), V301 Q1 corrective (left or right rotation; "left" also appears in "left height"), L51 R1 (`car` or `cart`), L04 R1 (`(-13/5)*5 + (-13%5)` = -13, which tests the division identity, so the answer being the original operand is the point). These five are allowlisted by name in the test; any new giveaway fails it.

**Not done.** A human read of all 1,108 question texts, distractors and explanations for teaching quality was not completed. The mechanical checks above prove each question is answerable and graded consistently, not that every distractor is well chosen or every explanation is clear.

## Follow-up corrections (second education review)

Applied after an independent review of the cases and questions above.

| Item | Change |
|---|---|
| L11:task, L41:task prompts | The new exit-1 cases also require empty standard output, which the prompts did not say. Both now read "print nothing and return 1". |
| L03:practice prompt | "between -1000 and 1000" was ambiguous about the endpoints; the cases treat them as valid. Now "in the inclusive range [-1000,1000]". |
| L45-Q04 corrective | "Which cells share the other diagonal with (2,3)?" also fits (1,2) and (3,4) on the r−c diagonal. Now "Which cell lies on the same r+c diagonal as (2,3)?" (one choice has r+c = 5). |
| L12-Q01, L14-Q01, L31-Q05 corrective hints | Copied from the primary with the primary's numbers (6 and 3, six elements, four neighbours). Each now names its own numbers. |
| L53-Q06 | "if the source is unreachable" described the wrong vertex. Now asks which distance value must never have a weight added because it marks an unreachable vertex. |
| L41-Q01 | The clause "when insertion shifts only strictly greater keys" named the answer. Removed. |
| N20 revision R1 | `next_sibling`, `right sibling` and `right-sibling` are now accepted. |
| P11 test plan | The displayed test list showed only the three original sequences; it now describes all six cases. |
| `tests/questions.test.mjs` | Also checks that the keyed answer `a[0]` is one of the choices verbatim, because the app grades a choice by `a===q.a[0]`. A mutated answer fails the test. |

No answer key, case or question index changed, so stored progress is unaffected.

**Known limitation (V6.5):** in 55 lessons every required coding task could be passed by a program that prints the expected output for the displayed cases (168 impostor passes). V6.5.1 addressed this; see the last section.

## V6.5.1: required tasks that accepted a hard-coded output

The V6.5 mutation audit found 60 lessons with at least one required task (`task`, `task2`) passed by a program that ignores input and prints the first expected output; in 55 of them every required task was passable that way. Each of those tasks was read and put in one of two groups.

- **Assesses computation, an algorithm or a data structure:** the expected output comes from processing data the learner should be able to vary (sorting, searching, hashing, traversal, dynamic programming, parsing, simulation, statistics). A fixed answer says nothing about whether the program works. **40 tasks.**
- **Demonstrates a language mechanism with fixed values:** the point is how a construct behaves on given values, and the fixed output is the observation the lesson asks for. Varying the input would change the exercise rather than test it better. **20 tasks.**

No source-pattern rule was added (for example "must call `qsort`"); the tests check behaviour only.

### Strengthened: 40 tasks now read their data from standard input

Each prompt states the input format and range. The reference solutions keep their helper functions and names and only read their data instead of embedding it. Cases were written from the prompt, include edge cases (empty input, a single element, duplicates, wrap-around, an unreachable vertex, out-of-range input where the prompt defines `invalid`), and were checked against hand-computed results. All 196 cases pass natively under clang with `-Wall -Wextra -pedantic -Werror` and AddressSanitizer/UBSan, and on the bundled browser compiler (`tests/wasm-suite.mjs --all`). For every one of the 40 tasks, a program that prints the first expected output fails at least one case (`hardcoded negative` in `wasm-all.log`).

| Task | Input now read | Cases |
|---|---|---|
| N01:task (Reading and validating whole lines) | one input line | 7 |
| N03:task (Triangular, jagged and inverted tables) | row count n | 5 |
| N06:task (Resizable arrays and amortized cost) | element count n | 6 |
| N08:task (Generic sorting and searching with callbacks) | array and search key | 5 |
| N09:task (Binary protocols and byte-order-independent encoding) | value to encode | 7 |
| L31:task (Game of Life and staged updates) | cell/neighbour pairs | 5 |
| L33:task (Array stacks) | push/pop commands | 5 |
| L34:task (Circular queues and simulation) | enqueue/dequeue commands with wrap-around | 4 |
| L35:task (Singly linked lists) | list values | 5 |
| L36:task (Linked stacks, queues and list variants) | queue values | 4 |
| N11:task (Polynomial addition with linked terms) | two polynomials | 5 |
| N12:task (Cursor lists and free-slot management) | push/pop commands on a four-slot pool | 4 |
| L37:task (Complexity and mathematical tools) | loop bound n | 6 |
| N13:task (Sums, logarithms, factorials and Catalan numbers) | n for C_n | 6 |
| L39:task (Hashing and collision resolution) | keys | 5 |
| N14:task (Open addressing with tombstones and bounded probing) | put/erase/find commands | 4 |
| N15:task (Separate chaining and hashing analysis) | keys | 4 |
| L40:task (Comparison trees and lower bounds) | n | 7 |
| N16:task (Linked insertion sort and stability) | key/id pairs | 4 |
| N17:task (Linked mergesort and bottom-up merge passes) | values | 5 |
| N18:task (Iterative quicksort and explicit stacks) | array | 5 |
| L45:task (Backtracking, Hanoi and permutations) | n | 6 |
| N19:task (N-queens and constraint-based backtracking) | board size n | 7 |
| L46:task (Game trees and minimax) | leaf pairs | 4 |
| L47:task (Binary trees and traversals) | tree as child indexes | 4 |
| N20:task (Forests, ordered trees and first-child/next-sibling representation) | forest as parent indexes | 4 |
| L48:task (Binary search trees) | keys | 5 |
| N21:task (Complete BST insertion and deletion) | keys and key to delete | 5 |
| L49:task (AVL trees and rotations) | keys | 5 |
| N22:task (AVL insertion and double rotations) | keys | 5 |
| L50:task (Heaps and priority queues) | heap and new value | 4 |
| N23:task (Heap insertion, extraction and heapsort) | array | 4 |
| L51:task (Tries and multiway trees) | keys and queries | 4 |
| N24:task (Tries: insertion, prefix queries and deletion) | insert/delete/has commands | 4 |
| N25:task (B-tree nodes, splitting and external search) | three keys in any order | 4 |
| N26:task (Graph BFS distances and predecessor paths) | graph and target | 4 |
| N27:task (Dijkstra relaxation and path reconstruction) | weighted graph and target | 4 |
| N28:task (Recursive-descent expression grammar) | expressions, one per line | 5 |
| L57:task (Performance, inline and restrict) | values | 5 |
| N29:task (Incremental statistics and numerical measurement) | values | 5 |

Progress compatibility: activity keys are unchanged and each task's `revision` was raised by one. Completions recorded under the old contract stay; the editor asks a learner who reopens one to run the tests on the current draft again.

### Kept as fixed-output tasks by design: 20 tasks

| Task | Mechanism the fixed output shows |
|---|---|
| L01:task | First program: two fixed lines with two printf calls. |
| L02:task | Define, initialise and update one object. |
| L09:task | Value of a post-increment expression versus its side effect. |
| L10:task | Unsigned wraparound: `0u-1u == UINT_MAX` is a property of the type. |
| L13:task | A designated initializer zero-fills the other elements. |
| N02:task | Designators and implicit zero in an array, then its sum. |
| N04:task | Constructing and reading a tagged union through its tag. |
| N05:task | Redirecting a pointer through a pointer-to-pointer parameter. |
| L22:task | A `static` local keeps its value between calls. |
| L23:task | `memmove` with overlapping ranges, including the terminator. |
| N07:task | Same mechanism: shifting a string left in place with `memmove`. |
| L27:task | Mapping a condition to `EXIT_FAILURE`/`EXIT_SUCCESS`. |
| L28:task | A helper with internal linkage (`static`). |
| L29:task | Why a macro body needs parentheses (`TWICE(3+4)`). |
| N10:task | A type-generic macro that evaluates its argument once (`i++`). |
| L55:task | Code units of a UTF-8 literal (task2 reads input). |
| L56:task | Walking a `va_list` from call-site arguments. |
| L60:task | `atomic_fetch_sub` returns the old value. |
| N31:task | A compare-exchange loop, single-threaded (task2 uses threads). |
| L61:task | Structures are compared member by member, not with `==`. |

For these a pass shows that the program compiles, links and prints the right observation, not that the learner used the intended construct. Mastery also needs the graded concept assessment. In 18 lessons every required task is in this group; L55 and N31 also have an input-driven or threaded second task.

### Mutation audit after the change

`node tests/mutation-audit.mjs` (`docs/test-evidence/mutation-audit.json`): 294 activities, 0 reference failures, 2,578 mutants, 1,746 killed (V6.5: 2,529 and 1,710). Impostor passes fell from 168 to 128: 20 required tasks (the group above), 68 practice and 40 debugging activities. Practice and debugging are not required for mastery and were not part of this correction; they stay on the backlog.

