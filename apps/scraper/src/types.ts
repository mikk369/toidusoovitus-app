/** Listing-lehelt saadud kirje — osa andmeid on juba siin olemas (plaani p. 3.2). */
export interface ListingEntry {
  url: string;
  title?: string;
  imageUrl?: string;
  prepTimeMinutes?: number | null;
  difficulty?: string | null;
}

/** Retsepti alalehelt (või listingust) kokku pandud täisandmed. */
export interface ParsedRecipe {
  sourceSite: string;
  sourceUrl: string;
  title: string;
  imageUrl?: string | null;
  prepTimeMinutes?: number | null;
  difficulty?: string | null;
  mealType?: string | null;
  cuisine?: string | null;
  mainIngredient?: string | null;
  lifestyleTags?: string[] | null;
  ingredients?: string[] | null;
  instructions?: string | null;
}

/** Ühine liides kõigile saitidele (plaani p. 3.1). */
export interface SiteAdapter {
  siteName: string;
  /** Kategooria-võti → listingu algus-URL. */
  categories: Record<string, string>;
  /** Kategooriad, mida `--all-categories` läbi käib. */
  defaultCategories: string[];
  parseListingPage(html: string, url: string): ListingEntry[];
  getNextPageUrl(html: string, currentUrl: string): string | null;
  parseRecipePage(html: string, url: string, listing?: ListingEntry): ParsedRecipe;
}
