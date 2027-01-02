// Zero-dependency Local PC Offline Server for TinyASR Offline Translator
// - Sends Cross-Origin-Opener-Policy & Cross-Origin-Embedder-Policy headers out of the box (multi-threaded WASM SIMD!)
// - Auto-discovers any local .tzf/.tzf.gz and ./models/translation/<org>/<repo> folders on disk for 100% air-gapped PC use!
// - Automatically handles busy ports & opens the default browser AFTER the HTTP server is listening (--open).

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CANDIDATE_PORTS = process.env.PORT
  ? [Number(process.env.PORT), 8765, 3456, 4173, 5500, 9090, 18080, 0]
  : [8765, 3456, 4173, 5500, 9090, 18080, 8080, 0];
const AUTO_OPEN = process.argv.includes("--open");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".gz": "application/gzip",
  ".tzf": "application/octet-stream",
  ".onnx": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".tpar": "application/octet-stream"
};

function scanLocalModels() {
  const modelsDir = path.join(__dirname, "models");
  const asr = [];
  const translation = [];

  try {
    if (fs.existsSync(modelsDir)) {
      for (const entry of fs.readdirSync(modelsDir, { withFileTypes: true })) {
        if (entry.isFile() && (entry.name.endsWith(".tzf") || entry.name.endsWith(".tzf.gz"))) {
          asr.push(entry.name.replace(/\.gz$/i, ""));
        }
      }
    }
    const transDir = path.join(modelsDir, "translation");
    if (fs.existsSync(transDir)) {
      for (const org of fs.readdirSync(transDir, { withFileTypes: true })) {
        if (!org.isDirectory()) continue;
        const orgPath = path.join(transDir, org.name);
        for (const repo of fs.readdirSync(orgPath, { withFileTypes: true })) {
          if (!repo.isDirectory()) continue;
          const onnxDir = path.join(orgPath, repo.name, "onnx");
          if (
            fs.existsSync(onnxDir) &&
            fs.readdirSync(onnxDir).some((f) => f.endsWith(".onnx"))
          ) {
            translation.push(`${org.name}/${repo.name}`);
          }
        }
      }
    }
  } catch {}

  return {
    asr: [...new Set(asr)],
    translation: [...new Set(translation)]
  };
}

function openBrowser(url) {
  try {
    if (process.platform === "win32") {
      spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch (err) {
    console.warn("Could not auto-open browser:", err.message);
  }
}

function createAppServer() {
  return http.createServer((req, res) => {
    const commonHeaders = {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Access-Control-Allow-Origin": "*"
    };

    const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    let pathname = decodeURIComponent(parsedUrl.pathname);

    if (pathname === "/models/local-manifest.json") {
      const manifest = JSON.stringify(scanLocalModels(), null, 2);
      res.writeHead(200, {
        ...commonHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(manifest);
      return;
    }

    if (pathname === "/") pathname = "/index.html";
    const safePath = path.normalize(path.join(__dirname, pathname));

    if (!safePath.startsWith(__dirname)) {
      res.writeHead(403, commonHeaders);
      res.end("Forbidden");
      return;
    }

    fs.stat(safePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { ...commonHeaders, "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const ext = path.extname(safePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || "application/octet-stream";

      // Support HTTP Range requests (used by Transformers.js v4 `bytes=0-0` metadata probes)
      const rangeHeader = req.headers.range;
      if (rangeHeader && req.method === "GET") {
        const m = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        if (m) {
          const start = parseInt(m[1], 10);
          const end = m[2] ? Math.min(stat.size - 1, parseInt(m[2], 10)) : stat.size - 1;
          if (start >= 0 && start < stat.size && end >= start) {
            res.writeHead(206, {
              ...commonHeaders,
              "Content-Type": contentType,
              "Accept-Ranges": "bytes",
              "Content-Range": `bytes ${start}-${end}/${stat.size}`,
              "Content-Length": end - start + 1
            });
            fs.createReadStream(safePath, { start, end }).pipe(res);
            return;
          }
        }
      }

      res.writeHead(200, {
        ...commonHeaders,
        "Accept-Ranges": "bytes",
        "Content-Type": contentType,
        "Content-Length": stat.size
      });

      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(safePath).pipe(res);
    });
  });
}

function startListening(portIndex = 0) {
  const port = CANDIDATE_PORTS[portIndex] ?? 0;
  const server = createAppServer();

  server.once("error", (err) => {
    if ((err.code === "EADDRINUSE" || err.code === "EACCES") && portIndex + 1 < CANDIDATE_PORTS.length) {
      const nextPort = CANDIDATE_PORTS[portIndex + 1];
      console.log(
        `Port ${port} unavailable (${err.code}), switching to ${nextPort === 0 ? "OS-assigned free port" : "port " + nextPort}...`
      );
      startListening(portIndex + 1);
    } else {
      console.error("Server error:", err);
      process.exit(1);
    }
  });

  server.listen(port, "127.0.0.1", () => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : port;
    const url = `http://localhost:${actualPort}`;
    const found = scanLocalModels();
    console.log(`\n========================================================`);
    console.log(`  TinyASR Offline Translator — Local PC Mode`);
    console.log(`  Open in Browser: ${url}`);
    console.log(`  Multi-Threaded WASM (COOP/COEP): ENABLED`);
    console.log(`  Local Disk Speech Packs: ${found.asr.length} | Local MT Models: ${found.translation.length}`);
    console.log(`  (Keep this window open while using the translator)`);
    console.log(`========================================================\n`);
    if (AUTO_OPEN) {
      openBrowser(url);
    }
  });
}

startListening(0);
