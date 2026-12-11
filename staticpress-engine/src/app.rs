use crate::bunny::{upload_directory, BunnyTarget};
use crate::discovery::discover_site;
use crate::exporter::{run_export, BuildOptions};
use crate::github::{
    create_repo, get_authenticated_user, get_token_from_gh_cli, list_repos,
    push_directory_to_github, GitHubRepo, GitHubUser,
};
use eframe::egui;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use tokio::runtime::Runtime;
use url::Url;

const GITHUB_TOKEN_URL: &str =
    "https://github.com/settings/tokens/new?scopes=repo&description=StaticPress";
const ICON_PNG: &[u8] = include_bytes!("../assets/icon.png");

#[derive(PartialEq, Eq, Clone, Copy)]
enum Tab {
    Convert,
    Bunny,
    GitHub,
}

#[derive(PartialEq, Eq, Clone, Copy)]
enum RepoMode {
    Existing,
    Create,
}

enum AppEvent {
    ConvertLog(String),
    ConvertDone(Result<String, String>),
    ScanDone(Result<Vec<String>, String>),
    BunnyLog(String),
    BunnyDone(Result<String, String>),
    GhTokenLoaded(String),
    GhLog(String),
    GhLoginDone(Result<(GitHubUser, Vec<GitHubRepo>), String>),
    GhReposDone(Result<Vec<GitHubRepo>, String>),
    GhCreateDone(Result<GitHubRepo, String>),
    GhCreatedDuringPush(GitHubRepo),
    GhPushDone(Result<String, String>),
}

pub fn load_app_icon() -> Option<egui::IconData> {
    let img = image::load_from_memory(ICON_PNG).ok()?.into_rgba8();
    let (width, height) = img.dimensions();
    Some(egui::IconData {
        rgba: img.into_raw(),
        width,
        height,
    })
}

