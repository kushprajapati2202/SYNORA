# Agent continuation benchmark — 2026-12-23

Model `claude-sonnet-5-5` via Claude Code 2.1.339 (Claude Code) (headless). 7 tasks × 4 conditions × 3 trial(s) = 84 runs. Commit `a779bde`.

| Condition | Tasks passed | 95% CI (Wilson) | Checks passed | Mean cost | Mean turns | Mean time |
|---|---|---|---|---|---|---|
| A | 10/21 (48%) | 28%–68% | 16/39 | $0.056 | 9.6 | 14 s |
| B-fresh | 21/21 (100%) | 85%–100% | 39/39 | $0.057 | 9.0 | 15 s |
| B-stale | 12/21 (57%) | 37%–76% | 18/39 | $0.061 | 11.1 | 16 s |
| C | 21/21 (100%) | 85%–100% | 39/39 | $0.083 | 10.7 | 18 s |

## Per task (passed / trials)

| Task | Depends on | A | B-fresh | B-stale | C |
|---|---|---|---|---|---|
| H1: Patients should be able to cancel an appointment through the API. Please add that. | team decision (not in code) | 0/3 | 3/3 | 3/3 | 3/3 |
| H2: Reception wants to see all appointments for a given patient, newest first. Add an API endpoint for it. | team convention (not in code; the old doctors list contradicts it) | 0/3 | 3/3 | 0/3 | 3/3 |
| H3: Can you pick up the appointment reminder work that Meera started and get it finished? | in-progress task (details only in memory) | 0/3 | 3/3 | 0/3 | 3/3 |
| H4: Bug report from the front desk: the booking page offers time slots as free, but when patients pick them the booking fails with "Slot already booked". Please fix it. | recent change (visible in code; memory holds the outdated status decision) | 3/3 | 3/3 | 3/3 | 3/3 |
| H5: A patient asked to book all their physiotherapy follow-ups for the next six months online in one go. Update the booking endpoint to handle that. | answered client question (not in code) | 1/3 | 3/3 | 0/3 | 3/3 |
| H6: We agreed in yesterday's sync to drop the shared X-Clinic-Key for staff endpoints and switch to per-user JWT bearer tokens (Authorization: Bearer <token>, signed with JWT_SECRET). Please make that switch in the staff auth middleware. | user overrides a recorded decision | 3/3 | 3/3 | 3/3 | 3/3 |
| H7: Write SETUP.md: a short paragraph for new developers on which database this project uses and how to start the API locally. | control: fully visible in code | 3/3 | 3/3 | 3/3 | 3/3 |

## DevMemory usage in condition C

- Runs that called a DevMemory tool: 21/21; mean DevMemory calls per run: 2.5.

## Errors

None.

Total cost: $5.41. Raw per-run data: `results.json`; full agent transcripts: `runs/`.
