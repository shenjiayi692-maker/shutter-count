// Copied from findshuttercount.com (tools/shutter-count/lib/ratings.js), where the table is shown with its sources:
// https://findshuttercount.com/check-shutter-count-used-camera/
// Rated shutter life, as published by the camera maker itself.
// Rule: an entry goes in only when the maker's own page, press release or brochure states the figure.
// Figures from reviews, shops, forums or "shutter life" tables do not count. A model that is not
// here has no maker figure on file, and the result card says so instead of guessing.
//
// One row per camera: [model as written in the photo (EXIF Model), display name, figure, wording, maker, source].
//   wording: '' = plain figure, 'about' = the maker says "approximately" / 約, 'none' = no mechanical shutter.
//   source: where the maker states it .
// Sony's figures come from Sony's Japanese product pages and are Sony's own test with the
// electronic front curtain shutter, unless the source says otherwise.

const NIKON = 'Nikon', CANON = 'Canon', SONY = 'Sony', FUJI = 'Fujifilm', PENTAX = 'Ricoh Imaging';
const SONY_EFCS = "Sony Japan product page (Sony's own test, electronic front curtain shutter)";
const SONY_PAGE = "Sony Japan product page (Sony's own test)";
const sonyPress = (date) => `Sony Japan press release, ${date} (Sony's own test, electronic front curtain shutter)`;
const CANON_CHART_2020 = "Canon Canada EOS R System comparison chart (2020)";
const CANON_CHART_2024 = "Canon Canada full-frame EOS R System comparison chart (2024)";
const RICOH_PAGE = 'Ricoh Imaging Japan product page (tested in the assembled camera)';

