# Đọc tài liệu gốc (Word, PDF, PowerPoint, Excel, HTML, văn bản, ảnh) thành một file Markdown để Claude đọc.
# Chạy bằng python của skill misa-html-deck (có sẵn pymupdf, python-pptx):
#   python -X utf8 -I extract.py --out <thư-mục-ra> <đầu-vào>...   (đầu vào: file hoặc thư mục)
# Ra:  <out>/source.md     toàn bộ văn bản, chia theo file / trang / slide / mục
#      <out>/index.json    { files:[{name,type,pages,chars,error}], pagesHint, chars, images:[...] }
#      <out>/images/       ảnh người dùng đưa vào (Claude đọc được bằng công cụ Read)
# Không dùng thư viện ngoài cho Word/Excel (đọc thẳng XML trong file zip) nên chạy được với môi trường tối thiểu.
import argparse, json, re, shutil, sys, zipfile
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
IMG = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'}
TXT = {'.txt', '.md', '.markdown', '.csv'}
HTML = {'.html', '.htm'}
MAX_FILE_CHARS = 400_000


def read_docx(p):
    """Word → Markdown: tiêu đề theo kiểu Heading, danh sách, bảng; không đọc ảnh."""
    with zipfile.ZipFile(p) as z:
        root = ET.fromstring(z.read('word/document.xml'))
    body = root.find(f'{W}body')
    out = []

    def para_text(par):
        parts = []
        for n in par.iter():
            if n.tag == f'{W}t' and n.text:
                parts.append(n.text)
            elif n.tag == f'{W}tab':
                parts.append('\t')
            elif n.tag in (f'{W}br', f'{W}cr'):
                parts.append('\n')
        return ''.join(parts).strip()

    def style_of(par):
        ps = par.find(f'{W}pPr/{W}pStyle')
        return (ps.get(f'{W}val') if ps is not None else '') or ''

    for el in list(body):
        if el.tag == f'{W}p':
            t = para_text(el)
            if not t:
                continue
            st = style_of(el)
            m = re.match(r'(?i)heading\s*(\d)', st)
            if st.lower() == 'title':
                out.append(f'# {t}')
            elif m:
                out.append('#' * min(6, int(m.group(1)) + 1) + ' ' + t)
            elif el.find(f'{W}pPr/{W}numPr') is not None or st.lower().startswith('listparagraph'):
                out.append(f'- {t}')
            else:
                out.append(t)
        elif el.tag == f'{W}tbl':
            rows = []
            for tr in el.iter(f'{W}tr'):
                cells = [' '.join(para_text(p) for p in tc.iter(f'{W}p')).strip().replace('|', '/') for tc in tr.findall(f'{W}tc')]
                rows.append(cells)
            if rows:
                w = max(len(r) for r in rows)
                rows = [r + [''] * (w - len(r)) for r in rows]
                out.append('| ' + ' | '.join(rows[0]) + ' |')
                out.append('|' + '---|' * w)
                out += ['| ' + ' | '.join(r) + ' |' for r in rows[1:]]
    return '\n\n'.join(out), None


def read_pdf(p):
    try:
        import pymupdf as fitz
    except ImportError:  # bản cũ của PyMuPDF
        import fitz
    doc = fitz.open(p)
    parts = []
    for i, page in enumerate(doc, 1):
        t = page.get_text('text').strip()
        parts.append(f'### Trang {i}\n\n' + (t if t else '(trang không có chữ — có thể là ảnh)'))
    return '\n\n'.join(parts), len(doc)


