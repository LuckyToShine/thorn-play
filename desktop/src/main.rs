// No console window next to the game.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::borrow::Cow;

use http::{header, HeaderValue, Request, Response, StatusCode};
use tauri::WebviewWindowBuilder;

/// The game handles right clicks itself; the browser menu would offer "Reload"
/// and lose the run. It stays on the deck loader's text box, for pasting.
const NO_BROWSER_MENU: &str = r#"
addEventListener("contextmenu", function (e) {
    if (!e.target.closest || !e.target.closest("textarea, input")) e.preventDefault();
});
"#;

/// Tauri answers every request with the whole file. A media element then can't
/// seek, and the song has to start over each time it plays.
fn serve_range(request: &Request<Vec<u8>>, response: &mut Response<Cow<'static, [u8]>>) {
    let len = response.body().len();
    response
        .headers_mut()
        .insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    let Some((start, end)) = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| parse_range(v, len))
    else {
        return; // no range, or one we don't serve: the whole file is a valid answer
    };
    let part = response.body()[start..=end].to_vec();
    *response.body_mut() = part.into();
    *response.status_mut() = StatusCode::PARTIAL_CONTENT;
    let content_range = format!("bytes {start}-{end}/{len}");
    response.headers_mut().insert(
        header::CONTENT_RANGE,
        HeaderValue::from_str(&content_range).unwrap(),
    );
}

/// `bytes=start-` or `bytes=start-end`, the two forms browsers send for media.
/// Returns an inclusive range inside a file of `len` bytes.
fn parse_range(value: &str, len: usize) -> Option<(usize, usize)> {
    let (start, end) = value.strip_prefix("bytes=")?.split_once('-')?;
    let start: usize = start.parse().ok()?;
    let last = len.checked_sub(1)?;
    let end = if end.is_empty() {
        last
    } else {
        end.parse::<usize>().ok()?.min(last)
    };
    (start <= end).then_some((start, end))
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let config = &app.config().app.windows[0];
            WebviewWindowBuilder::from_config(app.handle(), config)?
                .initialization_script(NO_BROWSER_MENU)
                .on_web_resource_request(|request, response| serve_range(&request, response))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("THORN could not start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(parse_range("bytes=0-", 10), Some((0, 9)));
        assert_eq!(parse_range("bytes=4-6", 10), Some((4, 6)));
        assert_eq!(parse_range("bytes=4-99", 10), Some((4, 9)));
        for bad in [
            "bytes=10-",
            "bytes=6-4",
            "bytes=-5",
            "bytes=0-1,3-4",
            "lines=0-1",
        ] {
            assert_eq!(parse_range(bad, 10), None, "{bad}");
        }
        assert_eq!(parse_range("bytes=0-", 0), None);
    }

    #[test]
    fn partial_answer() {
        let request = Request::builder()
            .header("Range", "bytes=2-4")
            .body(vec![])
            .unwrap();
        let mut response = Response::new(Cow::Borrowed(&b"abcdefgh"[..]));
        serve_range(&request, &mut response);
        assert_eq!(response.status(), 206);
        assert_eq!(&response.body()[..], b"cde");
        assert_eq!(response.headers()["content-range"], "bytes 2-4/8");
    }
}
