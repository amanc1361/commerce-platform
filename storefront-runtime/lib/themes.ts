import { reference } from "@commerce/theme-reference";
import { classic } from "@commerce/theme-classic";
import type { Theme } from "@commerce/storefront-contract";
export const installedThemes:Record<string,Theme>={reference,classic};
export function installedTheme(id:string){const theme=installedThemes[id];if(!theme)throw new Error(`Theme ${id} is not installed`);return theme}
