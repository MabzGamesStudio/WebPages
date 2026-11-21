#!/usr/bin/env node
// Local development server for webTools.
//
// Besides serving the site (so `npm run dev` works exactly like a static host), it accepts
// two write endpoints used by add.html's "Save to the website" section:
//
//   GET  /api/dev        -> { ok, branch, dirty, lastCommit }        (is writing available?)
//   POST /api/save-tool  -> writes tools/<id>/index.html, runs the build, then
//                           `git add webTools pages/webTools`, `git commit`, and optionally
//                           `git push` (all relative to the repository root).
//
// It binds to 127.0.0.1 only: this server can run git, so it must never be exposed.
import http from "node:http";
import { readFile, writeFile, mkdir, stat, readdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const REPO = resolve(ROOT, "..");
// 5501 is VS Code Live Server's port (see .vscode/settings.json), so default to 5502 to
// avoid the two servers fighting over the same port. PORT still overrides.
const PORT = Number(process.env.PORT || 5502);
const HOST = "127.0.0.1";
const MAX_BODY = 8 * 1024 * 1024;

const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
};

function run(command, args, cwd) {
    return new Promise((resolveRun) => {
        execFile(command, args, { cwd, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
            resolveRun({
                ok: !error,
                stdout: String(stdout || "").trim(),
                stderr: String(stderr || "").trim(),
                error: error ? String(error.message || error) : undefined,
            });
        });
    });
}

async function git(args) {
    return run("git", args, REPO);
}

const slug = (text) =>
    String(text || "")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48);

function json(res, status, body) {
    const text = JSON.stringify(body);
    res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "content-length": Buffer.byteLength(text),
    });
    res.end(text);
}

function readBody(req) {
    return new Promise((resolveBody, rejectBody) => {
        let size = 0;
        const chunks = [];
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY) {
                rejectBody(new Error("Body too large"));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            try {
                resolveBody(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
            } catch {
                rejectBody(new Error("Body is not valid JSON"));
            }
        });
        req.on("error", rejectBody);
    });
}

