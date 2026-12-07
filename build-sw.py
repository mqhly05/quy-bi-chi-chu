#!/usr/bin/env python3
"""Tự sinh lại sw.js với danh sách file và mã phiên bản mới.

Chạy trong thư mục web sau mỗi lần thêm/sửa nội dung:
    python3 build-sw.py
"""
import hashlib
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
EXCLUDE = {"sw.js", "build-sw.py", "DEPLOY.md"}

os.chdir(HERE)

files = []
digest = hashlib.sha1()
for root, dirs, names in os.walk("."):
    dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "node_modules")
    for name in sorted(names):
        if name.startswith("."):
            continue
        path = os.path.normpath(os.path.join(root, name)).replace(os.sep, "/")
        if path in EXCLUDE:
            continue
        files.append("./" + path)
        with open(path, "rb") as fh:
            while chunk := fh.read(1 << 20):
                digest.update(chunk)

version = digest.hexdigest()[:8]
cache_name = "qbcq-" + version

sw = f"""/* Service worker cho Quỷ bí chi chủ – đọc offline.
   Tự sinh bởi build-sw.py; đừng sửa tay. */
const VERSION = '{version}';
const CACHE = '{cache_name}';

// Toàn bộ file của trang (HTML, CSS, JS, font, ảnh, các chương truyện...)
const PRECACHE = {json.dumps(files, ensure_ascii=False, indent=0)};

self.addEventListener('install', (event) => {{
  event.waitUntil((async () => {{
    const cache = await caches.open(CACHE);
    // Tải song song nhưng giới hạn để không nghẽn mạng
    const queue = PRECACHE.slice();
    const workers = Array.from({{ length: 6 }}, async () => {{
      while (queue.length) {{
        const url = queue.shift();
        try {{
          const res = await fetch(url, {{ cache: 'reload' }});
          if (res.ok) await cache.put(url, res);
        }} catch (_) {{ /* bỏ qua file lỗi, các file khác vẫn lưu */ }}
      }}
    }});
    await Promise.all(workers);
    self.skipWaiting();
  }})());
}});

self.addEventListener('activate', (event) => {{
  event.waitUntil((async () => {{
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  }})());
}});

self.addEventListener('fetch', (event) => {{
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Điều hướng trang: ưu tiên mạng để nhận bản mới, offline thì lấy cache
  if (req.mode === 'navigate') {{
    event.respondWith((async () => {{
      try {{
        const fresh = await fetch(req, {{ cache: 'no-store' }});
        const cache = await caches.open(CACHE);
        cache.put(req, fresh.clone());
        return fresh;
      }} catch (_) {{
        return (await caches.match(req)) || (await caches.match('./index.html')) || Response.error();
      }}
    }})());
    return;
  }}

  // Mọi tài nguyên khác: cache trước, mạng sau
  event.respondWith((async () => {{
    const cached = await caches.match(req);
    if (cached) return cached;
    try {{
      const res = await fetch(req);
      if (res.ok) {{
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone());
      }}
      return res;
    }} catch (_) {{
      return Response.error();
    }}
  }})());
}});
"""

with open("sw.js", "w", encoding="utf-8") as fh:
    fh.write(sw)
print(f"sw.js: phiên bản {version}, {len(files)} file")
