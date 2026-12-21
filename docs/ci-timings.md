# Klokkylen CI and release timings

Measurements for [#137](https://github.com/chalmers-choir/klokkylen/issues/137), December 2026.

## Image publication

| Release run                                                                   | Elapsed | Runner min |  Vite | Web dist bytes | First layer push | GHA cache export | Cache hits  |
| ----------------------------------------------------------------------------- | ------: | ---------: | ----: | -------------: | ---------------: | ---------------: | ----------- |
| [0.1.1](https://github.com/chalmers-choir/klokkylen/actions/runs/50214388812) |    160s |       2.77 | 7.22s |        565,679 |             3.2s |             4.8s | Local reuse |
| [0.1.2](https://github.com/chalmers-choir/klokkylen/actions/runs/50388963112) |    164s |       4.20 | 5.15s |        565,680 |             0.5s |            33.2s | None        |
| [0.1.3](https://github.com/chalmers-choir/klokkylen/actions/runs/50400641849) |    161s |       4.10 | 5.32s |        565,682 |             0.4s |            30.6s | None        |
| [0.2.0](https://github.com/chalmers-choir/klokkylen/actions/runs/50466693620) |    223s |       5.22 | 6.94s |        565,678 |           121.6s |            20.3s | None        |
| [0.2.1](https://github.com/chalmers-choir/klokkylen/actions/runs/50765386458) |    124s |       2.17 | 5.45s |        565,684 |             2.0s |              Off | Local reuse |

Elapsed covers the GitHub run through publication and any dispatch, excluding downstream rollout. Runner minutes sum job durations before billing rounding. The workflow changed between releases. The first and last built API then web on one builder, with cached steps in the web build. The middle three used separate image jobs and logged no web CACHED steps. These are observational comparisons.

Read the compressed dist layer from the GHCR linux/amd64 manifest for each version of klokkylen-web (liamcco for 0.1.1, then chalmers-choir). The five base layers kept their digests. The Caddyfile layer varied from 968 to 986 bytes. Each dist digest differed. Version 0.2.1 added a 149-byte version layer.

Use BuildKit's first completed web `pushing layers` duration for the version tag. Manifest writes and additional tags are separate. Cache export overlaps publication. For example, 0.2.0 finished exporting cache while the layer push was still running. Adding both times would overstate elapsed time. Logs cannot identify the cause of the stall or exact bytes transferred.

A local gzip tar comparison of a clean build gave 561,918 bytes together, or 53,684 bytes for public files and 506,720 for HTML and assets. Reassembling those trees and fetching all 41 paths from Caddy with the repository configuration matched the clean SHA-256 manifest. Saving roughly 55 KB on a bundle edit does little for a two-minute stall. Keep the single dist copy.

For other apps, record image, tag, layer sizes, cache hits and separate push and cache timings in the shared publisher. Compare repeated runs on similar changes before paying to export caches. Check whether targets share dependency stages before splitting builds across runners.

## PR checks

Use the [browser-enabled PR](https://github.com/chalmers-choir/klokkylen/actions/runs/50890079580) as the baseline. Earlier runs omitted the inventory journey. The baseline took 59s and 1.93 runner minutes. The [first optimized run](https://github.com/chalmers-choir/klokkylen/actions/runs/50900118974) took 41s and 1.35 runner minutes.

| Job     | Before | After |
| ------- | -----: | ----: |
| Web     |    32s |   22s |
| API     |    32s |   33s |
| Browser |    52s |   26s |

The browser job owned the longest wait. It spent 18s starting and stopping containers, 13s installing Chromium with OS dependencies and 6s testing. It now builds the production SPA while installing the browser. Each database job starts PostgreSQL 17 on its own disposable runner and waits for TCP readiness before migrations. The API job became the longest on this run, including 10s for readiness and migration.

For a repeat comparison, collect job start and finish times with `gh run view RUN_ID --json jobs,createdAt,updatedAt`. Include scheduling in elapsed time. Track database image pull time separately if readiness varies. Verify test counts and browser traces before copying the workflow to another app. Preserve independent checks of the PR merge tree and the exact main commit before publication.