def read_pptx(p):
    from pptx import Presentation
    prs = Presentation(p)
    parts = []
    for i, slide in enumerate(prs.slides, 1):
        lines = []
        for sh in slide.shapes:
            if sh.has_text_frame:
                t = '\n'.join(par.text.strip() for par in sh.text_frame.paragraphs if par.text.strip())
                if t:
                    lines.append(t)
            if getattr(sh, 'has_table', False) and sh.has_table:
                for row in sh.table.rows:
                    lines.append(' | '.join(c.text.strip() for c in row.cells))
        notes = ''
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            notes = slide.notes_slide.notes_text_frame.text.strip()
        parts.append(f'### Slide {i}\n\n' + ('\n\n'.join(lines) or '(slide không có chữ)') + (f'\n\n_Ghi chú diễn giả:_ {notes}' if notes else ''))
    return '\n\n'.join(parts), len(prs.slides)


def read_xlsx(p):
    S = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    with zipfile.ZipFile(p) as z:
        names = z.namelist()
        shared = []
        if 'xl/sharedStrings.xml' in names:
            for si in ET.fromstring(z.read('xl/sharedStrings.xml')).iter(f'{S}si'):
                shared.append(''.join(t.text or '' for t in si.iter(f'{S}t')))
        wb = ET.fromstring(z.read('xl/workbook.xml'))
        sheets = [s.get('name') for s in wb.iter(f'{S}sheet')]
        parts = []
        for idx, name in enumerate(sheets, 1):
            path = f'xl/worksheets/sheet{idx}.xml'
            if path not in names:
                continue
            rows = []
            for row in ET.fromstring(z.read(path)).iter(f'{S}row'):
                cells = []
                for c in row.findall(f'{S}c'):
                    v = c.find(f'{S}v')
                    val = '' if v is None or v.text is None else v.text
                    if c.get('t') == 's' and val.isdigit() and int(val) < len(shared):
                        val = shared[int(val)]
                    elif c.get('t') == 'inlineStr':
                        val = ''.join(t.text or '' for t in c.iter(f'{S}t'))
                    cells.append(val.replace('|', '/'))
                if any(cells):
                    rows.append('| ' + ' | '.join(cells) + ' |')
            parts.append(f'### Bảng "{name}"\n\n' + '\n'.join(rows[:500]))
    return '\n\n'.join(parts), None


