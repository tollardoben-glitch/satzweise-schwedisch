"""Prüft die Lesetexte gegen das Wörterbuch und schreibt public/content/sv/texts.json."""
import json, pathlib, re, collections
here = pathlib.Path(__file__).resolve().parent
out = here.parent / "public/content/sv"
d = json.load(open(out / "dict.json", encoding="utf8"))
known = {l[0] for l in d["lemmas"]} | d["forms"].keys()
TOKEN = re.compile(r"[^\W\d_]+(?:[-:][^\W\d_]+)*")
texts, missing = [], collections.Counter()
for block in (here / "texts-sv.txt").read_text(encoding="utf8").strip().split("\n# "):
    head, body, q, a, g = block.lstrip("# ").strip().split("\n")
    title, level = head.split(" | ")
    assert q[0] == "?" and a[0] == "=" and g[0] == "~", title
    t = {"id": f"t{len(texts) + 1}", "title": title, "level": int(level), "body": body, "q": q[2:], "a": a[2:], "de": g[2:]}
    for s in (title, body, t["q"], t["a"]):
        for m in TOKEN.finditer(s):
            w = m.group()
            if w.lower() not in known: missing[w] += 1
    texts.append(t)
(out / "texts.json").write_text(json.dumps(texts, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
print(len(texts), "Texte,", sum(len(TOKEN.findall(t["body"])) for t in texts), "Wörter. Nicht im Wörterbuch:", dict(missing))