/** A tool file: the AI's HTML with a TOOL_META block the build reads. */
function toolFile({ id, name, description, tags, code }) {
    const meta = { id, name, description, tags };
    const comment = `<!-- TOOL_META\n${JSON.stringify(meta, null, 2)}\n-->`;
    let html = String(code || "");
    if (/<!--\s*TOOL_META/i.test(html)) return { html, replaced: false };
    // Put the metadata inside <head> when the code is a full document; otherwise wrap the
    // fragment into a document first (the build and the runner accept both).
    if (/<\/head>/i.test(html)) {
        html = html.replace(/<\/head>/i, `${comment}\n</head>`);
    } else if (/<!doctype|<html[\s>]/i.test(html)) {
        html = html.replace(/<head([^>]*)>/i, `<head$1>\n${comment}`).replace(/<body([^>]*)>/i, `<body$1>\n${comment}`);
        if (!/<!--\s*TOOL_META/i.test(html)) html = `${comment}\n${html}`;
    } else {
        html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n${comment}\n</head><body>${html}</body></html>`;
    }
    return { html, replaced: true };
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

    if (url.pathname === "/api/dev" && req.method === "GET") {
        const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
        const status = await git(["status", "--porcelain", "--", "webTools", "pages/webTools"]);
        const last = await git(["log", "-1", "--pretty=%h %s"]);
        return json(res, 200, {
            ok: true,
            branch: branch.ok ? branch.stdout : "",
            dirty: Boolean(status.ok && status.stdout),
            lastCommit: last.ok ? last.stdout : "",
        });
    }

    if (url.pathname === "/api/save-tool" && req.method === "POST") {
        let body;
        try {
            body = await readBody(req);
        } catch (error) {
            return json(res, 400, { ok: false, error: error.message });
        }
        const id = slug(body.id || body.name);
        if (!id) return json(res, 400, { ok: false, error: "The tool needs a folder id" });
        const name = String(body.name || "").trim().slice(0, 120);
        if (!name) return json(res, 400, { ok: false, error: "The tool needs a name" });
        if (!String(body.code || "").trim()) return json(res, 400, { ok: false, error: "There is no code to save" });

        const steps = [];
        const toolDir = join(ROOT, "tools", id);
        // Never write outside tools/: the id is a slug, but check the resolved path anyway.
        if (!resolve(toolDir).startsWith(join(ROOT, "tools") + sep)) {
            return json(res, 400, { ok: false, error: "Bad tool id" });
        }
        try {
            await mkdir(toolDir, { recursive: true });
            const file = toolFile({ id, name, description: String(body.description || ""), tags: Array.isArray(body.tags) ? body.tags : [], code: body.code });
            await writeFile(join(toolDir, "index.html"), file.html, "utf8");
            steps.push({ ok: true, label: `wrote tools/${id}/index.html`, detail: file.replaced ? "added the TOOL_META block" : "" });
        } catch (error) {
            steps.push({ ok: false, label: "write tools file", detail: error.message });
            return json(res, 500, { ok: false, steps, error: "Could not write the tool file" });
        }

        // Rebuild the publishable site (pages/webTools + tools-manifest.json).
        const build = await run(process.execPath, ["build.js"], ROOT);
        steps.push({ ok: build.ok, label: "npm run build (pages/webTools)", detail: build.ok ? "" : (build.stderr || build.error) });
        if (!build.ok) return json(res, 500, { ok: false, steps, error: "The build failed" });

        // Stage only the site paths: other local changes stay untouched.
        const add = await git(["add", "--", "webTools", "pages/webTools"]);
        steps.push({ ok: add.ok, label: "git add webTools pages/webTools", detail: add.ok ? "" : (add.stderr || add.error) });
        if (!add.ok) return json(res, 500, { ok: false, steps, error: "git add failed" });

        let committed = false;
        let pushed = false;
        const message = String(body.commitMessage || `Add ${name}`).trim().slice(0, 200);
        const staged = await git(["diff", "--cached", "--quiet", "--", "webTools", "pages/webTools"]);
        if (body.commit === false) {
            steps.push({ ok: true, label: "written and built (commit skipped)", detail: "commit: false" });
        } else if (!staged.ok) {
            const commit = await git(["commit", "-m", message, "--", "webTools", "pages/webTools"]);
            committed = commit.ok;
            steps.push({ ok: commit.ok, label: `git commit -m "${message}"`, detail: commit.ok ? (commit.stdout.split("\n")[0] || "") : (commit.stderr || commit.error) });
        } else {
            steps.push({ ok: true, label: "nothing new to commit", detail: "the tool was already committed" });
        }

        if (body.push !== false && committed) {
            const push = await git(["push"]);
            pushed = push.ok;
            steps.push({ ok: push.ok, label: "git push", detail: push.ok ? "" : (push.stderr || push.error) });
        }

        const ok = committed || !steps.some((step) => !step.ok);
        return json(res, 200, { ok, steps, committed, pushed, id });
    }

    // Static site.
    let pathname;
    try {
        pathname = decodeURIComponent(url.pathname);
    } catch {
        res.writeHead(400).end("Bad path");
        return;
    }
    // Tolerate URLs that include the folder name. VS Code Live Server serves the repository
    // root, so its URLs look like /webTools/index.html; this server serves webTools/ as its
    // root. Redirect /webTools/... -> /... so both URL styles work.
    if (pathname === "/webTools" || pathname.startsWith("/webTools/")) {
        const rest = pathname.slice("/webTools".length) || "/";
        res.writeHead(302, { location: rest + url.search });
        return res.end();
    }
    if (pathname === "/") pathname = "/index.html";
    const file = normalize(join(ROOT, pathname));
    if (!file.startsWith(ROOT + sep) && file !== ROOT) {
        res.writeHead(403).end("Forbidden");
        return;
    }
    try {
        const info = await stat(file);
        if (info.isDirectory()) {
            const index = join(file, "index.html");
            const data = await readFile(index);
            res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" }).end(data);
            return;
        }
        const data = await readFile(file);
        res.writeHead(200, {
            "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream",
            "cache-control": "no-store",
        }).end(data);
    } catch {
        res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(
            `<!doctype html><meta charset="utf-8"><title>Not found</title><p>Not found: ${pathname.replace(/[<>&]/g, "")}</p>`
        );
    }
});

/** Listen on PORT, falling back to the next free port when it is already taken. */
function listen(port, remaining = 12) {
    return new Promise((resolveListen, rejectListen) => {
        const onError = (error) => {
            server.removeListener("listening", onListening);
            if (error.code === "EADDRINUSE" && remaining > 0) {
                console.log(`  port ${port} is in use, trying ${port + 1}…`);
                resolveListen(listen(port + 1, remaining - 1));
                return;
            }
            rejectListen(error);
        };
        const onListening = () => {
            server.removeListener("error", onError);
            resolveListen(port);
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, HOST);
    });
}

listen(PORT)
    .then((actualPort) => {
        console.log(`webTools dev server: http://${HOST}:${actualPort}/`);
        console.log(`  write/commit/push enabled (repo: ${REPO})`);
        console.log("  add.html shows “Save to the website” only when served by this server.");
        console.log("  tip: /webTools/… URLs redirect to the matching page.");
    })
    .catch((error) => {
        console.error(`webTools dev server could not start: ${error.message}`);
        process.exit(1);
    });
