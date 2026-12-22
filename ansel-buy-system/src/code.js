// Ansel Buy System — shtrix-kod chizish: EAN-13 (tovar) va Code 128 (chek raqami, boshqa kodlar).

const Code = (() => {
  'use strict';

  // ---------- EAN-13 ----------

  const LEFT = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  // Birinchi raqam chiziq qilib chizilmaydi, chap yarmidagi raqamlarning turidan bilinadi
  const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const flip = (bits) => bits.replace(/./g, (b) => (b === '1' ? '0' : '1'));
  const back = (bits) => [...bits].reverse().join('');

  function checkDigit(digits12) {
    const total = [...digits12].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0);
    return String((10 - (total % 10)) % 10);
  }
  // 12 ta raqamga tekshiruv raqamini qo'shadi
  const ean13 = (digits12) => digits12 + checkDigit(digits12);
  const isEan13 = (text) => /^\d{13}$/.test(text) && checkDigit(text.slice(0, 12)) === text[12];

  function eanBits(code) {
    const digits = [...code].map(Number);
    const left = digits.slice(1, 7).map((d, i) => (PARITY[digits[0]][i] === 'L' ? LEFT[d] : back(flip(LEFT[d]))));
    const right = digits.slice(7).map((d) => flip(LEFT[d]));
    return `101${left.join('')}01010${right.join('')}101`;
  }

  // ---------- Code 128 (B to'plami, faqat raqam bo'lsa ixcham C to'plami) ----------

  const WIDTHS = ('212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122'
    + '123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123'
    + '131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311'
    + '213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412'
    + '122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211'
    + '212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232').match(/.{6}/g);
  const START_B = 104;
  const START_C = 105;
  const STOP = '2331112';

  // Kodlab bo'lmaydigan belgi bo'lsa null
  function code128Bits(text) {
    if (!/^[ -~]+$/.test(text)) return null;
    const pairs = /^(\d\d)+$/.test(text) && text.length >= 4;
    const values = pairs ? text.match(/\d\d/g).map(Number) : [...text].map((ch) => ch.charCodeAt(0) - 32);
    const start = pairs ? START_C : START_B;
    const check = values.reduce((sum, value, i) => sum + value * (i + 1), start) % 103;
    const widths = [start, ...values, check].map((value) => WIDTHS[value]).join('') + STOP;
    return [...widths].map((width, i) => (i % 2 ? '0' : '1').repeat(Number(width))).join('');
  }

  const bitsOf = (text) => (isEan13(text) ? eanBits(text) : code128Bits(text));

  // Chiziqlar SVG rasmi; ikki yonida skaner talab qiladigan bo'sh joy bilan. Chizib bo'lmasa bo'sh matn.
  function svg(text, height = 40) {
    const bits = bitsOf(String(text ?? ''));
    if (!bits) return '';
    const quiet = 10;
    let path = '';
    for (const run of bits.matchAll(/1+/g)) path += `M${run.index + quiet} 0h${run[0].length}v${height}h-${run[0].length}z`;
    return `<svg class="barcode" viewBox="0 0 ${bits.length + quiet * 2} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true"><path d="${path}"/></svg>`;
  }

  return { ean13, isEan13, bitsOf, svg };
})();

if (typeof module === 'object') module.exports = Code;
