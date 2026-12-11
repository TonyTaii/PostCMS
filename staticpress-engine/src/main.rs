#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod bunny;
mod checker;
mod discovery;
mod exporter;
mod github;
mod postcms;
mod rewrite;
mod seo;
mod state;
mod urls;

use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;

fn emit_log(msg: &str) {
    println!("{msg}");
    let _ = std::io::stdout().flush();
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let rt = Arc::new(
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("Failed to create Tokio runtime"),
    );

    // If CLI subcommand is passed, run in CLI mode; otherwise open desktop GUI.
    if args.len() > 1 {
        let code = match args[1].as_str() {
            "check" if args.len() >= 3 => {
                let broken = checker::check_links(&PathBuf::from(&args[2]));
                for (src, target) in &broken {
                    emit_log(&format!("BROKEN {}: {}", src.display(), target));
                }
                emit_log(&format!("Broken links: {}", broken.len()));
                if broken.is_empty() { 0 } else { 1 }
            }
            "discover" if args.len() >= 3 => {
                let site_url = format!("{}/", args[2].trim_end_matches('/'));
                rt.block_on(async {
                    let client = reqwest::Client::builder()
                        .user_agent("StaticPress/0.2")
                        .build()
                        .unwrap();
                    match discovery::discover_site(&client, &site_url).await {
                        Ok(d) => {
                            for url in d.seeds.keys() {
                                emit_log(url);
                            }
                            0
                        }
                        Err(e) => {
                            eprintln!("Error: {e}");
                            1
                        }
                    }
                })
            }
            "export" if args.len() >= 3 => {
                let url = args[2].clone();
                let mut output = PathBuf::from("dist");
                let mut workers = 4usize;
                let mut incremental = true;
                let mut root_relative_urls = true;
                let mut postcms_sync = true;
                let mut max_pages = 10_000usize;
                let mut only_urls: Vec<String> = Vec::new();
                let mut i = 3;
                while i < args.len() {
                    match args[i].as_str() {
                        "-o" | "--output" if i + 1 < args.len() => {
                            output = PathBuf::from(&args[i + 1]);
                            i += 2;
                        }
                        "-w" | "--workers" if i + 1 < args.len() => {
                            workers = args[i + 1].parse().unwrap_or(4).max(1);
                            i += 2;
                        }
                        "--max-pages" if i + 1 < args.len() => {
                            max_pages = args[i + 1].parse().unwrap_or(10_000).max(1);
                            i += 2;
                        }
                        "--only-url" if i + 1 < args.len() => {
                            only_urls.push(args[i + 1].clone());
                            incremental = false;
                            i += 2;
                        }
                        "--no-incremental" => {
                            incremental = false;
                            i += 1;
                        }
                        "--relative-urls" => {
                            root_relative_urls = false;
                            i += 1;
                        }
                        "--no-postcms" => {
                            postcms_sync = false;
                            i += 1;
                        }
                        _ => i += 1,
                    }
                }
                let opts = exporter::BuildOptions {
                    url,
                    output,
                    workers,
                    incremental,
                    max_pages,
                    timeout_ms: 45_000,
                    only_urls,
                    root_relative_urls,
                    postcms_sync,
                };
                rt.block_on(async {
                    match exporter::run_export(opts, |m| emit_log(&m)).await {
                        Ok(summary) => {
                            emit_log(&format!(
                                "SUMMARY pages={} assets={} broken={}",
                                summary.pages_written, summary.assets_written, summary.broken_links
                            ));
                            0
                        }
                        Err(e) => {
                            eprintln!("Error: {e}");
                            1
                        }
                    }
                })
            }
            "bunny-upload" if args.len() >= 3 => {
                let folder = PathBuf::from(&args[2]);
                let mut endpoint = String::new();
                let mut access_key = std::env::var("BUNNY_ACCESS_KEY").unwrap_or_default();
                let mut workers = 6usize;
                let mut i = 3;
                while i < args.len() {
                    match args[i].as_str() {
                        "--endpoint" if i + 1 < args.len() => {
                            endpoint = args[i + 1].clone();
                            i += 2;
                        }
                        "--key" if i + 1 < args.len() => {
                            access_key = args[i + 1].clone();
                            i += 2;
                        }
                        "-w" | "--workers" if i + 1 < args.len() => {
                            workers = args[i + 1].parse().unwrap_or(6).max(1);
                            i += 2;
                        }
                        _ => i += 1,
                    }
                }
                if endpoint.is_empty() || access_key.is_empty() {
                    eprintln!("Error: --endpoint and BUNNY_ACCESS_KEY (or --key) are required.");
                    1
                } else {
                    rt.block_on(async {
                        let target = bunny::BunnyTarget {
                            access_key,
                            storage_endpoint: endpoint,
                        };
                        match bunny::upload_directory(&folder, target, workers, |m| emit_log(&m)).await
                        {
                            Ok((ok, fail)) => {
                                emit_log(&format!("SUMMARY uploaded={ok} failed={fail}"));
                                if fail == 0 { 0 } else { 1 }
                            }
                            Err(e) => {
                                eprintln!("Error: {e}");
                                1
                            }
                        }
                    })
                }
            }
            "bunny-download" if args.len() >= 3 => {
                let folder = PathBuf::from(&args[2]);
                let mut endpoint = String::new();
                let mut access_key = std::env::var("BUNNY_ACCESS_KEY").unwrap_or_default();
                let mut workers = 8usize;
                let mut i = 3;
                while i < args.len() {
                    match args[i].as_str() {
                        "--endpoint" if i + 1 < args.len() => {
                            endpoint = args[i + 1].clone();
                            i += 2;
                        }
                        "--key" if i + 1 < args.len() => {
                            access_key = args[i + 1].clone();
                            i += 2;
                        }
                        "-w" | "--workers" if i + 1 < args.len() => {
                            workers = args[i + 1].parse().unwrap_or(8).max(1);
                            i += 2;
                        }
                        _ => i += 1,
                    }
                }
                if endpoint.is_empty() || access_key.is_empty() {
                    eprintln!("Error: --endpoint and BUNNY_ACCESS_KEY (or --key) are required.");
                    1
                } else {
                    rt.block_on(async {
                        let target = bunny::BunnyTarget {
                            access_key,
                            storage_endpoint: endpoint,
                        };
                        match bunny::download_directory(&folder, target, workers, |m| emit_log(&m))
                            .await
                        {
                            Ok((downloaded, skipped, fail)) => {
                                emit_log(&format!(
                                    "SUMMARY downloaded={downloaded} skipped={skipped} failed={fail}"
                                ));
                                if fail == 0 { 0 } else { 1 }
                            }
                            Err(e) => {
                                eprintln!("Error: {e}");
                                1
                            }
                        }
                    })
                }
            }
            _ => 0,
        };
        std::process::exit(code);
    }

    let mut viewport = eframe::egui::ViewportBuilder::default()
        .with_inner_size([920.0, 700.0])
        .with_min_inner_size([760.0, 560.0])
        .with_title("StaticPress");
    if let Some(icon) = app::load_app_icon() {
        viewport = viewport.with_icon(Arc::new(icon));
    }

    let options = eframe::NativeOptions {
        viewport,
        ..Default::default()
    };

    let rt_clone = rt.clone();
    if let Err(err) = eframe::run_native(
        "StaticPress",
        options,
        Box::new(move |cc| Ok(Box::new(app::StaticPressApp::new(cc, rt_clone)))),
    ) {
        eprintln!("Failed to launch StaticPress GUI: {err}");
    }
}
