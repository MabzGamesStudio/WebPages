#!/usr/bin/env node
// webTools dev server — static files + write API.
//   GET  /api/dev          → { ok, branch, dirty }
//   POST /api/save-tool    → write tools/<id>/index.html, rebuild, git add/commit/push
//   POST /api/delete-tools → delete tools/<id>/ folders, rebuild, git add/commit/push
// Binds to 127.0.0.1 only. Default port 5502 (PORT env to override); if busy it tries the
// next free port (up to 12). /webTools/... URLs redirect to /... (Live Server style).
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rm, stat } from "node:fs/promises";
import { join, dirname, extname, resolve, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const ROOT = dirname(fileURLToPath(import.meta.url));   // webTools/
const REPO = resolve(ROOT, "..");                       // repository root
const HOST = "127.0.0.1";
const START_PORT = Number(process.env.PORT) || 5502;
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const MAX_BODY = 12 * 1024 * 1024;

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".webp": "image/webp",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
    ".wasm": "application/wasm",
    ".map": "application/json",
};

const git = (...args) => exec("git", args, { cwd: REPO, maxBuffer: 16 * 1024 * 1024 });

// One reported step: { ok, label, detail } — the shape add.html / index.html print.
async function step(label, fn) {
    try {
        const r = await fn();
        const text = typeof r === "string" ? r : [r && r.stdout, r && r.stderr].filter(Boolean).join("\n");
        const lines = String(text).trim().split("\n").filter(Boolean);
        return { ok: true, label, detail: lines[lines.length - 1] || "" };
    } catch (e) {
        const detail = [e.stdout, e.stderr, e.message].filter(Boolean).join(" ").trim().replace(/\s+/g, " ").slice(0, 400);
        return { ok: false, label, detail };
    }
}

function readBody(req) {
    return new Promise((res, rej) => {
        let size = 0;
        const chunks = [];
        req.on("data", (c) => {
            size += c.length;
            if (size > MAX_BODY) { rej(new Error("Body too large")); req.destroy(); return; }
            chunks.push(c);
        });
        req.on("end", () => res(Buffer.concat(chunks).toString("utf8")));
        req.on("error", rej);
    });
}

function sendJSON(res, code, obj) {
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(obj));
}

// Add a TOOL_META block when the AI output lacks one (the build reads it for the manifest).
function withMeta(code, meta) {
    if (/<!--\s*TOOL_META/i.test(code)) return code;
    const block = `<!-- TOOL_META\n${JSON.stringify(meta, null, 2)}\n-->\n`;
    return /<!doctype[^>]*>/i.test(code) ? code.replace(/<!doctype[^>]*>/i, (m) => m + "\n" + block) : block + code;
}

const buildStep = () =>
    step("Rebuild site (node build.js)", () => exec(process.execPath, ["build.js"], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 }));

// git add (stages writes AND deletions) → commit → optional push.
async function gitSteps(message, push) {
    const steps = [];
    steps.push(await step("git add webTools pages/webTools", () => git("add", "-A", "--", "webTools", "pages/webTools")));
    let staged = false;
    try { await git("diff", "--cached", "--quiet"); } catch { staged = true; }   // exit 1 = changes staged
    let committed = false, pushed = false;
    if (!staged) {
        steps.push({ ok: true, label: "git commit", detail: "nothing to commit" });
    } else {
        const c = await step("git commit", () => git("commit", "-m", message));
        steps.push(c);
        committed = c.ok;
        if (push) {
            if (committed) {
                const p = await step("git push", () => git("push"));
                steps.push(p);
                pushed = p.ok;
            } else {
                steps.push({ ok: false, label: "git push", detail: "skipped — commit failed" });
            }
        }
    }
    return { steps, committed, pushed };
}

/* ---------- API ---------- */
async function apiDev(res) {
    let branch = "", dirty = false;
    try { branch = (await git("rev-parse", "--abbrev-ref", "HEAD")).stdout.trim(); } catch { }
    try { dirty = Boolean((await git("status", "--porcelain")).stdout.trim()); } catch { }
    sendJSON(res, 200, { ok: true, branch, dirty });
}

