"""Baut die schwedischen Lerninhalte aus offenen Rohdaten.

Aufruf: python scripts/build-content.py ROHDATEN_ORDNER
Benötigt: pip install duckdb simplemma pyarrow. Quellen siehe README.
"""
import collections, hashlib, json, math, pathlib, re, sys
import duckdb, simplemma

RAW = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent.parent / "public/content/sv"
db = duckdb.connect()
rows = lambda sql: db.execute(sql).fetchall()
p = lambda name: f"'{RAW}/{name}'"

TOKEN = re.compile(r"[^\W\d_]+(?:[-:][^\W\d_]+)*")
BAD = {"archaic", "obsolete", "dated", "nonstandard", "dialectal", "rare", "alternative", "misspelling",
       "table-tags", "inflection-template", "humorous", "romanization", "error-unrecognized-form", "colloquial"}
OPEN = {"noun", "verb", "adj", "adv", "pron", "prep", "conj", "num", "det", "intj", "particle", "article"}
# Grobe oder für eine Lern-App unpassende Wörter: im Wörterbuch vorhanden, aber nicht im Kurs.
SKIP = set("""fan jävla jävel jävlar helvete skit skiten hora horan knulla kuk fitta röv arsel satan idiot
heroin slampa bög neger porr kondom våldta mördare döda dräpa a b c d e f g h k l m n o p q r s t u v x y z""".split())

def swiss(s):
    s = s.replace("ß", "ss").replace("–", "-").replace("—", "-").replace("’", "'")
    s = re.sub(r"[„“”\"]([^„“”\"]*)[„“”\"]", r"«\1»", s)
    return re.sub(r"\s+", " ", s).strip()

def clean_sv(s):
    s = s.replace("’", "'").replace("–", "-").replace("—", "-")
    return re.sub(r"\s+", " ", re.sub(r"[„“”\"]([^„“”\"]*)[„“”\"]", r"”\1”", s)).strip()

def tokens(s):
    return TOKEN.findall(s)

# 1. Häufigkeit
freq = {}
for line in open(RAW / "sv.txt", encoding="utf8"):
    w, n = line.split()
    freq[w] = int(n)

# 2. Übersetzungen Schwedisch -> Deutsch über gemeinsame Wiktionary-Bedeutung
T = p("translations_part_en_data_0.parquet")
db.execute(f"create table t as select * from {T} where code in ('sv','de') and word is not null and sense is not null")
trans = collections.defaultdict(lambda: collections.defaultdict(set))
gender_votes = collections.defaultdict(collections.Counter)
ART = {"masculine": "der", "feminine": "die", "neuter": "das"}
for sv, de, tags, src, sense, note in rows("""select s.word, g.word, g.tags, s.src_word, s.sense, g.note from t s join t g
        on s.entry_id=g.entry_id and s.sense=g.sense where s.code='sv' and g.code='de'"""):
    tags = set(tags or [])
    if tags & {"obsolete", "archaic", "dated", "Alemannic-German", "dialectal", "regional", "Austrian"} or "obsolete" in (note or ""):
        continue
    de = swiss(de)
    if len(de) > 32 or de.endswith("sz") or any(ch in de for ch in "[]/!?…()"):
        continue
    trans[sv.lower()][de].add((src, sense))
    art = [ART[g] for g in ART if g in tags]
    if len(art) == 1 and de[:1].isupper() and " " not in de and "plural" not in tags:
        gender_votes[de][art[0]] += 1

gender_de = {de: c.most_common(1)[0][0] for de, c in gender_votes.items()}

# 3. Wortarten und Flexionsformen
pos_of = collections.defaultdict(collections.Counter)
for w, pos, gloss, form_of in rows(f"""select e.word, e.pos, s.gloss, s.form_of from {p('entries_sv.parquet')} e
        join {p('senses_sv.parquet')} s using(entry_id)"""):
    if pos in OPEN and not form_of and w == w.lower():
        pos_of[w][pos] += 1
pos_of = {w: c for w, c in pos_of.items()}
# Von Hand geprüfte Funktionswörter, bei denen das Wörterbuch allein nicht hilft
MANUAL = json.load(open(pathlib.Path(__file__).parent / "manual-words.json", encoding="utf8"))
lemmas = {w for w in trans if w in pos_of} | MANUAL.keys()

