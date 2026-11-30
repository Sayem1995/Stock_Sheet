import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { INITIAL_ORDER_LIST_CSV } from '../data/seedSheetCsv';
import {
  autoFillOrderFromPar,
  buildDistributorOrderText,
  exportInventoryCsv,
  extractFlavorName,
  filterAndSortItems,
  getBrandSummaries,
  getDepartmentSummaries,
  getStockStatus,
  mergeImportedCatalog,
  parseOrderListCsv,
  receivePendingOrder,
  renameDepartmentInState,
} from './inventory';
import { createSeedState } from './storage';
import {
  buildExcelWorkbookBytes,
  inferDepartmentFromFilename,
  parseExcelWorkbook,
  parseMultipleCsvFiles,
} from './workbook';

test('seed CSV matches the attached Order_List file exactly (ignoring line ending differences)', () => {
  const attachedPath = path.resolve(process.cwd(), 'public/assets/aistudio/Order_List_f27058ea');
  const attachedRaw = fs.readFileSync(attachedPath, 'utf8').replace(/\r\n/g, '\n').trim();
  const seedNormalized = INITIAL_ORDER_LIST_CSV.replace(/\r\n/g, '\n').trim();
  assert.equal(seedNormalized, attachedRaw);
});

test('createSeedState builds all 8 store department tabs with exact 195 VAPES SKUs and 14 queued units', () => {
  const seed = createSeedState();
  assert.equal(seed.departments.length, 8);
  assert.equal(seed.departments[0], 'VAPES');
  assert.equal(seed.departments[1], 'WRAPS, BLUNTS & PAPERS');
  assert.equal(seed.departments[2], 'SMOKING ACCESSORIES');
  assert.equal(seed.departments[3], 'SODA & CANDIES');
  assert.equal(seed.departments[4], 'PHONE, SPEAKERS, ACCESSORIES');
  assert.equal(seed.departments[5], 'THC PRODUCTS');

  const deptSummaries = getDepartmentSummaries(seed.items, seed.departments);
  assert.equal(deptSummaries.length, 8);

  const vapes = deptSummaries.find((d) => d.department === 'VAPES');
  assert.ok(vapes);
  assert.equal(vapes.skuCount, 195);
  assert.equal(vapes.brandCount, 8);
  assert.equal(vapes.orderLineCount, 6);
  assert.equal(vapes.totalOrderQty, 14);

  // Every non-vape department also has starter SKUs ready for immediate use
  for (const summary of deptSummaries) {
    assert.ok(summary.skuCount >= 10, `Expected starter SKUs in ${summary.department}`);
  }
});

test('parseOrderListCsv extracts all 8 vape brands, deduplicates Strawberry Mango, and preserves initial order quantities', () => {
  const parsed = parseOrderListCsv(INITIAL_ORDER_LIST_CSV, '2026-11-29T12:00:00.000Z', 'VAPES');

  assert.deepEqual(parsed.brands, [
    'CALI 20K',
    'Cali XLT 40K',
    'Cali Switch 50K',
    'CALI 8K',
    'YME 0%',
    'YME 5%',
    'GEEK BAR PULSE 2 25k',
    'GEEK BAR PULSE X2 50k',
  ]);

  assert.equal(parsed.duplicatesMerged, 1);
  assert.equal(parsed.items.length, 195);

  const pendingOrder = parsed.items.filter((i) => i.orderQty > 0);
  assert.equal(pendingOrder.length, 6);
  assert.equal(
    pendingOrder.reduce((sum, i) => sum + i.orderQty, 0),
    14
  );
});

test('extractFlavorName cleanly strips brand prefixes and em-dashes', () => {
  assert.equal(extractFlavorName('Cali 20K L.A. Mint', 'CALI 20K'), 'L.A. Mint');
  assert.equal(extractFlavorName('Cali XLT Baja Blast', 'Cali XLT 40K'), 'Baja Blast');
  assert.equal(extractFlavorName('Geek Bar Pulse 2 — Blue Razz Hubba', 'GEEK BAR PULSE 2 25k'), 'Blue Razz Hubba');
  assert.equal(extractFlavorName('YME 0% Colombian Tobacco', 'YME 0%'), 'Colombian Tobacco');
});

