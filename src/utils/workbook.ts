import * as XLSX from 'xlsx';
import type { InventoryItem, ParsedWorkbookResult, ParsedWorkbookTab } from '../types/inventory';
import { canonicalKey, canonicalProductKey, parseOrderListCsv } from './inventory';

/**
 * Infers a category/department name from a Google Sheets CSV filename such as
 * "Order List - WRAPS, BLUNTS & PAPERS.csv" or "Order_List_-_VAPES.csv".
 */
export function inferDepartmentFromFilename(
  filename: string,
  existingDepartments: string[]
): string | null {
  const withoutExt = filename.replace(/\.(csv|tsv|txt|xlsx|xls)$/i, '').trim();
  if (!withoutExt) return null;

  // Strip trailing random hash suffixes if present (e.g., _f27058ea)
  const cleanedRaw = withoutExt.replace(/_[0-9a-f]{8}$/i, '').trim();

  // Extract tab portion after " - " or "_-_" when exported from Google Sheets
  let candidate = cleanedRaw;
  const dashSplit = cleanedRaw.split(/\s+-\s+|_-_/);
  if (dashSplit.length >= 2) {
    candidate = dashSplit[dashSplit.length - 1].replace(/_/g, ' ').trim();
  } else {
    candidate = cleanedRaw.replace(/_/g, ' ').trim();
  }

  if (!candidate) return null;
  const candKey = canonicalKey(candidate);
  const matchedExisting = existingDepartments.find((d) => canonicalKey(d) === candKey);
  if (matchedExisting) return matchedExisting;

  // Also check if an existing department name is contained inside the filename
  const fullKey = canonicalKey(cleanedRaw.replace(/_/g, ' '));
  const substringMatch = existingDepartments.find((d) => {
    const dk = canonicalKey(d);
    return dk.length >= 3 && fullKey.includes(dk);
  });
  if (substringMatch) return substringMatch;

  return candidate;
}

/**
 * Parses a multi-tab Excel (.xlsx / .xls) workbook where each sheet tab represents a store category,
 * strictly deduplicating categories, subcategories, and products.
 */
export function parseExcelWorkbook(
  data: ArrayBuffer | Uint8Array,
  timestamp = new Date().toISOString(),
  existingDepartments: string[] = []
): ParsedWorkbookResult {
  const workbook = XLSX.read(data, { type: 'array' });

  const allItemsMap = new Map<string, InventoryItem>();
  const allBrands: string[] = [];
  const brandLabelByKey = new Map<string, string>();
  const allDepartments: string[] = [];
  const deptLabelByKey = new Map<string, string>();
  const tabs: ParsedWorkbookTab[] = [];
  let totalDuplicatesMerged = 0;

  for (const sheetName of workbook.SheetNames) {
    const rawTabName = sheetName.trim();
    if (!rawTabName) continue;
    // Skip pure summary tabs if exporting/re-importing our own NEED TO ORDER summary tab
    if (rawTabName.toUpperCase() === 'NEED TO ORDER' && workbook.SheetNames.length > 1) {
      continue;
    }

    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    // Match existing category label canonically when available (e.g. "PHONE,SPEAKERS, ACCESSORIES" -> "PHONE, SPEAKERS, ACCESSORIES")
    const tabKey = canonicalKey(rawTabName);
    const matchedExisting = existingDepartments.find((d) => canonicalKey(d) === tabKey);
    const cleanTabName = deptLabelByKey.get(tabKey) ?? matchedExisting ?? rawTabName;

    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: true });
    const parsed = parseOrderListCsv(csv, timestamp, cleanTabName);

    if (!deptLabelByKey.has(tabKey)) {
      deptLabelByKey.set(tabKey, cleanTabName);
      allDepartments.push(cleanTabName);
    }
    totalDuplicatesMerged += parsed.duplicatesMerged;

    const tabBrands = new Set<string>();
    let tabSkuCount = 0;
    let tabOrderLines = 0;

    for (const b of parsed.brands) {
      const bKey = canonicalKey(b);
      const brandLabel = brandLabelByKey.get(bKey) ?? b;
      if (!brandLabelByKey.has(bKey)) {
        brandLabelByKey.set(bKey, brandLabel);
        allBrands.push(brandLabel);
      }
      tabBrands.add(brandLabel);
    }

    for (const item of parsed.items) {
      const bKey = canonicalKey(item.brand);
      const brandLabel = brandLabelByKey.get(bKey) ?? item.brand;
      const pKey = canonicalProductKey(cleanTabName, brandLabel, item.fullName, item.flavor);
      const existing = allItemsMap.get(pKey);
      if (existing) {
        totalDuplicatesMerged++;
        existing.orderQty = Math.max(existing.orderQty, item.orderQty);
        if (item.notes && !existing.notes) existing.notes = item.notes;
      } else {
        allItemsMap.set(pKey, { ...item, department: cleanTabName, brand: brandLabel });
        tabSkuCount++;
        if (item.orderQty > 0) tabOrderLines++;
      }
    }

    tabs.push({
      department: cleanTabName,
      skuCount: tabSkuCount,
      brandCount: tabBrands.size,
      orderLineCount: tabOrderLines,
    });
  }

  return {
    items: Array.from(allItemsMap.values()),
    brands: allBrands,
    departments: allDepartments,
    duplicatesMerged: totalDuplicatesMerged,
    tabs,
  };
}