form_map = collections.defaultdict(set)
paradigm = collections.defaultdict(dict)
KEYS = [("def", {"definite", "singular", "nominative"}), ("pl", {"indefinite", "plural", "nominative"}),
        ("pres", {"present"}), ("past", {"preterite"}), ("past", {"past", "indicative"}), ("sup", {"supine"}),
        ("n", {"neuter", "positive", "indefinite"}), ("n", {"neuter"}), ("pla", {"plural", "definite"})]
for w, f, tags, pos in rows(f"""select f.word, f.form, f.tags, e.pos from {p('forms_sv.parquet')} f
        join {p('entries_sv.parquet')} e using(entry_id)"""):
    if w not in lemmas or not TOKEN.fullmatch(f or ""):
        continue
    tags = set(tags or [])
    if tags & BAD and not (tags & BAD == {"error-unrecognized-form"} and "definite" in tags):
        continue
    f = f.lower()
    form_map[f].add(w)
    if tags & {"passive", "genitive", "archaic", "subjunctive", "imperative", "participle"}:
        continue
    for key, need in KEYS:
        if need <= tags or need == tags:
            old = paradigm[(w, pos)].get(key)
            if old is None or freq.get(f, 0) > freq.get(old, 0): paradigm[(w, pos)][key] = f
for w, f in rows(f"""select s.form_of, e.word from {p('entries_sv.parquet')} e join {p('senses_sv.parquet')} s using(entry_id)
        where s.form_of is not null and not list_has_any(coalesce(s.tags,[]), ['archaic','obsolete','misspelling','dated'])"""):
    if w in lemmas and TOKEN.fullmatch(f):
        form_map[f.lower()].add(w)

FIXED = {"är": "vara", "var": "vara", "varit": "vara", "mig": "jag", "dig": "du", "sig": "sig", "oss": "vi", "honom": "han",
         "henne": "hon", "dem": "de", "mitt": "min", "mina": "min", "ditt": "din", "dina": "din", "vårt": "vår", "våra": "vår",
         "den": "den", "det": "det", "de": "de", "en": "en", "ett": "en", "att": "att", "som": "som", "för": "för", "man": "man",
         "så": "så", "vill": "vilja", "ska": "ska", "kan": "kunna", "får": "få", "inte": "inte", "om": "om", "men": "men",
         "när": "när", "där": "där", "här": "här", "mer": "mer", "bra": "bra", "bättre": "bra", "bäst": "bra", "sitt": "sin", "sina": "sin",
         "ert": "er", "era": "er", "detta": "denna", "dessa": "denna", "vad": "vad", "alla": "all", "allt": "all", "ingen": "ingen",
         "inget": "ingen", "inga": "ingen", "stora": "stor", "små": "liten", "lilla": "liten", "litet": "liten", "ni": "ni", "er": "er",
         "han": "han", "hon": "hon", "vi": "vi", "jag": "jag", "du": "du", "min": "min", "din": "din", "sin": "sin", "hans": "hans",
         "hennes": "hennes", "deras": "deras", "bara": "bara", "till": "till", "på": "på", "i": "i", "och": "och", "vara": "vara",
         "sista": "sista", "studier": "studie", "studien": "studie", "studierna": "studie", "allemansrätten": "allemansrätt",
         "ovänliga": "ovänlig", "ovänligt": "ovänlig", "sommarstugan": "sommarstuga", "sommarstugor": "sommarstuga"}

def lemma_of(form):
    f = form.lower()
    if f in FIXED:
        return FIXED[f]
    cands = form_map.get(f, set())
    if not cands:
        return f if f in lemmas else None
    s = simplemma.lemmatize(f, lang="sv").lower()
    pool = cands | ({f} if f in lemmas else set())
    if s in pool:
        return s
    if f in lemmas:
        return f
    return max(pool, key=lambda w: (freq.get(w, 0), w))

cache = {}
def lem(form):
    f = form.lower()
    if f not in cache:
        cache[f] = lemma_of(f)
    return cache[f]

# 4. Satzpaare: direkte Paare zuerst, dann über identischen englischen Satz
pairs = {}
def add(sv, de, src):
    sv, de = clean_sv(sv), swiss(de)
    if not 2 <= len(tokens(sv)) <= 14 or len(sv) > 95 or len(de) > 120 or re.search(r"[<>\[\]{}|=]", sv + de):
        return
    if re.search(r"\b(sex|knull|nigg|jävl|selbstmord|självmord|vergewalt|umgebracht|erschoss)", (sv + de).lower()):
        return
    pairs.setdefault(sv, {}).setdefault(de, src)
