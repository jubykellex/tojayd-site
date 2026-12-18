/* Static checks over the HTML: privacy notice, footers, wording rules. No browser, no network. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pages = execSync('git ls-files "*.html"', { cwd: ROOT }).toString().trim().split('\n');
// pay/ is out of scope for this branch (brief), admin/ and links/ have no site footer
const NO_FOOTER = ['admin/index.html', 'admin-app/index.html', 'googleadad71d937b6e649.html', 'links/index.html', 'pay/index.html'];
const withFooter = pages.filter((f) => !NO_FOOTER.includes(f)).concat(['privacy/index.html']);

test('privacy notice is a finished, indexable page: no draft notice, no placeholders, one h1', () => {
  const h = read('privacy/index.html');
  const text = h.replace(/<[^>]+>/g, '');
  assert.doesNotMatch(h, /name="robots"/);
  assert.match(h, /<title>Privacy notice \| Tojayd Stays<\/title>/);
  assert.doesNotMatch(h, /draft|awaiting approval|not yet approved|unresolved|For J to confirm|\[[^\]]*\]/i);
  assert.match(text, /Last updated: 18 December 2026/);
  assert.match(h, /0707 006 9822/);
  assert.strictEqual((h.match(/<h1/g) || []).length, 1);
});

test('privacy notice states the record period and the Nigerian data protection rights', () => {
  const text = read('privacy/index.html').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  assert.match(text, /We keep booking and payment records for six years after the end of the booking/);
  assert.match(text, /Nigeria Data Protection Act 2023/);
  for (const right of ['informed', 'copy of it', 'corrected', 'deleted', 'object', 'restrict']) assert.match(text, new RegExp(right));
  assert.match(text, /complain to the Nigeria Data Protection Commission/);
  assert.match(text, /a photo of your passport or ID/);
  assert.match(text, /We delete copies of ID 30 days after check-out, unless they are needed for a damage or deposit claim, in which case we delete them once it is settled\./);
  assert.doesNotMatch(text, /We don.t keep copies of guests. ID/);
});

test('privacy notice is in the sitemap and every footer links to it', () => {
  assert.match(read('sitemap.xml'), /<loc>https:\/\/tojaydlagos\.com\/privacy\/<\/loc>/);
});

test('privacy notice does not link to itself and no footer has empty list items', () => {
  const h = read('privacy/index.html');
  assert.doesNotMatch(h.split('<footer')[0], /href="\/privacy\/?"/);
  for (const f of withFooter) assert.doesNotMatch(read(f), /<li>\s*<\/li>/, f);
});

test('footers link to the privacy notice after Policies', () => {
  for (const f of withFooter) {
    const foot = read(f).split('<footer')[1].split('</footer>')[0];
    assert.match(foot, /<li><a href="\/policies\/">Policies<\/a><\/li><li><a href="\/privacy\/">Privacy<\/a><\/li><\/ul>/, f);
  }
});

test('guest details, the enquiry form and the booking details form link to the privacy notice', () => {
  const para = read('guest-details/index.html').split('How we use your details')[1].split('</p>')[0];
  assert.match(para, /Signing here is as binding as signing on paper\. Read our <a class="tlink" href="\/privacy\/">privacy notice<\/a>\.$/);
  assert.match(para, /We delete copies of your ID 30 days after you check out, unless they are needed for a damage or deposit claim\./);
  assert.match(read('book/index.html'), /How we use your details: see our <a class="tlink" href="\/privacy\/">privacy notice<\/a>/);
  assert.match(read('book.js'), /How we use your details: see our <a class=\\?"tlink\\?" href=\\?"\/privacy\/\\?"/);
});

test('the ID deletion sentence on the privacy notice matches /guest-details/ and /policies/', () => {
  const norm = (f) => read(f).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  assert.match(norm('policies/index.html'), /delete copies of ID 30 days after check-out/i);
  assert.match(norm('guest-details/index.html'), /delete copies of your ID 30 days after you check out/i);
});

test('home sticky bar quotes the same lowest rate as the home hero (From £35 a night)', () => {
  const h = read('index.html');
  assert.match(h, /From £35 a night/);
  const bar = h.match(/<div class="mbar">([\s\S]*?)<div class="mbar-a">/)[1].replace(/<[^>]+>/g, '');
  assert.strictEqual(bar, 'From£35 a night');
  assert.doesNotMatch(bar, /£100/);
  // /book/ opens on the entire home, so its bar stays at £100
  assert.match(read('book/index.html').match(/<div class="mbar">([\s\S]*?)<div class="mbar-a">/)[1], /£100 a night/);
});

test('Booking.com has no confirmed URL: config stays empty and it is plain text', () => {
  assert.match(read('config.js'), /BOOKING_COM:\s*""/);
  assert.match(read('stays/entire-home/index.html').replace(/<[^>]+>/g, ''), /Also listed on Airbnb · Booking\.com/);
});

test('@playwright/test is declared as a devDependency, matching PR #13', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.devDependencies['@playwright/test'], '^1.66.0');
  assert.strictEqual(pkg.devDependencies.pg, '^8.23.1');
  for (const k of ['test', 'test:integration', 'test:e2e']) assert.ok(pkg.scripts[k], k);
});

test('.gitignore carries the same Playwright entries as PR #13', () => {
  const lines = read('.gitignore').split('\n').map((l) => l.trim());
  for (const l of ['node_modules', 'test-results/', 'playwright-report/', 'blob-report/']) assert.ok(lines.includes(l), l);
});

test('C2: no "Prefer a platform", "instead" buttons or Vrbo on any public page (admin/ is private and out of scope)', () => {
  for (const f of pages.concat(['main.js']).filter((f) => f !== 'admin/index.html')) {
    const s = read(f);
    assert.doesNotMatch(s, /Prefer a platform/, f);
    assert.doesNotMatch(s, /Book on (Airbnb|Booking\.com) instead/, f);
    assert.doesNotMatch(s, /vrbo/i, f);
  }
});

test('C2: the stay page and main.js use the approved "Also listed on Airbnb · Booking.com" text', () => {
  assert.match(read('stays/entire-home/index.html').replace(/<[^>]+>/g, ''), /Also listed on Airbnb · Booking\.com/);
  assert.match(read('main.js'), /Also listed on /);
});

test('C2: payment reassurance next to the /book/ actions', () => {
  const h = read('book/index.html');
  assert.match(h, /Pay through the Tojayd Paystack link or business account only/);
  assert.match(h, /Guests pay the Tojayd business account directly\./);
});

test('C3: home H1 says 4-bedroom shortlet in Sangotedo, Lagos', () => {
  const h1 = read('index.html').match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1].replace(/<[^>]+>/g, '');
  assert.strictEqual(h1, '4-bedroom shortlet in Sangotedo, Lagos');
});

test('home trust section is byte-for-byte what main has (waiting for J on the trust line)', () => {
  const section = (h) => h.match(/<section class="trust"[\s\S]*?<\/section>/)[0];
  const main = execSync('git show origin/main:index.html', { cwd: ROOT, maxBuffer: 1 << 24 }).toString();
  assert.strictEqual(section(read('index.html')), section(main));
  assert.match(section(read('index.html')), /<b>Every guest registered<\/b><span>ID checked before the address and door code are sent<\/span>/);
});

test('header WhatsApp link on every page with the Book button', () => {
  for (const f of pages.filter((f) => /class="btn cta"/.test(read(f)) && f !== 'pay/index.html')) {
    assert.match(read(f), /class="hdr-wa wa-link"/, f);
  }
});

test('sticky mobile bar markup on home, /book/ and /corporate-stays/', () => {
  for (const f of ['index.html', 'book/index.html', 'corporate-stays/index.html']) {
    const h = read(f);
    assert.match(h, /<body[^>]*has-mbar/, f);
    assert.match(h, /class="mbar"/, f);
    assert.match(h, /class="mbar-a"/, f);
  }
});

test('no new forbidden wording in the files this branch touches', () => {
  // public files only: admin/, api/, db/ and pay/ are private or out of scope (PR #13 touches admin/index.html, which may say Vrbo)
  const PRIVATE = /^(test|e2e|node_modules|admin|api|db|pay)\//;
  const changed = execSync('git diff --name-only origin/main -- "*.html" "*.js" "*.css" "*.md"', { cwd: ROOT }).toString().trim().split('\n').filter((f) => f && !PRIVATE.test(f));
  for (const f of changed.filter((f) => fs.existsSync(path.join(ROOT, f)))) {
    const s = read(f);
    for (const w of [/generator/i, /vrbo/i, /luxury/i, /premium/i]) assert.doesNotMatch(s, w, `${f} ${w}`);
  }
});

test('the privacy notice is deployed: no .vercelignore keeps it out', () => {
  assert.ok(!require('node:fs').existsSync(require('node:path').join(ROOT, '.vercelignore')) || !/privacy/.test(read('.vercelignore')));
});