fn configure_vietnamese_fonts(ctx: &egui::Context) {
    let mut fonts = egui::FontDefinitions::default();
    let candidates: &[&str] = &[
        #[cfg(target_os = "windows")]
        r"C:\Windows\Fonts\segoeui.ttf",
        #[cfg(target_os = "windows")]
        r"C:\Windows\Fonts\arial.ttf",
        #[cfg(target_os = "macos")]
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        #[cfg(target_os = "macos")]
        "/System/Library/Fonts/SFNS.ttf",
        #[cfg(target_os = "macos")]
        "/Library/Fonts/Arial.ttf",
        #[cfg(target_os = "linux")]
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        #[cfg(target_os = "linux")]
        "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    ];
    for path in candidates {
        if let Ok(bytes) = std::fs::read(path) {
            fonts
                .font_data
                .insert("vietnamese_ui".to_owned(), egui::FontData::from_owned(bytes));
            if let Some(family) = fonts.families.get_mut(&egui::FontFamily::Proportional) {
                family.insert(0, "vietnamese_ui".to_owned());
            }
            if let Some(family) = fonts.families.get_mut(&egui::FontFamily::Monospace) {
                family.push("vietnamese_ui".to_owned());
            }
            break;
        }
    }
    ctx.set_fonts(fonts);
}

pub struct StaticPressApp {
    rt: Arc<Runtime>,
    tx: Sender<AppEvent>,
    rx: Receiver<AppEvent>,
    active_tab: Tab,

    // Tab 1: Convert static
    site_url: String,
    site_name: String,
    dist_dir: String,
    convert_workers: String,
    page_choices: Vec<String>,
    selected_page_idx: usize,
    postcms_mode: bool,
    convert_busy: bool,
    scan_busy: bool,
    convert_status: String,
    convert_logs: Vec<String>,

    // Tab 2: Bunny.net
    bunny_folder: String,
    bunny_key: String,
    bunny_endpoint: String,
    bunny_workers: String,
    bunny_busy: bool,
    bunny_status: String,
    bunny_logs: Vec<String>,

    // Tab 3: Upload GitHub
    gh_token: String,
    gh_user: Option<GitHubUser>,
    gh_repos: Vec<GitHubRepo>,
    gh_selected_repo_idx: usize,
    gh_folder: String,
    gh_repo_mode: RepoMode,
    gh_new_repo_name: String,
    gh_new_repo_desc: String,
    gh_new_repo_private: bool,
    gh_branch: String,
    gh_commit_msg: String,
    gh_cname: String,
    gh_nojekyll: bool,
    gh_busy: bool,
    gh_last_url: String,
    gh_status: String,
    gh_logs: Vec<String>,
}

impl StaticPressApp {
    pub fn new(cc: &eframe::CreationContext<'_>, rt: Arc<Runtime>) -> Self {
        configure_vietnamese_fonts(&cc.egui_ctx);
        let mut visuals = egui::Visuals::light();
        visuals.window_rounding = egui::Rounding::same(8.0);
        cc.egui_ctx.set_visuals(visuals);

        let default_dist = std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("dist")
            .to_string_lossy()
            .to_string();
        let (tx, rx) = mpsc::channel();

        Self {
            rt,
            tx,
            rx,
            active_tab: Tab::Convert,

            site_url: String::new(),
            site_name: String::new(),
            dist_dir: default_dist.clone(),
            convert_workers: "4".to_string(),
            page_choices: vec!["Tất cả trang".to_string()],
            selected_page_idx: 0,
            postcms_mode: true,
            convert_busy: false,
            scan_busy: false,
            convert_status: "Sẵn sàng".to_string(),
            convert_logs: Vec::new(),

            bunny_folder: default_dist.clone(),
            bunny_key: String::new(),
            bunny_endpoint: String::new(),
            bunny_workers: "4".to_string(),
            bunny_busy: false,
            bunny_status: "Dùng Password/Access Key trong tab API / HTTP của Bunny.".to_string(),
            bunny_logs: Vec::new(),

            gh_token: String::new(),
            gh_user: None,
            gh_repos: Vec::new(),
            gh_selected_repo_idx: 0,
            gh_folder: default_dist,
            gh_repo_mode: RepoMode::Existing,
            gh_new_repo_name: String::new(),
            gh_new_repo_desc: String::new(),
            gh_new_repo_private: false,
            gh_branch: "main".to_string(),
            gh_commit_msg: "Deploy static site via StaticPress".to_string(),
            gh_cname: String::new(),
            gh_nojekyll: true,
            gh_busy: false,
            gh_last_url: String::new(),
            gh_status:
                "Đăng nhập GitHub (Token có quyền repo hoặc gh CLI), chọn/tạo repo rồi bấm Commit & Push."
                    .to_string(),
            gh_logs: Vec::new(),
        }
    }

    fn poll_events(&mut self) {
        while let Ok(ev) = self.rx.try_recv() {
            match ev {
                AppEvent::ConvertLog(line) => {
                    self.convert_status = line.chars().take(140).collect();
                    self.convert_logs.push(line);
                }
                AppEvent::ConvertDone(res) => {
                    self.convert_busy = false;
                    match res {
                        Ok(msg) => {
                            self.convert_status = msg.clone();
                            self.convert_logs.push(msg);
                        }
                        Err(err) => {
                            self.convert_status = format!("Lỗi: {err}");
                            self.convert_logs.push(format!("LỖI: {err}"));
                        }
                    }
                }
                AppEvent::ScanDone(res) => {
                    self.scan_busy = false;
                    match res {
                        Ok(pages) => {
                            let count = pages.len();
                            self.page_choices = vec!["Tất cả trang".to_string()];
                            self.page_choices.extend(pages);
                            self.selected_page_idx = 0;
                            self.convert_status =
                                format!("Đã tìm thấy {count} trang. Chọn trang hoặc Tất cả trang.");
                        }
                        Err(err) => {
                            self.convert_status = format!("Lỗi quét sitemap: {err}");
                            self.convert_logs.push(format!("LỖI quét sitemap: {err}"));
                        }
                    }
                }
                AppEvent::BunnyLog(line) => {
                    self.bunny_status = line.chars().take(140).collect();
                    self.bunny_logs.push(line);
                }
                AppEvent::BunnyDone(res) => {
                    self.bunny_busy = false;
                    match res {
                        Ok(msg) => {
                            self.bunny_status = msg.clone();
                            self.bunny_logs.push(msg);
                        }
                        Err(err) => {
                            self.bunny_status = format!("Lỗi: {err}");
                            self.bunny_logs.push(format!("LỖI: {err}"));
                        }
                    }
                }
                AppEvent::GhTokenLoaded(tok) => {
                    self.gh_token = tok;
                }
                AppEvent::GhLog(line) => {
                    self.gh_status = line.chars().take(140).collect();
                    self.gh_logs.push(line);
                }
                AppEvent::GhLoginDone(res) => {
                    self.gh_busy = false;
                    match res {
                        Ok((user, repos)) => {
                            let count = repos.len();
                            if let Some(first) = repos.first() {
                                self.gh_branch = first.default_branch.clone();
                                self.gh_last_url = first.html_url.clone();
                            }
                            self.gh_logs.push(format!(
                                "Đăng nhập thành công: @{} ({count} repository).",
                                user.login
                            ));
                            self.gh_status = format!(
                                "Đã đăng nhập @{}. Chọn repo hoặc tạo mới để push.",
                                user.login
                            );
                            self.gh_user = Some(user);
                            self.gh_repos = repos;
                            self.gh_selected_repo_idx = 0;
                        }
                        Err(err) => {
                            self.gh_status = format!("Lỗi: {err}");
                            self.gh_logs.push(format!("LỖI: {err}"));
                        }
                    }
                }
                AppEvent::GhReposDone(res) => {
                    self.gh_busy = false;
                    match res {
                        Ok(repos) => {
                            let count = repos.len();
                            self.gh_repos = repos;
                            self.gh_selected_repo_idx = 0;
                            self.gh_status = format!("Đã tải {count} repository.");
                            self.gh_logs.push(format!("Đã tải lại {count} repository."));
                        }
                        Err(err) => {
                            self.gh_status = format!("Lỗi: {err}");
                            self.gh_logs.push(format!("LỖI: {err}"));
                        }
                    }
                }
                AppEvent::GhCreateDone(res) => {
                    self.gh_busy = false;
                    match res {
                        Ok(repo) => {
                            self.gh_last_url = repo.html_url.clone();
                            self.gh_branch = repo.default_branch.clone();
                            self.gh_logs
                                .push(format!("Đã tạo repository mới: {}", repo.html_url));
                            self.gh_status =
                                format!("Đã tạo repo {}. Sẵn sàng Commit & Push.", repo.full_name);
                            self.gh_repos.retain(|r| r.full_name != repo.full_name);
                            self.gh_repos.insert(0, repo);
                            self.gh_selected_repo_idx = 0;
                            self.gh_repo_mode = RepoMode::Existing;
                        }
                        Err(err) => {
                            self.gh_status = format!("Lỗi: {err}");
                            self.gh_logs.push(format!("LỖI: {err}"));
                        }
                    }
                }
                AppEvent::GhCreatedDuringPush(repo) => {
                    self.gh_last_url = repo.html_url.clone();
                    self.gh_repos.retain(|r| r.full_name != repo.full_name);
                    self.gh_repos.insert(0, repo);
                    self.gh_selected_repo_idx = 0;
                }
                AppEvent::GhPushDone(res) => {
                    self.gh_busy = false;
                    match res {
                        Ok(url) => {
                            self.gh_last_url = url.clone();
                            self.gh_repo_mode = RepoMode::Existing;
                            self.gh_status = format!("Hoàn tất! Đã push lên {url}");
                        }
                        Err(err) => {
                            self.gh_status = format!("Lỗi: {err}");
                            self.gh_logs.push(format!("LỖI: {err}"));
                        }
                    }
                }
            }
        }
    }

    fn start_scan(&mut self, ctx: egui::Context) {
        let url = self.site_url.trim().to_string();
        if !url.starts_with("http://") && !url.starts_with("https://") {
            self.convert_status = "Nhập URL bắt đầu bằng https:// hoặc http://".to_string();
            return;
        }
        self.scan_busy = true;
        self.convert_status = "Đang quét robots.txt và sitemap…".to_string();
        let tx = self.tx.clone();
        self.rt.spawn(async move {
            let client = reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(30))
                .user_agent("StaticPress/0.2")
                .build();
            let res = match client {
                Ok(c) => {
                    let site_url = format!("{}/", url.trim_end_matches('/'));
                    discover_site(&c, &site_url)
                        .await
                        .map(|d| d.seeds.into_keys().collect::<Vec<_>>())
                        .map_err(|e| e.to_string())
                }
                Err(e) => Err(e.to_string()),
            };
            let _ = tx.send(AppEvent::ScanDone(res));
            ctx.request_repaint();
        });
    }

    fn start_export(&mut self, ctx: egui::Context) {
        let url = self.site_url.trim().to_string();
        if !url.starts_with("http://") && !url.starts_with("https://") {
            self.convert_status = "Nhập URL bắt đầu bằng https:// hoặc http://".to_string();
            return;
        }
        let Ok(workers) = self.convert_workers.trim().parse::<usize>() else {
            self.convert_status = "Workers phải là số nguyên lớn hơn 0.".to_string();
            return;
        };
        let workers = workers.max(1);
        let default_name = Url::parse(&url)
            .ok()
            .and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_string()))
            .unwrap_or_else(|| "static-site".to_string());
        let site_name = if self.site_name.trim().is_empty() {
            default_name
        } else {
            self.site_name.trim().to_string()
        };
        if site_name.contains('/') || site_name.contains('\\') || site_name == "." || site_name == ".." {
            self.convert_status = "Tên trang không được chứa /, \\ hoặc ..".to_string();
            return;
        }

        let output = PathBuf::from(self.dist_dir.trim()).join(&site_name);
        // Auto-sync output folder to Upload GitHub & Bunny tabs
        self.gh_folder = output.to_string_lossy().to_string();
        self.bunny_folder = output.to_string_lossy().to_string();
        if self.gh_new_repo_name.trim().is_empty() {
            let clean_repo: String = site_name
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '-' })
                .collect();
            self.gh_new_repo_name = clean_repo.trim_matches('-').to_string();
        }

        let selected = self
            .page_choices
            .get(self.selected_page_idx)
            .cloned()
            .unwrap_or_else(|| "Tất cả trang".to_string());
        let (only_urls, incremental) = if selected != "Tất cả trang" {
            (vec![selected], false)
        } else {
            (Vec::new(), true)
        };

        self.convert_busy = true;
        self.convert_status = "Đang khởi tạo trình duyệt…".to_string();
        self.convert_logs.push(format!("Output: {}", output.display()));

        let opts = BuildOptions {
            url,
            output,
            workers,
            incremental,
            max_pages: 10_000,
            timeout_ms: 45_000,
            only_urls,
            root_relative_urls: self.postcms_mode,
            postcms_sync: self.postcms_mode,
        };
        let tx = self.tx.clone();
        self.rt.spawn(async move {
            let tx_log = tx.clone();
            let ctx_log = ctx.clone();
            let res = run_export(opts, move |msg| {
                let _ = tx_log.send(AppEvent::ConvertLog(msg));
                ctx_log.request_repaint();
            })
            .await
            .map(|s| {
                format!(
                    "Hoàn tất! {} trang, {} asset, {} broken links.",
                    s.pages_written, s.assets_written, s.broken_links
                )
            })
            .map_err(|e| e.to_string());
            let _ = tx.send(AppEvent::ConvertDone(res));
            ctx.request_repaint();
        });
    }

    fn start_bunny_upload(&mut self, ctx: egui::Context) {
        let folder = PathBuf::from(self.bunny_folder.trim());
        let endpoint = self.bunny_endpoint.trim().to_string();
        let key = self.bunny_key.trim().to_string();
        if !folder.is_dir() || !endpoint.starts_with("https://") || key.is_empty() {
            self.bunny_status =
                "Chọn thư mục static, nhập Access Key và dán Storage Zone Region Endpoint.".to_string();
            return;
        }
        let workers = self.bunny_workers.trim().parse::<usize>().unwrap_or(4).max(1);
        self.bunny_busy = true;
        self.bunny_status = "Đang upload lên Bunny.net…".to_string();
        let tx = self.tx.clone();
        self.rt.spawn(async move {
            let tx_log = tx.clone();
            let ctx_log = ctx.clone();
            let target = BunnyTarget {
                access_key: key,
                storage_endpoint: endpoint,
            };
            let res = upload_directory(&folder, target, workers, move |msg| {
                let _ = tx_log.send(AppEvent::BunnyLog(msg));
                ctx_log.request_repaint();
            })
            .await
            .map(|(ok, fail)| format!("Hoàn tất: {ok} file thành công, {fail} lỗi."))
            .map_err(|e| e.to_string());
            let _ = tx.send(AppEvent::BunnyDone(res));
            ctx.request_repaint();
        });
    }

    fn start_gh_login(&mut self, ctx: egui::Context, use_cli: bool) {
        let token = self.gh_token.trim().to_string();
        if !use_cli && token.is_empty() {
            self.gh_status = "Nhập GitHub Token hoặc bấm 'Dùng gh CLI'.".to_string();
            return;
        }
        self.gh_busy = true;
        self.gh_status = if use_cli {
            "Đang lấy token từ GitHub CLI (gh)…".to_string()
        } else {
            "Đang đăng nhập GitHub…".to_string()
        };
        let tx = self.tx.clone();
        self.rt.spawn(async move {
            let resolved_token = if use_cli {
                match tokio::task::spawn_blocking(get_token_from_gh_cli).await {
                    Ok(Ok(t)) => {
                        let _ = tx.send(AppEvent::GhTokenLoaded(t.clone()));
                        t
                    }
                    Ok(Err(e)) => {
                        let _ = tx.send(AppEvent::GhLoginDone(Err(e.to_string())));
                        ctx.request_repaint();
                        return;
                    }
                    Err(e) => {
                        let _ = tx.send(AppEvent::GhLoginDone(Err(e.to_string())));
                        ctx.request_repaint();
                        return;
                    }
                }
            } else {
                token
            };

            let res = match get_authenticated_user(&resolved_token).await {
                Ok(user) => list_repos(&resolved_token)
                    .await
                    .map(|repos| (user, repos))
                    .map_err(|e| e.to_string()),
                Err(e) => Err(e.to_string()),
            };
            let _ = tx.send(AppEvent::GhLoginDone(res));
            ctx.request_repaint();
        });
    }

    fn start_gh_refresh(&mut self, ctx: egui::Context) {
        let token = self.gh_token.trim().to_string();
        if token.is_empty() || self.gh_user.is_none() {
            self.gh_status = "Hãy đăng nhập GitHub trước.".to_string();
            return;
        }
        self.gh_busy = true;
        self.gh_status = "Đang tải danh sách repository…".to_string();
        let tx = self.tx.clone();
        self.rt.spawn(async move {
            let res = list_repos(&token).await.map_err(|e| e.to_string());
            let _ = tx.send(AppEvent::GhReposDone(res));
            ctx.request_repaint();
        });
    }

    fn start_gh_create_repo(&mut self, ctx: egui::Context) {
        let token = self.gh_token.trim().to_string();
        let name = self.gh_new_repo_name.trim().to_string();
        if token.is_empty() || self.gh_user.is_none() {
            self.gh_status = "Hãy đăng nhập GitHub trước khi tạo repo.".to_string();
            return;
        }
        if name.is_empty() {
            self.gh_status = "Nhập tên repository mới.".to_string();
            return;
        }
        let desc = self.gh_new_repo_desc.trim().to_string();
        let private = self.gh_new_repo_private;
        self.gh_busy = true;
        self.gh_status = format!("Đang tạo repository '{name}'…");
        let tx = self.tx.clone();
        self.rt.spawn(async move {
            let res = create_repo(&token, &name, &desc, private)
                .await
                .map_err(|e| e.to_string());
            let _ = tx.send(AppEvent::GhCreateDone(res));
            ctx.request_repaint();
        });
    }

    fn start_gh_push(&mut self, ctx: egui::Context) {
        let token = self.gh_token.trim().to_string();
        let Some(user) = self.gh_user.clone() else {
            self.gh_status = "Hãy đăng nhập GitHub trước khi Commit & Push.".to_string();
            return;
        };
        let folder = PathBuf::from(self.gh_folder.trim());
        if !folder.is_dir() {
            self.gh_status = "Chọn thư mục static cần upload.".to_string();
            return;
        }

        let (repo_full, new_repo_args) = match self.gh_repo_mode {
            RepoMode::Existing => {
                let Some(repo) = self.gh_repos.get(self.gh_selected_repo_idx) else {
                    self.gh_status = "Chọn repository có sẵn hoặc chuyển sang 'Tạo repo mới'.".to_string();
                    return;
                };
                (repo.full_name.clone(), None)
            }
            RepoMode::Create => {
                let name = self.gh_new_repo_name.trim().to_string();
                if name.is_empty() {
                    self.gh_status = "Nhập tên repository mới.".to_string();
                    return;
                }
                (
                    String::new(),
                    Some((name, self.gh_new_repo_desc.trim().to_string(), self.gh_new_repo_private)),
                )
            }
        };

        let branch = self.gh_branch.trim().to_string();
        let msg = self.gh_commit_msg.trim().to_string();
        let cname = self.gh_cname.trim().to_string();
        let nojekyll = self.gh_nojekyll;

        self.gh_busy = true;
        self.gh_status = "Đang chuẩn bị commit & push lên GitHub…".to_string();
        let tx = self.tx.clone();

        self.rt.spawn(async move {
            let mut target_repo = repo_full;
            if let Some((name, desc, private)) = new_repo_args {
                let _ = tx.send(AppEvent::GhLog(format!(
                    "Đang tạo repository mới '{name}' trên GitHub…"
                )));
                ctx.request_repaint();
                match create_repo(&token, &name, &desc, private).await {
                    Ok(created) => {
                        target_repo = created.full_name.clone();
                        let _ = tx.send(AppEvent::GhLog(format!(
                            "Đã tạo repository: {}",
                            created.html_url
                        )));
                        let _ = tx.send(AppEvent::GhCreatedDuringPush(created));
                        ctx.request_repaint();
                    }
                    Err(e) => {
                        let _ = tx.send(AppEvent::GhPushDone(Err(e.to_string())));
                        ctx.request_repaint();
                        return;
                    }
                }
            }

            let tx_log = tx.clone();
            let ctx_log = ctx.clone();
            let res = tokio::task::spawn_blocking(move || {
                push_directory_to_github(
                    &folder,
                    &token,
                    &user,
                    &target_repo,
                    &branch,
                    &msg,
                    nojekyll,
                    &cname,
                    move |line| {
                        let _ = tx_log.send(AppEvent::GhLog(line));
                        ctx_log.request_repaint();
                    },
                )
            })
            .await
            .map_err(|e| e.to_string())
            .and_then(|inner| inner.map_err(|e| e.to_string()));

            let _ = tx.send(AppEvent::GhPushDone(res));
            ctx.request_repaint();
        });
    }

    fn render_log_area(ui: &mut egui::Ui, id: &str, logs: &[String]) {
        egui::Frame::group(ui.style())
            .fill(egui::Color32::from_rgb(248, 250, 252))
            .show(ui, |ui| {
                egui::ScrollArea::vertical()
                    .id_salt(id)
                    .stick_to_bottom(true)
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        if logs.is_empty() {
                            ui.colored_label(
                                egui::Color32::from_rgb(130, 140, 155),
                                "Log tiến độ sẽ hiển thị tại đây…",
                            );
                        } else {
                            for line in logs {
                                ui.label(egui::RichText::new(line).monospace().size(12.0));
                            }
                        }
                    });
            });
    }
}