test('getStockStatus distinguishes in_stock, low, out, and uncounted accurately', () => {
  const base = {
    id: 'sku-test',
    department: 'VAPES',
    brand: 'CALI 20K',
    fullName: 'Cali 20K L.A. Mint',
    flavor: 'L.A. Mint',
    updatedAt: '2026-11-29T12:00:00.000Z',
  };
  assert.equal(getStockStatus({ ...base, onHand: 0, parLevel: 0, orderQty: 0 }), 'uncounted');
  assert.equal(getStockStatus({ ...base, onHand: 0, parLevel: 0, orderQty: 4 }), 'out');
  assert.equal(getStockStatus({ ...base, onHand: 0, parLevel: 5, orderQty: 0 }), 'out');
  assert.equal(getStockStatus({ ...base, onHand: 3, parLevel: 5, orderQty: 0 }), 'low');
  assert.equal(getStockStatus({ ...base, onHand: 5, parLevel: 5, orderQty: 0 }), 'in_stock');
  assert.equal(getStockStatus({ ...base, onHand: 2, parLevel: 0, orderQty: 0 }), 'in_stock');
});

test('receivePendingOrder supports receiving a single department or all departments', () => {
  const seed = createSeedState();
  // Queue a soda order as well
  const withSodaOrder = seed.items.map((item) =>
    item.department === 'SODA & CANDIES' && item.fullName.includes('Red Bull Original')
      ? { ...item, orderQty: 2 }
      : item
  );

  // Receive ONLY SODA & CANDIES
  const sodaOnly = receivePendingOrder(withSodaOrder, 'Beverage truck', '2026-11-29T13:00:00.000Z', 'SODA & CANDIES');
  assert.ok(sodaOnly.record);
  assert.equal(sodaOnly.record.totalLines, 1);
  assert.equal(sodaOnly.record.totalUnits, 2);
  // VAPES orders remain intact
  const remainingVapeOrders = sodaOnly.updatedItems.filter((i) => i.department === 'VAPES' && i.orderQty > 0);
  assert.equal(remainingVapeOrders.length, 6);

  // Receive remaining ALL orders
  const allRest = receivePendingOrder(sodaOnly.updatedItems, 'Vape distributor', '2026-11-29T14:00:00.000Z', 'ALL');
  assert.ok(allRest.record);
  assert.equal(allRest.record.totalLines, 6);
  assert.equal(allRest.record.totalUnits, 14);
  assert.equal(allRest.updatedItems.filter((i) => i.orderQty > 0).length, 0);
});

test('multi-tab Excel (.xlsx) export and re-import round-trip preserves all 8 departments and SKUs', () => {
  const seed = createSeedState();
  const bytes = buildExcelWorkbookBytes(seed.items, seed.departments);
  const imported = parseExcelWorkbook(bytes, '2026-11-29T15:00:00.000Z');

  assert.equal(imported.departments.length, 8);
  assert.equal(imported.tabs.length, 8);
  assert.equal(imported.items.length, seed.items.length);

  const importedVapes = imported.items.filter((i) => i.department === 'VAPES');
  assert.equal(importedVapes.length, 195);
  assert.equal(
    importedVapes.reduce((sum, i) => sum + i.orderQty, 0),
    14
  );
});

test('renameDepartmentInState updates both department list and matching items cleanly', () => {
  const seed = createSeedState();
  const renamed = renameDepartmentInState(seed.departments, seed.items, 'OTHER / GENERAL', 'HOOKAH & KRATOM');

  assert.ok(renamed.departments.includes('HOOKAH & KRATOM'));
  assert.ok(!renamed.departments.includes('OTHER / GENERAL'));
  assert.equal(renamed.items.filter((i) => i.department === 'OTHER / GENERAL').length, 0);
  assert.ok(renamed.items.filter((i) => i.department === 'HOOKAH & KRATOM').length > 0);
});

