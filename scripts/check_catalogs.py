#!/usr/bin/env python3
"""Fail when the Claude/Copilot catalog and the Codex catalog disagree.

    python3 scripts/check_catalogs.py              # offline: structure + pins
    python3 scripts/check_catalogs.py --manifests  # also read each pinned manifest (needs `gh`)

Entries are paired by source (repo + path), not by name: Codex refuses a plugin
whose catalog name differs from the name in its manifest, while Claude Code and
Copilot CLI accept it, so one plugin may carry a different name in each catalog.
Standard library only.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLAUDE = ".claude-plugin/marketplace.json"
CODEX = ".agents/plugins/marketplace.json"
SHA = re.compile(r"[0-9a-f]{40}")


GITHUB_URL = re.compile(r"(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)(.+)", re.IGNORECASE)
PATH = re.compile(r"(?!\.{1,2}(/|$))[A-Za-z0-9._-]+(/(?!\.{1,2}(/|$))[A-Za-z0-9._-]+)*")
REPO = re.compile(r"[a-z0-9_-]+/(?!\.{1,2}$)[a-z0-9._-]+")


def repository(src, field):
    """Lower-case owner/repo on github.com that `repo` or `url` of a source names."""
    name = str(src.get(field, "")).strip().rstrip("/")
    if field == "url":
        url = GITHUB_URL.fullmatch(name)
        if url:
            name = url.group(1).removesuffix(".git")
        elif src["source"] != "git-subdir":  # only git-subdir takes owner/repo here
            name = ""
    if not REPO.fullmatch(name.lower()):
        raise ValueError(f"{field} {src.get(field)!r} does not name a github.com repository")
    return name.lower()


def target(src, plugin_root=""):
    """(repo, path) a source points at; repo is None for a plugin in this repo.

    Reads the fields that Claude Code and Codex read: `repo` for a `github` source,
    `url` for `url` and `git-subdir`, and `path` for `git-subdir` alone. They ignore
    any other field without a message, so one that says something else is refused.
    Raises ValueError for a source that admission cannot verify.
    https://code.claude.com/docs/en/plugins/marketplace-reference#plugin-sources
    """
    if isinstance(src, str):
        if not src.startswith("./") and plugin_root:  # bare name, resolved against metadata.pluginRoot
            src = f"{plugin_root.strip('/')}/{src}"
        return None, src.removeprefix("./").strip("/")
    kind = src.get("source")
    path = str(src.get("path") or "").removeprefix("./").strip("/")
    if kind == "local":
        return None, path
    if kind not in ("github", "url", "git-subdir"):
        raise ValueError(f"source type {kind!r} cannot be verified; use github, url or git-subdir")
    used, other = ("repo", "url") if kind == "github" else ("url", "repo")
    repo = repository(src, used)
    if other in src and repository(src, other) != repo:
        raise ValueError(f"repo {src['repo']!r} and url {src['url']!r} do not name the same repository")
    if "subdir" in src or (kind != "git-subdir" and "path" in src):
        raise ValueError(f"a {kind} source does not use {'subdir' if 'subdir' in src else 'path'}; "
                         "name the directory in the path of a git-subdir source")
    path = "" if path == "." else path
    if path and not PATH.fullmatch(path):  # it becomes part of a URL
        raise ValueError(f"path {src['path']!r} is not a plain directory path")
    return repo, path


def pin(src):
    return (src.get("ref"), src.get("sha")) if isinstance(src, dict) else (None, None)


def manifest_name(src):
    repo, path = target(src)
    rel = (path + "/" if path else "") + ".claude-plugin/plugin.json"
    if repo is None:
        return json.loads((ROOT / rel).read_text(encoding="utf-8")).get("name")
    out = subprocess.run(
        ["gh", "api", "-H", "Accept: application/vnd.github.raw+json",
         f"repos/{repo}/contents/{rel}?ref={src['sha']}"],
        check=True, capture_output=True, text=True).stdout
    return json.loads(out).get("name")


def check(claude, codex, manifests=False):
    errs = []
    if claude.get("name") != codex.get("name"):
        errs.append(f"marketplace names differ: {claude.get('name')!r} vs {codex.get('name')!r}")
    by_target = []
    for rel, cat in ((CLAUDE, claude), (CODEX, codex)):
        seen = {}
        for p in cat.get("plugins", []):
            try:
                t = target(p["source"], cat.get("metadata", {}).get("pluginRoot", ""))
            except ValueError as e:
                errs.append(f"{rel}: {p['name']!r}: {e}")
                continue
            if t in seen:
                errs.append(f"{rel}: {p['name']!r} and {seen[t]['name']!r} point at the same plugin")
            seen[t] = p
        by_target.append(seen)
    a, b = by_target
    for t in a.keys() - b.keys():
        errs.append(f"{a[t]['name']!r} is in {CLAUDE} but not in {CODEX}")
    for t in b.keys() - a.keys():
        errs.append(f"{b[t]['name']!r} is in {CODEX} but not in {CLAUDE}")
    for t in a.keys() & b.keys():
        if pin(a[t]["source"]) != pin(b[t]["source"]):
            errs.append(f"{a[t]['name']!r} is pinned differently: {pin(a[t]['source'])} vs {pin(b[t]['source'])}")
    for p in codex.get("plugins", []):
        name, src = p["name"], p["source"]
        kind = src.get("source") if isinstance(src, dict) else None
        if kind not in ("url", "git-subdir", "local"):
            errs.append(f"{CODEX}: {name!r} has source type {kind!r}; Codex needs url, git-subdir or local")
            continue
        if kind != "local" and not SHA.fullmatch(str(src.get("sha", ""))):
            errs.append(f"{CODEX}: {name!r} is not pinned to a 40-char sha")
            continue
        if not p.get("category") or not {"installation", "authentication"} <= p.get("policy", {}).keys():
            errs.append(f"{CODEX}: {name!r} needs category, policy.installation and policy.authentication")
        if manifests:
            try:
                got = manifest_name(src)
            except (subprocess.CalledProcessError, OSError, ValueError) as e:
                errs.append(f"{CODEX}: {name!r}: cannot read its plugin manifest: {getattr(e, 'stderr', '') or e}")
                continue
            if got != name:
                errs.append(f"{CODEX}: {name!r} must be named {got!r}, as in its manifest, or Codex refuses to install it")
    return errs


def main():
    claude, codex = (json.loads((ROOT / f).read_text(encoding="utf-8")) for f in (CLAUDE, CODEX))
    errs = check(claude, codex, "--manifests" in sys.argv[1:])
    for e in errs:
        print(f"::error::{e}")
    if not errs:
        print(f"catalogs agree: {len(codex['plugins'])} plugin(s)")
    return bool(errs)


if __name__ == "__main__":
    sys.exit(main())
