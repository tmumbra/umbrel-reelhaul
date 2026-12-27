"""Looks once a week whether a program that Reelhaul uses, or umbrelOS, has a newer version. What is
new goes into one issue on GitHub, and GitHub sends a mail about it. Nothing is updated by itself.

It runs at GitHub, never on somebody's Umbrel or Mac. Without a token it only prints.
"""

import json
import os
import pathlib
import re
import urllib.request

API = "https://api.github.com/"
LIST = pathlib.Path(__file__).resolve().parent.parent / "credits.json"
TITLE = "New versions to look at"


def ask(path, body=None, method=None):
    """One question to GitHub."""
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "version-check"}
    if os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(API + path, data, headers, method=method)
    with urllib.request.urlopen(request, timeout=30) as answer:
        return json.load(answer)


def numbers(version):
    """(4, 1, 5) for v4.1.5 or n4.1.5, or nothing for a test version."""
    found = re.fullmatch(r"[a-z]?(\d+(?:\.\d+)+)", version)
    return tuple(map(int, found[1].split("."))) if found else ()


def newest(entry):
    """The highest version of its tags. Python stays in the line it is in, like 3.13."""
    tags = ask("repos/%s/tags?per_page=100" % entry["repo"])
    if entry["name"] == "Python":
        line = "v" + entry["version"].rpartition(".")[0] + "."
        found = ask("repos/%s/git/matching-refs/tags/%s" % (entry["repo"], line))
        tags = [{"name": each["ref"].rpartition("/")[2]} for each in found]
    versions = [numbers(tag["name"]) for tag in tags]
    return max(versions, default=())


def look(credits):
    """(one line for each newer version, one line for each program that could not be asked)."""
    news, silent = [], []
    for entry in credits["systems"] + credits["programs"]:
        if "repo" not in entry:
            continue
        try:
            found = newest(entry)
        except OSError as problem:
            silent.append("- %s could not be checked: %s" % (entry["name"], problem))
            continue
        if found > numbers(entry["version"]):
            there = "https://github.com/%s/releases" % entry["repo"]
            version = ".".join(map(str, found))
            row = (entry["name"], entry["version"], version, there)
            news.append("- **%s**: %s is in use, %s is out. [What changed](%s)" % row)
    return news, silent


def tell(text):
    """One open issue at a time. A comment is added only when something changed."""
    home = "repos/%s/issues" % os.environ["GITHUB_REPOSITORY"]
    for issue in ask(home + "?state=open&per_page=100"):
        if issue["title"] == TITLE:
            if issue["body"] != text:
                number = "%s/%d" % (home, issue["number"])
                ask(number, {"body": text}, "PATCH")
                ask(number + "/comments", {"body": text})
            return
    owner = os.environ["GITHUB_REPOSITORY"].partition("/")[0]
    ask(home, {"title": TITLE, "body": text, "assignees": [owner]})


def main():
    news, silent = look(json.loads(LIST.read_text()))
    text = "\n".join(news + silent)
    print(text or "Everything is up to date.")
    if text and os.environ.get("GITHUB_TOKEN"):
        tell(text)


if __name__ == "__main__":
    main()
