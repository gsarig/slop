"""A hub's report program for the real app: page.py <name> refresh. The app's frame may
load nothing, so the demo's report is written as one file."""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPORTS = os.path.join(HERE, "..", "..", "web", "demo", "reports")
OUT = os.environ["COMPARE_DIR"]


def read(name):
    with open(os.path.join(REPORTS, name), encoding="utf-8") as fh:
        return fh.read()


name = sys.argv[1]
html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', lambda m: "<style>" + read(m[1]) + "</style>", read(name + ".html"))
html = re.sub(r'<script src="([^"]+)"></script>', lambda m: "<script>" + read(m[1]) + "</script>", html)
path = os.path.join(OUT, name + ".html")
with open(path, "w", encoding="utf-8") as fh:
    fh.write(html)
print(json.dumps({"page": path, "stamp": "compare"}))
