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

interface BaseSiteAdapter {
  siteName: string;
  /** Kategooria-võti → listingu algus-URL. */
  categories: Record<string, string>;
  /** Kategooriad, mida `--all-categories` läbi käib. */
  defaultCategories: string[];
}

/** Saidid, mille sisu tuleb HTML-ist välja parsida (nt Rimi). */
export interface HtmlSiteAdapter extends BaseSiteAdapter {
  kind?: 'html';
  parseListingPage(html: string, url: string): ListingEntry[];
  getNextPageUrl(html: string, currentUrl: string): string | null;
  parseRecipePage(html: string, url: string, listing?: ListingEntry): ParsedRecipe;
}

/** Üks lehetäis retsepte API-st. */
export interface FetchedPage {
  recipes: ParsedRecipe[];
  nextUrl: string | null;
}

/**
 * Saidid, millel on masinloetav API (nt WordPressi REST) — adapter toob lehe ise
 * ja tagastab valmis retseptid. Ühe päringuga tuleb korraga terve lehetäis,
 * seega on see nii kiirem kui ka saidile viisakam kui retsept-haaval kraapimine.
 */
export interface JsonSiteAdapter extends BaseSiteAdapter {
  kind: 'json';
  fetchPage(url: string): Promise<FetchedPage>;
  /**
   * Valikuline: täienda retsepti tema HTML-lehelt (nt valmistusjuhised, mida
   * API ei väljasta). Jäetakse vahele `--skip-details` korral.
   */
  enrichFromHtml?(html: string, url: string, base: ParsedRecipe): ParsedRecipe;
}

/** Ühine liides kõigile saitidele (plaani p. 3.1). */
export type SiteAdapter = HtmlSiteAdapter | JsonSiteAdapter;

export function isJsonAdapter(adapter: SiteAdapter): adapter is JsonSiteAdapter {
  return adapter.kind === 'json';
}
