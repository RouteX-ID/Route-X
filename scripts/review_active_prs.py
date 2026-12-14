#!/usr/bin/env python3

import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request


OWNER_REPO = "RouteX-ID/Route-X"
MAX_DIFF_CHARS = 180_000
MAX_COMMENTS = 12


def run(args, *, capture=True):
    return subprocess.run(
        args,
        check=True,
        text=True,
        capture_output=capture,
    ).stdout.strip()


def gh_api(method, path, payload=None):
    args = ["gh", "api", "--method", method, path]
    if payload is not None:
        args.extend(["--input", "-"])
        proc = subprocess.run(
            args,
            input=json.dumps(payload),
            text=True,
            capture_output=True,
        )
        if proc.returncode != 0:
            raise RuntimeError(proc.stderr.strip())
        return json.loads(proc.stdout or "{}")
    return json.loads(run(args) or "{}")


def open_prs():
    number = os.environ.get("PR_NUMBER", "").strip()
    if number:
        return [int(number)]
    rows = run(
        [
            "gh",
            "pr",
            "list",
            "--repo",
            OWNER_REPO,
            "--state",
            "open",
            "--draft",
            "exclude",
            "--json",
            "number",
        ]
    )
    return [int(row["number"]) for row in json.loads(rows)]


def pr_context(number):
    pr = gh_api("GET", f"/repos/{OWNER_REPO}/pulls/{number}")
    diff = run(["gh", "pr", "diff", str(number), "--repo", OWNER_REPO])
    comments = gh_api(
        "GET",
        f"/repos/{OWNER_REPO}/issues/{number}/comments?per_page=100",
    )
    reviews = gh_api(
        "GET",
        f"/repos/{OWNER_REPO}/pulls/{number}/comments?per_page=100",
    )
    marker = f"<!-- routex-ai-pr-review:{pr['head']['sha']} -->"
    return pr, diff, comments, reviews, marker


def already_reviewed(comments, marker):
    return any(marker in (comment.get("body") or "") for comment in comments)


def changed_lines(diff):
    result = {}
    path = None
    new_line = 0
    for line in diff.splitlines():
        if line.startswith("+++ b/"):
            path = line[6:]
            result.setdefault(path, set())
        elif line.startswith("@@"):
            try:
                part = line.split("+", 1)[1].split(" ", 1)[0]
                new_line = int(part.split(",", 1)[0])
            except (IndexError, ValueError):
                new_line = 0
        elif path and line.startswith("+") and not line.startswith("+++"):
            result[path].add(new_line)
            new_line += 1
        elif path and line.startswith("-") and not line.startswith("---"):
            continue
        elif path:
            new_line += 1
    return result


def http_json(url, headers, payload):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.loads(response.read().decode("utf-8"))


def ask_openai(key, model, prompt):
    result = http_json(
        "https://api.openai.com/v1/chat/completions",
        {"Authorization": f"Bearer {key}"},
        {
            "model": model,
            "temperature": 0,
            "messages": [
                {
                    "role": "system",
                    "content": "Anda reviewer rekayasa perangkat lunak. Tugas hanya membaca dan memberi review; jangan mengusulkan eksekusi patch atau mutasi repository.",
                },
                {"role": "user", "content": prompt},
            ],
            "response_format": {"type": "json_object"},
        },
    )
    return parse_review_json(result["choices"][0]["message"]["content"])


def ask_anthropic(key, model, prompt):
    result = http_json(
        "https://api.anthropic.com/v1/messages",
        {
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
        },
        {
            "model": model,
            "max_tokens": 4096,
            "temperature": 0,
            "system": "Anda reviewer rekayasa perangkat lunak. Tugas hanya membaca dan memberi review; jangan mengusulkan eksekusi patch atau mutasi repository.",
            "messages": [{"role": "user", "content": prompt}],
        },
    )
    return parse_review_json(result["content"][0]["text"])


def parse_review_json(text):
    text = text.strip()
    if text.startswith("```"):
        match = re.search(r"```(?:json)?\s*(.*?)```", text, flags=re.DOTALL | re.IGNORECASE)
        if match:
            text = match.group(1).strip()
    return json.loads(text)


