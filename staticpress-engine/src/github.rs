use anyhow::{bail, Context, Result};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use reqwest::Client;
use serde::Deserialize;
use std::fs;
use std::path::Path;
use std::process::Command;
use tempfile::TempDir;
use walkdir::WalkDir;

const GITHUB_API: &str = "https://api.github.com";
const EXCLUDED_FILES: &[&str] = &[
    ".staticpress-manifest.json",
    ".staticpress-manifest.tmp",
    ".DS_Store",
    "Thumbs.db",
];

#[derive(Debug, Clone)]
pub struct GitHubUser {
    pub login: String,
    pub name: String,
    pub email: String,
}

#[derive(Debug, Clone)]
pub struct GitHubRepo {
    pub full_name: String,
    pub default_branch: String,
    pub private: bool,
    pub html_url: String,
}

#[derive(Deserialize)]
struct ApiUser {
    login: Option<String>,
    name: Option<String>,
    email: Option<String>,
}

#[derive(Deserialize)]
struct ApiOwner {
    login: Option<String>,
}

#[derive(Deserialize)]
struct ApiRepo {
    full_name: Option<String>,
    name: Option<String>,
    owner: Option<ApiOwner>,
    default_branch: Option<String>,
    private: Option<bool>,
    html_url: Option<String>,
}

fn gh_client() -> Result<Client> {
    Ok(Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent("StaticPress/0.2")
        .build()?)
}

fn build_hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub fn get_token_from_gh_cli() -> Result<String> {
    let output = build_hidden_cmd("gh")
        .args(["auth", "token"])
        .output()
        .context("Không tìm thấy GitHub CLI (gh). Hãy cài gh hoặc đăng nhập bằng Personal Access Token.")?;
    let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if !output.status.success() || token.is_empty() {
        bail!("GitHub CLI chưa đăng nhập. Chạy `gh auth login` hoặc dùng Personal Access Token.");
    }
    Ok(token)
}

pub async fn get_authenticated_user(token: &str) -> Result<GitHubUser> {
    let client = gh_client()?;
    let resp = client
        .get(format!("{GITHUB_API}/user"))
        .header("Accept", "application/vnd.github+json")
        .header("Authorization", format!("Bearer {token}"))
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await?;
    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let body = resp.text().await.unwrap_or_default();
        bail!("GitHub API HTTP {code}: {body}");
    }
    let data: ApiUser = resp.json().await?;
    let login = data.login.unwrap_or_default().trim().to_string();
    if login.is_empty() {
        bail!("Token không hợp lệ hoặc không lấy được thông tin tài khoản GitHub.");
    }
    let name = data
        .name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| login.clone());
    let email = data
        .email
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("{login}@users.noreply.github.com"));
    Ok(GitHubUser { login, name, email })
}

pub async fn list_repos(token: &str) -> Result<Vec<GitHubRepo>> {
    let client = gh_client()?;
    let resp = client
        .get(format!(
            "{GITHUB_API}/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator"
        ))
        .header("Accept", "application/vnd.github+json")
        .header("Authorization", format!("Bearer {token}"))
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await?;
    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let body = resp.text().await.unwrap_or_default();
        bail!("GitHub API HTTP {code}: {body}");
    }
    let items: Vec<ApiRepo> = resp.json().await?;
    Ok(items
        .into_iter()
        .map(|item| {
            let owner = item.owner.and_then(|o| o.login).unwrap_or_default();
            let name = item.name.unwrap_or_default();
            let full_name = item
                .full_name
                .unwrap_or_else(|| format!("{owner}/{name}"));
            let html_url = item
                .html_url
                .unwrap_or_else(|| format!("https://github.com/{full_name}"));
            GitHubRepo {
                full_name,
                default_branch: item.default_branch.unwrap_or_else(|| "main".to_string()),
                private: item.private.unwrap_or(false),
                html_url,
            }
        })
        .collect())
}

pub async fn create_repo(
    token: &str,
    name: &str,
    description: &str,
    private: bool,
) -> Result<GitHubRepo> {
    let clean_name = name.trim();
    if clean_name.is_empty() {
        bail!("Tên repository không được để trống.");
    }
    let client = gh_client()?;
    let payload = serde_json::json!({
        "name": clean_name,
        "description": description.trim(),
        "private": private,
        "auto_init": false,
    });
    let resp = client
        .post(format!("{GITHUB_API}/user/repos"))
        .header("Accept", "application/vnd.github+json")
        .header("Authorization", format!("Bearer {token}"))
        .header("X-GitHub-Api-Version", "2022-11-28")
        .json(&payload)
        .send()
        .await?;
    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let body = resp.text().await.unwrap_or_default();
        bail!("GitHub API HTTP {code}: {body}");
    }
    let item: ApiRepo = resp.json().await?;
    let owner = item.owner.and_then(|o| o.login).unwrap_or_default();
    let repo_name = item.name.unwrap_or_else(|| clean_name.to_string());
    let full_name = item
        .full_name
        .unwrap_or_else(|| format!("{owner}/{repo_name}"));
    let html_url = item
        .html_url
        .unwrap_or_else(|| format!("https://github.com/{full_name}"));
    Ok(GitHubRepo {
        full_name,
        default_branch: item.default_branch.unwrap_or_else(|| "main".to_string()),
        private: item.private.unwrap_or(private),
        html_url,
    })
}

