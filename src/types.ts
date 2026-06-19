export interface MenuItem {
  id: string;
  name: string;
  price?: number;
  priceRange?: { min: number; max: number };
  description?: string;
  image?: string;
}

export interface MenuCategory {
  id: string;
  name: string;
  items: MenuItem[];
  availability?: { from?: string; to?: string; days?: string[] };
}

export interface Menu {
  restaurant: string;
  currency: string;
  categories: MenuCategory[];
}

export interface ScreenConfig {
  id: string;
  width: number;
  height: number;
}

export interface WallConfig {
  name: string;
  orientation: "landscape" | "portrait";
  screens: ScreenConfig[];
}

export interface DayState {
  name: string;
  day: string;
  time: string;
  outOfStock: string[];
}

export type CategoryTier = "feature" | "list";

export interface CategoryDesign {
  id: string;
  tier: CategoryTier;
  priority: number;
  accent: string;
}

export interface DesignSpec {
  generatedAt: string;
  source: "llm-stub" | "llm";
  palette: {
    bg: string;
    panel: string;
    text: string;
    muted: string;
    accentDefault: string;
  };
  categories: CategoryDesign[];
  featuredRules: {
    maxItems: number;
    requireImage: boolean;
  };
}

export interface ActiveItem extends MenuItem {
  categoryId: string;
  categoryName: string;
}

export interface ActiveCategory {
  id: string;
  name: string;
  tier: CategoryTier;
  priority: number;
  accent: string;
  items: MenuItem[];
}

export interface LayoutBlock {
  categoryId: string;
  categoryName: string;
  accent: string;
  tier: CategoryTier;
  items: MenuItem[];
  continuedFrom: boolean;
  continuesNext: boolean;
  estHeight: number;
}

/** One column's content over time: pages[0] is shown first, pages[1] next, etc. A single page means no carousel. */
export type ColumnPages = LayoutBlock[][];

export interface ScreenLayout {
  screenId: string;
  width: number;
  height: number;
  columns: ColumnPages[];
}