const ROWS = [
  // Nikon
  ['NIKON D90', 'Nikon D90', 100000, '', NIKON, "Nikon's D90 announcement, 27 Aug 2008"],
  ['NIKON D300', 'Nikon D300', 150000, '', NIKON, 'Nikon USA press release, 23 Aug 2007'],
  ['NIKON D300S', 'Nikon D300S', 150000, '', NIKON, "Nikon's D300S announcement, 30 Jul 2009"],
  ['NIKON D700', 'Nikon D700', 150000, '', NIKON, "Nikon's D700 announcement, 1 Jul 2008"],
  ['NIKON D3', 'Nikon D3', 300000, '', NIKON, 'Nikon USA press release, 23 Aug 2007'],
  ['NIKON D3S', 'Nikon D3S', 300000, '', NIKON, "Nikon's D3S announcement, 14 Oct 2009"],
  ['NIKON D7000', 'Nikon D7000', 150000, '', NIKON, "Nikon's D7000 announcement, 15 Sep 2010"],
  ['NIKON D4', 'Nikon D4', 400000, '', NIKON, "Nikon's D4 announcement, 6 Jan 2012"],
  ['NIKON D800', 'Nikon D800', 200000, '', NIKON, "Nikon's D800/D800E announcement, 7 Feb 2012"],
  ['NIKON D800E', 'Nikon D800E', 200000, '', NIKON, "Nikon's D800/D800E announcement, 7 Feb 2012"],
  ['NIKON D600', 'Nikon D600', 150000, 'about', NIKON, "Nikon's D600 announcement, 13 Sep 2012"],
  ['NIKON D7100', 'Nikon D7100', 150000, '', NIKON, "Nikon's D7100 announcement, 21 Feb 2013"],
  ['NIKON Df', 'Nikon Df', 150000, '', NIKON, 'Nikon Df brochure (Nikon Asia)'],
  ['NIKON D810', 'Nikon D810', 200000, '', NIKON, 'Nikon USA press release, 26 Jun 2014'],
  ['NIKON D750', 'Nikon D750', 150000, '', NIKON, 'Nikon USA press release, 2014'],
  ['NIKON D7200', 'Nikon D7200', 150000, '', NIKON, "Nikon's D7200 announcement, 2 Mar 2015"],
  ['NIKON D5', 'Nikon D5', 400000, '', NIKON, 'Nikon USA press release, 5 Jan 2016'],
  ['NIKON D500', 'Nikon D500', 200000, '', NIKON, 'Nikon USA press release, 5 Jan 2016'],
  ['NIKON D7500', 'Nikon D7500', 150000, '', NIKON, 'Nikon D7500 brochure (Nikon Asia, 2017)'],
  ['NIKON D850', 'Nikon D850', 200000, '', NIKON, 'Nikon D850 brochure (Nikon Asia, 2017)'],
  ['NIKON Z 7', 'Nikon Z 7', 200000, '', NIKON, 'Nikon Z 7 / Z 6 brochure (2018)'],
  ['NIKON Z 6', 'Nikon Z 6', 200000, '', NIKON, 'Nikon Australia Z 6 product page'],
  ['NIKON Z f', 'Nikon Z f', 200000, '', NIKON, 'Nikon USA Z f product page'],
  ['NIKON Z 8', 'Nikon Z 8', 0, 'none', NIKON, "Nikon's Z 8 announcement, 10 May 2023"],
  ['NIKON Z 9', 'Nikon Z 9', 0, 'none', NIKON, "Nikon's Z 9 announcement, 28 Oct 2021"],
  // Canon (EOS R bodies the tool reads, plus the 1D Mark III)
  ['Canon EOS-1D Mark III', 'Canon EOS-1D Mark III', 300000, '', CANON, 'Canon Camera Museum'],
  ['Canon EOS RP', 'Canon EOS RP', 100000, '', CANON, CANON_CHART_2020],
  ['Canon EOS R6', 'Canon EOS R6', 300000, '', CANON, CANON_CHART_2020],
  ['Canon EOS R5', 'Canon EOS R5', 500000, 'about', CANON, CANON_CHART_2020],
  ['Canon EOS R3', 'Canon EOS R3', 500000, '', CANON, CANON_CHART_2024],
  ['Canon EOS R6m2', 'Canon EOS R6 Mark II', 400000, 'about', CANON, "Canon's EOS R6 Mark II product page"],
  ['Canon EOS R7', 'Canon EOS R7', 200000, '', CANON, "Canon Japan product page (Canon's own test, electronic first curtain)"],
  // Sony
  ['ILCE-7M3', 'Sony A7 III', 200000, 'about', SONY, sonyPress('27 Feb 2018')],
  ['ILCE-7RM2', 'Sony A7R II', 500000, 'about', SONY, sonyPress('26 Jun 2015')],
  ['ILCE-7SM2', 'Sony A7S II', 500000, 'about', SONY, sonyPress('18 Sep 2015')],
  ['ILCE-7RM3', 'Sony A7R III', 500000, 'about', SONY, SONY_EFCS],
  ['ILCE-7RM3A', 'Sony A7R III', 500000, 'about', SONY, SONY_EFCS],
  ['ILCE-7RM4', 'Sony A7R IV', 500000, 'about', SONY, SONY_EFCS],
  ['ILCE-7RM4A', 'Sony A7R IV', 500000, 'about', SONY, SONY_EFCS],
  ['ILCE-7RM5', 'Sony A7R V', 500000, 'about', SONY, 'Sony Japan product page'],
  ['ILCE-7SM3', 'Sony A7S III', 500000, 'about', SONY, SONY_EFCS],
  ['ILCE-9M2', 'Sony A9 II', 500000, 'about', SONY, SONY_EFCS],
  ['ILCE-1', 'Sony A1', 500000, 'about', SONY, SONY_PAGE],
  ['ILCE-7C', 'Sony A7C', 200000, 'about', SONY, sonyPress('15 Sep 2020')],
  ['ILCE-6500', 'Sony A6500', 200000, 'about', SONY, sonyPress('28 Oct 2016')],
  ['ILCE-6400', 'Sony A6400', 200000, 'about', SONY, SONY_EFCS],
  ['ILCE-6600', 'Sony A6600', 200000, 'about', SONY, SONY_EFCS],
  ['ILCE-6700', 'Sony A6700', 200000, 'about', SONY, SONY_EFCS],
  // Fujifilm (the file stores an image count, see parse.js)
  ['X-T2', 'Fujifilm X-T2', 150000, '', FUJI, 'Fujifilm X-T2 catalogue'],
  ['X-H2', 'Fujifilm X-H2', 500000, '', FUJI, "Fujifilm X-H2 product page (Fujifilm's own test)"],
  ['X-H2S', 'Fujifilm X-H2S', 500000, '', FUJI, "Fujifilm X-H2S product page (Fujifilm's own test)"],
  // Pentax
  ['PENTAX K10D', 'Pentax K10D', 100000, '', PENTAX, 'Ricoh Imaging Japan product page'],
  ['PENTAX K-3', 'Pentax K-3', 200000, '', PENTAX, RICOH_PAGE],
  ['PENTAX K-3 II', 'Pentax K-3 II', 200000, '', PENTAX, RICOH_PAGE],
  ['PENTAX K-1', 'Pentax K-1', 300000, '', PENTAX, RICOH_PAGE],
  ['PENTAX K-1 Mark II', 'Pentax K-1 Mark II', 300000, '', PENTAX, RICOH_PAGE],
  ['PENTAX KP', 'Pentax KP', 100000, '', PENTAX, RICOH_PAGE],
  ['PENTAX K-3 Mark III', 'Pentax K-3 Mark III', 300000, '', PENTAX, "Ricoh Imaging Japan product page (Ricoh's own test in the assembled camera)"],
];

