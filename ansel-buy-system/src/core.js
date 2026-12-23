// Ansel Buy System — hisob-kitob mantiqi: tovar, mijoz, sotuv, qarz, kassa, kunlik hisobot, zaxira.
// Tovar hujjatlari va yetkazib beruvchilar goods.js da, tahlil hisobotlari stats.js da.
//
// Bu yerda ekran ham, xotira ham yo'q. Har bir amal holatni o'zgartirmaydi, faqat
// "qanday yozuvlar qo'shilishi kerak" ro'yxatini (changes) qaytaradi. Chaqiruvchi uni avval
// xotiraga yozadi, keyin apply() bilan holatga qo'llaydi.
//
// Ombor, kassa va qarz harakatlari faqat qo'shiladi: hech qachon tahrirlanmaydi va o'chirilmaydi.
// Xato yozuv teskari yozuv bilan bekor qilinadi. Qoldiqlar shu harakatlar yig'indisidan chiqadi.
// Pul — butun so'm, miqdor — 3 xonagacha kasr.

const Core = ((Fmt) => {
  'use strict';

  const APP_ID = 'ansel-buy-system';
  const DATA_VERSION = 2;
  // Ma'lumotnomalar va hujjatlar: yozuv id bo'yicha almashtiriladi
  const RECORDS = ['products', 'photos', 'suppliers', 'docs', 'customers', 'groups', 'notes', 'sellers', 'cashTypes', 'sales', 'returns', 'meta'];
  // Harakatlar: faqat qo'shiladi
  const MOVES = ['stockMoves', 'cashMoves', 'debtMoves', 'supplierMoves', 'closings'];
  const COLLECTIONS = [...RECORDS, ...MOVES];

  const METHODS = ['cash', 'card', 'transfer'];
  const METHOD_LABELS = { cash: 'Naqd', card: 'Karta', transfer: "O'tkazma" };

  const UNITS = ['dona', 'komplekt', 'juft', 'quti', 'metr', 'm²', 'kg', 'litr'];
  const WHOLE_UNITS = new Set(['dona', 'komplekt', 'juft', 'quti']);

  // Kassa harakati turlari. group — hisobotda qaysi qatorga tushishi, manual — qo'lda kiritiladi.
  // Foydalanuvchi o'zi qo'shgan turlar cashTypes da turadi (cashType funksiyasiga qarang).
  const CATEGORIES = {
    sale: { kind: 'in', group: 'sale', label: 'Savdo' },
    debt: { kind: 'in', group: 'debt', label: "Qarz to'lovi" },
    opening: { kind: 'in', group: 'income', label: "Boshlang'ich kassa", manual: true },
    ownerIn: { kind: 'in', group: 'income', label: "Egasi qo'shdi", manual: true },
    otherIn: { kind: 'in', group: 'income', label: 'Boshqa kirim', manual: true },
    rent: { kind: 'out', group: 'expense', label: 'Ijara', manual: true },
    salary: { kind: 'out', group: 'expense', label: 'Ish haqi', manual: true },
    delivery: { kind: 'out', group: 'expense', label: 'Yetkazib berish, transport', manual: true },
    utility: { kind: 'out', group: 'expense', label: "Kommunal to'lovlar", manual: true },
    food: { kind: 'out', group: 'expense', label: 'Ovqat', manual: true },
    ads: { kind: 'out', group: 'expense', label: 'Reklama', manual: true },
    repair: { kind: 'out', group: 'expense', label: "Ta'mirlash", manual: true },
    tax: { kind: 'out', group: 'expense', label: 'Soliq', manual: true },
    otherOut: { kind: 'out', group: 'expense', label: 'Boshqa xarajat', manual: true },
    owner: { kind: 'out', group: 'owner', label: 'Egasi oldi', manual: true },
    purchase: { kind: 'out', group: 'purchase', label: 'Tovar xaridi' },
    refund: { kind: 'out', group: 'refund', label: 'Qaytgan tovar puli' },
    moveIn: { kind: 'in', group: 'move', label: "Boshqa kassadan o'tkazildi" },
    moveOut: { kind: 'out', group: 'move', label: "Boshqa kassaga o'tkazildi" },
    extra: { kind: 'in', group: 'diff', label: 'Kassada ortiqcha chiqdi' },
    short: { kind: 'out', group: 'diff', label: 'Kassada kam chiqdi' },
  };

  // Hisobotdagi kassa jadvali qatorlari (shu tartibda)
  const KASSA_ROWS = [
    { key: 'sale', label: 'Savdodan tushdi', always: true },
    { key: 'debt', label: "Qarz to'lovlari", always: true },
    { key: 'income', label: 'Boshqa kirim' },
    { key: 'expense', label: 'Xarajatlar', always: true },
    { key: 'purchase', label: 'Tovar xaridi' },
    { key: 'refund', label: 'Qaytgan tovar puli' },
    { key: 'owner', label: 'Egasi oldi' },
    { key: 'move', label: "Kassalar orasida o'tkazma" },
    { key: 'diff', label: 'Sanashdagi farq' },
  ];

  const DEFAULT_SETTINGS = {
    shopName: 'ANSEL', phone: '', address: '', receiptNote: 'Xaridingiz uchun rahmat!', receiptWidth: 80,
    receiptLogo: true, receiptCode: true, plan: 0,
  };

  // Foydalanuvchiga aynan shu matn ko'rsatiladigan xato.
  class UserError extends Error {
    constructor(message) { super(message); this.name = 'UserError'; }
  }

  // ---------- Yordamchilar ----------

  const round3 = (n) => Math.round(n * 1000) / 1000;
  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
  const signed = (move) => (move.kind === 'in' ? move.amount : -move.amount);
  const lineSum = (qty, price) => Math.round(qty * price);
  const push = (map, key, value) => { if (map.has(key)) map.get(key).push(value); else map.set(key, [value]); };

  let sequence = 0;
  function newId(ts) {
    // Vaqt bilan boshlanadi, shuning uchun yozuvlar id bo'yicha ham ketma-ket turadi.
    sequence = (sequence + 1) % 36 ** 4;
    const random = crypto.getRandomValues(new Uint32Array(2));
    return [
      ts.toString(36).padStart(9, '0'),
      sequence.toString(36).padStart(4, '0'),
      (random[0].toString(36) + random[1].toString(36)).slice(0, 10).padStart(10, '0'),
    ].join('-');
  }

  // by — amalni bajargan xodim (dasturda hozir tanlangani)
  const context = (now = Date.now(), by = null) => ({ now, day: Fmt.dayKey(now), by, id: () => newId(now) });
  const contextOf = (state) => { const seller = sellerNow(state); return context(Date.now(), seller && seller.id); };
  const stamp = (ctx) => ({ id: ctx.id(), ts: ctx.now, day: ctx.day, by: ctx.by || null });

  function cleanText(value, label, max = 200, required = true) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (!text && required) throw new UserError(`${label}ni kiriting`);
    if (text.length > max) throw new UserError(`${label} ${max} belgidan oshmasin`);
    return text;
  }

  function cleanMoney(value, label, min = 0) {
    if (value === null || value === undefined || value === '') throw new UserError(`${label}ni kiriting`);
    if (!Number.isSafeInteger(value) || value < min) {
      throw new UserError(min > 0 ? `${label} 0 dan katta bo'lsin` : `${label} noto'g'ri`);
    }
    if (value > 1e12) throw new UserError(`${label} juda katta, nollar sonini tekshiring`);
    return value;
  }

  function cleanPercent(value, label) {
    if (!value) return 0;
    if (!Number.isFinite(value) || value < 0 || value > 100) throw new UserError(`${label} 0 dan 100 gacha bo'lsin`);
    return Math.round(value * 100) / 100;
  }

  function cleanQty(value, unit, label = 'Miqdor', allowZero = false) {
    if (value === null || value === undefined || Number.isNaN(value)) throw new UserError(`${label}ni kiriting`);
    if (typeof value !== 'number' || value < 0 || (!allowZero && value === 0)) {
      throw new UserError(`${label} 0 dan katta bo'lsin`);
    }
    if (value > 1e6) throw new UserError(`${label} juda katta`);
    if (WHOLE_UNITS.has(unit) && !Number.isInteger(value)) throw new UserError(`${label}: "${unit}" butun son bo'lsin`);
    return round3(value);
  }

  function cleanMethod(value) {
    if (!METHODS.includes(value)) throw new UserError("To'lov turini tanlang");
    return value;
  }

  function cleanDueDay(value, today) {
    if (!value) return null;
    if (!Fmt.isDay(value)) throw new UserError("Qaytarish sanasi noto'g'ri");
    if (today && value < today) throw new UserError("Qaytarish sanasi o'tib ketgan kun bo'lmasin");
    return value;
  }

  // ---------- Holat ----------

  // Dasturning birinchi versiyasida bu maydonlar yo'q edi
  const PRODUCT = { kind: 'goods', sku: '', color: '', size: '', brand: '', note: '', photos: [], supplierId: null };
  const CUSTOMER = { phone2: '', birthday: null, groupIds: [] };

  function createState(data) {
    const state = {
      // Quyidagilar yozuvlardan hisoblab chiqariladi, saqlanmaydi
      qty: new Map(), debt: new Map(), supplierDebt: new Map(), kassa: { cash: 0, card: 0, transfer: 0 },
      reversed: new Set(), returnsBySale: new Map(), debtsByCustomer: new Map(),
      lastNo: { sale: 0, return: 0, in: 0, out: 0, count: 0, price: 0 }, cache: new Map(),
    };
    for (const name of RECORDS) state[name] = new Map();
    for (const name of MOVES) state[name] = [];
    return data ? apply(state, data) : state;
  }

  const addTo = (map, key, amount) => map.set(key, (map.get(key) || 0) + amount);

  function apply(state, changes) {
    const { lastNo } = state;
    for (const p of changes.products || []) state.products.set(p.id, { ...PRODUCT, ...p });
    for (const c of changes.customers || []) state.customers.set(c.id, { ...CUSTOMER, ...c });
    for (const name of ['photos', 'suppliers', 'groups', 'notes', 'sellers', 'cashTypes', 'meta']) {
      for (const record of changes[name] || []) state[name].set(record.id, record);
    }
    for (const d of changes.docs || []) {
      state.docs.set(d.id, d);
      lastNo[d.type] = Math.max(lastNo[d.type], d.no);
    }
    for (const s of changes.sales || []) {
      state.sales.set(s.id, s);
      lastNo.sale = Math.max(lastNo.sale, s.no);
    }
    for (const r of changes.returns || []) {
      state.returns.set(r.id, r);
      push(state.returnsBySale, r.saleId, r);
      lastNo.return = Math.max(lastNo.return, r.no || 0);
    }
    for (const m of changes.stockMoves || []) state.qty.set(m.productId, round3(stockOf(state, m.productId) + m.qty));
    for (const m of changes.cashMoves || []) state.kassa[m.method] += signed(m);
    for (const m of changes.debtMoves || []) {
      addTo(state.debt, m.customerId, m.amount);
      push(state.debtsByCustomer, m.customerId, m);
    }
    for (const m of changes.supplierMoves || []) addTo(state.supplierDebt, m.supplierId, m.amount);
    for (const name of MOVES) {
      for (const m of changes[name] || []) {
        state[name].push(m);
        if (m.reversalOf) state.reversed.add(m.reversalOf);
      }
    }
    state.cache.clear();
    return state;
  }

  const draft = () => Object.fromEntries(COLLECTIONS.map((name) => [name, []]));

  // Og'ir hisoblar holat o'zgarmaguncha qayta bajarilmaydi.
  function memo(state, key, compute) {
    if (!state.cache.has(key)) state.cache.set(key, compute());
    return state.cache.get(key);
  }

  const stockOf = (state, productId) => state.qty.get(productId) || 0;
  const debtOf = (state, customerId) => state.debt.get(customerId) || 0;
  const kassaTotal = (state) => state.kassa.cash + state.kassa.card + state.kassa.transfer;
  const settingsOf = (state) => ({ ...DEFAULT_SETTINGS, ...(state.meta.get('settings') || {}).value });
  const flagsOf = (state) => ({ ...(state.meta.get('flags') || {}).value });
  const isService = (product) => product.kind === 'service'; // xizmat: ombori yo'q, har doim sotiladi
  const available = (state, product) => (isService(product) ? Infinity : stockOf(state, product.id));

  // Hozir kim ishlayapti: savdo va boshqa yozuvlar shu xodim nomiga tushadi
  function sellerNow(state) {
    const seller = state.sellers.get(flagsOf(state).seller);
    return seller && !seller.archived ? seller : null;
  }

  // Kassa harakatining turi: dasturdagi yoki foydalanuvchi qo'shgani
  function cashType(state, key) {
    if (CATEGORIES[key]) return CATEGORIES[key];
    const own = state.cashTypes.get(key);
    return own && { kind: own.kind, group: own.kind === 'in' ? 'income' : 'expense', label: own.label, manual: true };
  }
  const manualCashTypes = (state, kind) => [
    ...Object.entries(CATEGORIES).filter(([, c]) => c.manual && c.kind === kind).map(([key, c]) => ({ key, label: c.label, own: false })),
    ...[...state.cashTypes.values()].filter((t) => !t.archived && t.kind === kind).map((t) => ({ key: t.id, label: t.label, own: true })),
  ];

  const active = (state, name, by = 'name') => memo(state, `active:${name}`, () => [...state[name].values()]
    .filter((r) => !r.archived).sort((a, b) => a[by].localeCompare(b[by])));
  const activeProducts = (state) => active(state, 'products');
  const activeCustomers = (state) => active(state, 'customers');
  const categories = (state) => memo(state, 'categories', () => [...new Set(activeProducts(state).map((p) => p.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b)));

  const mustHave = (name, label) => (state, id) => {
    const record = state[name].get(id);
    if (!record || record.archived) throw new UserError(`${label} topilmadi`);
    return record;
  };
  const mustProduct = mustHave('products', 'Tovar');
  const mustCustomer = mustHave('customers', 'Mijoz');

  // ---------- Yozuv yasash ----------

  const stockMove = (ctx, productId, type, qty, cost, extra) => ({ ...stamp(ctx), productId, type, qty, cost, note: '', ...extra });
  const cashMove = (ctx, category, method, amount, extra) => ({
    ...stamp(ctx), kind: (CATEGORIES[category] || extra).kind, category, method, amount, note: '', ...extra,
  });
  const debtMove = (ctx, customerId, type, amount, extra) => ({ ...stamp(ctx), customerId, type, amount, note: '', ...extra });

  function ensureFunds(state, method, amount) {
    if (state.kassa[method] < amount) {
      throw new UserError(`Kassada pul yetmaydi: ${METHOD_LABELS[method]} — ${Fmt.som(state.kassa[method])} bor, ${Fmt.som(amount)} kerak`);
    }
  }

  // Teskari yozuv: turi o'sha, summasi manfiy. Shunda hisobotdagi jami ham to'g'rilanadi.
  function reverseCash(state, move, ctx) {
    if (signed(move) > 0) ensureFunds(state, move.method, move.amount);
    return { ...move, ...stamp(ctx), amount: -move.amount, reversalOf: move.id };
  }

  function ensureOpen(state, move) {
    if (!move) throw new UserError('Yozuv topilmadi');
    if (move.reversalOf || state.reversed.has(move.id)) throw new UserError('Bu yozuv allaqachon bekor qilingan');
    return move;
  }

  // O'rtacha tan narx. 0 — "kelish narxi noma'lum" degani, o'rtachani buzmasin.
  function averageCost(qtyBefore, costBefore, qtyIn, costIn) {
    if (costIn === 0) return costBefore;
    if (qtyBefore <= 0 || costBefore === 0) return costIn;
    return Math.round((qtyBefore * costBefore + qtyIn * costIn) / (qtyBefore + qtyIn));
  }

  // ---------- Tovarlar ----------

  // Kiritilgan maydonlardan tovar yozuvini tekshirib yasaydi (rasmlari changes ga qo'shiladi)
  function buildProduct(input, old, changes, ctx) {
    const service = (old ? old.kind : input.kind) === 'service';
    const unit = UNITS.includes(input.unit) ? input.unit : 'dona';
    const text = (name, label, max) => cleanText(input[name] ?? (old ? old[name] : ''), label, max, false);
    return {
      id: old ? old.id : ctx.id(),
      kind: service ? 'service' : 'goods',
      name: cleanText(input.name, service ? 'Xizmat nomi' : 'Tovar nomi', 120),
      category: text('category', 'Tovar turi', 60),
      unit,
      sku: text('sku', 'Artikul', 40),
      barcode: text('barcode', 'Shtrix-kod', 64).replace(/\s/g, ''),
      cost: service && !input.cost ? 0 : cleanMoney(input.cost, 'Kelish narxi'),
      price: cleanMoney(input.price, 'Sotuv narxi', 1),
      minQty: input.minQty && !service ? cleanQty(input.minQty, unit, 'Kam qoldiq chegarasi') : 0,
      color: text('color', 'Rangi', 60),
      size: text('size', "O'lchami", 60),
      brand: text('brand', 'Ishlab chiqaruvchi', 60),
      note: text('note', 'Tavsif', 500),
      photos: input.photos ? savePhotos(changes, old ? old.photos : [], input.photos, ctx) : old ? old.photos : [],
      supplierId: old ? old.supplierId : null,
      archived: false,
      createdAt: old ? old.createdAt : ctx.now,
      updatedAt: ctx.now,
    };
  }

  function saveProduct(state, input, ctx = contextOf(state)) {
    const old = input.id ? mustProduct(state, input.id) : null;
    const changes = draft();
    const product = buildProduct(input, old, changes, ctx);
    const { unit } = product;
    ensureUnique(state, product);
    if (old && WHOLE_UNITS.has(unit) && !Number.isInteger(stockOf(state, old.id))) {
      throw new UserError(`Qoldiq butun son emas, o'lchovni "${unit}" qilib bo'lmaydi`);
    }
    changes.products.push(product);
    if (!old && input.qty && !isService(product)) {
      changes.stockMoves.push(stockMove(ctx, product.id, 'opening', cleanQty(input.qty, unit, 'Qoldiq'), product.cost));
    }
    // Narx tarixi yo'qolmasin: tahrirlash oynasida o'zgargan narx ham "Qayta baholash" ro'yxatiga tushadi
    if (old && old.price !== product.price) {
      changes.docs.push({
        ...stamp(ctx), type: 'price', no: state.lastNo.price + 1, name: '', status: 'done', auto: true, doneAt: ctx.now,
        note: '', lines: [{ productId: old.id, old: old.price, price: product.price, cost: product.cost }],
      });
    }
    return { changes, product };
  }

  function ensureUnique(state, product) {
    for (const other of activeProducts(state)) {
      if (other.id === product.id) continue;
      if (Fmt.key(other.name) === Fmt.key(product.name)) throw new UserError(`"${other.name}" nomli tovar bor`);
      if (product.barcode && other.barcode === product.barcode) throw new UserError(`Bu shtrix-kod "${other.name}" tovariga yozilgan`);
    }
  }

  const MAX_PHOTOS = 4;
  const isImage = (text) => /^data:image\/[\w+.-]+[;,]/.test(text) && text.length < 600000;
  // list — eski rasm id si yoki yangi rasm { data, thumb } (thumb — ro'yxatlar uchun kichigi).
  // Olib tashlangan rasm o'rnini bo'shatadi.
  function savePhotos(changes, before, list, ctx) {
    if (list.length > MAX_PHOTOS) throw new UserError(`Bitta tovarga ko'pi bilan ${MAX_PHOTOS} ta rasm qo'yiladi`);
    const ids = list.map((item) => {
      if (before.includes(item)) return item;
      if (!isImage(item.data) || !isImage(item.thumb)) throw new UserError("Rasm fayli to'g'ri kelmadi, boshqasini tanlang");
      const photo = { id: ctx.id(), data: item.data, thumb: item.thumb };
      changes.photos.push(photo);
      return photo.id;
    });
    for (const id of before) if (!ids.includes(id)) changes.photos.push({ id, data: '', thumb: '' });
    return ids;
  }
  const photosOf = (state, product) => product.photos.map((id) => state.photos.get(id)).filter((photo) => photo && photo.data);

  // Nofaol tovar sotuvda ko'rinmaydi, tarixi va eski hisobotlari turadi.
  function archiveProduct(state, id, ctx = contextOf(state)) {
    const product = mustProduct(state, id);
    const left = stockOf(state, id);
    if (left > 0) throw new UserError(`Omborda ${Fmt.qty(left)} ${product.unit} ${product.name} bor. Avval hisobdan chiqaring, keyin nofaol qilasiz`);
    const changes = draft();
    changes.products.push({ ...product, archived: true, updatedAt: ctx.now });
    return { changes };
  }

  function restoreProduct(state, id, ctx = contextOf(state)) {
    const product = state.products.get(id);
    if (!product) throw new UserError('Tovar topilmadi');
    ensureUnique(state, product);
    const changes = draft();
    changes.products.push({ ...product, archived: false, updatedAt: ctx.now });
    return { changes };
  }

  // Bir nechta tovarning turi birdan o'zgaradi (yoki tur nomi hammasida almashadi)
  function setCategory(state, ids, category, ctx = contextOf(state)) {
    const name = cleanText(category, 'Tovar turi', 60, false);
    const changes = draft();
    for (const id of ids) changes.products.push({ ...state.products.get(id), category: name, updatedAt: ctx.now });
    return { changes };
  }

  // Bitta tovar sanab chiqildi: dasturdagi qoldiq haqiqiysiga tenglashtiriladi.
  function stockCount(state, input, ctx = contextOf(state)) {
    const product = mustProduct(state, input.productId);
    const actual = cleanQty(input.qty, product.unit, 'Haqiqiy qoldiq', true);
    const diff = round3(actual - stockOf(state, product.id));
    if (diff === 0) throw new UserError("Dasturda ham shuncha, farq yo'q");
    const changes = draft();
    changes.stockMoves.push(stockMove(ctx, product.id, 'count', diff, product.cost, {
      note: cleanText(input.note, 'Izoh', 300, false),
    }));
    return { changes, diff };
  }

  // Hujjatga bog'lanmagan yozuv: boshlang'ich qoldiq yoki bitta tovarni sanash
  const canCancelStock = (state, move) => (move.type === 'opening' || move.type === 'count')
    && !move.docId && !move.reversalOf && !state.reversed.has(move.id) && !state.products.get(move.productId).archived;

  function cancelStockMove(state, id, ctx = contextOf(state)) {
    const move = ensureOpen(state, state.stockMoves.find((m) => m.id === id));
    if (move.saleId) throw new UserError('Bu sotuv yozuvi. Sotuvni ochib, "Qaytarish yoki bekor qilish"ni bosing');
    if (!canCancelStock(state, move)) throw new UserError("Bu yozuvni bekor qilib bo'lmaydi");
    const product = mustProduct(state, move.productId);
    if (stockOf(state, product.id) < move.qty) throw new UserError("Bu tovarning bir qismi sotilgan, bekor qilib bo'lmaydi");
    const changes = draft();
    changes.stockMoves.push({ ...move, ...stamp(ctx), qty: -move.qty, reversalOf: move.id });
    return { changes };
  }

  // ---------- Mijozlar ----------

  function saveCustomer(state, input, ctx = contextOf(state)) {
    const old = input.id ? mustCustomer(state, input.id) : null;
    const customer = {
      id: old ? old.id : ctx.id(),
      name: cleanText(input.name, 'Mijoz ismi', 120),
      phone: cleanText(input.phone, 'Telefon', 40, false),
      phone2: cleanText(input.phone2 ?? (old ? old.phone2 : ''), 'Ikkinchi telefon', 40, false),
      address: cleanText(input.address, 'Manzil', 200, false),
      note: cleanText(input.note, 'Izoh', 300, false),
      birthday: input.birthday === undefined ? (old ? old.birthday : null) : cleanBirthday(input.birthday, ctx.day),
      groupIds: input.groupIds === undefined ? (old ? old.groupIds : []) : input.groupIds.filter((id) => state.groups.has(id)),
      archived: false,
      createdAt: old ? old.createdAt : ctx.now,
      updatedAt: ctx.now,
    };
    const phone = Fmt.phoneDigits(customer.phone).slice(-9);
    if (phone.length >= 7) {
      const same = activeCustomers(state).find((c) => c.id !== customer.id && Fmt.phoneDigits(c.phone).slice(-9) === phone);
      if (same) throw new UserError(`Bu telefon raqami "${same.name}" nomida bor`);
    }
    const changes = draft();
    changes.customers.push(customer);
    if (!old && input.debt) {
      const next = apply(createState(), { customers: [customer] });
      changes.debtMoves.push(...addOldDebt(next, { ...input, customerId: customer.id, amount: input.debt }, ctx).changes.debtMoves);
    }
    return { changes, customer };
  }

  function cleanBirthday(value, today) {
    if (!value) return null;
    if (!Fmt.isDay(value) || value > today) throw new UserError("Tug'ilgan kun noto'g'ri");
    return value;
  }

  function archiveCustomer(state, id, ctx = contextOf(state)) {
    const customer = mustCustomer(state, id);
    if (debtOf(state, id) !== 0) throw new UserError(`${customer.name} — ${Fmt.som(debtOf(state, id))} qarzi bor, o'chirib bo'lmaydi`);
    const changes = draft();
    changes.customers.push({ ...customer, archived: true, updatedAt: ctx.now });
    return { changes };
  }

  // ---------- Kichik ro'yxatlar: mijoz guruhi, eslatma, xodim, kassa turi ----------

  // Yangi yozuv yaratadi yoki borini yangilaydi; nomi takrorlanmasin
  function saveRecord(state, name, input, fields, label, by = 'name') {
    const old = input.id ? mustHave(name, label)(state, input.id) : null;
    return (ctx) => {
      const record = { ...old, id: old ? old.id : ctx.id(), ...fields, archived: false, createdAt: old ? old.createdAt : ctx.now };
      if (by) {
        const same = active(state, name, by).find((r) => r.id !== record.id && Fmt.key(r[by]) === Fmt.key(record[by]) && r.kind === record.kind);
        if (same) throw new UserError(`"${same[by]}" allaqachon bor`);
      }
      const changes = draft();
      changes[name].push(record);
      return { changes, record };
    };
  }
  function archiveRecord(state, name, id) {
    const changes = draft();
    changes[name].push({ ...state[name].get(id), archived: true });
    return { changes };
  }

  // Guruhdagi mijozga to'lov oynasida shuncha foiz chegirma taklif qilinadi
  const saveGroup = (state, input, ctx = contextOf(state)) => saveRecord(state, 'groups', input, {
    name: cleanText(input.name, 'Guruh nomi', 40), discount: cleanPercent(input.discount, 'Chegirma'),
  }, 'Guruh')(ctx);

  // Guruh a'zolari: ro'yxatdagi mijozlar guruhga kiradi, qolganlari chiqadi
  function setMembers(state, groupId, ids, ctx = contextOf(state)) {
    mustHave('groups', 'Guruh')(state, groupId);
    const wanted = new Set(ids);
    const changes = draft();
    for (const c of activeCustomers(state)) {
      if (c.groupIds.includes(groupId) === wanted.has(c.id)) continue;
      const groupIds = wanted.has(c.id) ? [...c.groupIds, groupId] : c.groupIds.filter((id) => id !== groupId);
      changes.customers.push({ ...c, groupIds, updatedAt: ctx.now });
    }
    return { changes };
  }

  const groupsOf = (state, customer) => customer.groupIds.map((id) => state.groups.get(id)).filter((g) => g && !g.archived);
  // Mijozning eng katta guruh chegirmasi
  const discountOf = (state, customer) => groupsOf(state, customer).reduce((best, g) => (g.discount > (best ? best.discount : 0) ? g : best), null);

  const saveSeller = (state, input, ctx = contextOf(state)) => saveRecord(state, 'sellers', input, {
    name: cleanText(input.name, 'Xodim ismi', 80), phone: cleanText(input.phone, 'Telefon', 40, false), percent: cleanPercent(input.percent, 'Savdodan foiz'),
  }, 'Xodim')(ctx);

  const saveCashType = (state, input, ctx = contextOf(state)) => {
    const label = cleanText(input.label, 'Tur nomi', 60);
    const old = input.id && state.cashTypes.get(input.id);
    const kind = (old || input).kind === 'in' ? 'in' : 'out'; // yozuvlari bor turning yo'nalishi almashmaydi
    if (Object.values(CATEGORIES).some((c) => c.kind === kind && Fmt.key(c.label) === Fmt.key(label))) throw new UserError(`"${label}" allaqachon bor`);
    return saveRecord(state, 'cashTypes', input, { label, kind }, 'Tur', 'label')(ctx);
  };

  // Mijoz haqidagi qayd yoki kunga qo'yilgan eslatma (dueDay bo'lsa, bosh sahifada chiqadi)
  function saveNote(state, input, ctx = contextOf(state)) {
    if (input.customerId) mustCustomer(state, input.customerId);
    if (input.dueDay && !Fmt.isDay(input.dueDay)) throw new UserError("Eslatma sanasi noto'g'ri");
    const fields = {
      text: cleanText(input.text, 'Matn', 500), customerId: input.customerId || null, dueDay: input.dueDay || null,
    };
    if (!input.id) Object.assign(fields, { ts: ctx.now, day: ctx.day, by: ctx.by || null, doneAt: null });
    return saveRecord(state, 'notes', input, fields, 'Eslatma', '')(ctx);
  }
  function markNote(state, id, done, ctx = contextOf(state)) {
    const changes = draft();
    changes.notes.push({ ...mustHave('notes', 'Eslatma')(state, id), doneAt: done ? ctx.now : null });
    return { changes };
  }
  // Bajarilmagan eslatmalar, sanasi yaqini birinchi
  const openNotes = (state) => memo(state, 'openNotes', () => [...state.notes.values()]
    .filter((n) => !n.archived && n.dueDay && !n.doneAt).sort((a, b) => a.dueDay.localeCompare(b.dueDay) || a.ts - b.ts));

  // Yaqin kunlarda tug'ilgan kuni bor mijozlar
  function birthdays(state, today = Fmt.dayKey(), ahead = 3) {
    const days = new Map(Array.from({ length: ahead + 1 }, (_, i) => { const day = Fmt.addDays(today, i); return [day.slice(5), day]; }));
    return activeCustomers(state).filter((c) => c.birthday && days.has(c.birthday.slice(5)))
      .map((customer) => ({ customer, day: days.get(customer.birthday.slice(5)) })).sort((a, b) => a.day.localeCompare(b.day));
  }

  // ---------- Eski qarz ----------

  // Dasturdan oldingi (daftardagi) qarz. Kassaga ta'sir qilmaydi.
  function addOldDebt(state, input, ctx = contextOf(state)) {
    const customer = mustCustomer(state, input.customerId);
    const amount = cleanMoney(input.amount, 'Qarz summasi', 1);
    if (input.sinceDay && (!Fmt.isDay(input.sinceDay) || input.sinceDay > ctx.day)) {
      throw new UserError("Qarz olingan sana noto'g'ri");
    }
    const changes = draft();
    changes.debtMoves.push(debtMove(ctx, customer.id, 'opening', amount, {
      sinceDay: input.sinceDay || ctx.day,
      dueDay: cleanDueDay(input.dueDay),
      note: cleanText(input.goods ?? input.note, 'Izoh', 300, false),
    }));
    return { changes };
  }

  // ---------- Sotuv ----------

  function sell(state, input, ctx = contextOf(state)) {
    if (!input.items || input.items.length === 0) throw new UserError("Chek bo'sh, tovar tanlang");
    const customer = input.customerId ? mustCustomer(state, input.customerId) : null;

    const need = new Map();
    const items = input.items.map((line) => {
      const product = mustProduct(state, line.productId);
      const qty = cleanQty(line.qty, product.unit, `${product.name} — miqdor`);
      const price = cleanMoney(line.price, `${product.name} — narx`);
      if (!isService(product)) need.set(product.id, round3((need.get(product.id) || 0) + qty));
      return {
        productId: product.id, name: product.name, unit: product.unit, qty, price, cost: product.cost, sum: lineSum(qty, price),
      };
    });
    for (const [productId, qty] of need) {
      const product = state.products.get(productId);
      const left = stockOf(state, productId);
      if (qty > left) throw new UserError(`${product.name}: omborda ${Fmt.qty(left)} ${product.unit} bor, ${Fmt.qty(qty)} so'ralgan`);
    }

    const subtotal = sum(items, (item) => item.sum);
    const discount = cleanMoney(input.discount || 0, 'Chegirma');
    if (discount > subtotal) throw new UserError("Chegirma chek summasidan katta bo'lmaydi");
    const total = subtotal - discount;

    const given = {};
    for (const method of METHODS) given[method] = cleanMoney((input.pay && input.pay[method]) || 0, METHOD_LABELS[method]);
    if (given.card + given.transfer > total) throw new UserError("Karta va o'tkazma chek summasidan oshib ketdi");
    const change = Math.max(0, given.cash + given.card + given.transfer - total); // qaytim faqat naqddan
    const paid = { ...given, cash: given.cash - change };
    const debt = total - paid.cash - paid.card - paid.transfer;
    if (debt > 0 && !customer) throw new UserError('Qarzga sotish uchun mijozni tanlang');

    const sale = {
      ...stamp(ctx), no: state.lastNo.sale + 1,
      customerId: customer ? customer.id : null,
      items, subtotal, discount, total, paid, given: given.cash, change, debt,
      dueDay: debt > 0 ? cleanDueDay(input.dueDay, ctx.day) : null,
      note: cleanText(input.note, 'Izoh', 300, false),
    };
    const changes = draft();
    changes.sales.push(sale);
    for (const item of items) {
      if (need.has(item.productId)) changes.stockMoves.push(stockMove(ctx, item.productId, 'sale', -item.qty, item.cost, { saleId: sale.id }));
    }
    for (const method of METHODS) {
      if (paid[method] > 0) changes.cashMoves.push(cashMove(ctx, 'sale', method, paid[method], { saleId: sale.id, customerId: sale.customerId }));
    }
    if (debt > 0) changes.debtMoves.push(debtMove(ctx, customer.id, 'sale', debt, { saleId: sale.id, dueDay: sale.dueDay }));
    return { changes, sale };
  }

  // Har bir qatordan shu paytgacha qancha qaytgan
  function returnedQty(state, sale) {
    const got = sale.items.map(() => 0);
    for (const ret of state.returnsBySale.get(sale.id) || []) {
      for (const item of ret.items) got[item.index] = round3(got[item.index] + item.qty);
    }
    return got;
  }

  // Chegirmadan keyin har bir qatorga to'g'ri kelgan summa. Yig'ib borib yaxlitlanadi, shuning
  // uchun qatorlar yig'indisi chek summasiga so'mma-so'm teng.
  function lineShares(sale) {
    let gross = 0;
    let given = 0;
    return sale.items.map((item) => {
      gross += item.sum;
      const upTo = sale.subtotal ? Math.round((sale.total * gross) / sale.subtotal) : 0;
      const share = upTo - given;
      given = upTo;
      return share;
    });
  }
  // Qatorning bir qismiga to'g'ri kelgan summa; hammasi qaytsa aynan qator summasi chiqadi
  const partOf = (share, item, qty) => (qty === item.qty ? share : Math.round((share * qty) / item.qty));

  function planReturn(state, sale, picks) {
    const already = returnedQty(state, sale);
    const shares = lineShares(sale);
    const items = [];
    for (const { index, qty: wanted } of picks) {
      const item = sale.items[index];
      if (!item || !wanted) continue;
      const qty = cleanQty(wanted, item.unit, `${item.name} — miqdor`);
      const before = already[index];
      const after = round3(before + qty);
      if (after > item.qty) throw new UserError(`${item.name}: ko'pi bilan ${Fmt.qty(round3(item.qty - before))} ${item.unit} qaytadi`);
      items.push({
        index, productId: item.productId, name: item.name, unit: item.unit, qty, cost: item.cost,
        sum: partOf(shares[index], item, after) - partOf(shares[index], item, before),
      });
      already[index] = after;
    }
    return { items, total: sum(items, (item) => item.sum) };
  }

  // Mijoz tovarni qaytardi: tovar omborga, puli qarzdan yoki kassadan.
  function returnSale(state, input, ctx = contextOf(state)) {
    const sale = state.sales.get(input.saleId);
    if (!sale) throw new UserError('Sotuv topilmadi');
    const { items, total } = planReturn(state, sale, input.picks || []);
    if (items.length === 0) throw new UserError('Qaytgan tovar miqdorini kiriting');

    const debtNow = sale.customerId ? debtOf(state, sale.customerId) : 0;
    const maxDebtPart = Math.min(total, debtNow);
    const debtPart = input.debtPart === undefined || input.debtPart === null ? maxDebtPart : cleanMoney(input.debtPart, 'Qarzdan ayriladigan summa');
    if (debtPart > maxDebtPart) throw new UserError(`Qarzdan ko'pi bilan ${Fmt.som(maxDebtPart)} ayrish mumkin`);
    const moneyPart = total - debtPart;

    const ret = {
      ...stamp(ctx), no: state.lastNo.return + 1, saleId: sale.id, customerId: sale.customerId,
      items, total, debtPart, moneyPart, method: moneyPart > 0 ? cleanMethod(input.method) : null,
      note: cleanText(input.note, 'Izoh', 300, false),
    };
    const changes = draft();
    changes.returns.push(ret);

    const products = new Map();
    const added = new Map();
    for (const item of items) {
      if (isService(state.products.get(item.productId))) continue;
      changes.stockMoves.push(stockMove(ctx, item.productId, 'return', item.qty, item.cost, { saleId: sale.id, returnId: ret.id }));
      const product = products.get(item.productId) || state.products.get(item.productId);
      const before = round3(stockOf(state, item.productId) + (added.get(item.productId) || 0));
      added.set(item.productId, round3((added.get(item.productId) || 0) + item.qty));
      // O'chirilgan tovar qaytsa, u yana ro'yxatda ko'rinadi.
      products.set(item.productId, {
        ...product, archived: false, cost: averageCost(before, product.cost, item.qty, item.cost), updatedAt: ctx.now,
      });
    }
    changes.products.push(...products.values());
    if (moneyPart > 0) {
      ensureFunds(state, ret.method, moneyPart);
      changes.cashMoves.push(cashMove(ctx, 'refund', ret.method, moneyPart, { saleId: sale.id, returnId: ret.id, customerId: sale.customerId }));
    }
    if (debtPart > 0) {
      const own = state.debtMoves.find((m) => m.type === 'sale' && m.saleId === sale.id);
      changes.debtMoves.push(debtMove(ctx, sale.customerId, 'return', -debtPart, {
        saleId: sale.id, returnId: ret.id, targetId: own ? own.id : null,
      }));
    }
    return { changes, ret };
  }

  // ---------- Qarz ----------

  // Mijozning har bir qarzi va undan qancha qolgani. To'lov aniq qarzga atalgan bo'lsa, avval
  // o'shanga; qolgani eng eski qarzdan boshlab yopiladi.
  const customerDebts = (state, customerId) => memo(state, `debts:${customerId}`, () => {
    const moves = (state.debtsByCustomer.get(customerId) || []).filter((m) => !m.reversalOf && !state.reversed.has(m.id));
    const rows = moves.filter((m) => m.amount > 0).map((m) => ({
      id: m.id, type: m.type, saleId: m.saleId || null, ts: m.ts, day: m.sinceDay || m.day, dueDay: m.dueDay || null,
      note: m.note, amount: m.amount, left: m.amount,
    }));
    rows.sort((a, b) => a.day.localeCompare(b.day) || a.ts - b.ts);
    const byId = new Map(rows.map((row) => [row.id, row]));
    let pool = 0;
    for (const m of moves) {
      if (m.type === 'due' && byId.has(m.targetId)) byId.get(m.targetId).dueDay = m.dueDay;
      if (m.amount >= 0) continue;
      const target = byId.get(m.targetId);
      const part = target ? Math.min(-m.amount, target.left) : 0;
      if (target) target.left -= part;
      pool += -m.amount - part;
    }
    for (const row of rows) {
      const part = Math.min(pool, row.left);
      row.left -= part;
      pool -= part;
    }
    return rows;
  });

  // Shu sotuvdan mijoz hali qancha qarz
  function saleDebtLeft(state, sale) {
    if (!sale.debt) return 0;
    const row = customerDebts(state, sale.customerId).find((r) => r.saleId === sale.id);
    return row ? row.left : 0;
  }

  // Qarzga berilgan, puli hali to'liq to'lanmagan tovarlar
  const openDebts = (state) => memo(state, 'openDebts', () => {
    const rows = [];
    for (const customerId of state.debtsByCustomer.keys()) {
      for (const row of customerDebts(state, customerId)) {
        if (row.left <= 0) continue;
        const sale = row.saleId ? state.sales.get(row.saleId) : null;
        const back = sale ? returnedQty(state, sale) : [];
        rows.push({
          ...row, sale, customer: state.customers.get(customerId),
          goods: sale
            ? sale.items.map((item, i) => ({ ...item, qty: round3(item.qty - back[i]) })).filter((item) => item.qty > 0)
            : [],
        });
      }
    }
    // Avval muddati yaqinlari, muddatsizlar oxirida
    return rows.sort((a, b) => (a.dueDay || '9999').localeCompare(b.dueDay || '9999') || a.day.localeCompare(b.day));
  });

  const debtors = (state, today = Fmt.dayKey()) => memo(state, `debtors:${today}`, () => {
    const map = new Map();
    for (const row of openDebts(state)) {
      const entry = map.get(row.customer.id) || { customer: row.customer, debt: 0, overdue: 0, dueDay: null, count: 0 };
      entry.debt += row.left;
      entry.count += 1;
      if (row.dueDay && row.dueDay < today) entry.overdue += row.left;
      if (row.dueDay && (!entry.dueDay || row.dueDay < entry.dueDay)) entry.dueDay = row.dueDay;
      map.set(row.customer.id, entry);
    }
    return [...map.values()].sort((a, b) => b.debt - a.debt);
  });

  const totalDebt = (state) => sum([...state.debt.values()], (n) => n);

  // method: naqd/karta/o'tkazma, yoki 'forgive' — qarzdan kechildi, kassaga pul tushmaydi.
  function payDebt(state, input, ctx = contextOf(state)) {
    const customer = mustCustomer(state, input.customerId);
    const amount = cleanMoney(input.amount, 'Summa', 1);
    const target = input.targetId ? customerDebts(state, customer.id).find((row) => row.id === input.targetId) : null;
    if (input.targetId && !target) throw new UserError('Bu qarz topilmadi');
    const max = target ? target.left : debtOf(state, customer.id);
    if (max <= 0) throw new UserError("Bu qarz to'liq to'langan");
    if (amount > max) throw new UserError(`Qarz ${Fmt.som(max)}, bundan ko'p qabul qilib bo'lmaydi`);

    const changes = draft();
    const extra = { targetId: target ? target.id : null, note: cleanText(input.note, 'Izoh', 300, false) };
    if (input.method === 'forgive') {
      changes.debtMoves.push(debtMove(ctx, customer.id, 'writeoff', -amount, extra));
    } else {
      const cash = cashMove(ctx, 'debt', cleanMethod(input.method), amount, { customerId: customer.id, note: extra.note });
      const debt = debtMove(ctx, customer.id, 'payment', -amount, { ...extra, method: input.method, cashMoveId: cash.id });
      cash.debtMoveId = debt.id;
      changes.cashMoves.push(cash);
      changes.debtMoves.push(debt);
    }
    return { changes };
  }

  // Qaytarish muddati o'zgardi (yoki olib tashlandi). Qarz summasi o'sha-o'sha.
  function moveDueDay(state, input, ctx = contextOf(state)) {
    const customer = mustCustomer(state, input.customerId);
    const target = customerDebts(state, customer.id).find((row) => row.id === input.targetId);
    if (!target || target.left <= 0) throw new UserError('Bu qarz topilmadi');
    const changes = draft();
    changes.debtMoves.push(debtMove(ctx, customer.id, 'due', 0, { targetId: target.id, dueDay: cleanDueDay(input.dueDay, ctx.day) }));
    return { changes };
  }

  const DEBT_CANCELABLE = new Set(['payment', 'writeoff', 'opening']);

  function cancelDebtMove(state, id, ctx = contextOf(state)) {
    const move = ensureOpen(state, state.debtMoves.find((m) => m.id === id));
    if (!DEBT_CANCELABLE.has(move.type)) throw new UserError('Bu sotuv yozuvi. Sotuvni ochib, "Qaytarish yoki bekor qilish"ni bosing');
    if (debtOf(state, move.customerId) - move.amount < 0) throw new UserError("Bu qarzning bir qismi to'langan, bekor qilib bo'lmaydi");
    const changes = draft();
    changes.debtMoves.push({ ...move, ...stamp(ctx), amount: -move.amount, reversalOf: move.id });
    if (move.cashMoveId) {
      changes.cashMoves.push(reverseCash(state, state.cashMoves.find((m) => m.id === move.cashMoveId), ctx));
    }
    return { changes };
  }

  // ---------- Kassa ----------

  function addCash(state, input, ctx = contextOf(state)) {
    const type = cashType(state, input.category);
    if (!type || !type.manual) throw new UserError('Nima uchunligini tanlang');
    const amount = cleanMoney(input.amount, 'Summa', 1);
    const method = cleanMethod(input.method);
    if (type.kind === 'out') ensureFunds(state, method, amount);
    const changes = draft();
    changes.cashMoves.push(cashMove(ctx, input.category, method, amount, { kind: type.kind, note: cleanText(input.note, 'Izoh', 300, false) }));
    return { changes };
  }

  // Masalan, kassadagi naqd pul kartaga qo'yildi. Umumiy kassa o'zgarmaydi.
  function moveCash(state, input, ctx = contextOf(state)) {
    const from = cleanMethod(input.from);
    const to = cleanMethod(input.to);
    if (from === to) throw new UserError('Ikki xil kassani tanlang');
    const amount = cleanMoney(input.amount, 'Summa', 1);
    ensureFunds(state, from, amount);
    const pairId = ctx.id();
    const note = cleanText(input.note, 'Izoh', 300, false);
    const changes = draft();
    changes.cashMoves.push(
      cashMove(ctx, 'moveOut', from, amount, { pairId, note }),
      cashMove(ctx, 'moveIn', to, amount, { pairId, note }),
    );
    return { changes };
  }

  // Qo'lda kiritilgan yozuv, o'tkazma yoki mijoz qarzi to'lovi. Tovar hujjati va yetkazib
  // beruvchiga to'lov goods.js da bekor qilinadi.
  function canCancelCash(state, move) {
    if (move.reversalOf || state.reversed.has(move.id) || move.closingId) return false;
    return Boolean(cashType(state, move.category).manual || move.pairId || move.debtMoveId);
  }

  function cancelCash(state, id, ctx = contextOf(state)) {
    const move = ensureOpen(state, state.cashMoves.find((m) => m.id === id));
    if (!canCancelCash(state, move)) throw new UserError("Bu yozuvni bekor qilib bo'lmaydi");
    if (move.debtMoveId) return cancelDebtMove(state, move.debtMoveId, ctx);
    const changes = draft();
    const group = move.pairId ? state.cashMoves.filter((m) => m.pairId === move.pairId) : [move];
    changes.cashMoves.push(...group.map((m) => reverseCash(state, m, ctx)));
    return { changes };
  }

  // Kun oxirida naqd pul sanaladi. Farq chiqsa yozib qo'yiladi va ertaga haqiqiy puldan boshlanadi.
  function closeDay(state, input, ctx = contextOf(state)) {
    const counted = cleanMoney(input.counted, 'Sanab chiqilgan naqd pul');
    const taken = cleanMoney(input.taken || 0, 'Kassadan olinadigan pul');
    if (taken > counted) throw new UserError("Kassadan olinadigan pul sanab chiqilganidan ko'p bo'lmaydi");
    const expected = state.kassa.cash;
    const note = cleanText(input.note, 'Izoh', 300, false);
    const closing = { ...stamp(ctx), expected, counted, diff: counted - expected, taken, note };
    const changes = draft();
    changes.closings.push(closing);
    if (closing.diff !== 0) {
      changes.cashMoves.push(cashMove(ctx, closing.diff > 0 ? 'extra' : 'short', 'cash', Math.abs(closing.diff), { closingId: closing.id, note }));
    }
    if (taken > 0) changes.cashMoves.push(cashMove(ctx, 'owner', 'cash', taken, { closingId: closing.id, note: 'Kun yopilganda olindi' }));
    return { changes, closing };
  }

  const lastClosing = (state, day) => state.closings.findLast((c) => c.day === day) || null;

  // Kun yopilgandan keyin ham savdo yoki kassa harakati bo'lganmi
  function changedAfterClosing(state, closing) {
    const later = (m) => m.day === closing.day && m.ts > closing.ts;
    return state.cashMoves.some(later) || [...state.sales.values()].some(later) || [...state.returns.values()].some(later);
  }

  // ---------- Hisobot ----------

  const saleCost = (items) => sum(items, (item) => lineSum(item.qty, item.cost));

  const emptyKassa = () => ({ cash: 0, card: 0, transfer: 0 });

  function kassaReport(state, from, to) {
    const opening = emptyKassa();
    const groups = new Map(KASSA_ROWS.map((row) => [row.key, emptyKassa()]));
    for (const move of state.cashMoves) {
      if (move.day < from) opening[move.method] += signed(move);
      else if (move.day <= to) groups.get(cashType(state, move.category).group)[move.method] += signed(move);
    }
    const closing = { ...opening };
    const rows = KASSA_ROWS.map((row) => {
      const values = groups.get(row.key);
      for (const method of METHODS) closing[method] += values[method];
      return { ...row, ...values, total: values.cash + values.card + values.transfer };
    });
    const withTotal = (k) => ({ ...k, total: k.cash + k.card + k.transfer });
    return {
      opening: withTotal(opening),
      rows: rows.filter((row) => row.always || METHODS.some((method) => row[method] !== 0)),
      closing: withTotal(closing),
    };
  }

  function report(state, from, to = from) {
    const inRange = (record) => record.day >= from && record.day <= to;
    const sales = [...state.sales.values()].filter(inRange);
    const returns = [...state.returns.values()].filter(inRange);
    const cash = state.cashMoves.filter(inRange);
    const debts = state.debtMoves.filter(inRange);
    const received = [...state.docs.values()].filter((d) => d.type === 'in' && d.status === 'done' && inRange({ day: d.doneDay }));

    const total = sum(sales, (s) => s.total);
    const returned = sum(returns, (r) => r.total);
    const profit = total - returned - sum(sales, (s) => saleCost(s.items)) + sum(returns, (r) => saleCost(r.items));

    const expensesByCategory = new Map();
    for (const move of cash) {
      if (cashType(state, move.category).group !== 'expense') continue;
      expensesByCategory.set(move.category, (expensesByCategory.get(move.category) || 0) + move.amount);
    }
    const expenses = [...expensesByCategory].map(([category, amount]) => ({ category, label: cashType(state, category).label, amount }))
      .filter((row) => row.amount !== 0).sort((a, b) => b.amount - a.amount);
    const expenseTotal = sum(expenses, (row) => row.amount);

    // Yo'qotishlar: hisobdan chiqarilgan tovar, sanashdagi farqlar, kechilgan qarz
    const lostStock = 0 - sum(state.stockMoves.filter((m) => inRange(m) && (m.type === 'out' || m.type === 'count')), (m) => Math.sign(m.qty) * lineSum(Math.abs(m.qty), m.cost));
    const lostCash = 0 - sum(cash.filter((m) => m.category === 'extra' || m.category === 'short'), signed);
    const lostDebt = 0 - sum(debts.filter((m) => m.type === 'writeoff'), (m) => m.amount);
    const losses = lostStock + lostCash + lostDebt;

    const products = new Map();
    const addLine = (item, sign, share) => {
      const row = products.get(item.productId) || { productId: item.productId, name: item.name, unit: item.unit, qty: 0, sum: 0, profit: 0 };
      row.qty = round3(row.qty + sign * item.qty);
      row.sum += sign * share;
      row.profit += sign * (share - lineSum(item.qty, item.cost));
      products.set(item.productId, row);
    };
    for (const sale of sales) {
      const shares = lineShares(sale);
      sale.items.forEach((item, i) => addLine(item, 1, shares[i]));
    }
    for (const ret of returns) for (const item of ret.items) addLine(item, -1, item.sum);

    const days = new Map();
    for (let day = from; day <= to; day = Fmt.addDays(day, 1)) days.set(day, { day, count: 0, total: 0, debt: 0, profit: 0 });
    for (const sale of sales) {
      const row = days.get(sale.day);
      row.count += 1;
      row.total += sale.total;
      row.debt += sale.debt;
      row.profit += sale.total - saleCost(sale.items);
    }
    for (const ret of returns) {
      const row = days.get(ret.day);
      row.total -= ret.total;
      row.profit -= ret.total - saleCost(ret.items);
    }

    return {
      from, to, sales, returns,
      count: sales.length,
      discount: sum(sales, (s) => s.discount),
      total, returned, net: total - returned,
      paid: {
        cash: sum(sales, (s) => s.paid.cash), card: sum(sales, (s) => s.paid.card), transfer: sum(sales, (s) => s.paid.transfer),
      },
      credit: sum(sales, (s) => s.debt),
      profit, expenses, expenseTotal, losses, netProfit: profit - expenseTotal - losses,
      unknownCost: sales.some((s) => s.items.some((item) => item.cost === 0 && !isService(state.products.get(item.productId)))),
      received: { docs: received, total: sum(received, (d) => d.total) },
      supplierDebtEnd: sum(state.supplierMoves.filter((m) => m.day <= to), (m) => m.amount),
      debtPayments: debts.filter((m) => m.type === 'payment'),
      debtPaid: 0 - sum(debts.filter((m) => m.type === 'payment'), (m) => m.amount),
      debtEnd: sum(state.debtMoves.filter((m) => m.day <= to), (m) => m.amount),
      kassa: kassaReport(state, from, to),
      products: [...products.values()].filter((row) => row.qty !== 0 || row.sum !== 0).sort((a, b) => b.sum - a.sum),
      days: [...days.values()],
    };
  }

  // Telegramga yuborish uchun matn
  function reportText(state, data) {
    const { NBSP, som, dateFull } = Fmt;
    const line = (label, value) => `${label}: ${som(value)}`;
    const title = data.from === data.to ? `Kunlik hisobot\n${dateFull(data.from)}` : `Hisobot\n${Fmt.dateShort(data.from)} – ${Fmt.dateShort(data.to)}`;
    const k = data.kassa;
    const out = [
      `${settingsOf(state).shopName} — ${title}`, '',
      'SAVDO',
      `Sotuvlar soni: ${data.count} ta`,
      line('Jami savdo', data.total),
      ...METHODS.filter((m) => data.paid[m]).map((m) => `  ${line(METHOD_LABELS[m], data.paid[m])}`),
      ...(data.credit ? [`  ${line('Qarzga', data.credit)}`] : []),
      ...(data.discount ? [line('Berilgan chegirma', data.discount)] : []),
      ...(data.returned ? [line('Qaytgan tovar', data.returned), line('Sof savdo', data.net)] : []),
      '', 'FOYDA',
      line('Savdodan foyda', data.profit),
      line('Xarajatlar', data.expenseTotal),
      ...(data.losses ? [line("Yo'qotishlar", data.losses)] : []),
      line('Sof foyda', data.netProfit),
      '', 'KASSA',
      line('Kun boshida', k.opening.total),
      ...k.rows.filter((row) => row.total).map((row) => line(row.label, row.total)),
      line('Kun oxirida jami', k.closing.total),
      ...METHODS.map((m) => `  ${line(METHOD_LABELS[m], k.closing[m])}`),
      '', 'QARZ',
      line("Qaytgan qarz", data.debtPaid),
      line('Mijozlar qarzi jami', data.debtEnd),
      ...(data.supplierDebtEnd > 0 ? [line('Yetkazib beruvchilarga qarzimiz', data.supplierDebtEnd)] : []),
      ...(data.received.total ? ['', 'OMBOR', line('Kelgan tovar', data.received.total)] : []),
    ];
    return out.join('\n').replaceAll(NBSP, ' ');
  }

  // ---------- Ro'yxatlar uchun hisoblar ----------

  const customerStats = (state) => memo(state, 'customerStats', () => {
    const stats = new Map();
    for (const sale of state.sales.values()) {
      if (!sale.customerId) continue;
      const row = stats.get(sale.customerId) || { count: 0, total: 0, last: null };
      row.count += 1;
      row.total += sale.total;
      row.last = sale.day;
      stats.set(sale.customerId, row);
    }
    for (const ret of state.returns.values()) if (stats.has(ret.customerId)) stats.get(ret.customerId).total -= ret.total;
    return stats;
  });

  // Ko'p sotiladigan tovarlar sotuv oynasida birinchi turadi.
  const popularity = (state) => memo(state, 'popularity', () => {
    const counts = new Map();
    const since = Fmt.addDays(Fmt.dayKey(), -60);
    for (const sale of state.sales.values()) {
      if (sale.day < since) continue;
      for (const item of sale.items) counts.set(item.productId, (counts.get(item.productId) || 0) + 1);
    }
    return counts;
  });

  const stockSummary = (state) => memo(state, 'stockSummary', () => {
    const result = { kinds: 0, cost: 0, price: 0, low: [], units: new Map() };
    for (const product of activeProducts(state)) {
      if (isService(product)) continue;
      const left = stockOf(state, product.id);
      result.kinds += 1;
      result.cost += lineSum(left, product.cost);
      result.price += lineSum(left, product.price);
      result.units.set(product.unit, round3((result.units.get(product.unit) || 0) + left));
      if (left <= product.minQty) result.low.push(product);
    }
    result.low.sort((a, b) => stockOf(state, a.id) - stockOf(state, b.id));
    return result;
  });

  // Mijoz bilan hisob-kitob varaqasi: har bir amal va undan keyingi qarz
  function ledger(state, customerId) {
    const rows = [];
    for (const sale of state.sales.values()) {
      if (sale.customerId === customerId) rows.push({ id: sale.id, ts: sale.ts, day: sale.day, type: 'sale', sale, amount: sale.total, delta: sale.debt });
    }
    for (const ret of state.returns.values()) {
      if (ret.customerId === customerId) rows.push({ id: ret.id, ts: ret.ts, day: ret.day, type: 'return', ret, sale: state.sales.get(ret.saleId), amount: ret.total, delta: -ret.debtPart });
    }
    for (const move of state.debtsByCustomer.get(customerId) || []) {
      if (DEBT_CANCELABLE.has(move.type)) rows.push({ id: move.id, ts: move.ts, day: move.day, type: move.type, move, amount: Math.abs(move.amount), delta: move.amount });
    }
    rows.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));
    let balance = 0;
    for (const row of rows) { balance += row.delta; row.balance = balance; }
    return rows;
  }

  // ---------- Sozlama va zaxira ----------

  function saveMeta(state, id, patch) {
    const changes = draft();
    changes.meta.push({ id, value: { ...(state.meta.get(id) || {}).value, ...patch } });
    return { changes };
  }

  function saveSettings(state, input) {
    return saveMeta(state, 'settings', {
      shopName: cleanText(input.shopName, "Do'kon nomi", 60),
      phone: cleanText(input.phone, 'Telefon', 60, false),
      address: cleanText(input.address, 'Manzil', 120, false),
      receiptNote: cleanText(input.receiptNote, 'Chek matni', 120, false),
      receiptWidth: Number(input.receiptWidth) === 58 ? 58 : 80,
      receiptLogo: Boolean(input.receiptLogo ?? true),
      receiptCode: Boolean(input.receiptCode ?? true),
      plan: input.plan ? cleanMoney(input.plan, 'Oylik reja') : 0,
    });
  }

  function exportData(state, now = Date.now()) {
    const data = {};
    for (const name of COLLECTIONS) data[name] = Array.isArray(state[name]) ? state[name] : [...state[name].values()];
    return { app: APP_ID, version: DATA_VERSION, exportedAt: new Date(now).toISOString(), data };
  }

  // Zaxira faylini tekshirib o'qish. Buzilgan fayl ishlab turgan bazaning o'rnini olmasin.
  function importData(text) {
    let file;
    try { file = JSON.parse(text); } catch { throw new UserError("Bu fayl zaxira nusxa emas yoki buzilgan"); }
    if (!file || file.app !== APP_ID || typeof file.data !== 'object' || !file.data) {
      throw new UserError("Bu fayl Ansel Buy System zaxirasi emas");
    }
    if (!(file.version <= DATA_VERSION)) throw new UserError('Zaxira dasturning yangiroq versiyasida olingan. Avval dasturni yangilang');
    const broken = (where) => new UserError(`Zaxira fayli buzilgan (${where})`);
    const data = {};
    for (const name of COLLECTIONS) {
      const list = file.data[name] ?? [];
      if (!Array.isArray(list) || list.some((r) => !r || typeof r !== 'object' || typeof r.id !== 'string')) throw broken(name);
      data[name] = [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
    }
    const has = (name) => { const ids = new Set(data[name].map((r) => r.id)); return (id) => ids.has(id); };
    const [isProduct, isCustomer, isSale, isSupplier, isCashType] = ['products', 'customers', 'sales', 'suppliers', 'cashTypes'].map(has);
    const isMoney = (n) => Number.isSafeInteger(n);
    const check = (name, ok) => { if (!data[name].every((r) => { try { return ok(r); } catch { return false; } })) throw broken(name); };
    check('products', (p) => typeof p.name === 'string' && isMoney(p.cost) && isMoney(p.price) && Number.isFinite(p.minQty));
    check('customers', (c) => typeof c.name === 'string');
    check('sales', (s) => Fmt.isDay(s.day) && Number.isInteger(s.no) && isMoney(s.total) && isMoney(s.debt) && (!s.customerId || isCustomer(s.customerId))
      && METHODS.every((m) => isMoney(s.paid[m])) && s.items.every((i) => isProduct(i.productId) && Number.isFinite(i.qty) && isMoney(i.price)));
    check('returns', (r) => Fmt.isDay(r.day) && isSale(r.saleId) && isMoney(r.total) && Array.isArray(r.items));
    check('stockMoves', (m) => Fmt.isDay(m.day) && isProduct(m.productId) && Number.isFinite(m.qty) && isMoney(m.cost));
    check('photos', (p) => p.data === '' || (isImage(p.data) && isImage(p.thumb)));
    check('suppliers', (r) => typeof r.name === 'string');
    check('docs', (d) => ['in', 'out', 'count', 'price'].includes(d.type) && Number.isInteger(d.no) && Array.isArray(d.lines) && d.lines.every((l) => isProduct(l.productId)));
    check('cashTypes', (t) => typeof t.label === 'string' && ['in', 'out'].includes(t.kind));
    for (const name of ['groups', 'sellers']) check(name, (r) => typeof r.name === 'string');
    check('notes', (n) => typeof n.text === 'string' && (!n.customerId || isCustomer(n.customerId)));
    check('cashMoves', (m) => Fmt.isDay(m.day) && (Boolean(CATEGORIES[m.category]) || isCashType(m.category)) && METHODS.includes(m.method) && isMoney(m.amount));
    check('supplierMoves', (m) => Fmt.isDay(m.day) && isSupplier(m.supplierId) && isMoney(m.amount));
    check('debtMoves', (m) => Fmt.isDay(m.day) && isCustomer(m.customerId) && isMoney(m.amount));
    check('closings', (c) => Fmt.isDay(c.day) && isMoney(c.counted));
    return { data, exportedAt: file.exportedAt };
  }

  // goods.js va stats.js uchun ichki yordamchilar
  const kit = {
    sum, push, memo, draft, active, stamp, contextOf, cleanText, cleanMoney, cleanQty, cleanMethod, cleanDueDay, mustHave, mustProduct,
    buildProduct, stockMove, cashMove, ensureFunds, reverseCash, ensureOpen, averageCost, saveRecord, archiveRecord, saleCost, lineShares, cashType,
  };

  return {
    APP_ID, COLLECTIONS, METHODS, METHOD_LABELS, UNITS, WHOLE_UNITS, CATEGORIES, DEFAULT_SETTINGS, UserError, kit,
    context, createState, apply, signed, round3, sum, lineSum, isService, available, sellerNow,
    stockOf, debtOf, kassaTotal, totalDebt, settingsOf, flagsOf, active, activeProducts, activeCustomers, categories, cashType, manualCashTypes,
    saveProduct, archiveProduct, restoreProduct, setCategory, photosOf, MAX_PHOTOS, stockCount, canCancelStock, cancelStockMove,
    saveCustomer, archiveCustomer, addOldDebt, payDebt, moveDueDay, cancelDebtMove, DEBT_CANCELABLE,
    archiveRecord, saveGroup, setMembers, groupsOf, discountOf, saveSeller, saveCashType, saveNote, markNote, openNotes, birthdays,
    sell, returnedQty, planReturn, returnSale, customerDebts, saleDebtLeft, openDebts, debtors,
    addCash, moveCash, canCancelCash, cancelCash, closeDay, lastClosing, changedAfterClosing,
    report, reportText, customerStats, popularity, stockSummary, ledger,
    saveMeta, saveSettings, exportData, importData,
  };
})(typeof Fmt === 'object' ? Fmt : require('./format.js'));

if (typeof module === 'object') module.exports = Core;