test('filterAndSortItems, getBrandSummaries, autoFillOrderFromPar, CSV round-trip, and distributor text work across departments', () => {
  const seed = createSeedState();

  const vapeBrands = getBrandSummaries(seed.items, seed.brands, 'VAPES');
  assert.equal(vapeBrands.length, 8);

  const sodaResults = filterAndSortItems(seed.items, {
    departmentFilter: 'SODA & CANDIES',
    brandFilter: 'ALL',
    statusFilter: 'all',
    searchQuery: 'fanta',
    sortField: 'name',
    sortDirection: 'asc',
  });
  assert.equal(sodaResults.length, 2);

  // Add a soda order and verify multi-department distributor text
  const mixed = seed.items.map((i) =>
    i.fullName.includes('Fanta Exotic') ? { ...i, orderQty: 3 } : i
  );
  const text = buildDistributorOrderText(mixed, 'Weekly Run', 'ALL');
  assert.match(text, /\[VAPES — 14 units\]/);
  assert.match(text, /\[SODA & CANDIES — 3 units\]/);
  assert.match(text, /Total: 7 items \/ 17 units/);

  const csv = exportInventoryCsv(mixed, 'full');
  const reparsed = parseOrderListCsv(csv);
  assert.equal(reparsed.items.length, mixed.length);
  assert.equal(reparsed.departments.length, 8);

  const withPar = seed.items.map((i) =>
    i.fullName === 'Cali XLT Baja Blast' ? { ...i, onHand: 1, parLevel: 6, orderQty: 0 } : i
  );
  const autoFilled = autoFillOrderFromPar(withPar, 'ALL', '2026-11-29T12:00:00.000Z', 'VAPES');
  assert.equal(autoFilled.updatedCount, 1);
});

test('CSV parser handles quoted commas and inch marks cleanly without trailing commas', () => {
  const seed = createSeedState();
  const badItems = seed.items.filter((i) => i.fullName.includes(',,,') || i.fullName === '10');
  assert.equal(badItems.length, 0);

  const powerBank = seed.items.find((i) => i.fullName === '10,000mAh Portable Power Bank');
  assert.ok(powerBank, 'Expected 10,000mAh Portable Power Bank to parse intact');

  const beaker = seed.items.find((i) => i.fullName === '12" 7mm Thick Glass Beaker Bong');
  assert.ok(beaker, 'Expected 12" 7mm Thick Glass Beaker Bong to keep inch mark cleanly');

  // Also verify unquoted inch marks from user-exported CSVs parse without eating commas
  const unquotedInchCsv = 'Brand,Product,Need to Order\nBongs,14" Ice Tube Bong,2\n';
  const parsed = parseOrderListCsv(unquotedInchCsv, '2026-11-29T12:00:00.000Z', 'BONGS & GLASS');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].department, 'BONGS & GLASS');
  assert.equal(parsed.items[0].fullName, '14" Ice Tube Bong');
  assert.equal(parsed.items[0].orderQty, 2);
});

test('custom empty subcategories appear in getBrandSummaries and order-only CSV omits On Hand/Par', () => {
  const seed = createSeedState();
  const sodaSubs = getBrandSummaries(seed.items, seed.brands, 'SODA & CANDIES', ['Craft Sodas']);
  assert.ok(sodaSubs.some((s) => s.brand === 'Craft Sodas' && s.skuCount === 0));

  const csv = exportInventoryCsv(seed.items, 'order_only');
  assert.ok(csv.startsWith('Category,Subcategory,Product,Need to Order,Notes'));
  assert.ok(!csv.includes('On Hand'));
  assert.ok(!csv.includes('Par Level'));
});

