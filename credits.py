"""Writes the credits everywhere they are shown, from the one list in credits.json. Run it after a
change there: python3 credits.py
"""

import json
import pathlib
import textwrap

HERE = pathlib.Path(__file__).parent
PAGE = HERE / "reelhaul-app/hooks/app/page"
TV = HERE / "tv/Reelhaul"
TEXTS = PAGE / "licences"
PLACES = {"umbrel": "On Umbrel", "mac": "In the Mac app", "tv": "In the Apple TV app"}
SHOWN = ("name", "by", "does", "licence", "text", "link", "in")


def rows(entries):
    return [{key: entry[key] for key in SHOWN if key in entry} for entry in entries]


def for_the_page(credits):
    """A module for the pages of Reelhaul."""
    lines = ["// Made by credits.py from credits.json. Change it there.", "export const STORY = ["]
    for part in credits["story"]:
        pieces = textwrap.wrap(part, 90, drop_whitespace=False, break_on_hyphens=False)
        lines.append("  %s," % " +\n    ".join(json.dumps(p, ensure_ascii=False) for p in pieces))
    lines += ["];", "export const CAST = ["]
    for entry in credits["cast"]:
        lines.append("  {job: %s, who: %s}," % (json.dumps(entry["job"]), json.dumps(entry["who"])))
    lines.append("];")
    for name in ("programs", "sources"):
        lines.append("export const %s = [" % name.upper())
        for entry in rows(credits[name]):
            lines.append("  {")
            for key, value in entry.items():
                lines.append("    %s: %s," % (key, json.dumps(value, ensure_ascii=False)))
            lines.append("  },")
        lines.append("];")
    return "\n".join(lines).replace('"', "'").replace("Apple's", "Apple’s") + "\n"


def for_the_tv(credits):
    """The list for the Apple TV, with the texts of the licences in it."""
    programs = [entry for entry in rows(credits["programs"]) if "tv" in entry["in"]]
    names = sorted({name for entry in programs for name in entry["text"].split()})
    texts = {name: (TEXTS / name).read_text() for name in names}
    everything = {key: credits[key] for key in ("story", "cast")}
    everything |= {"programs": programs, "sources": rows(credits["sources"]), "texts": texts}
    return json.dumps(everything, ensure_ascii=False, indent=1) + "\n"


def for_the_reader(credits):
    """THIRD-PARTY.md."""
    parts = [
        "# Third-party software",
        "Reelhaul uses the programs below, unchanged unless their own page says otherwise. Each one "
        "keeps its own licence, and the licence of Reelhaul takes nothing away from it. The full "
        "texts are in [the licences folder](reelhaul-app/hooks/app/page/licences).",
    ]
    for place, title in PLACES.items():
        parts.append("## " + title)
        chosen = [entry for entry in credits["programs"] if place in entry["in"]]
        parts.append(table(chosen))
    parts.append("The versions and the build steps of the programs in the Mac app are in "
                 "[mac/tools.sh](mac/tools.sh) and [mac/ffmpeg.sh](mac/ffmpeg.sh).")
    parts.append("## Information")
    parts.append(table(credits["sources"]))
    return "\n\n".join(parts) + "\n"


def table(entries):
    lines = ["| Name | Purpose | Made by | Licence |", "| --- | --- | --- | --- |"]
    for entry in entries:
        lines.append("| [%(name)s](%(link)s) | %(does)s | %(by)s | %(licence)s |" % entry)
    return "\n".join(lines)


def files():
    """Every file that is made here, with what belongs in it."""
    credits = json.loads((HERE / "credits.json").read_text())
    made = {
        PAGE / "js/credits.js": for_the_page(credits),
        HERE / "THIRD-PARTY.md": for_the_reader(credits),
    }
    if TV.is_dir():
        made[TV / "credits.txt"] = for_the_tv(credits)
    return made


if __name__ == "__main__":
    for path, text in files().items():
        path.write_text(text)
