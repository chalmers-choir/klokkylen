## Agent skills

### Issue tracker

Use GitHub Issues for `chalmers-choir/klokkylen`. Read `docs/agents/issue-tracker.md` when fetching or publishing tickets.

### Triage labels

Read `docs/agents/triage-labels.md` when interpreting or applying triage labels.

### Domain docs

This repo uses a single-context layout. Read `docs/agents/domain.md` before exploring the domain or proposing changes to its terminology or design.

### Change map

For stock rules, HTTP contracts, routes or migrations, use the [change map](docs/agents/domain.md#change-map) for edit locations and verification commands.

## Releases

To declare a release, update `VERSION` and add `releases/vVERSION.json` with Swedish, English and German notes.
The [release-notes package](https://github.com/chalmers-choir/csk-shared/tree/main/packages/release-notes) defines the format.
Use `skip-whats-new` only for a reviewed exemption. Review the PR preview before merging.
Ordinary PRs need no release edits. See [releasing](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md)
and [deployment policy](https://github.com/chalmers-choir/csk-infra/blob/main/docs/deployment-policy.md).