test('parser preserves all products on flat lists, spaced lists, 2-column tabs, and offset columns', () => {
  const flatList = 'Coca-Cola Mexican 12oz,\nSprite Mexican 12oz,3\nFanta Orange 12oz,\n';
  const parsedFlat = parseOrderListCsv(flatList, '2026-11-29T12:00:00.000Z', 'SODA & CANDIES');
  assert.equal(parsedFlat.items.length, 3);
  assert.equal(parsedFlat.items[0].fullName, 'Coca-Cola Mexican 12oz');
  assert.equal(parsedFlat.items[1].orderQty, 3);

  const spacedList = '12" Glass Beaker,\n\n14" Straight Tube,\n\nSilicone Hand Pipe,2\n';
  const parsedSpaced = parseOrderListCsv(spacedList, '2026-11-29T12:00:00.000Z', 'BONGS & GLASS');
  assert.equal(parsedSpaced.items.length, 3);
  assert.equal(parsedSpaced.items[2].orderQty, 2);

  const twoColTab = 'Product,Qty\nRAW King Size Slim,4\nBackwoods Honey Berry,2\n';
  const parsedTwoCol = parseOrderListCsv(twoColTab, '2026-11-29T12:00:00.000Z', 'WRAPS, BLUNTS & PAPERS');
  assert.equal(parsedTwoCol.items.length, 2);
  assert.equal(parsedTwoCol.items[0].orderQty, 4);

  const offsetCols = ',BACKWOODS,\n,Backwoods Honey Berry,2\n,Backwoods Russian Cream,1\n';
  const parsedOffset = parseOrderListCsv(offsetCols, '2026-11-29T12:00:00.000Z', 'WRAPS, BLUNTS & PAPERS');
  assert.deepEqual(parsedOffset.brands, ['BACKWOODS']);
  assert.equal(parsedOffset.items.length, 2);
});

test('mergeImportedCatalog and parseMultipleCsvFiles prevent duplicate categories, subcategories, and products', () => {
  const seed = createSeedState();

  assert.equal(
    inferDepartmentFromFilename('Order List - PHONE,SPEAKERS, ACCESSORIES.csv', seed.departments),
    'PHONE, SPEAKERS, ACCESSORIES'
  );
  assert.equal(
    inferDepartmentFromFilename('Order_List_-_WRAPS,_BLUNTS_&_PAPERS_f27058ea.csv', seed.departments),
    'WRAPS, BLUNTS & PAPERS'
  );

  // Import a batch with an existing duplicate product (differently formatted) + brand casing difference + 2 brand-new items
  const batch = parseMultipleCsvFiles(
    [
      {
        name: 'Order List - WRAPS, BLUNTS & PAPERS.csv',
        content: [
          'BACKWOODS,',
          'Backwoods - Honey Berry,3',
          'Backwoods Honey Berry,1',
          'Backwoods Black Russian,2',
        ].join('\n'),
      },
      {
        name: 'Order List - PHONE,SPEAKERS, ACCESSORIES.csv',
        content: [
          'BRANDS,',
          'Charging Cables,',
          'USB-C to USB-C Fast Cable 6ft,',
          'MagSafe Car Vent Mount,4',
        ].join('\n'),
      },
    ],
    seed.departments,
    'VAPES',
    '2026-11-29T16:00:00.000Z'
  );

  const merged = mergeImportedCatalog(seed, batch, 'merge');
  // Still exactly 8 categories (no duplicate PHONE,SPEAKERS, ACCESSORIES)
  assert.equal(merged.departments.length, 8);
  // Only the 2 brand-new products were added (Backwoods Black Russian + MagSafe Car Vent Mount)
  assert.equal(merged.addedCount, 2);
  assert.ok(merged.duplicatesSkipped >= 3);
  assert.equal(merged.items.length, seed.items.length + 2);
  // No duplicate "BACKWOODS" subcategory next to "Backwoods"
  const backwoodsBrands = merged.brands.filter((b) => b.toLowerCase() === 'backwoods');
  assert.equal(backwoodsBrands.length, 1);
  // Newly added product landed in exact category & subcategory
  const blackRussian = merged.items.find((i) => i.fullName === 'Backwoods Black Russian');
  assert.ok(blackRussian);
  assert.equal(blackRussian.department, 'WRAPS, BLUNTS & PAPERS');
  assert.equal(blackRussian.brand, 'Backwoods');
  assert.equal(blackRussian.orderQty, 2);
});