impl eframe::App for StaticPressApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.poll_events();

        egui::TopBottomPanel::top("top_tabs").show(ctx, |ui| {
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                ui.selectable_value(&mut self.active_tab, Tab::Convert, "⚡ Convert static");
                ui.selectable_value(&mut self.active_tab, Tab::Bunny, "☁ Upload Bunny.net");
                ui.selectable_value(&mut self.active_tab, Tab::GitHub, "🐙 Upload GitHub");
            });
            ui.add_space(4.0);
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            match self.active_tab {
                Tab::Convert => self.ui_convert_tab(ui, ctx),
                Tab::Bunny => self.ui_bunny_tab(ui, ctx),
                Tab::GitHub => self.ui_github_tab(ui, ctx),
            }
        });
    }
}

impl StaticPressApp {
    fn ui_convert_tab(&mut self, ui: &mut egui::Ui, ctx: &egui::Context) {
        egui::Grid::new("convert_grid")
            .num_columns(3)
            .spacing([10.0, 8.0])
            .show(ui, |ui| {
                ui.label("Địa chỉ website");
                ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.site_url).hint_text("https://example.com"));
                ui.end_row();

                ui.label("Tên trang static");
                ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.site_name).hint_text("Để trống để tự lấy từ domain"));
                ui.end_row();

                ui.label("Thư mục dist");
                ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.dist_dir));
                if ui.button("Chọn…").clicked() {
                    if let Some(dir) = rfd::FileDialog::new().pick_folder() {
                        self.dist_dir = dir.to_string_lossy().to_string();
                    }
                }
                ui.end_row();

                ui.label("Workers");
                ui.add_sized([120.0, 24.0], egui::TextEdit::singleline(&mut self.convert_workers));
                ui.end_row();

                ui.label("Trang cần chuyển");
                let current_label = self
                    .page_choices
                    .get(self.selected_page_idx)
                    .cloned()
                    .unwrap_or_else(|| "Tất cả trang".to_string());
                egui::ComboBox::from_id_salt("page_choice_combo")
                    .width(460.0)
                    .selected_text(current_label)
                    .show_ui(ui, |ui| {
                        for (idx, choice) in self.page_choices.iter().enumerate() {
                            ui.selectable_value(&mut self.selected_page_idx, idx, choice);
                        }
                    });
                if ui
                    .add_enabled(!self.scan_busy && !self.convert_busy, egui::Button::new("Quét danh sách"))
                    .clicked()
                {
                    self.start_scan(ctx.clone());
                }
                ui.end_row();
            });

        ui.add_space(6.0);
        ui.checkbox(
            &mut self.postcms_mode,
            "Đồng bộ chuẩn PostCMS (URL gốc /wp-content/..., dọn Swiper đóng băng, gắn data-postcms-* & xuất staticpress.manifest.json)",
        );
        ui.add_space(4.0);
        ui.colored_label(
            egui::Color32::from_rgb(90, 100, 115),
            "Output: dist/<tên-trang>/. Tự động giữ chuẩn SEO, tạo robots.txt & sitemap.xml, lọc thành phần thừa WordPress.",
        );
        ui.add_space(8.0);

        ui.horizontal(|ui| {
            if ui
                .add_enabled(!self.convert_busy, egui::Button::new("▶ Bắt đầu chuyển đổi"))
                .clicked()
            {
                self.start_export(ctx.clone());
            }
            if self.convert_busy || self.scan_busy {
                ui.spinner();
            }
            ui.label(&self.convert_status);
        });

        ui.add_space(8.0);
        Self::render_log_area(ui, "convert_log", &self.convert_logs);
    }

    fn ui_bunny_tab(&mut self, ui: &mut egui::Ui, ctx: &egui::Context) {
        egui::Grid::new("bunny_grid")
            .num_columns(3)
            .spacing([10.0, 8.0])
            .show(ui, |ui| {
                ui.label("Thư mục static");
                ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.bunny_folder));
                if ui.button("Chọn…").clicked() {
                    if let Some(dir) = rfd::FileDialog::new().pick_folder() {
                        self.bunny_folder = dir.to_string_lossy().to_string();
                    }
                }
                ui.end_row();

                ui.label("Access Key");
                ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.bunny_key).password(true));
                ui.end_row();

                ui.label("Storage Zone Endpoint");
                ui.add_sized(
                    [460.0, 24.0],
                    egui::TextEdit::singleline(&mut self.bunny_endpoint)
                        .hint_text("https://sg.storage.bunnycdn.com/ten-zone"),
                );
                ui.end_row();

                ui.label("Workers");
                ui.add_sized([120.0, 24.0], egui::TextEdit::singleline(&mut self.bunny_workers));
                ui.end_row();
            });

        ui.add_space(10.0);
        ui.horizontal(|ui| {
            if ui
                .add_enabled(!self.bunny_busy, egui::Button::new("☁ Upload lên Bunny.net"))
                .clicked()
            {
                self.start_bunny_upload(ctx.clone());
            }
            if self.bunny_busy {
                ui.spinner();
            }
            ui.label(&self.bunny_status);
        });

        ui.add_space(8.0);
        Self::render_log_area(ui, "bunny_log", &self.bunny_logs);
    }

    fn ui_github_tab(&mut self, ui: &mut egui::Ui, ctx: &egui::Context) {
        let logged_in = self.gh_user.is_some();

        egui::Grid::new("gh_grid")
            .num_columns(3)
            .spacing([10.0, 7.0])
            .show(ui, |ui| {
                ui.label("GitHub Token");
                ui.add_sized([360.0, 24.0], egui::TextEdit::singleline(&mut self.gh_token).password(true));
                ui.horizontal(|ui| {
                    if ui
                        .add_enabled(!self.gh_busy, egui::Button::new("Đăng nhập"))
                        .clicked()
                    {
                        self.start_gh_login(ctx.clone(), false);
                    }
                    if ui
                        .add_enabled(!self.gh_busy, egui::Button::new("Dùng gh CLI"))
                        .clicked()
                    {
                        self.start_gh_login(ctx.clone(), true);
                    }
                    if ui.button("Lấy Token").clicked() {
                        let _ = open::that(GITHUB_TOKEN_URL);
                    }
                });
                ui.end_row();

                ui.label("Tài khoản");
                if let Some(ref user) = self.gh_user {
                    ui.colored_label(
                        egui::Color32::from_rgb(26, 127, 55),
                        format!(
                            "Đã đăng nhập: @{} ({}) — {} repo",
                            user.login,
                            user.name,
                            self.gh_repos.len()
                        ),
                    );
                } else {
                    ui.colored_label(egui::Color32::from_rgb(120, 120, 120), "Chưa đăng nhập GitHub");
                }
                ui.end_row();

                ui.label("Thư mục static");
                ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.gh_folder));
                if ui.button("Chọn…").clicked() {
                    if let Some(dir) = rfd::FileDialog::new().pick_folder() {
                        self.gh_folder = dir.to_string_lossy().to_string();
                    }
                }
                ui.end_row();

                ui.label("Tùy chọn Repo");
                ui.horizontal(|ui| {
                    ui.radio_value(&mut self.gh_repo_mode, RepoMode::Existing, "Chọn repo có sẵn");
                    ui.radio_value(&mut self.gh_repo_mode, RepoMode::Create, "Tạo repo mới");
                });
                ui.end_row();

                if self.gh_repo_mode == RepoMode::Existing {
                    ui.label("Repo có sẵn");
                    let selected_text = self
                        .gh_repos
                        .get(self.gh_selected_repo_idx)
                        .map(|r| r.full_name.clone())
                        .unwrap_or_else(|| "(Chưa có repo)".to_string());
                    let prev_idx = self.gh_selected_repo_idx;
                    egui::ComboBox::from_id_salt("gh_repo_combo")
                        .width(460.0)
                        .selected_text(selected_text)
                        .show_ui(ui, |ui| {
                            for (idx, repo) in self.gh_repos.iter().enumerate() {
                                let label = if repo.private {
                                    format!("{} (private)", repo.full_name)
                                } else {
                                    repo.full_name.clone()
                                };
                                ui.selectable_value(&mut self.gh_selected_repo_idx, idx, label);
                            }
                        });
                    if self.gh_selected_repo_idx != prev_idx {
                        if let Some(r) = self.gh_repos.get(self.gh_selected_repo_idx) {
                            self.gh_branch = r.default_branch.clone();
                            self.gh_last_url = r.html_url.clone();
                        }
                    }
                    if ui
                        .add_enabled(logged_in && !self.gh_busy, egui::Button::new("Tải lại"))
                        .clicked()
                    {
                        self.start_gh_refresh(ctx.clone());
                    }
                    ui.end_row();
                } else {
                    ui.label("Tên repo mới");
                    ui.horizontal(|ui| {
                        ui.add_sized([360.0, 24.0], egui::TextEdit::singleline(&mut self.gh_new_repo_name));
                        ui.checkbox(&mut self.gh_new_repo_private, "Private");
                    });
                    if ui
                        .add_enabled(logged_in && !self.gh_busy, egui::Button::new("Tạo repo"))
                        .clicked()
                    {
                        self.start_gh_create_repo(ctx.clone());
                    }
                    ui.end_row();

                    ui.label("Mô tả repo mới");
                    ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.gh_new_repo_desc));
                    ui.end_row();
                }

                ui.label("Nhánh (Branch)");
                ui.add_sized([220.0, 24.0], egui::TextEdit::singleline(&mut self.gh_branch));
                ui.end_row();

                ui.label("Commit message");
                ui.add_sized([460.0, 24.0], egui::TextEdit::singleline(&mut self.gh_commit_msg));
                ui.end_row();

                ui.label("Custom Domain");
                ui.horizontal(|ui| {
                    ui.add_sized(
                        [240.0, 24.0],
                        egui::TextEdit::singleline(&mut self.gh_cname).hint_text("vd: domain.com (tuỳ chọn)"),
                    );
                    ui.checkbox(&mut self.gh_nojekyll, "Thêm .nojekyll (GitHub Pages)");
                });
                ui.end_row();
            });

        ui.add_space(8.0);
        ui.horizontal(|ui| {
            if ui
                .add_enabled(!self.gh_busy, egui::Button::new("🚀 Commit & Push lên GitHub"))
                .clicked()
            {
                self.start_gh_push(ctx.clone());
            }
            if ui
                .add_enabled(!self.gh_last_url.is_empty(), egui::Button::new("Mở trên GitHub"))
                .clicked()
            {
                let _ = open::that(&self.gh_last_url);
            }
            if self.gh_busy {
                ui.spinner();
            }
            ui.label(&self.gh_status);
        });

        ui.add_space(8.0);
        Self::render_log_area(ui, "gh_log", &self.gh_logs);
    }
}
