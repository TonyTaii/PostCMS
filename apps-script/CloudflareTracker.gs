/**
 * Module G — Cloudflare Pages Deployment Tracker (Project-Tab Aware).
 * Scans GitHub-backed project tabs for pending Commit SHAs and checks Cloudflare Pages API.
 * Never reports deployment success until Cloudflare confirms stage status === "success".
 */

function refreshPendingCloudflareDeployments_() {
  const cfToken = getSecret_(SECRET_KEYS.CLOUDFLARE_TOKEN);
  const accountId = getSecret_(SECRET_KEYS.CLOUDFLARE_ACCOUNT_ID);
  if (!cfToken || !accountId) {
    throw new Error('Cần cấu hình Cloudflare API Token và Account ID trong Settings.');
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const websites = getAllRowsAsObjects_(SHEETS.WEBSITES);
  let updatedCount = 0;

  websites.forEach(function (site) {
    const storageType = String(site['Storage Type'] || 'github').toLowerCase();
    const projectName = String(site['Cloudflare Pages Project'] || '').trim();
    if (storageType !== 'github' || !projectName) return;

    const websiteId = String(site['Website ID'] || '').trim();
    const tabSheet = ss.getSheetByName(getProjectSheetName_(websiteId));
    if (!tabSheet) return;

    const rows = getAllRowsAsObjects_(tabSheet);
    rows.forEach(function (row) {
      const commitSha = String(row['Last Commit / Upload ID'] || '').trim();
      const deployStatus = String(row['Deployment / CDN Status'] || '').trim();
      if (!commitSha || commitSha.indexOf('bunny:') === 0 || deployStatus === 'deployed') return;

      const status = checkCloudflareDeploymentByCommit_(accountId, projectName, commitSha, cfToken);
      if (status) {
        upsertRowByColumn_(tabSheet, 'Article ID', row['Article ID'], {
          'Deployment / CDN Status': status.state
        });
        appendLog_({
          articleId: row['Article ID'],
          websiteId: websiteId,
          storageType: 'github',
          commitSha: commitSha,
          deploymentResult: status.state.toUpperCase() + (status.url ? ' (' + status.url + ')' : ''),
          errorDetails: status.error || ''
        });
        updatedCount++;
      }
    });
  });

  return updatedCount;
}

function checkCloudflareDeploymentByCommit_(accountId, projectName, commitSha, cfToken) {
  const url = 'https://api.cloudflare.com/client/v4/accounts/' +
    encodeURIComponent(accountId) + '/pages/projects/' +
    encodeURIComponent(projectName) + '/deployments';

  const resp = fetchWithRetry_(url, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + cfToken }
  }, 1);

  if (resp.getResponseCode() !== 200) {
    return { state: 'tracking_error', error: 'HTTP ' + resp.getResponseCode() };
  }

  const json = JSON.parse(resp.getContentText());
  const deployments = json.result || [];
  for (let i = 0; i < deployments.length; i++) {
    const d = deployments[i];
    const hash = d.deployment_trigger && d.deployment_trigger.metadata && d.deployment_trigger.metadata.commit_hash;
    if (hash === commitSha) {
      const stage = d.latest_stage && d.latest_stage.status;
      if (stage === 'success') {
        return { state: 'deployed', url: d.url || '' };
      }
      if (stage === 'failure' || stage === 'canceled') {
        return { state: 'deployment_failed', error: 'Cloudflare stage ' + d.latest_stage.name + ': ' + stage };
      }
      return { state: 'building_' + (d.latest_stage ? d.latest_stage.name : 'in_progress') };
    }
  }
  return { state: 'pending_cloudflare_deployment' };
}