import glob
for f in glob.glob(str(RAW / "desv_wecover*.parquet")):
    for de, sv in rows(f"select sentence1, sentence2 from '{f}'"): add(sv, de, "direkt")
for f in glob.glob(str(RAW / "desv_Helsinki*.parquet")):
    for de, sv in rows(f"select source_text, target_text from '{f}'"): add(sv, de, "direkt")
for sv, de in rows(f"""select a.non_english, b.non_english from '{RAW}/ensv*.parquet' a join '{RAW}/ende*.parquet' b using(english)"""):
    add(sv, de, "pivot")

de_cache = {}
def de_lem(w):
    if w not in de_cache:
        de_cache[w] = simplemma.lemmatize(w, lang="de").lower()
    return de_cache[w]
def de_set(s):
    ws = tokens(s)
    return {w.lower() for w in ws} | {de_lem(w) for w in ws}

entries, cap = [], collections.Counter()
seen = collections.Counter()
for sv, des in pairs.items():
    toks = tokens(sv)
    for i, w in enumerate(toks):
        seen[w.lower()] += 1
        if i and w[0].isupper(): cap[w.lower()] += 1
    entries.append((sv, des, toks, [lem(w) for w in toks]))

# 5. Übersetzungen danach gewichten, was in echten Satzpaaren vorkommt
STOPDE = {"sein", "haben", "werden", "der", "die", "das", "ein", "zu", "in", "es", "sich", "nicht", "ich", "du", "er", "sie", "wir"}
de_df = collections.Counter()
sents_of = collections.defaultdict(list)
for idx, (sv, des, toks, ls) in enumerate(entries):
    ds = [de_set(d) for d in des]
    u = set().union(*ds)
    de_df.update(u)
    for l in {x for x in ls if x}:
        sents_of[l].append((idx, u))
N = len(entries)
def key_de(de):
    k = re.sub(r"^sich ", "", de)
    return k.lower() if " " not in k else k
def rank_trans(l):
    cand = trans[l]
    out = []
    for de, senses in cand.items():
        k = key_de(de)
        if " " in k:
            hit = 0
        else:
            hit = sum(1 for _, u in sents_of[l] if k in u or de_lem(de) in u)
        lift = hit / max(1, len(sents_of[l])) / ((de_df[k] + 5) / N) if hit else 0
        score = hit * math.log(1 + lift) + min(len(senses), 5) * 0.4
        out.append((score, hit, de))
    out.sort(key=lambda x: (-x[0], x[2]))
    return out
def best_trans(l):
    r = rank_trans(l)
    top = r[0][0]
    good, low = [], set()
    for score, hit, de in r:
        if score < top * 0.22 and good: break
        if de.lower() in low: continue
        low.add(de.lower()); good.append(de)
        if len(good) == 6: break
    # gemischte Wortarten trennen: entweder nur Nomen oder nur anderes, je nach bester Übersetzung
    noun = good[0][:1].isupper()
    return [g for g in good if g[:1].isupper() == noun][:3]
def all_trans(l):
    out, low = [], set()
    for _, _, de in rank_trans(l):
        if de.lower() not in low: low.add(de.lower()); out.append(de)
    return out


# 6. Rangliste der Grundformen
lemma_freq = collections.Counter()
for f, n in freq.items():
    l = lem(f)
    if l: lemma_freq[l] += n
def dominant_pos(l, tr):
    c = pos_of.get(l, collections.Counter())
    if l in MANUAL: return MANUAL[l][0]
    if not c: return "adv"
    first = tr[0] if tr else ""
    nouny = first[:1].isupper()
    order = [x for x, _ in c.most_common()]
    if nouny and "noun" in order: return "noun"
    if not nouny:
        if "verb" in order and re.search(r"(en|ern|eln|sein|tun)$", first): return "verb"
        for x in order:
            if x != "noun" and not (x == "verb" and not re.search(r"n$", first)): return x
    return order[0]

course, dic = [], []
def info(l, tr):
    pos = dominant_pos(l, tr)
    pr = paradigm.get((l, pos), {})
    forms, art = [], None
    if pos == "noun":
        d = pr.get("def")
        art = ("ett" if d.endswith("t") else "en") if d else None
        forms = [x for x in (d, pr.get("pl")) if x]
    elif pos == "verb": forms = [x for x in (pr.get("pres"), pr.get("past"), pr.get("sup")) if x]
    elif pos == "adj": forms = [x for x in (pr.get("n"), pr.get("pla")) if x]
    return pos, art, forms
