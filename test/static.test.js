/* Static checks over the HTML: privacy draft, footers, wording rules. No browser, no network. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pages = execSync('git ls-files "*.html"', { cwd: ROOT }).toString().trim().split('\n');
// pay/ is out of scope for this branch (brief), admin/ and links/ have no site footer
const NO_FOOTER = ['admin/index.html', 'googleadad71d937b6e649.html', 'links/index.html', 'pay/index.html'];
const withFooter = pages.filter((f) => !NO_FOOTER.includes(f)).concat(['privacy/index.html']);

test('privacy draft page exists, is noindex, shows the draft notice and the placeholders', () => {
  const h = read('privacy/index.html');
  assert.match(h, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(h.replace(/<[^>]+>/g, ''), /Draft, awaiting approval\. This privacy notice is not yet approved and will not be published until it is\./);
  assert.strictEqual((h.match(/\[For J to confirm/g) || []).length, 2);
  assert.match(h, /Last updated: \[date of publication\]/);
  assert.match(h, /0707 006 9822/);
  assert.strictEqual((h.match(/<h1/g) || []).length, 1);
});

test('privacy draft is not in the sitemap', () => {
  assert.doesNotMatch(read('sitemap.xml'), /privacy/);
});

for (const f of withFooter) {
  test(`footer of ${f} links to /privacy/`, () => {
    const foot = read(f).split('<footer')[1];
    assert.ok(foot, 'page has a footer');
    assert.match(foot.split('</footer>')[0], /href="\/privacy\/"/);
  });
}

test('privacy link sits on the guest details page near "How we use your details"', () => {
  const h = read('guest-details/index.html');
  const para = h.split('How we use your details')[1].split('</p>')[0];
  assert.match(para, /href="\/privacy\/"/);
});

test('privacy link on the /book/ enquiry form and the booking details form', () => {
  const h = read('book/index.html');
  assert.match(h.split('id="nf"')[1].split('</form>')[0], /href="\/privacy\/"/);
  assert.match(read('book.js'), /class="pay-f"[\s\S]*href="\/privacy\/"/);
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
  const changed = execSync('git diff --name-only origin/main -- "*.html" "*.js" "*.css" "*.md"', { cwd: ROOT }).toString().trim().split('\n').filter((f) => f && !f.startsWith('test/') && !f.startsWith('e2e/') && !f.startsWith('node_modules'));
  for (const f of changed.filter((f) => fs.existsSync(path.join(ROOT, f)))) {
    const s = read(f);
    for (const w of [/generator/i, /Bayo Adetona/i, /vrbo/i, /luxury/i, /premium/i, /7903/]) assert.doesNotMatch(s, w, `${f} ${w}`);
  }
});
