//! 随手记一笔(doc/44):托盘菜单「随手记」或全局快捷键(默认 Ctrl+Alt+R)弹出一个置顶的小窗(本地页面
//! quicknote.html),写一句发进传输助手——和「剪贴板发到传输助手」发文字一样,太长(超过 4000 字节)存成 txt 发。
//! 回车发送、Shift+回车换行、Esc 关闭;草稿存在小窗页面的 localStorage 里,关掉、没登录、发不出去都不丢。

use crate::api::{Api, ApiError};
use crate::auth::{Auth, AuthError};
use crate::{clipsend, notify, transfer, ui};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const WINDOW: &str = "quicknote";

/// 打开随手记小窗;已经开着就叫到前面
pub fn open(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(WINDOW) {
        ui::show(&w);
        return;
    }
    let built = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("quicknote.html".into()))
        .title("随手记 · gopan")
        .inner_size(460.0, 248.0)
        .min_inner_size(360.0, 200.0)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .visible(false)
        .build();
    if let Ok(w) = built {
        hide_on_close(&w);
        ui::show(&w);
    }
}

fn hide_on_close(w: &WebviewWindow) {
    let win = w.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::CloseRequested { api, .. } = e {
            api.prevent_close();
            let _ = win.hide();
        }
    });
}

fn hide(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(WINDOW) {
        let _ = w.hide();
    }
}

/// 发不出去时给小窗的一句话(小窗里显示,草稿留着)
fn reason(e: &ApiError) -> String {
    match e {
        ApiError::Auth(AuthError::SignedOut) => "还没登录:打开 gopan 登录后再发".into(),
        ApiError::Auth(AuthError::Timeout) => "没拿到登录凭据:打开 gopan 主窗口看看是不是掉线了".into(),
        other => other.to_string(),
    }
}

/// 小窗点发送:发进传输助手,发完关掉小窗、弹个通知(点通知打开传输助手小窗);失败把原因返回给小窗
#[tauri::command]
pub async fn quick_note_send(app: AppHandle, text: String) -> Result<(), String> {
    let body = text.trim().to_string();
    if body.is_empty() {
        return Err("写点什么再发".into());
    }
    if app.state::<Auth>().is_signed_out() {
        return Err("还没登录:打开 gopan 登录后再发".into());
    }
    let title = if clipsend::text_needs_file(&body) {
        let path = clipsend::write_temp(&app, &format!("文字-{}.txt", clipsend::stamp()), body.as_bytes())?;
        transfer::enqueue_uploads(&app, &[path], None, true, &[])?;
        "字数太多,存成 txt 发到传输助手了"
    } else {
        app.state::<Api>()
            .gql::<Value>(&app, "mutation DesktopQuickNote($body: String) { sendChatMessage(body: $body) { id } }", json!({ "body": body }))
            .await
            .map_err(|e| reason(&e))?;
        "已发到传输助手"
    };
    hide(&app);
    notify::toast(&app, title, &clipsend::preview(&body), clipsend::open_mini_on_click(&app));
    Ok(())
}

/// 小窗按 Esc:收起来(草稿在页面里存着)
#[tauri::command]
pub fn quick_note_close(app: AppHandle) {
    hide(&app);
}
