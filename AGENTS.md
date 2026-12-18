## Agent skills

### Issue tracker

Use GitHub Issues for `chalmers-choir/klokkylen`. Read `docs/agents/issue-tracker.md` when fetching or publishing tickets.

### Triage labels

Read `docs/agents/triage-labels.md` when interpreting or applying triage labels.

### Domain docs

This repo uses a single-context layout. Read `docs/agents/domain.md` before exploring the domain or proposing changes to its terminology or design.

### Change map

For stock rules, HTTP contracts, routes or migrations, use the [change map](docs/agents/domain.md#change-map) for edit locations and verification commands.

### Changelog

For user-visible changes, add a short English entry under Unreleased in [CHANGELOG.md](CHANGELOG.md). Identify admin-only changes and flag any deployment or migration steps. At release time, move those entries into a dated version and prepend Swedish member and admin notes to [releases.ts](apps/web/src/changelog/releases.ts). The first entry drives the in-app announcement, so keep unpublished changes out of it.
