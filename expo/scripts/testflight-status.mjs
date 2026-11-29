import { execFile } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { promisify, stripVTControlCharacters } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const run = promisify(execFile);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const buildPending = new Set(['NEW', 'IN_QUEUE', 'IN_PROGRESS', 'PENDING_CANCEL']);
const uploadPending = new Set(['AWAITING_BUILD', 'IN_QUEUE', 'IN_PROGRESS']);
const timeoutMinutes = 40;

function json(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function requireId(id, label) {
  if (!uuid.test(id ?? '')) throw new Error(`Missing or invalid EAS ${label} ID.`);
  return id;
}

function summary(markdown) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + '\n');
}

function recordBuild(path) {
  const builds = json(path);
  const build = builds[0];
  if (builds.length !== 1 || build?.platform !== 'IOS' || build.app?.id !== json('app.json').expo.extra.eas.projectId) {
    throw new Error('EAS did not return exactly one iOS build for the configured project.');
  }
  const id = requireId(build.id, 'build');
  const owner = encodeURIComponent(build.app.ownerAccount.name);
  const slug = encodeURIComponent(build.app.slug);
  summary(`- Build request accepted by EAS. [Build details](https://expo.dev/accounts/${owner}/projects/${slug}/builds/${id})`);
  appendFileSync(process.env.GITHUB_OUTPUT, `build_id=${id}\n`);
}

function recordSubmission(path) {
  // EAS CLI 27.2.0 prints this URL before returning from submit --no-wait.
  const log = stripVTControlCharacters(readFileSync(path, 'utf8'));
  const match = log.match(/^Submission details: (https:\/\/expo\.dev\/accounts\/[\w.%~-]+\/projects\/[\w.%~-]+\/submissions\/([0-9a-f-]+))[^\S\r\n]*$/im);
  const id = requireId(match?.[2], 'submission');
  summary(`- Upload request accepted by EAS. [Submission details](${match[1]})`);
  appendFileSync(process.env.GITHUB_OUTPUT, `submission_id=${id}\n`);
}

function oneLine(value) {
  return stripVTControlCharacters(String(value)).replace(/\s+/g, ' ').trim().slice(0, 350);
}

async function easJson(args, deadline) {
  const timeout = Math.max(1, Math.min(40_000, deadline - Date.now()));
  const { stdout } = await run('eas', [...args, '--json'], { timeout, maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(stdout);
}

async function waitForStatus(label, lookup, pending, deadline) {
  let lastStatus = 'unconfirmed';
  let failedLookups = 0;
  while (Date.now() < deadline) {
    let item;
    try {
      item = await lookup();
      failedLookups = 0;
    } catch (error) {
      failedLookups += 1;
      console.log(`${label} lookup failed (${failedLookups}/3): ${oneLine(error.stderr || error.message)}`);
      if (failedLookups === 3) {
        throw new Error(`${label} status could not be verified after three failed lookups. Rerun only the status job.`);
      }
    }

    if (item) {
      const { status, error } = item;
      if (status !== lastStatus) console.log(`${label}: ${oneLine(status)}`);
      lastStatus = status;
      if (status === 'FINISHED') return item;
      if (status === 'ERRORED' || status === 'CANCELED') {
        throw new Error(`${label} ${status}. ${error?.errorCode ?? error?.code ?? ''} ${error?.message ?? ''}`);
      }
      if (!pending.has(status)) throw new Error(`${label} returned an unknown status: ${status}.`);
    }

    const remaining = deadline - Date.now();
    if (remaining > 0) await delay(Math.min(30_000, remaining));
  }
  throw new Error(`${label} could not be confirmed within ${timeoutMinutes} minutes (last observed: ${lastStatus}). Rerun only the status job or open the EAS links.`);
}

async function monitor() {
  const buildId = requireId(process.env.BUILD_ID, 'build');
  const submissionId = requireId(process.env.SUBMISSION_ID, 'submission');
  const projectId = json('app.json').expo.extra.eas.projectId;
  const deadline = Date.now() + timeoutMinutes * 60_000;
  summary('### EAS verification');

  const build = await waitForStatus('iOS build', async () => {
    const result = await easJson(['build:view', buildId], deadline);
    if (result.id !== buildId || result.app?.id !== projectId || result.platform !== 'IOS') {
      throw new Error('Build identity differs from the requested iOS build.');
    }
    return result;
  }, buildPending, deadline);
  summary(`- iOS build finished in EAS. Version ${oneLine(build.appVersion ?? '?')} (${oneLine(build.appBuildVersion ?? '?')}).`);

  await waitForStatus('App Store Connect upload', async () => {
    const snapshot = await easJson(['status', '--limit', '25'], deadline);
    if (snapshot.project?.id !== projectId) throw new Error('EAS status returned a different project.');
    const upload = snapshot.submissions.find(item => item.id === submissionId);
    if (upload && (upload.buildId !== buildId || upload.platform !== 'IOS')) {
      throw new Error('Submission identity differs from the requested iOS build.');
    }
    return upload;
  }, uploadPending, deadline);
  summary('- Upload to App Store Connect completed in EAS.');
}

const [command, path] = process.argv.slice(2);
try {
  if (command === 'record-build') recordBuild(path);
  else if (command === 'record-submission') recordSubmission(path);
  else if (command === 'monitor') await monitor();
  else throw new Error('Usage: testflight-status.mjs record-build FILE | record-submission FILE | monitor');
} catch (error) {
  const message = oneLine(error.message);
  console.error(`::error::${message.replaceAll('%', '%25')}`);
  if (command === 'monitor') summary('- EAS verification incomplete. See the error in this job and the links in the queue job summary.');
  process.exitCode = 1;
} finally {
  if (command === 'monitor') {
    const appId = json('eas.json').submit.production.ios.ascAppId;
    summary(`- Apple processing and tester availability require a separate check in [App Store Connect → TestFlight](https://appstoreconnect.apple.com/apps/${appId}/testflight/ios).`);
  }
}