def with_art(de, pos):
    return f"{gender_de[de]} {de}" if pos == "noun" and de in gender_de else de

ordered = [l for l, _ in lemma_freq.most_common() if l in lemmas or l in MANUAL]
def is_name(l): return seen[l] >= 2 and cap[l] / seen[l] > 0.5
ordered = [l for l in ordered if not is_name(l)]
rank = {l: i + 1 for i, l in enumerate(ordered)}

# 7. Sätze auswählen
def sentence_id(sv): return "s" + hashlib.sha1(sv.encode()).hexdigest()[:10]
chosen, used_tr = {}, collections.Counter()
for l in ordered:
    if l in SKIP: continue
    tr = MANUAL[l][1] if l in MANUAL else best_trans(l)
    at = tr if l in MANUAL else all_trans(l)
    keys = {key_de(d) for d in at} | {de_lem(d) for d in at if " " not in d}
    cand = []
    for idx, _ in sents_of[l]:
        sv, des, toks, ls = entries[idx]
        if ls.count(l) != 1 or not 3 <= len(toks) <= 12: continue
        others = [rank.get(x, 6000) if x else 6000 for t, x in zip(toks, ls) if x != l and not t[0].isupper()] or [1]
        hard = max(others)
        # verständlich: kein Nebenwort deutlich seltener als das Zielwort
        if hard > max(900, rank[l] * 1.3): continue
        best = None
        for de, src in des.items():
            u = de_set(de)
            hit = bool(u & keys) or l in MANUAL
            s = (0 if hit else 1, 0 if src == "direkt" else 1, abs(len(tokens(de)) - len(toks)), 1 if re.search(r"\b(Sie|Ihnen|Ihr)\b", de) else 0, len(de), de)
            if best is None or s < best[0]: best = (s, de)
        if best[0][0]: continue
        tom = 1 if re.search(r"\b(Tom|Toms|Mary|Maria)\b", sv) else 0
        cand.append((tom, abs(len(toks) - 6) * 0.5 + math.log(hard + 10) + used_tr[sentence_id(sv)] * 2, sv, best[1], toks[ls.index(l)]))
    if not cand: continue
    cand.sort(key=lambda x: x[1] + x[0] * 3)
    picked, formset = [], collections.Counter()
    while cand and len(picked) < 6:
        cand.sort(key=lambda x: x[1] + x[0] * 3 + formset[x[4].lower()] * 1.2)
        c = cand.pop(0); picked.append(c); formset[c[4].lower()] += 1
    pos, art, forms = info(l, tr)
    sids = []
    for _, _, sv, de, tok in picked:
        i = sentence_id(sv); used_tr[i] += 1
        chosen.setdefault(i, [i, sv, de]); sids.append([i, tok])
    course.append({"l": l, "p": pos, "a": art, "f": forms, "d": [with_art(d, pos) for d in tr],
                   "x": sorted({d.lower() for d in at} - {d.lower() for d in tr})[:14], "s": sids})
for i, w in enumerate(course): w["r"] = i + 1

# 8. Wörterbuch für den Reader
extra = [l for l in MANUAL if l not in rank]
for l in extra: rank[l] = len(rank) + 1
for l in ordered[:16000] + extra:
    tr = MANUAL[l][1] if l in MANUAL else best_trans(l)
    pos, art, forms = info(l, tr)
    dic.append([l, pos, art, [with_art(d, pos) for d in tr], forms])
index = {d[0]: i for i, d in enumerate(dic)}
forms = {}
for f in set(list(freq) + [f for f, ws in form_map.items() if ws & index.keys()] + [t.lower() for e in entries for t in e[2]] + list(FIXED)):
    l = lem(f)
    if l in index and f != l and (f in freq or f in FIXED or rank[l] <= 6000): forms[f] = index[l]

OUT.mkdir(parents=True, exist_ok=True)
dump = lambda n, o: (OUT / n).write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
dump("words.json", course); dump("sentences.json", list(chosen.values())); dump("dict.json", {"lemmas": dic, "forms": forms})
print("Satzpaare", N, "| Kurswörter", len(course), "| Sätze", len(chosen), "| Wörterbuch", len(dic), "| Formen", len(forms))
c = collections.Counter(min(len(w["s"]), 6) for w in course); print("Sätze je Wort", sorted(c.items()))
