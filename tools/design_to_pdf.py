"""Renders a game design document (design/<topic>/<topic>.md) as a styled A4 PDF beside it.

    python tools/design_to_pdf.py design/hazard-wisp/hazard-wisp.md [--out file.pdf]

Needs the `markdown` package (pip install markdown) and Chrome or Edge, which prints the page headlessly.
Images (SVG diagrams, PNG illustrations) are referenced relative to the Markdown file, as they are on GitHub.

Expected shape: `# Title` first, then an italic `*subtitle*` line; `---` rules separate major sections; an image
followed by an italic paragraph is set as a figure with that caption.
"""
import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    import markdown
except ImportError:
    sys.exit("The 'markdown' package is missing: pip install markdown")

BROWSERS = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]

CSS = """
@page { size: A4; margin: 16mm 15mm 16mm 15mm; }
:root { --ink:#1c2230; --muted:#5d6678; --line:#e2e6ee; --accent:#4b3fd1; --soft:#f5f6fa; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", system-ui, sans-serif; color: var(--ink); font-size: 10pt; line-height: 1.5; margin: 0; }
.cover { border-bottom: 3px solid var(--accent); padding-bottom: 10px; margin-bottom: 14px; }
.cover h1 { font-size: 28pt; margin: 0 0 2px; letter-spacing: -.01em; }
.cover .sub { color: var(--accent); text-transform: uppercase; letter-spacing: .14em; font-size: 8.5pt; font-weight: 600; }
h2 { font-size: 16pt; color: var(--accent); margin: 0 0 8px; padding-bottom: 4px; border-bottom: 1px solid var(--line); break-after: avoid; }
h3 { font-size: 11.5pt; margin: 16px 0 6px; break-after: avoid; }
section.major { break-before: page; }
p, li { orphans: 3; widows: 3; }
p { margin: 6px 0; }
ul, ol { padding-left: 20px; margin: 6px 0; }
li { margin: 2px 0; }
code { font-family: Consolas, "Cascadia Mono", monospace; font-size: 8.8pt; background: var(--soft); padding: 1px 4px; border-radius: 3px; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 9pt; }
th { background: var(--accent); color: #fff; text-align: left; font-weight: 600; padding: 5px 8px; }
th:empty { display: none; }
td { padding: 5px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
tr { break-inside: avoid; }
tbody tr:nth-child(even) td { background: #fafbfd; }
figure { margin: 10px 0 14px; break-inside: avoid; text-align: center; }
figure img { max-width: 100%; max-height: 118mm; border-radius: 8px; }
figure img.photo { max-height: 85mm; box-shadow: 0 1px 4px rgba(0,0,0,.18); }
figcaption { font-size: 8.8pt; color: var(--muted); margin-top: 4px; font-style: italic; }
p > img { max-width: 100%; }
hr { display: none; }
strong { font-weight: 600; }
a { color: var(--accent); }
"""


def build_html(md_path: Path) -> str:
    text = md_path.read_text(encoding="utf-8")
    # The title and subtitle make the cover block.
    title_match = re.match(r"#\s+(.+)\n+\*(.+)\*\n", text)
    cover = ""
    if title_match:
        cover = f'<header class="cover"><div class="sub">{title_match.group(2)}</div><h1>{title_match.group(1)}</h1></header>'
        text = text[title_match.end():]
    html = markdown.markdown(text, extensions=["tables", "fenced_code", "sane_lists"])
    # An image paragraph followed by an italic paragraph becomes a captioned figure.
    def figure(m: re.Match) -> str:
        img, caption = m.group(1), m.group(2) or ""
        if re.search(r'src="[^"]+\.(png|jpe?g|webp)"', img):
            img = img.replace("<img ", '<img class="photo" ', 1)
        cap = f"<figcaption>{caption}</figcaption>" if caption else ""
        return f"<figure>{img}{cap}</figure>"
    html = re.sub(r"<p>(<img [^>]+>)</p>\s*(?:<p><em>(.+?)</em></p>)?", figure, html)
    # Each `---` starts a new major section on a fresh page.
    parts = re.split(r"<hr\s*/?>", html)
    body = parts[0] + "".join(f'<section class="major">{p}</section>' for p in parts[1:])
    return f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head><body>{cover}{body}</body></html>'


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("markdown_file", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    md_path = args.markdown_file.resolve()
    out = (args.out or md_path.with_suffix(".pdf")).resolve()
    browser = next((b for b in BROWSERS if Path(b).exists()), None) or shutil.which("chrome") or shutil.which("msedge")
    if not browser:
        sys.exit("Chrome or Edge is needed to print the PDF.")
    # Written beside the Markdown so its relative image paths resolve, then removed.
    page = md_path.with_name(f".{md_path.stem}.print.html")
    page.write_text(build_html(md_path), encoding="utf-8")
    profile = tempfile.mkdtemp(prefix="design-pdf-")
    try:
        subprocess.run(
            [browser, "--headless=new", "--disable-gpu", f"--user-data-dir={profile}", "--no-pdf-header-footer",
             f"--print-to-pdf={out}", page.as_uri()],
            check=True, capture_output=True, timeout=120,
        )
    finally:
        page.unlink(missing_ok=True)
        shutil.rmtree(profile, ignore_errors=True)
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
