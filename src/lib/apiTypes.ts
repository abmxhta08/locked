import type { Nutrients, Serving } from './types';

export type ChatTurnIn = { role: 'user' | 'model'; text: string };

export interface FoodSearchResult {
  id: string;
  name: string;
  brand?: string;
  barcode?: string;
  source: 'usda' | 'off';
  per100g: Nutrients;
  servings: Serving[];
}
