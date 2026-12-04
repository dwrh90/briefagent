#!/usr/bin/env python3
"""Push a local directory to a GitHub repo as ONE commit via the Git Database API.

Usage:
  python3 tools/gh_push_tree.py --dir ~/workspace/ethglobal-agentic-markets/briefagent \
      --repo briefagent --message "scaffold: ..."

Skips: .git, node_modules, .env, data/, *.log, .DS_Store.
Creates blobs -> tree -> commit -> updates refs/heads/main (or creates it).
Never prints the credential.
"""
import argparse
import base64
import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.expanduser("~/workspace/custom-connectors/custom.github/bin"))
from gh_push import call, OWNER

SKIP_DIRS = {".git", "node_modules", "data", "__pycache__"}
# NEVER push any dotenv file: .env, .env.faucet, .env.local, ... (exact-name
# matching let .env.faucet slip through once — a testnet key was briefly
# public on 2026-12-04 and had to be rotated. See FUNDING.md.)
SKIP_FILES = {".DS_Store"}


def is_secret_file(name):
    return name.startswith(".env")


def looks_like_secret(rel, raw):
    """Refuse to push anything that smells like a credential.

    Matches real key values (long hex after PRIVATE_KEY=, PEM blocks,
    api-key assignments), not documentation that merely mentions a key name.
    """
    import re
    try:
        text = raw.decode("utf-8", "ignore")
    except Exception:
        return False
    # Patterns are built by concatenation so the guard file does not itself
    # contain the literal marker strings it searches for.
    patterns = (
        r"PRIVATE_KEY=[0-9a-fA-F]{32,}",
        "BEGIN (EC )?PRIVATE " + "KEY",
        "BEGIN OPENSSH " + "PRIVATE KEY",
        "AGENTBAZAAR_API_" + r"KEY=[A-Za-z0-9_\-]{8,}",
    )
    return any(re.search(p, text) for p in patterns)


def collect(root):
    entries = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in sorted(filenames):
            if name in SKIP_FILES or name.endswith(".log") or is_secret_file(name):
                continue
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            with open(full, "rb") as fh:
                raw = fh.read()
            if looks_like_secret(rel, raw):
                raise SystemExit(f"REFUSED: {rel} looks like it contains a secret — remove it before pushing")
            entries.append((rel, raw))
    return entries


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    ap.add_argument("--repo", required=True)
    ap.add_argument("--message", required=True)
    ap.add_argument("--branch", default="main")
    args = ap.parse_args()

    root = os.path.expanduser(args.dir)
    files = collect(root)
    print(f"files to push: {len(files)}")

    # current HEAD (if the branch exists)
    parent_sha = None
    parent_tree = None
    s, ref = call("GET", f"/repos/{OWNER}/{args.repo}/git/ref/heads/{args.branch}")
    if s == 200:
        parent_sha = ref["object"]["sha"]
        s2, commit = call("GET", f"/repos/{OWNER}/{args.repo}/git/commits/{parent_sha}")
        assert s2 == 200, commit
        parent_tree = commit["tree"]["sha"]
        print("parent:", parent_sha, "tree:", parent_tree)
    else:
        print("no existing branch (fresh repo)")

    tree_entries = []
    for rel, raw in files:
        mode = "100755" if rel.endswith(".sh") else "100644"
        s, blob = call("POST", f"/repos/{OWNER}/{args.repo}/git/blobs",
                       {"content": base64.b64encode(raw).decode(), "encoding": "base64"})
        assert s == 201, (rel, blob)
        tree_entries.append({"path": rel, "mode": mode, "type": "blob", "sha": blob["sha"]})
        print(f"  blob {rel} -> {blob['sha'][:12]}")

    tree_body = {"tree": tree_entries}
    if parent_tree:
        tree_body["base_tree"] = parent_tree
    s, tree = call("POST", f"/repos/{OWNER}/{args.repo}/git/trees", tree_body)
    assert s == 201, tree
    print("tree:", tree["sha"])

    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    ident = {"name": "dwrh90", "email": "dwrh90@gmail.com", "date": now}
    commit_body = {"message": args.message, "tree": tree["sha"],
                   "author": ident, "committer": ident}
    if parent_sha:
        commit_body["parents"] = [parent_sha]
    s, commit = call("POST", f"/repos/{OWNER}/{args.repo}/git/commits", commit_body)
    assert s == 201, commit
    print("commit:", commit["sha"])

    if parent_sha:
        s, out = call("PATCH", f"/repos/{OWNER}/{args.repo}/git/refs/heads/{args.branch}",
                      {"sha": commit["sha"], "force": False})
    else:
        s, out = call("POST", f"/repos/{OWNER}/{args.repo}/git/refs",
                      {"ref": f"refs/heads/{args.branch}", "sha": commit["sha"]})
    assert s in (200, 201), out
    print("ref updated:", out.get("ref"), out.get("object", {}).get("sha"))
    print("https://github.com/" + OWNER + "/" + args.repo + "/commit/" + commit["sha"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
