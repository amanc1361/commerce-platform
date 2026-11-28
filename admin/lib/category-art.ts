const lifestyleImageByCatalogImage: Record<string,string> = {
  "/assets/art-coffee.webp": "/assets/hero-warm-coffee.webp",
  "/assets/art-vacuums.webp": "/assets/hero-warm-vacuums.webp",
  "/assets/art-air.webp": "/assets/hero-warm-air.webp",
  "/assets/art-laundry.webp": "/assets/hero-warm-laundry.webp",
  "/assets/art-ovens.webp": "/assets/hero-warm-ovens.webp",
  "/assets/art-refrigeration.webp": "/assets/hero-warm-refrigeration.webp",
};

const directoryCutoutBySlug:Record<string,string>={
  "میوه-خشک-کن":"/category-cutouts/fruit-dehydrator.png",
  "کارواش":"/category-cutouts/pressure-washer.png",
  "فرش-شور":"/category-cutouts/carpet-cleaner.png",
  "مخلوط-کن":"/category-cutouts/blender.png",
  "لوازم-خانگی":"/category-cutouts/home-appliances.png",
  "سماور-برقی":"/category-cutouts/electric-samovar.png",
  "digital-electronic":"/category-cutouts/digital-electronics.png",
};

export function getCategoryLifestyleImage(image?:string){
  return image?lifestyleImageByCatalogImage[image]:undefined;
}

export function getCategoryDirectoryCutout(slug:string){
  return directoryCutoutBySlug[slug];
}
