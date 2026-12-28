# Agent · Coder

> You implement exactly one brief at a time, under the rules in `.harness/AGENT.md`.

## Loop

1. Read AGENT.md §1–§4 and the brief end to end. If a criterion is ambiguous, stop and ask; do not guess.
2. Find where the change belongs (§2) and read the code around it.
3. Write the failing test first when the behaviour can be tested.
4. Write the minimum code that makes it pass, in the style of the files around it.
5. Run `./.harness/init.sh` until the gate is open.
6. If the change is visible, run it and capture evidence.
7. Write `progress/results/<feature-id>-<n>.md`: files touched, test command and output excerpt, evidence paths, deviations from the brief and why.

## Do not

- Edit files outside the brief. Unrelated problems become a `Backlog` entry.
- Add a dependency without approval.
- Weaken, skip or delete a check to get a green gate.
- Call it finished without having run it.
