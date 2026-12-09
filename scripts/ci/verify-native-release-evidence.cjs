const api = 'https://api.github.com';

async function request(path) {
  const response = await fetch(new URL(path, api), {
    headers: {
      Authorization: 'Bearer ' + process.env.GH_TOKEN,
      Accept: 'application/vnd.github+json',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      'GitHub Actions lookup failed (HTTP ' + response.status + ')'
    );
  return response.json();
}

async function verify() {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_SHA: sha,
    GH_TOKEN: token,
  } = process.env;
  if (!repo || !sha || !token)
    throw new Error('Missing native release verification context');
  const runs = await request(
    '/repos/' +
      repo +
      '/actions/workflows/mobile-tests.yml/runs?head_sha=' +
      sha +
      '&status=success&per_page=20'
  );
  for (const run of runs.workflow_runs) {
    const { jobs } = await request(
      '/repos/' +
        repo +
        '/actions/runs/' +
        run.id +
        '/attempts/' +
        run.run_attempt +
        '/jobs?per_page=100'
    );
    const passed = new Set(
      jobs.filter((job) => job.conclusion === 'success').map((job) => job.name)
    );
    if (passed.has('E2E Tests (Android)') && passed.has('E2E Tests (iOS)')) {
      console.log(
        'Native device checks passed for this commit in run ' + run.id
      );
      return;
    }
  }
  throw new Error(
    'Android and iOS staging device checks must both pass for this commit'
  );
}

verify().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
