// "claude" giả để kiểm thử pipeline không tốn token: đọc yêu cầu (-p), ghi src/slides.html + notes.json + deck.json trong thư mục hiện tại,
// in vài dòng stream-json giống Claude Code thật. FAKE_BAD=1: lần đầu soạn thiếu một slide, lần sửa (fixPrompt) mới đúng — để thử vòng sửa số trang.
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const prompt = argv[argv.indexOf('-p') + 1] ?? '';
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const isFix = /cần sửa các điểm/.test(prompt);
const want = +(/ĐÚNG (\d+)/.exec(prompt)?.[1] ?? 6);
const bad = process.env.FAKE_BAD === '1' && !isFix && /ĐÚNG \d+/.test(prompt);
const n = bad ? Math.max(1, want - 1) : want;
const logoNote = /Không có logo/.test(prompt) ? 'khong-logo' : 'co-logo';
// ảnh minh hoạ: lượt soạn có mục "ẢNH MINH HOẠ" → thêm 2 khối data-im + jobs.json; lượt sửa mà được báo thiếu ảnh thì gỡ các khối đó
const illusAuthor = /ẢNH MINH HOẠ/.test(prompt);
const dropImgs = isFix && /chưa có file trong assets\/img/.test(prompt);
const keepImgs = isFix && /jobs\.json/.test(prompt) && !dropImgs;
const denied = argv.includes('--allowedTools') ? argv.slice(argv.indexOf('--allowedTools') + 1).filter((a) => !a.startsWith('--')) : [];

if (!isFix || bad === false) {
  const slides = [];
  for (let i = 1; i <= n; i++) {
    slides.push(i === 1
      ? `<section class="slide cover" data-p="1" data-title="Bìa" data-k="Mở đầu"><div class="ck">Giả lập</div><h1 class="ttl">Bài thử nghiệm tự động</h1><p class="sub">Tạo bởi fake-claude (${logoNote})</p></section>`
      : `<section class="slide" data-p="${i}" data-title="Trang ${i}" data-k="Phần ${i}"><span class="t-bar"></span><h2 class="t">Ý chính của trang ${i} được nêu gọn</h2><p class="sub">Nội dung ngắn của trang ${i}.</p></section>`);
  }
  if ((illusAuthor || keepImgs) && n >= 3) {
    for (const [k, id] of [[1, 'hinh_a'], [2, 'hinh_b']]) slides[k] = slides[k].replace('</section>', `<div class="im" data-im="${id}" style="width:200px;height:200px"></div></section>`);
  }
  if (illusAuthor) fs.writeFileSync('jobs.json', JSON.stringify([{ id: 'hinh_a', aspect: '1:1', prompt: 'a calm lighthouse. flat vector' }, { id: 'hinh_b', aspect: '4:3', prompt: 'a stack of coins. flat vector' }]));
  fs.mkdirSync('src', { recursive: true });
  fs.writeFileSync(path.join('src', 'slides.html'), slides.join('\n\n'));
  fs.writeFileSync(path.join('src', 'notes.json'), JSON.stringify(Array.from({ length: n }, (_, i) => `Ghi chú trang ${i + 1}`)));
  const deckFile = 'deck.json', deck = JSON.parse(fs.readFileSync(deckFile, 'utf8'));
  deck.title = 'Bài thử nghiệm tự động'; deck.output = 'bai-thu-nghiem.html'; deck.parts = [{ name: 'Phần một' }];
  if (!deck.theme) deck.theme = 'misa-glass';
  fs.writeFileSync(deckFile, JSON.stringify(deck, null, 1));
}
out({ type: 'assistant', message: { content: [{ type: 'text', text: `fake-claude: soạn ${n} slide (fix=${isFix}); công cụ cho phép: ${denied.join(',')}` }, { type: 'tool_use', name: 'Write', input: { file_path: path.join(process.cwd(), 'src', 'slides.html') } }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: `${n} slide`, total_cost_usd: 0, num_turns: 1, permission_denials: [] });
