//! 资源管理器右键 / 「发送到」的「问助手」(doc/37 四):带着选的东西打开主窗口的助手面板,不自动发,补一句再发。
//!
//! - 图片(按扩展名,单张不超过 20 MB,最多 4 张):原文件留在本机,网页按编号取(desktop_ask_image),
//!   在面板里缩好放进待发的图;
//! - 别的文件、文件夹,以及超出的图:先传进传输助手的文件夹(和「发到传输助手」一样,文件会出现在会话里),
//!   全部传完再交给网页,当作「带过来的文件」放进「你在看什么」,助手的 read 能读它们;
//! - 一批里两样都有:等传完一起交;有没传上的,通知里说一声,传上的照样带过去。
//!
//! 交给网页前、网页取走前都只记在内存里;主窗口里的网页刚打开时从 desktop_hello 里取(和「选文件夹」一样)。

use crate::transfer::{self, State};
use crate::{notify, ui};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

pub const ASK_ARG: &str = "--ask";
pub const ASK_EVENT: &str = "desktop://ask-assistant";
/// 和网页、App 的助手一样:一次最多带 4 张图
const MAX_IMAGES: usize = 4;
/// 单张图的上限(原图交给网页缩,太大的读进内存不划算,当普通文件传)
const MAX_IMAGE_BYTES: u64 = 20 << 20;
/// 网页里能直接解码的图片(HEIC 之类 WebView2 解不了,当普通文件传,助手用看图工具看)
const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp"];

/// 交给网页的一批
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AskRequest {
    request_id: u64,
    /// 图片的文件名;内容按下标用 desktop_ask_image 取
    images: Vec<String>,
    /// 传进传输助手文件夹的
    files: Vec<AskNode>,
    /// 没传上的个数
    failed: usize,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AskNode {
    id: String,
    name: String,
    /// file / folder
    kind: &'static str,
}

struct Ready {
    req: AskRequest,
    image_paths: Vec<PathBuf>,
}

/// 还在等上传的一批
struct Waiting {
    id: u64,
    tasks: HashSet<i64>,
    image_paths: Vec<PathBuf>,
    files: Vec<AskNode>,
    failed: usize,
}

#[derive(Default)]
pub struct Asks {
    ready: Mutex<Vec<Ready>>,
    waiting: Mutex<Vec<Waiting>>,
    next: AtomicU64,
}

fn is_image(p: &Path) -> bool {
    p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).is_some_and(|e| IMAGE_EXTS.contains(&e.as_str()))
}

/// 分成直接交给网页的图、要先传上去的;[size] 取文件大小(读不到 = None,当普通文件)
fn split(paths: Vec<PathBuf>, size: impl Fn(&Path) -> Option<u64>) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let mut images = Vec::new();
    let mut others = Vec::new();
    for p in paths {
        let fits = is_image(&p) && size(&p).is_some_and(|n| n > 0 && n <= MAX_IMAGE_BYTES);
        if fits && images.len() < MAX_IMAGES {
            images.push(p);
        } else {
            others.push(p);
        }
    }
    (images, others)
}

fn file_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.to_string_lossy().into_owned())
}

/// 右键菜单 / 发送到交来的路径(已经去掉不存在的)
pub fn start(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let (images, others) = split(paths, |p| std::fs::metadata(p).ok().filter(|m| m.is_file()).map(|m| m.len()));
    let asks = app.state::<Asks>();
    let id = asks.next.fetch_add(1, Ordering::Relaxed) + 1;
    if others.is_empty() {
        deliver(app, Waiting { id, tasks: HashSet::new(), image_paths: images, files: Vec::new(), failed: 0 });
        return;
    }
    let count = others.len();
    let queued = {
        // 入队和登记在同一把锁里:小文件可能一入队就传完,完成回调要等登记好了才查得到
        let mut waiting = asks.waiting.lock().unwrap();
        match transfer::enqueue_uploads_ids(app, &others, None, true, &[]) {
            Ok(ids) if !ids.is_empty() => {
                waiting.push(Waiting { id, tasks: ids.into_iter().collect(), image_paths: images.clone(), files: Vec::new(), failed: 0 });
                Ok(())
            }
            Ok(_) => Err("这些文件读不到了".to_string()),
            Err(e) => Err(e),
        }
    };
    match queued {
        Ok(()) => {
            let body = if app.state::<crate::auth::Auth>().ready() {
                "传完打开助手,文件会带过去"
            } else {
                "打开 gopan 登录后开始传,传完打开助手"
            };
            notify::toast(app, &format!("正在传到传输助手:{count} 项"), body, None);
        }
        Err(e) => {
            notify::toast(app, "没能把文件传上去", &e, None);
            // 图还能带过去
            if !images.is_empty() {
                deliver(app, Waiting { id, tasks: HashSet::new(), image_paths: images, files: Vec::new(), failed: count });
            }
        }
    }
}