def build_prompt(pr, diff, comments, reviews):
    recent_comments = [
        f"{item.get('user', {}).get('login', 'unknown')}: {item.get('body', '')}"
        for item in (comments[-20:] + reviews[-20:])
        if item.get("body")
    ]
    return (
        "Review PR ini dengan sikap skeptis dan kolaboratif. "
        "Debatkan hanya temuan teknis yang didukung bukti dari diff; "
        "jangan menganggap temuan lain benar hanya karena sudah dikomentari orang lain.\n\n"
        f"Titel: {pr.get('title', '')}\n"
        f"Deskripsi: {pr.get('body') or '(kosong)'}\n"
        "Komentar/review sebelumnya:\n"
        + ("\n".join(recent_comments) if recent_comments else "(belum ada)")
        + "\n\nDiff:\n```diff\n"
        + diff[:MAX_DIFF_CHARS]
        + "\n```\n\n"
        "Balas JSON dengan bentuk:\n"
        '{"summary":"ringkasan singkat","findings":[{"path":"path","line":123,"severity":"high|medium|low","body":"temuan dan alasan"}]}\n'
        "Gunakan line pada garis yang ditambahkan atau diubah. Jangan sertakan finding spekulatif."
    )


def ask_provider(prompt):
    openai_key = os.environ.get("ROUTEX_OPENAI_API_KEY", "").strip()
    if openai_key:
        try:
            return ask_openai(
                openai_key,
                os.environ.get("OPENAI_MODEL", "gpt-4.1-mini"),
                prompt,
            )
        except Exception as exc:
            print(f"OpenAI gagal, fallback Anthropic: {exc}", file=sys.stderr)

    anthropic_key = os.environ.get("ROUTEX_ANTHROPIC_API_KEY", "").strip()
    if anthropic_key:
        return ask_anthropic(
            anthropic_key,
            os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-4-5"),
            prompt,
        )
    raise RuntimeError(
        "secret ROUTEX_OPENAI_API_KEY atau ROUTEX_ANTHROPIC_API_KEY belum tersedia"
    )


def post_review(number, marker, sha, pr, diff, review):
    valid_lines = changed_lines(diff)
    findings = []
    for finding in review.get("findings", [])[:MAX_COMMENTS]:
        path = str(finding.get("path", "")).strip()
        line = finding.get("line")
        body = str(finding.get("body", "")).strip()
        severity = str(finding.get("severity", "medium")).strip().lower()
        if severity not in {"high", "medium", "low"}:
            severity = "medium"
        if path not in valid_lines or not isinstance(line, int) or line not in valid_lines[path]:
            continue
        findings.append(
            {
                "path": path,
                "line": line,
                "side": "RIGHT",
                "body": f"**{severity.upper()}** — {body}",
            }
        )

    summary = str(review.get("summary", "Review AI selesai")).strip()
    summary_body = (
        f"{marker}\n"
        f"## Review Route-X AI\n\n"
        f"{summary}\n\n"
        f"_Ditinjau pada commit `{sha}`. Hanya review; tidak ada perubahan, eksekusi, "
        "approval, atau merge yang dilakukan._"
    )

    if findings:
        gh_api(
            "POST",
            f"/repos/{OWNER_REPO}/pulls/{number}/reviews",
            {
                "commit_id": sha,
                "body": summary_body,
                "event": "COMMENT",
                "comments": findings,
            },
        )
    else:
        gh_api(
            "POST",
            f"/repos/{OWNER_REPO}/issues/{number}/comments",
            {"body": summary_body},
        )


def main():
    for number in open_prs():
        try:
            pr, diff, comments, reviews, marker = pr_context(number)
            sha = pr["head"]["sha"]
            if already_reviewed(comments, marker):
                print(f"PR #{number}: sudah direview pada {sha}")
                continue
            review = ask_provider(build_prompt(pr, diff, comments, reviews))
            post_review(number, marker, sha, pr, diff, review)
            print(f"PR #{number}: review diposting pada {sha}")
        except urllib.error.HTTPError as exc:
            print(f"PR #{number}: provider/API gagal: HTTP {exc.code}", file=sys.stderr)
        except Exception as exc:
            print(f"PR #{number}: gagal: {exc}", file=sys.stderr)


if __name__ == "__main__":
    main()