async function apiSaveTool(req, res) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return sendJSON(res, 400, { ok: false, error: "Invalid JSON body" }); }
    const { id, name, description = "", tags = [], code, commitMessage, push = true } = body || {};
    if (!ID_RE.test(String(id || ""))) return sendJSON(res, 400, { ok: false, error: "id must be lowercase letters, digits and dashes" });
    if (!name || !String(code || "").trim()) return sendJSON(res, 400, { ok: false, error: "name and code are required" });

    const steps = [];
    steps.push(await step(`Write tools/${id}/index.html`, async () => {
        const dir = join(ROOT, "tools", id);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, "index.html"), withMeta(String(code), { name, description, tags }), "utf8");
        return "";
    }));
    if (!steps[0].ok) return sendJSON(res, 500, { ok: false, steps, error: steps[0].detail });

    steps.push(await buildStep());
    const g = await gitSteps(commitMessage || `Add ${name}`, Boolean(push));
    steps.push(...g.steps);
    sendJSON(res, 200, { ok: steps.every((s) => s.ok), steps, committed: g.committed, pushed: g.pushed });
}

async function apiDeleteTools(req, res) {
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return sendJSON(res, 400, { ok: false, error: "Invalid JSON body" }); }
    const ids = Array.isArray(body && body.ids) ? body.ids.map(String) : [];
    if (!ids.length || ids.length > 200) return sendJSON(res, 400, { ok: false, error: "ids must be a non-empty array (max 200)" });

    const steps = [];
    const deleted = [];
    for (const id of ids) {
        if (!ID_RE.test(id)) { steps.push({ ok: false, label: `Delete tools/${id}`, detail: "invalid id" }); continue; }
        const dir = join(ROOT, "tools", id);   // ID_RE rules out path traversal
        const s = await step(`Delete tools/${id}/`, async () => {
            const info = await stat(dir);
            if (!info.isDirectory()) throw new Error("not a tool folder");
            await rm(dir, { recursive: true, force: true });
            return "";
        });
        steps.push(s);
        if (s.ok) deleted.push(id);
    }

    if (!deleted.length) return sendJSON(res, 200, { ok: false, steps, committed: false, pushed: false, deleted });

    steps.push(await buildStep());   // regenerates tools-manifest.json without the deleted tools
    const msg = (body && body.commitMessage) ||
        `Remove ${deleted.length} tool${deleted.length === 1 ? "" : "s"}: ${deleted.slice(0, 5).join(", ")}${deleted.length > 5 ? ", …" : ""}`;
    const g = await gitSteps(msg, !body || body.push !== false);
    steps.push(...g.steps);
    sendJSON(res, 200, { ok: steps.every((s) => s.ok), steps, committed: g.committed, pushed: g.pushed, deleted });
}

/* ---------- static files + routing ---------- */
async function handler(req, res) {
    try {
        const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
        const pathname = decodeURIComponent(url.pathname);

        if (pathname === "/webTools" || pathname.startsWith("/webTools/")) {
            res.writeHead(302, { Location: (pathname.slice("/webTools".length) || "/") + url.search });
            return res.end();
        }

        if (pathname === "/api/dev" && req.method === "GET") return apiDev(res);
        if (pathname === "/api/save-tool" && req.method === "POST") return apiSaveTool(req, res);
        if (pathname === "/api/delete-tools" && req.method === "POST") return apiDeleteTools(req, res);
        if (pathname.startsWith("/api/")) return sendJSON(res, 404, { ok: false, error: "Unknown API endpoint" });
        if (req.method !== "GET" && req.method !== "HEAD") return sendJSON(res, 405, { ok: false, error: "Method not allowed" });

        const rel = normalize(pathname).replace(/^[/\\]+/, "");
        let file = join(ROOT, rel);
        if (file !== ROOT && !file.startsWith(ROOT + sep)) return sendJSON(res, 403, { ok: false, error: "Forbidden" });
        let info = await stat(file).catch(() => null);
        if (info && info.isDirectory()) { file = join(file, "index.html"); info = await stat(file).catch(() => null); }
        if (!info || !info.isFile()) {
            res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
            return res.end(`Not found: ${pathname}`);
        }
        const data = await readFile(file);
        res.writeHead(200, {
            "content-type": MIME[extname(file).toLowerCase()] || "application/octet-stream",
            "cache-control": "no-store",
            "content-length": data.length,
        });
        res.end(req.method === "HEAD" ? undefined : data);
    } catch (e) {
        console.error(e);
        if (!res.headersSent) sendJSON(res, 500, { ok: false, error: String((e && e.message) || e) });
        else res.end();
    }
}

function listen(port, attempt = 0) {
    const server = createServer(handler);
    server.on("error", (e) => {
        if (e.code === "EADDRINUSE" && attempt < 12) {
            console.warn(`port ${port} busy, trying ${port + 1}…`);
            listen(port + 1, attempt + 1);
        } else {
            console.error(e);
            process.exit(1);
        }
    });
    server.listen(port, HOST, () => {
        console.log(`webTools dev server → http://${HOST}:${port}/`);
        console.log("write API on: /api/dev · /api/save-tool · /api/delete-tools");
    });
}
listen(START_PORT);