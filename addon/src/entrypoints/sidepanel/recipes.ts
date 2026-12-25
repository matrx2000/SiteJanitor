import { useCallback, useEffect, useState } from 'react';
import { browser } from '#imports';
import type { Recipe } from '@/lib/types';

const KEY = 'recipes';

/** Saved recipes, kept in the browser's local extension storage. */
export function useRecipes() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);

  useEffect(() => {
    void browser.storage.local.get(KEY).then((stored) => {
      const saved = stored[KEY];
      if (Array.isArray(saved)) setRecipes(saved as Recipe[]);
    });
  }, []);

  const persist = useCallback((next: Recipe[]) => {
    setRecipes(next);
    void browser.storage.local.set({ [KEY]: next });
  }, []);

  const save = useCallback(
    (recipe: Omit<Recipe, 'id'>) => {
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      persist([...recipes, { ...recipe, id }]);
    },
    [recipes, persist],
  );

  const remove = useCallback((id: string) => persist(recipes.filter((r) => r.id !== id)), [recipes, persist]);

  return { recipes, save, remove };
}

export type Recipes = ReturnType<typeof useRecipes>;