/// 传输引擎:一个顶层任务到了终态。是这里登记的返回 true(普通的「已发到传输助手」通知就不弹了)
pub fn task_finished(app: &AppHandle, task_id: i64) -> bool {
    let Some(asks) = app.try_state::<Asks>() else { return false };
    let mut waiting = asks.waiting.lock().unwrap();
    let Some(i) = waiting.iter().position(|w| w.tasks.contains(&task_id)) else { return false };
    let task = transfer::task(app, task_id);
    let w = &mut waiting[i];
    w.tasks.remove(&task_id);
    match task {
        Some(t) if t.state == State::Done && t.node_id.is_some() => {
            w.files.push(AskNode { id: t.node_id.unwrap(), name: t.name, kind: if t.is_batch { "folder" } else { "file" } })
        }
        _ => w.failed += 1,
    }
    if w.tasks.is_empty() {
        let done = waiting.remove(i);
        drop(waiting);
        if done.failed > 0 {
            notify::toast(app, "有文件没传上去", &format!("{} 项没传成,在传输列表里重试;传上的照样带给助手", done.failed), None);
        }
        if !done.files.is_empty() || !done.image_paths.is_empty() {
            deliver(app, done);
        }
    }
    true
}

/// 记下这一批、叫出主窗口(开窗口、发事件放到主线程)、告诉里面的网页
fn deliver(app: &AppHandle, w: Waiting) {
    let req = AskRequest {
        request_id: w.id,
        images: w.image_paths.iter().map(|p| file_name(p)).collect(),
        files: w.files,
        failed: w.failed,
    };
    app.state::<Asks>().ready.lock().unwrap().push(Ready { req: req.clone(), image_paths: w.image_paths });
    let h = app.clone();
    let _ = app.run_on_main_thread(move || {
        ui::show_main(&h);
        let _ = h.emit_to(ui::MAIN, ASK_EVENT, req);
    });
}

/// 还没被网页取走的(主窗口里的网页刚打开时取)
pub fn pending(app: &AppHandle) -> Vec<AskRequest> {
    app.state::<Asks>().ready.lock().unwrap().iter().map(|r| r.req.clone()).collect()
}

/// 网页取一张图的原文件
#[tauri::command]
pub async fn desktop_ask_image(app: AppHandle, window: WebviewWindow, request_id: u64, index: usize) -> Result<tauri::ipc::Response, String> {
    if window.label() != ui::MAIN {
        return Err("只能在主窗口里取".into());
    }
    let asks = app.state::<Asks>();
    let path = {
        let ready = asks.ready.lock().unwrap();
        ready.iter().find(|r| r.req.request_id == request_id).and_then(|r| r.image_paths.get(index).cloned())
    };
    let path = path.ok_or("这一批已经取走了")?;
    let bytes = tokio::fs::read(&path).await.map_err(|e| format!("读不了 {}:{e}", file_name(&path)))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// 网页收好了(图已经放进待发,文件已经带上):忘掉这一批
#[tauri::command]
pub fn desktop_ask_done(app: AppHandle, window: WebviewWindow, request_id: u64) {
    if window.label() != ui::MAIN {
        return;
    }
    app.state::<Asks>().ready.lock().unwrap().retain(|r| r.req.request_id != request_id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn images_go_straight_others_upload() {
        let paths: Vec<PathBuf> = ["C:/a.png", "C:/b.JPG", "C:/报告.pdf", "C:/c.heic", "C:/d.webp", "C:/e.gif", "C:/f.png", "C:/大图.png", "C:/目录"]
            .iter()
            .map(PathBuf::from)
            .collect();
        let size = |p: &Path| -> Option<u64> {
            match p.to_str().unwrap() {
                "C:/大图.png" => Some(MAX_IMAGE_BYTES + 1),
                "C:/目录" => None,
                _ => Some(1000),
            }
        };
        let (images, others) = split(paths, size);
        assert_eq!(images, ["C:/a.png", "C:/b.JPG", "C:/d.webp", "C:/e.gif"].map(PathBuf::from).to_vec());
        // 第 5 张起、太大的、HEIC、文件夹都先传上去
        assert_eq!(others, ["C:/报告.pdf", "C:/c.heic", "C:/f.png", "C:/大图.png", "C:/目录"].map(PathBuf::from).to_vec());
    }

    #[test]
    fn empty_files_are_not_images() {
        let (images, others) = split(vec![PathBuf::from("C:/空.png")], |_| Some(0));
        assert!(images.is_empty());
        assert_eq!(others.len(), 1);
    }
}
