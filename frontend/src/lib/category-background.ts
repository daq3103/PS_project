/** Default artwork when no admin background is set. */
const CATEGORY_ART_FALLBACK: Record<string, string> = {
  "thuc-an-hat": "/brand/cat-food.jpg",
  "phu-kien": "/brand/cat-accessories.jpg",
};

export function categoryBackgroundSrc(category: {
  slug: string;
  background_image_url?: string | null;
}): string {
  return (
    category.background_image_url?.trim() ||
    CATEGORY_ART_FALLBACK[category.slug] ||
    "/brand/bg-texture.jpg"
  );
}

export function categoryBackgroundIsRemote(src: string): boolean {
  return src.startsWith("https://") || src.startsWith("http://");
}