class _Html(HTMLParser):
    """HTML → Markdown thô: chỉ lấy chữ nhìn thấy được, không bao giờ chạy script. Bài HTML dạng slide
    (<section class="slide">, như deck của misa-html-deck) được chia thành "### Slide N"."""
    SKIP = {'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'head', 'nav', 'form', 'button', 'select', 'option', 'textarea', 'object', 'embed'}
    BLOCK = {'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'ul', 'ol', 'table', 'tr', 'blockquote', 'figure', 'figcaption', 'pre', 'dl', 'dt', 'dd', 'br', 'hr'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.title, self.slides = [], '', 0
        self._skip = {}
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'title':
            self._in_title = True
        if tag in self.SKIP:
            self._skip[tag] = self._skip.get(tag, 0) + 1
            return
        if sum(self._skip.values()):
            return
        if tag == 'section' and 'slide' in (a.get('class') or '').split():
            self.slides += 1
            self.out.append(f'\n\n### Slide {self.slides}\n\n')
        elif re.fullmatch(r'h[1-6]', tag):
            self.out.append('\n\n' + '#' * int(tag[1]) + ' ')
        elif tag == 'li':
            self.out.append('\n- ')
        elif tag in ('td', 'th'):
            self.out.append(' | ')
        elif tag == 'img' and (a.get('alt') or '').strip():
            self.out.append(f" [ảnh: {a['alt'].strip()}] ")
        elif tag in self.BLOCK:
            self.out.append('\n')

    def handle_endtag(self, tag):
        if tag == 'title':
            self._in_title = False
        if tag in self.SKIP:
            if self._skip.get(tag):
                self._skip[tag] -= 1
            return
        if sum(self._skip.values()):
            return
        if re.fullmatch(r'h[1-6]', tag):
            self.out.append('\n\n')
        elif tag in self.BLOCK or tag == 'li':
            self.out.append('\n')

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if sum(self._skip.values()):
            return
        self.out.append(data)


def read_html(p):
    raw = Path(p).read_bytes()
    try:
        text = raw.decode('utf-8')
    except UnicodeDecodeError:
        m = re.search(rb'charset=["\']?([\w-]+)', raw[:4096], re.I)
        try:
            text = raw.decode(m.group(1).decode('ascii') if m else 'cp1252', errors='replace')
        except LookupError:
            text = raw.decode('utf-8', errors='replace')
    parser = _Html()
    parser.feed(text)
    parser.close()
    body = ''.join(parser.out)
    lines = [re.sub(r'[ \t ]+', ' ', ln).strip() for ln in body.split('\n')]
    body = re.sub(r'\n{3,}', '\n\n', '\n'.join(re.sub(r'^\|\s*|\s*\|$', '', ln) if ln.startswith('|') else ln for ln in lines)).strip()
    title = re.sub(r'\s+', ' ', parser.title).strip()
    if title and not body.startswith('# '):
        body = f'# {title}\n\n{body}'
    return body, (parser.slides or None)


def collect(inputs):
    files = []
    for s in inputs:
        p = Path(s)
        if p.is_dir():
            files += sorted(f for f in p.rglob('*') if f.is_file() and not f.name.startswith('.') and not f.name.endswith('.part'))
        elif p.is_file():
            files.append(p)
    return files


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('inputs', nargs='+')
    a = ap.parse_args()
    out = Path(a.out)
    (out / 'images').mkdir(parents=True, exist_ok=True)
    md, index, images = [], [], []
    for f in collect(a.inputs):
        ext = f.suffix.lower()
        rec = {'name': f.name, 'type': ext.lstrip('.'), 'pages': None, 'chars': 0}
        try:
            if ext in IMG:
                dest = out / 'images' / f.name
                shutil.copyfile(f, dest)
                images.append(f.name)
                rec['type'] = 'image'
                index.append(rec)
                continue
            if ext == '.docx':
                text, pages = read_docx(f)
            elif ext == '.pdf':
                text, pages = read_pdf(f)
            elif ext == '.pptx':
                text, pages = read_pptx(f)
            elif ext == '.xlsx':
                text, pages = read_xlsx(f)
            elif ext in HTML:
                text, pages = read_html(f)
            elif ext in TXT:
                text, pages = f.read_text(encoding='utf-8', errors='replace'), None
            elif ext in ('.doc', '.ppt', '.xls'):
                raise ValueError('định dạng Office cũ — hãy lưu lại thành .docx / .pptx / .xlsx')
            else:
                continue
            text = text.strip()
            if len(text) > MAX_FILE_CHARS:
                text = text[:MAX_FILE_CHARS] + '\n\n(… đã cắt bớt phần quá dài)'
            rec.update(pages=pages, chars=len(text))
            md.append(f'<!-- file: {f.name} -->\n## Tài liệu: {f.name}\n\n{text}')
        except Exception as e:  # một file lỗi không làm hỏng cả đợt
            rec['error'] = f'{type(e).__name__}: {e}'
        index.append(rec)
    (out / 'source.md').write_text('\n\n---\n\n'.join(md) if md else '', encoding='utf-8')
    # số trang gợi ý khi chọn "giữ nguyên số trang": chỉ chắc chắn khi có đúng một file PDF/PPTX
    counted = [r for r in index if r.get('pages')]
    pages_hint = counted[0]['pages'] if len(counted) == 1 else None
    (out / 'index.json').write_text(json.dumps({'files': index, 'pagesHint': pages_hint, 'chars': sum(r['chars'] for r in index), 'images': images}, ensure_ascii=False, indent=1), encoding='utf-8')
    print(json.dumps({'files': len(index), 'chars': sum(r['chars'] for r in index), 'pagesHint': pages_hint}, ensure_ascii=False))


if __name__ == '__main__':
    sys.exit(main())
