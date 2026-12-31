export type OrderStatus = 'PENDING_PAYMENT' | 'PAYMENT_REVIEW' | 'PAID' | 'PURCHASING' | 'DELIVERING' | 'COMPLETED' | 'OVERDUE' | 'CANCELLED' | 'REFUNDING';
export type AutomationMode = 'AUTO' | 'ASSISTED' | 'MANUAL';
export type InventoryDisplay = 'QUANTITY' | 'IN_STOCK' | 'CUSTOM' | 'SOLD_OUT';
export interface FeatureSwitch { key: string; enabled: boolean; scope: 'GLOBAL' | 'MODULE' | 'ITEM'; }
