import { elementToRow, flatten } from './extract';
import { applyFilter } from './filter';
import type { Field, FilterOptions } from './types';

/**
 * The extraction the SiteJanitor server runs inside its headless browser.
 *
 * `npm run build` bundles this file into server/apis/extractor.js, so the
 * server uses the very same code as the add-on and finds the same rows.
 */
interface ServerRecipe {
  selector: string;
  fields?: Field[];
  filter: FilterOptions;
}

function extract(recipe: ServerRecipe) {
  const found = Array.from(document.querySelectorAll(recipe.selector));
  const fields = recipe.fields ?? [];
  const result = applyFilter(
    found.map((el, index) => elementToRow(el, index, fields)),
    recipe.filter,
  );
  const invalid = result.keepError ?? result.dropError;
  if (invalid) throw new SyntaxError(`Invalid filter pattern: ${invalid}`);
  return {
    matched: found.length,
    rows: result.rows.map((row) => ({ ...flatten(row), key: row.key })),
  };
}

(globalThis as { __siteJanitorExtract?: typeof extract }).__siteJanitorExtract = extract;
