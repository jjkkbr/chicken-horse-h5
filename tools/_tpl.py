import sys, docx, glob
sys.stdout = open(r"chicken-horse\tools\_tpl.txt", "w", encoding="utf-8")
for f in sorted(glob.glob(r"chicken-horse\submission\*\*.docx")):
    d = docx.Document(f); print("=====", f, len(d.paragraphs), "paras", len(d.tables), "tables")
    for p in d.paragraphs[:12]: print(repr(p.text[:60]))
    print("...")
    for p in d.paragraphs[-8:]: print(repr(p.text[:60]))
    print("LAST TABLE:", [[c.text[:20] for c in r.cells] for r in d.tables[-1].rows])
