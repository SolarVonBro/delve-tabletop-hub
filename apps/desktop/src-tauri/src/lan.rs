//! LAN server of the desktop host: serves the bundled web client and content-addressed assets over HTTP,
//! and bridges player WebSockets (`/ws`, the `LanWebSocketPeerLink` framing: 1-byte channel tag + payload)
//! to the host engine in the webview. The engine stays authoritative: Rust only moves bytes.
//!
//! Webview ← Rust: one ordered raw channel, packets `[kind][id len][peer id][payload]` with kind
//! 0 = peer opened (payload: remote address), 1 = frame, 2 = peer closed (payload: reason).
//! Webview → Rust: `lan_send` with the frame as raw body and the peer in the `x-peer` header.

use crate::error::{AppError, AppResult};
use crate::storage::Store;
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, Path as AxPath, State as AxState,
    },
    http::{header, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use futures_util::{SinkExt, StreamExt};
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::ipc::{Channel, InvokeBody, InvokeResponseBody, Request};
use tauri::AppHandle;
use tokio::sync::{mpsc, oneshot};

pub const DEFAULT_PORT: u16 = 30120;
const KIND_OPEN: u8 = 0;
const KIND_FRAME: u8 = 1;
const KIND_CLOSE: u8 = 2;

struct Hub {
    app: AppHandle,
    store: Arc<Store>,
    peers: Mutex<HashMap<String, mpsc::UnboundedSender<Vec<u8>>>>,
    out: Channel<InvokeResponseBody>,
    next_id: AtomicU64,
    info: Mutex<Value>,
}

impl Hub {
    fn emit(&self, kind: u8, peer: &str, payload: &[u8]) {
        let id = peer.as_bytes();
        let mut packet = Vec::with_capacity(2 + id.len() + payload.len());
        packet.push(kind);
        packet.push(id.len() as u8);
        packet.extend_from_slice(id);
        packet.extend_from_slice(payload);
        let _ = self.out.send(InvokeResponseBody::Raw(packet));
    }
}

struct Running {
    hub: Arc<Hub>,
    info: LanInfo,
    shutdown: Option<oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct LanState {
    running: Mutex<Option<Running>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanInfo {
    pub port: u16,
    /// LAN IPv4 addresses players can reach (private ranges first).
    pub addresses: Vec<String>,
    /// `http://<address>:<port>/` — open in a browser on the same network.
    pub urls: Vec<String>,
    pub loopback_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanAdapter {
    pub name: String,
    pub ip: String,
    pub is_private: bool,
}

fn lan_adapters() -> Vec<LanAdapter> {
    let mut found: Vec<(bool, [u8; 4], LanAdapter)> = local_ip_address::list_afinet_netifas()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(name, ip)| match ip {
            IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_link_local() && !v4.is_unspecified() => {
                Some((
                    !v4.is_private(),
                    v4.octets(),
                    LanAdapter {
                        name,
                        ip: v4.to_string(),
                        is_private: v4.is_private(),
                    },
                ))
            }
            _ => None,
        })
        .collect();
    found.sort_by_key(|(not_priv, octets, _)| (*not_priv, *octets));
    let mut seen = std::collections::HashSet::new();
    found
        .into_iter()
        .map(|(_, _, a)| a)
        .filter(|a| seen.insert(a.ip.clone()))
        .collect()
}

fn lan_addresses() -> Vec<String> {
    lan_adapters().into_iter().map(|a| a.ip).collect()
}

#[tauri::command]
pub fn lan_list_adapters() -> Vec<LanAdapter> {
    lan_adapters()
}

async fn ws_route(
    ws: WebSocketUpgrade,
    AxState(hub): AxState<Arc<Hub>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    ws.max_message_size(32 << 20)
        .on_upgrade(move |socket| peer_loop(hub, socket, addr))
}

async fn peer_loop(hub: Arc<Hub>, socket: WebSocket, addr: SocketAddr) {
    let id = format!("lan-{}", hub.next_id.fetch_add(1, Ordering::Relaxed) + 1);
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
    hub.peers.lock().insert(id.clone(), tx);
    hub.emit(KIND_OPEN, &id, addr.to_string().as_bytes());

    let writer = tokio::spawn(async move {
        while let Some(frame) = rx.recv().await {
            if sink.send(Message::Binary(frame.into())).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });

    let mut reason = String::from("closed");
    while let Some(msg) = stream.next().await {
        match msg {
            Ok(Message::Binary(bytes)) => hub.emit(KIND_FRAME, &id, &bytes),
            Ok(Message::Close(frame)) => {
                if let Some(f) = frame {
                    if !f.reason.is_empty() {
                        reason = f.reason.to_string();
                    }
                }
                break;
            }
            Ok(_) => {}
            Err(err) => {
                reason = err.to_string();
                break;
            }
        }
    }
    hub.peers.lock().remove(&id);
    writer.abort();
    hub.emit(KIND_CLOSE, &id, reason.as_bytes());
}

async fn info_route(AxState(hub): AxState<Arc<Hub>>) -> Response {
    let mut info = hub.info.lock().clone();
    if let Value::Object(map) = &mut info {
        map.insert("app".into(), json!("delve-tabletop-hub"));
        map.insert("version".into(), json!(hub.app.package_info().version.to_string()));
        map.insert("ws".into(), json!("/ws"));
    }
    (
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
        ],
        axum::Json(info),
    )
        .into_response()
}

/// `/assets/` is shared by the world's content-addressed files (`/assets/<sha256>`) and the bundled
/// client's own build output (Vite's `assets/index-<hash>.js`): anything but a SHA-256 is the client's.
fn is_sha256_hex(name: &str) -> bool {
    name.len() == 64 && name.bytes().all(|b| b.is_ascii_hexdigit())
}

async fn asset_route(
    AxState(hub): AxState<Arc<Hub>>,
    AxPath(hash): AxPath<String>,
    uri: Uri,
) -> Response {
    if !is_sha256_hex(&hash) {
        return static_route(AxState(hub), uri).await;
    }
    let store = hub.store.clone();
    let res = tokio::task::spawn_blocking(move || -> AppResult<Option<(Vec<u8>, String)>> {
        let Some(meta) = store.asset_meta(&hash)? else {
            return Ok(None);
        };
        Ok(Some((std::fs::read(store.asset_path(&hash)?)?, meta.mime_type)))
    })
    .await;
    match res {
        Ok(Ok(Some((bytes, mime)))) => (
            [
                (header::CONTENT_TYPE, mime),
                (header::CACHE_CONTROL, "public, max-age=31536000, immutable".to_owned()),
                (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".to_owned()),
            ],
            bytes,
        )
            .into_response(),
        Ok(Ok(None)) => StatusCode::NOT_FOUND.into_response(),
        _ => StatusCode::BAD_REQUEST.into_response(),
    }
}

/// The bundled client (same build as the webview), SPA fallback to `index.html`.
async fn static_route(AxState(hub): AxState<Arc<Hub>>, uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    let resolver = hub.app.asset_resolver();
    let asset = resolver
        .get(path.to_owned())
        .or_else(|| resolver.get("index.html".to_owned()));
    match asset {
        Some(asset) => {
            let cache = if path.starts_with("assets/") {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            };
            (
                [
                    (header::CONTENT_TYPE, asset.mime_type.clone()),
                    (header::CACHE_CONTROL, cache.to_owned()),
                    (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".to_owned()),
                ],
                asset.bytes.clone(),
            )
                .into_response()
        }
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
            "Delve: веб-клиент не встроен в эту сборку (режим разработки). Откройте собранное приложение.",
        )
            .into_response(),
    }
}

async fn bind(
    loopback_only: bool,
    bind_ip: Option<&str>,
    port: Option<u16>,
) -> AppResult<tokio::net::TcpListener> {
    let ip: IpAddr = if loopback_only {
        Ipv4Addr::LOCALHOST.into()
    } else if let Some(raw) = bind_ip.map(str::trim).filter(|s| !s.is_empty()) {
        raw.parse::<Ipv4Addr>()
            .map(IpAddr::V4)
            .map_err(|_| AppError::msg(format!("LAN: неверный IP-адрес адаптера: {raw}")))?
    } else {
        Ipv4Addr::UNSPECIFIED.into()
    };
    let first = port.unwrap_or(DEFAULT_PORT);
    let mut candidates: Vec<u16> = if first == 0 { vec![0] } else { (first..first.saturating_add(10)).collect() };
    candidates.push(0);
    let mut last_err = None;
    for p in candidates {
        match tokio::net::TcpListener::bind((ip, p)).await {
            Ok(l) => return Ok(l),
            Err(e) => last_err = Some(e),
        }
    }
    Err(last_err.map(AppError::from).unwrap_or_else(|| AppError::msg("LAN: нет свободного порта")))
}

#[tauri::command]
pub async fn lan_start(
    app: AppHandle,
    state: tauri::State<'_, LanState>,
    store: tauri::State<'_, Arc<Store>>,
    port: Option<u16>,
    bind_ip: Option<String>,
    loopback_only: Option<bool>,
    events: Channel<InvokeResponseBody>,
) -> AppResult<LanInfo> {
    stop(&state);
    let loopback_only = loopback_only.unwrap_or(false);
    let clean_bind = bind_ip.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
    let listener = bind(loopback_only, clean_bind.as_deref(), port).await?;
    let port = listener.local_addr()?.port();
    let hub = Arc::new(Hub {
        app: app.clone(),
        store: store.inner().clone(),
        peers: Mutex::new(HashMap::new()),
        out: events,
        next_id: AtomicU64::new(0),
        info: Mutex::new(json!({})),
    });
    let router = Router::new()
        .route("/ws", get(ws_route))
        .route("/delve-lan.json", get(info_route))
        .route("/assets/{hash}", get(asset_route))
        .fallback(static_route)
        .with_state(hub.clone());
    let (tx, rx) = oneshot::channel::<()>();
    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(
            listener,
            router.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async {
            let _ = rx.await;
        })
        .await;
    });
    let addresses = if loopback_only {
        vec!["127.0.0.1".to_owned()]
    } else if let Some(ip) = clean_bind {
        vec![ip]
    } else {
        lan_addresses()
    };
    let info = LanInfo {
        port,
        urls: addresses.iter().map(|a| format!("http://{a}:{port}/")).collect(),
        addresses,
        loopback_only,
    };
    *state.running.lock() = Some(Running {
        hub,
        info: info.clone(),
        shutdown: Some(tx),
    });
    Ok(info)
}

fn stop(state: &LanState) {
    if let Some(mut running) = state.running.lock().take() {
        running.hub.peers.lock().clear();
        if let Some(tx) = running.shutdown.take() {
            let _ = tx.send(());
        }
    }
}

#[tauri::command]
pub fn lan_stop(state: tauri::State<'_, LanState>) {
    stop(&state);
}

#[tauri::command]
pub fn lan_status(state: tauri::State<'_, LanState>) -> Option<LanInfo> {
    state.running.lock().as_ref().map(|r| r.info.clone())
}

/// Public details for `/delve-lan.json` (room code, world title) — never secrets.
#[tauri::command]
pub fn lan_set_info(state: tauri::State<'_, LanState>, info: Value) {
    if let Some(r) = state.running.lock().as_ref() {
        *r.hub.info.lock() = info;
    }
}

/// Body: one or more frames `[u32 LE length][tag + payload]`, all for the peer in `x-peer` (in order).
#[tauri::command]
pub async fn lan_send(state: tauri::State<'_, LanState>, request: Request<'_>) -> AppResult<bool> {
    let peer = request
        .headers()
        .get("x-peer")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| AppError::msg("LAN: нет заголовка x-peer"))?;
    let InvokeBody::Raw(body) = request.body() else {
        return Err(AppError::msg("LAN: ожидались байты кадров"));
    };
    let sender = {
        let guard = state.running.lock();
        let Some(running) = guard.as_ref() else {
            return Ok(false);
        };
        let found = running.hub.peers.lock().get(peer).cloned();
        found
    };
    let Some(sender) = sender else {
        return Ok(false);
    };
    for frame in split_frames(body)? {
        if sender.send(frame.to_vec()).is_err() {
            return Ok(false);
        }
    }
    Ok(true)
}

fn split_frames(body: &[u8]) -> AppResult<Vec<&[u8]>> {
    let mut frames = Vec::new();
    let mut off = 0usize;
    while off < body.len() {
        if off + 4 > body.len() {
            return Err(AppError::msg("LAN: обрезанный пакет"));
        }
        let len = u32::from_le_bytes(body[off..off + 4].try_into().expect("4 bytes")) as usize;
        let end = off + 4 + len;
        if end > body.len() {
            return Err(AppError::msg("LAN: обрезанный кадр"));
        }
        frames.push(&body[off + 4..end]);
        off = end;
    }
    Ok(frames)
}

#[tauri::command]
pub fn lan_close_peer(state: tauri::State<'_, LanState>, peer_id: String) {
    if let Some(r) = state.running.lock().as_ref() {
        r.hub.peers.lock().remove(&peer_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_world_assets_from_client_files() {
        assert!(is_sha256_hex(&"ab12".repeat(16)));
        assert!(!is_sha256_hex("index-BVFqHO_3.js"));
        assert!(!is_sha256_hex(&"zz".repeat(32)));
    }

    #[test]
    fn splits_batched_frames_in_order() {
        let mut body = Vec::new();
        for f in [&b"\x00state"[..], &b"\x01"[..], &b""[..]] {
            body.extend_from_slice(&(f.len() as u32).to_le_bytes());
            body.extend_from_slice(f);
        }
        let frames = split_frames(&body).unwrap();
        assert_eq!(frames, [&b"\x00state"[..], &b"\x01"[..], &b""[..]]);
        assert!(split_frames(&body[..body.len() - 1]).is_err());
        assert!(split_frames(&[5, 0, 0, 0, 1]).is_err());
        assert!(split_frames(&[1, 0]).is_err());
    }
}