fn redact(text: &str, token: &str) -> String {
    if token.is_empty() {
        return text.to_string();
    }
    let encoded = utf8_percent_encode(token, NON_ALPHANUMERIC).to_string();
    text.replace(token, "***").replace(&encoded, "***")
}

fn run_git(args: &[&str], cwd: &Path, token: &str, check: bool) -> Result<std::process::Output> {
    let output = build_hidden_cmd("git")
        .args(args)
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .context("Không tìm thấy lệnh `git`. Hãy cài Git trước khi upload lên GitHub.")?;
    if check && !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let raw = if stderr.trim().is_empty() {
            stdout.trim()
        } else {
            stderr.trim()
        };
        bail!(
            "git {} thất bại: {}",
            args.first().copied().unwrap_or(""),
            redact(raw, token)
        );
    }
    Ok(output)
}

fn copy_static_files(source_dir: &Path, target_dir: &Path) -> Result<usize> {
    let mut count = 0;
    for entry in WalkDir::new(source_dir).into_iter().filter_map(Result::ok) {
        let path = entry.path();
        let Ok(rel) = path.strip_prefix(source_dir) else {
            continue;
        };
        if rel.as_os_str().is_empty() {
            continue;
        }
        if rel.components().any(|c| c.as_os_str() == ".git") {
            continue;
        }
        if let Some(fname) = rel.file_name().and_then(|f| f.to_str()) {
            if EXCLUDED_FILES.contains(&fname) {
                continue;
            }
        }
        let dest = target_dir.join(rel);
        if path.is_dir() {
            fs::create_dir_all(&dest)?;
        } else if path.is_file() {
            if let Some(p) = dest.parent() {
                fs::create_dir_all(p)?;
            }
            fs::copy(path, &dest)?;
            count += 1;
        }
    }
    Ok(count)
}

#[allow(clippy::too_many_arguments)]
pub fn push_directory_to_github<F>(
    source_dir: &Path,
    token: &str,
    user: &GitHubUser,
    repo_full_name: &str,
    branch: &str,
    commit_message: &str,
    add_nojekyll: bool,
    cname: &str,
    on_event: F,
) -> Result<String>
where
    F: Fn(String),
{
    let source_dir = source_dir.canonicalize().unwrap_or_else(|_| source_dir.to_path_buf());
    if !source_dir.is_dir() {
        bail!("Thư mục không tồn tại: {}", source_dir.display());
    }
    let branch = if branch.trim().is_empty() {
        "main"
    } else {
        branch.trim()
    };
    let commit_message = if commit_message.trim().is_empty() {
        "Deploy static site via StaticPress"
    } else {
        commit_message.trim()
    };
    let encoded_token = utf8_percent_encode(token, NON_ALPHANUMERIC).to_string();
    let remote_url = format!("https://x-access-token:{encoded_token}@github.com/{repo_full_name}.git");
    let html_url = format!("https://github.com/{repo_full_name}");

    let tmp = TempDir::new()?;
    let stage = tmp.path().join("repo");
    fs::create_dir_all(&stage)?;

    on_event(format!("Đang kiểm tra nhánh '{branch}' trên {repo_full_name}…"));
    let stage_str = stage.to_string_lossy().to_string();
    let clone = run_git(
        &["clone", "--depth", "1", "--branch", branch, &remote_url, &stage_str],
        tmp.path(),
        token,
        false,
    )?;

    if clone.status.success() {
        on_event(format!("Đã clone nhánh '{branch}', đang cập nhật file static…"));
        for entry in fs::read_dir(&stage)? {
            let entry = entry?;
            if entry.file_name() == ".git" {
                continue;
            }
            let p = entry.path();
            if p.is_dir() {
                fs::remove_dir_all(p)?;
            } else {
                fs::remove_file(p)?;
            }
        }
    } else {
        if stage.exists() {
            fs::remove_dir_all(&stage)?;
        }
        fs::create_dir_all(&stage)?;
        on_event(format!("Khởi tạo nhánh mới '{branch}' cho {repo_full_name}…"));
        run_git(&["init"], &stage, token, true)?;
        run_git(&["checkout", "-b", branch], &stage, token, true)?;
        run_git(&["remote", "add", "origin", &remote_url], &stage, token, true)?;
    }

    run_git(&["config", "user.name", &user.name], &stage, token, true)?;
    run_git(&["config", "user.email", &user.email], &stage, token, true)?;

    let file_count = copy_static_files(&source_dir, &stage)?;
    if add_nojekyll {
        fs::write(stage.join(".nojekyll"), "")?;
    }
    if !cname.trim().is_empty() {
        fs::write(stage.join("CNAME"), format!("{}\n", cname.trim()))?;
    }

    on_event(format!("Đã chuẩn bị {file_count} file static, đang stage & commit…"));
    run_git(&["add", "-A"], &stage, token, true)?;
    let status = run_git(&["status", "--porcelain"], &stage, token, true)?;
    if String::from_utf8_lossy(&status.stdout).trim().is_empty() {
        on_event("Không có thay đổi mới nào để commit.".to_string());
        return Ok(html_url);
    }

    run_git(&["commit", "-m", commit_message], &stage, token, true)?;
    on_event(format!("Đang push lên GitHub ({repo_full_name}@{branch})…"));
    run_git(&["push", "-u", "origin", branch], &stage, token, true)?;
    on_event(format!("Hoàn tất! Đã push {file_count} file lên {html_url}/tree/{branch}"));
    Ok(html_url)
}