/**
 * Parses multiple uploaded CSV tab files in one batch, inferring each file's category from its filename
 * and strictly deduplicating products across all tabs.
 */
export function parseMultipleCsvFiles(
  files: Array<{ name: string; content: string }>,
  existingDepartments: string[],
  fallbackDepartment: string,
  timestamp = new Date().toISOString()
): ParsedWorkbookResult {
  const allItemsMap = new Map<string, InventoryItem>();
  const allBrands: string[] = [];
  const brandLabelByKey = new Map<string, string>();
  const allDepartments: string[] = [];
  const deptLabelByKey = new Map<string, string>();
  const tabMap = new Map<string, ParsedWorkbookTab>();
  let totalDuplicatesMerged = 0;

  for (const file of files) {
    const inferred = inferDepartmentFromFilename(file.name, existingDepartments) ?? fallbackDepartment;
    const deptKey = canonicalKey(inferred);
    const deptName = deptLabelByKey.get(deptKey) ?? inferred;

    const parsed = parseOrderListCsv(file.content, timestamp, deptName);
    totalDuplicatesMerged += parsed.duplicatesMerged;

    if (parsed.items.length === 0) continue;

    if (!deptLabelByKey.has(deptKey)) {
      deptLabelByKey.set(deptKey, deptName);
      allDepartments.push(deptName);
    }

    const tabBrands = new Set<string>();
    for (const b of parsed.brands) {
      const bKey = canonicalKey(b);
      const brandLabel = brandLabelByKey.get(bKey) ?? b;
      if (!brandLabelByKey.has(bKey)) {
        brandLabelByKey.set(bKey, brandLabel);
        allBrands.push(brandLabel);
      }
      tabBrands.add(brandLabel);
    }

    const tabEntry = tabMap.get(deptName) ?? {
      department: deptName,
      skuCount: 0,
      brandCount: 0,
      orderLineCount: 0,
    };

    for (const item of parsed.items) {
      const itemDeptKey = canonicalKey(item.department || deptName);
      const itemDept =
        deptLabelByKey.get(itemDeptKey) ??
        existingDepartments.find((d) => canonicalKey(d) === itemDeptKey) ??
        item.department ??
        deptName;
      if (!deptLabelByKey.has(itemDeptKey)) {
        deptLabelByKey.set(itemDeptKey, itemDept);
        allDepartments.push(itemDept);
      }

      const bKey = canonicalKey(item.brand);
      const brandLabel = brandLabelByKey.get(bKey) ?? item.brand;
      const pKey = canonicalProductKey(itemDept, brandLabel, item.fullName, item.flavor);
      const existing = allItemsMap.get(pKey);
      if (existing) {
        totalDuplicatesMerged++;
        existing.orderQty = Math.max(existing.orderQty, item.orderQty);
        if (item.notes && !existing.notes) existing.notes = item.notes;
      } else {
        allItemsMap.set(pKey, { ...item, department: itemDept, brand: brandLabel });
        tabEntry.skuCount++;
        if (item.orderQty > 0) tabEntry.orderLineCount++;
      }
    }

    tabEntry.brandCount = Math.max(tabEntry.brandCount, tabBrands.size);
    tabMap.set(deptName, tabEntry);
  }

  return {
    items: Array.from(allItemsMap.values()),
    brands: allBrands,
    departments: allDepartments,
    duplicatesMerged: totalDuplicatesMerged,
    tabs: Array.from(tabMap.values()),
  };
}

/**
 * Sanitizes a department name into a valid Excel worksheet tab name (<= 31 chars, no illegal chars).
 */
function sanitizeSheetName(name: string, usedNames: Set<string>): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, '-').trim().slice(0, 31) || 'Sheet';
  let candidate = cleaned;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = ` (${suffix++})`;
    candidate = `${cleaned.slice(0, 31 - tag.length)}${tag}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Exports all departments into a multi-tab Excel (.xlsx) workbook plus a combined NEED TO ORDER tab.
 */
export function buildExcelWorkbookBytes(items: InventoryItem[], departments: string[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const dept of departments) {
    const deptItems = items.filter((i) => i.department === dept);
    const rows = [
      ['Category', 'Subcategory', 'Product', 'Flavor', 'Need to Order', 'Notes'],
      ...deptItems.map((i) => [
        i.department,
        i.brand,
        i.fullName,
        i.flavor,
        i.orderQty,
        i.notes ?? '',
      ]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const sheetName = sanitizeSheetName(dept, usedNames);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  // Add consolidated NEED TO ORDER summary tab
  const pending = items.filter((i) => i.orderQty > 0);
  const orderRows = [
    ['Category', 'Subcategory', 'Product', 'Need to Order', 'Notes'],
    ...pending.map((i) => [
      i.department,
      i.brand,
      i.fullName,
      i.orderQty,
      i.notes ?? '',
    ]),
  ];
  const orderWs = XLSX.utils.aoa_to_sheet(orderRows);
  XLSX.utils.book_append_sheet(wb, orderWs, sanitizeSheetName('NEED TO ORDER', usedNames));

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new Uint8Array(out);
}

export function triggerWorkbookDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
