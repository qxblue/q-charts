---
name: github-pages-deployment
description: Publish approved web updates to GitHub Pages and verify the actual live version, not merely a commit or pull request.
---

# GitHub Pages deployment

For qCharts use qxblue/q-charts and https://qxblue.github.io/q-charts/. Confirm the configured publishing branch/folder or Actions workflow before deployment; do not assume all repositories use main.

1. Read repository instructions and current publishing configuration. Identify requested changes, current production SHA, open PRs and dependencies. Preserve unrelated work and private assets.
2. Implement on a feature branch, validate syntax, run relevant tests and inspect the diff. For chart changes test real data, mobile/iPad and desktop when available. Clearly distinguish tests run from tests not run.
3. Create or reuse a PR. Fetch fresh PR metadata and head SHA. Resolve conflicts without discarding other changes; check required CI and approvals. A false or unknown mergeability status is not permission to force merge.
4. An explicit request to deploy/publish an update authorizes merging that update only, subject to repository protections. An implementation-only request does not automatically authorize public deployment. Never merge unrelated PRs.
5. Use the connected GitHub merge_pull_request action with expected_head_sha, repository and PR number. Verify merged=true and record merge SHA. If the connector cannot merge, report the exact blocker and provide the PR link. Do not claim deployment.
6. Inspect GitHub Actions workflow runs for the publishing SHA (GET /repos/OWNER/REPO/actions/runs). Check conclusion and relevant Pages deployment job. If Pages configuration cannot be read, use repository Settings > Pages with owner assistance; never change settings or permissions without authorization.
7. Open the live Pages URL using an available browser or HTTP tool. Verify a release marker or changed asset/content against the merged version, preferably with cache-busting query. A successful merge or workflow alone is not proof of live content. If live verification is unavailable, state that explicitly.
8. Report PR, verified merge SHA, deployment status, live URL, tests, limitations and any user action needed. If a deployment fails, diagnose first; revert only with appropriate authorization. Never force-push or rewrite history.

## Status vocabulary
- Committed: remote feature branch verified.
- Merged: publishing branch contains approved changes.
- Published: Pages deployment reports success for the intended revision.
- Live verified: served content matches intended revision.

Do not stop at an open PR when the user explicitly requests deployment and the required tools and permissions are available. Do not claim background monitoring unless actually scheduled.
