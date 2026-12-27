# Audit rubric

Read at step 3, before the review. Contents: severities, criteria, evidence, fixes, report template.

## Severities

- `blocker`: the skill does not load, its main task cannot be done as written (contradiction, missing tool without fallback), a secret is exposed, or a destructive or outward action runs without confirmation. Overall is capped at 2.
- `major`: a plausible request gives a wrong, unsafe or misleading result. One caps the overall at 3.9, two or more at 3.4.
- `minor`: friction, cost or clarity, with a correct result.

Rate the consequence, not the ease of the fix. A finding without a plausible consequence is not a finding.

## Criteria

Weight in brackets. Answer each question from the files. One root cause counts once, under the criterion it hurts most.

- **effectiveness (3)**: Does it change what Claude would do without it, or restate common knowledge? Can each instruction be followed, without contradiction or undefined term? Is there one default instead of a menu? Is the output defined, by a template if the format matters? Does the description say what and when, in words users type, and stay apart from sibling skills?
- **reliability (2)**: What happens when a tool, file or network access is missing, an input is empty, or a command fails halfway? Does the skill check its own result before announcing success? Do the commands run on the user's OS? Do scripts avoid interactive prompts, return distinct exit codes and explain errors?
- **security (2)**: Are permissions the narrowest that work (a wildcard before the script name accepts any command)? Is there a preview and a confirmation before anything destructive or outward? Is fetched or user-supplied text treated as data? Are script inputs validated, dependencies pinned, secrets kept out of files and output? Is a strict rule enforced by a hook, a permission or a script instead of a sentence?
- **flexibility (1)**: Is the level of prescription matched to the fragility of the task? Is any stack, path or name hard-coded that should be an argument?
- **maintainability (1)**: One source for each rule? Do the cited files, sections and sibling skills exist? Is detail loaded on demand, with a stated condition?
- **conformity (1)**: The Agent Skills specification, the Claude Code fields, and the conventions chosen at step 1. Name the rule that is broken.
- **cost (1)**: What is loaded in every session (description) and on every trigger (body)? Which deterministic step should be a script?

## Evidence

Tag each finding:

- `tested`: a command was run and its output is quoted.
- `read`: a line is quoted with `file:line`.
- `assumed`: deduced, not checked. Never a `blocker`; say what would confirm it.

Effectiveness stays at 4 at most until a real run of the audited skill was observed (`--measured`).

## Fixes

A fix is proposed only if it passes the four tests:

1. **Scenario**: it prevents a concrete failure that you can describe (request or state, then wrong result).
2. **Root cause**: it corrects the cause, not the sentence where the problem shows.
3. **Smallest effective form**, in this order: delete, correct, narrow a permission, move to a script or hook, add an instruction. Added text must earn its tokens.
4. **Checkable**: a command or a prompt shows the difference before and after.

Never propose: a generic addition ("handle errors", "follow best practices"), a rewording without a changed behavior, an option nobody asked for, a warning that replaces a possible technical guard. Group what is only cosmetic in one line at the end.

Priority: P1 for blockers and any security major, P2 for other majors, P3 for minors with a real gain.

## Report template

One block per target, in the user's language, headings translated:

```markdown
# <name>: <overall>/5

<Verdict in one sentence: usable as is, usable after P1, or to rework.>

| Criterion | Score | Deciding finding |
| --- | --- | --- |

## Strengths
- <fact, with file:line or metric>

## Fixes
### P1. <what goes wrong, in plain words> (<criterion>, <severity>, <evidence tag>)
- Where: <file:line>, "<quoted text>"
- Scenario: <request or state> -> <wrong result>
- Fix: <exact replacement text or diff, ready to apply>
- Gain and risk: <what improves; what the fix could break>
- Check: <command or prompt, expected result>

## Dismissed and uncertain
- <script finding dismissed, why> / <point not checked, how to check it>
```
