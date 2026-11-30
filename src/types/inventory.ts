export type StockStatus = 'out' | 'low' | 'in_stock' | 'uncounted';

export type StatusFilter = 'all' | 'need_order' | 'low_or_out' | 'in_stock';

export type AppView = 'inventory' | 'orders' | 'history';

export type SortField = 'name' | 'brand' | 'department' | 'onHand' | 'parLevel' | 'orderQty';
export type SortDirection = 'asc' | 'desc';

export interface InventoryItem {
  id: string;
  department: string;
  brand: string;
  fullName: string;
  flavor: string;
  onHand: number;
  parLevel: number;
  orderQty: number;
  notes?: string;
  updatedAt: string;
}

export interface BrandSummary {
  brand: string;
  department: string;
  skuCount: number;
  totalOnHand: number;
  lowOrOutCount: number;
  orderLineCount: number;
  totalOrderQty: number;
}

export interface DepartmentSummary {
  department: string;
  skuCount: number;
  brandCount: number;
  totalOnHand: number;
  lowOrOutCount: number;
  orderLineCount: number;
  totalOrderQty: number;
}

export interface OrderRecordItem {
  itemId: string;
  department: string;
  brand: string;
  fullName: string;
  flavor: string;
  quantity: number;
}

export interface OrderRecord {
  id: string;
  receivedAt: string;
  note: string;
  totalLines: number;
  totalUnits: number;
  items: OrderRecordItem[];
}

export interface ParsedSheetResult {
  items: InventoryItem[];
  brands: string[];
  departments: string[];
  duplicatesMerged: number;
}

export interface ParsedWorkbookTab {
  department: string;
  skuCount: number;
  brandCount: number;
  orderLineCount: number;
}

export interface ParsedWorkbookResult extends ParsedSheetResult {
  tabs: ParsedWorkbookTab[];
}
