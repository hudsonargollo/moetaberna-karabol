import { authStore } from '../lib/authStore';
import { saveAvatar } from '../lib/avatar';
import { toRecipe, type Recipe } from './recipe';

/** Stores the picture where a photo goes (the TV board shows it) and keeps the recipe on this phone. */
export async function saveBuiltAvatar(dataUrl: string, recipe: Recipe) {
  await saveAvatar(dataUrl);
  await authStore.setRecipe(JSON.stringify(recipe));
}

export async function loadRecipe(): Promise<Recipe | null> {
  const raw = await authStore.getRecipe();
  if (!raw) return null;
  try {
    return toRecipe(JSON.parse(raw));
  } catch {
    return null;
  }
}
