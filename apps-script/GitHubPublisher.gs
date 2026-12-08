/**
 * Module G — Unified Publisher Dispatcher (GitHub Atomic Commit OR Bunny Storage).
 * Publishes Universal Content JSON + Images from the active project tab ("SITE: <websiteId>")
 * to that website's configured Storage Type (github | bunny).
 * Never reports success until GitHub/Bunny confirms the write.
 */

function publishProjectArticle_(projectSheet, websiteId, articleId) {
  const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', websiteId);
  if (!site) {
    throw new Error('Website "' + websiteId + '" không tồn tại trong sheet WEBSITES.');
  }

  const storageType = String(site['Storage Type'] || 'github').trim().toLowerCase();

  try {
    let pub;
    if (storageType === 'bunny') {
      pub = publishSingleWebsiteToBunny_(projectSheet, articleId, site);
    } else {
      const token = getSecret_(SECRET_KEYS.GITHUB_TOKEN);
      if (!token) throw new Error('Chưa cấu hình GitHub Personal Access Token trong Settings.');
      pub = publishSingleWebsiteToGitHub_(projectSheet, articleId, site, token);
    }

    // Update project row with confirmed publish metadata
    upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
      'Editorial Status': 'published',
      'Publication Date': pub.publishedAt,
      'Modified Date': pub.publishedAt,
      'Last Commit / Upload ID': pub.commitSha,
      'Deployment / CDN Status': pub.deploymentStatus
    });

    appendLog_({
      articleId: articleId,
      websiteId: websiteId,
      storageType: pub.storageType,
      commitSha: pub.commitSha,
      publishedFiles: pub.publishedFiles,
      imageFiles: pub.imageFiles,
      publicationTime: pub.publishedAt,
      deploymentResult: pub.deploymentStatus.toUpperCase(),
      errorDetails: ''
    });

    return pub;
  } catch (err) {
    appendLog_({
      articleId: articleId,
      websiteId: websiteId,
      storageType: storageType,
      deploymentResult: 'FAILED',
      errorDetails: err.message
    });
    throw err;
  }
}

function publishSingleWebsiteToGitHub_(projectSheet, articleId, site, token) {
  const repo = String(site['GitHub Repository'] || '').trim();
  const branch = String(site['Branch'] || 'main').trim();
  const jsonDest = String(site['JSON Destination'] || 'content/posts').replace(/^\/+|\/+$/g, '');
  const imgDest = String(site['Image Destination'] || 'public/images/posts').replace(/^\/+|\/+$/g, '');
  const websiteId = String(site['Website ID']).trim();

  if (!repo || repo.indexOf('/') === -1) {
    throw new Error('GitHub Repository không hợp lệ (định dạng đúng: "owner/repo"): ' + repo);
  }

  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  const now = new Date().toISOString();
  const article = buildUniversalJsonFromProjectSheet_(projectSheet, articleId, site);
  article.status = 'published';
  if (!article.publication.publishedAt) article.publication.publishedAt = now;
  article.publication.modifiedAt = now;

  // Step 1: Get branch HEAD ref SHA
  const refData = ghApi_('GET', '/repos/' + repo + '/git/ref/heads/' + encodeURIComponent(branch), token);
  const headCommitSha = refData.object.sha;

  // Step 2: Get base tree SHA
  const headCommit = ghApi_('GET', '/repos/' + repo + '/git/commits/' + headCommitSha, token);
  const baseTreeSha = headCommit.tree.sha;

  const treeEntries = [];
  const imageFiles = [];

  // Step 3: Upload Featured Image blob (if original URL & filename exist)
  const originalImgUrl = String(row['Original Image URL'] || '').trim();
  const filename = String(row['Image Filename'] || '').trim();
  if (originalImgUrl && filename) {
    validateExternalUrl_(originalImgUrl);
    const imgResp = fetchWithRetry_(originalImgUrl, { method: 'get' }, 1);
    if (imgResp.getResponseCode() !== 200) {
      throw new Error('Không tải được ảnh để commit lên GitHub: ' + filename);
    }
    const base64 = Utilities.base64Encode(imgResp.getBlob().getBytes());
    const blobRes = ghApi_('POST', '/repos/' + repo + '/git/blobs', token, {
      content: base64,
      encoding: 'base64'
    });

    const repoImgPath = imgDest + '/' + articleId + '/' + filename;
    treeEntries.push({
      path: repoImgPath,
      mode: '100644',
      type: 'blob',
      sha: blobRes.sha
    });
    imageFiles.push(repoImgPath);
  }

  // Step 4: Upload Universal Content JSON blob
  const jsonRepoPath = jsonDest + '/' + article.content.slug + '.json';
  const jsonBlob = ghApi_('POST', '/repos/' + repo + '/git/blobs', token, {
    content: JSON.stringify(article, null, 2) + '\n',
    encoding: 'utf-8'
  });
  treeEntries.push({
    path: jsonRepoPath,
    mode: '100644',
    type: 'blob',
    sha: jsonBlob.sha
  });

  // Step 5: Create new Tree
  const newTree = ghApi_('POST', '/repos/' + repo + '/git/trees', token, {
    base_tree: baseTreeSha,
    tree: treeEntries
  });

  // Step 6: Create Commit
  const commitMsg = 'publish(' + websiteId + '): ' + article.content.slug + ' [' + articleId + ']';
  const newCommit = ghApi_('POST', '/repos/' + repo + '/git/commits', token, {
    message: commitMsg,
    tree: newTree.sha,
    parents: [headCommitSha]
  });

  // Step 7: Update Branch Ref (GitHub confirms commit here)
  const refUpdate = ghApi_('PATCH', '/repos/' + repo + '/git/refs/heads/' + encodeURIComponent(branch), token, {
    sha: newCommit.sha,
    force: false
  });

  if (!refUpdate || !refUpdate.object || refUpdate.object.sha !== newCommit.sha) {
    throw new Error('GitHub ref update did not confirm expected commit SHA.');
  }

  return {
    storageType: 'github',
    commitSha: newCommit.sha,
    publishedFiles: [jsonRepoPath],
    imageFiles: imageFiles,
    publishedAt: now,
    deploymentStatus: 'pending_cloudflare_deployment'
  };
}

function ghApi_(method, path, token, payload) {
  const url = 'https://api.github.com' + path;
  const opts = {
    method: method.toLowerCase(),
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'PostCMS-GoogleSheets-Publisher/1.0'
    }
  };
  if (payload) opts.payload = JSON.stringify(payload);

  const resp = fetchWithRetry_(url, opts, 2);
  const code = resp.getResponseCode();
  const text = resp.getContentText();
  if (code < 200 || code >= 300) {
    throw new Error('GitHub API ' + method + ' ' + path + ' failed (HTTP ' + code + '): ' + text.slice(0, 250));
  }
  return JSON.parse(text);
}
