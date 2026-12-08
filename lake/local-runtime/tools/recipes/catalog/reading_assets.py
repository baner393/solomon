"""Discover local media through Markdown tokens and snapshot only referenced vault images."""
import hashlib
import re
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

from markdown_it import MarkdownIt


MARKDOWN = MarkdownIt("commonmark", {"html": True}).enable("table")
EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp", ".svg"}
WIKI_IMAGE = re.compile(r"!\[\[([^\]\n]+)\]\]")


class HtmlImages(HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources = []

    def handle_starttag(self, tag, attrs):
        if tag == "img":
            self.sources.extend(value for key, value in attrs if key == "src" and value)


def referenced_images(tokens):
    for token in tokens:
        if token.type == "image":
            yield token.attrGet("src"), False
        elif token.type == "text":
            for value in WIKI_IMAGE.findall(token.content):
                yield value.split("|", 1)[0].strip(), True
        elif token.type in {"html_block", "html_inline"}:
            parser = HtmlImages()
            parser.feed(token.content)
            yield from ((src, False) for src in parser.sources)
        elif token.children:
            yield from referenced_images(token.children)


def safe_svg(data):
    # Serve only a static SVG vocabulary, including local gradients and clipping.
    # Reject documents with active elements, references to other files or CSS imports.
    if re.search(br"<!\s*(?:DOCTYPE|ENTITY)|<\?xml-stylesheet|\x00", data, re.I):
        return False
    try:
        root = ElementTree.fromstring(data)
    except ElementTree.ParseError:
        return False
    svg = "{http://www.w3.org/2000/svg}"
    allowed = set(("svg g defs title desc path circle ellipse rect line polyline polygon text tspan "
                   "linearGradient radialGradient stop clipPath mask pattern marker symbol use").split())
    if root.tag != svg + "svg":
        return False
    for node in root.iter():
        if not node.tag.startswith(svg) or node.tag[len(svg):] not in allowed:
            return False
        for key, value in node.attrib.items():
            name = key.rsplit("}", 1)[-1].lower()
            if name.startswith("on") or name in {"style", "base"}:
                return False
            if name == "href" and not re.fullmatch(r"#[\w.:-]+", value):
                return False
            if "\\" in value or re.search(r"url\s*\(", value, re.I) and not re.fullmatch(r"url\(\s*#[\w.:-]+\s*\)", value):
                return False
    return True


def image_type(suffix, data):
    if suffix == ".svg":
        return "svg" if safe_svg(data) else None
    if suffix in {".jpg", ".jpeg"} and data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if suffix == ".png" and data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if suffix == ".gif" and data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if suffix == ".webp" and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if suffix == ".avif" and data[4:8] == b"ftyp" and data[8:12] in {b"avif", b"avis"}:
        return "avif"
    if suffix == ".bmp" and data[:2] == b"BM":
        return "bmp"
    return None


def within_vault(vault, base, relative):
    if "\\" in relative or "\0" in relative or re.match(r"^[\w+.-]+:", relative):
        return None
    try:
        file = (base / relative).resolve()
        if file.is_relative_to(vault) and file.is_file():
            return file
    except (OSError, ValueError, RuntimeError):
        pass
    return None


class ReadingAssets:
    def __init__(self, vault):
        self.vault = vault
        self.files = {}
        self.by_name = None
        self.names = {}
        self.digests = {}

    def resolve(self, reference, page, wiki, topic_names):
        try:
            url = urlsplit(reference)
        except ValueError:
            return None
        if url.scheme or url.netloc:
            return None
        path = unquote(url.path)
        if Path(path).suffix.lower() not in EXTENSIONS:
            return None
        folder = (self.vault / page).parent
        if path.startswith("/"):
            return within_vault(self.vault, self.vault, path.lstrip("/"))
        target = within_vault(self.vault, folder, path)
        if target or not wiki:
            return target
        target = within_vault(self.vault, self.vault, path)
        if target or "\\" in path or ".." in Path(path).parts:
            return target
        if "/" not in path:
            # Solomon ingest copies frames into raw/assets/<topic> and writes
            # bare ![[frame.jpg]] links. Separate sources may reuse frame names.
            matches = {within_vault(self.vault, self.vault/"raw/assets"/topic, path) for topic in topic_names}
            matches.discard(None)
            if len(matches) == 1:
                return matches.pop()
        if self.by_name is None:
            self.by_name = defaultdict(list)
            for f in self.vault.rglob("*"):
                if f.suffix.lower() in EXTENSIONS and not any(p.startswith(".") for p in f.relative_to(self.vault).parts):
                    self.by_name[f.name].append(f)
        matches = [f for f in self.by_name[Path(path).name] if f.relative_to(self.vault).as_posix().endswith("/"+path)]
        matches = [p for f in matches if (p := within_vault(self.vault, self.vault, f.relative_to(self.vault).as_posix()))]
        if len(matches) < 2:
            return matches[0] if matches else None
        # Mirrored files can share a name: only use an ambiguous path when the bytes agree.
        for candidate in matches:
            if candidate not in self.digests:
                self.digests[candidate] = hashlib.sha256(candidate.read_bytes()).digest()
        return matches[0] if len({self.digests[p] for p in matches}) == 1 else None

    def attach(self, record, tokens, sources):
        images = {}
        topic_names = {re.sub(r"(?:_raw|_notes|[-_·]五层(?:知识)?提炼)$", "", Path(p).stem)
                       for p in [record["path"], *sources]}
        for reference, wiki in set(referenced_images(tokens)):
            path = self.resolve(reference, record["path"], wiki, topic_names)
            if not path:
                continue
            if path not in self.names:
                data = path.read_bytes()
                extension = image_type(path.suffix.lower(), data)
                self.names[path] = hashlib.sha256(data).hexdigest() + "." + extension if extension else None
                if extension:
                    self.files[self.names[path]] = data
            name = self.names[path]
            if name:
                images[reference] = name
        if images:
            record["images"] = dict(sorted(images.items()))