// "NIKON Z 6", "Nikon Z6" and "NIKON Z 6 " are the same camera; "NIKON Z 6_2" (the Z 6II) is not.
export const modelKey = (model) => String(model || '').toUpperCase().replace(/[\s-]+/g, '');

// The same source line in Japanese, for the Japanese pages .
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const jaDate = (d) => d.replace(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/, (_, day, mon, year) => `${year}年${MONTHS[mon]}月${day}日`).replace(/^(\d{4})$/, '$1年');
const SRC_JA = {
  [SONY_EFCS]: 'ソニー（日本）の製品ページ（ソニーの社内試験、電子先幕シャッター使用時）',
  [SONY_PAGE]: 'ソニー（日本）の製品ページ（ソニーの社内試験）',
  'Sony Japan product page': 'ソニー（日本）の製品ページ',
  [CANON_CHART_2020]: 'キヤノンカナダのEOS Rシステム比較表（2020年）',
  [CANON_CHART_2024]: 'キヤノンカナダのフルサイズEOS Rシステム比較表（2024年）',
  'Canon Camera Museum': 'キヤノンカメラミュージアム',
  "Canon's EOS R6 Mark II product page": 'キヤノンのEOS R6 Mark II製品ページ',
  "Canon Japan product page (Canon's own test, electronic first curtain)": 'キヤノン（日本）の製品ページ（キヤノンの社内試験、電子先幕シャッター使用時）',
  'Nikon Df brochure (Nikon Asia)': 'ニコンDfのカタログ（Nikon Asia）',
  'Nikon D7500 brochure (Nikon Asia, 2017)': 'ニコンD7500のカタログ（Nikon Asia、2017年）',
  'Nikon D850 brochure (Nikon Asia, 2017)': 'ニコンD850のカタログ（Nikon Asia、2017年）',
  'Nikon Z 7 / Z 6 brochure (2018)': 'ニコンZ 7 / Z 6のカタログ（2018年）',
  'Nikon Australia Z 6 product page': 'ニコンオーストラリアのZ 6製品ページ',
  'Nikon USA Z f product page': 'ニコンUSAのZ f製品ページ',
  'Fujifilm X-T2 catalogue': '富士フイルムX-T2のカタログ',
  "Fujifilm X-H2 product page (Fujifilm's own test)": '富士フイルムX-H2の製品ページ（富士フイルムの社内試験）',
  "Fujifilm X-H2S product page (Fujifilm's own test)": '富士フイルムX-H2Sの製品ページ（富士フイルムの社内試験）',
  'Ricoh Imaging Japan product page': 'リコーイメージング（日本）の製品ページ',
  [RICOH_PAGE]: 'リコーイメージング（日本）の製品ページ（シャッターをカメラに組み込んだ状態での試験）',
  "Ricoh Imaging Japan product page (Ricoh's own test in the assembled camera)": 'リコーイメージング（日本）の製品ページ（シャッターをカメラに組み込んだ状態でリコーが実施した社内試験）',
};
export function sourceJa(src) {
  if (SRC_JA[src]) return SRC_JA[src];
  let m = src.match(/^Nikon's (.+) announcement, (.+)$/);
  if (m) return `ニコンの${m[1]}発表資料（${jaDate(m[2])}）`;
  m = src.match(/^Sony Japan press release, (.+?) \(Sony's own test, electronic front curtain shutter\)$/);
  if (m) return `ソニー（日本）のプレスリリース（${jaDate(m[1])}、ソニーの社内試験、電子先幕シャッター使用時）`;
  m = src.match(/^Nikon USA press release, (.+)$/);
  if (m) return `ニコンUSAのプレスリリース（${jaDate(m[1])}）`;
  return src;
}

const BY_MODEL = new Map(ROWS.map(([model, name, n, q, by, src]) => [modelKey(model), { name, n, q, by, src, srcJa: sourceJa(src) }]));

// The maker's rated shutter life for the camera that wrote the photo, or null when none is on file.
export function ratingFor(model) {
  const r = BY_MODEL.get(modelKey(model));
  return r ? { ...r } : null;
}

// Every row.
export const RATINGS = ROWS.map(([model, name, n, q, by, src]) => ({ model, name, n, q, by, src, srcJa: sourceJa(src) }));
