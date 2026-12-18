"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

type ProductVariantContextValue = {
  selectedVariantId: string;
  setSelectedVariantId: (variantId: string) => void;
  variantThumbnails: Record<string, string>;
};

const ProductVariantContext = createContext<ProductVariantContextValue | null>(null);

export function ProductVariantProvider({
  initialVariantId,
  activeVariantIds,
  variantThumbnails,
  children,
}: {
  initialVariantId: string;
  activeVariantIds: string[];
  variantThumbnails: Record<string, string>;
  children: React.ReactNode;
}) {
  const [selectedVariantId, setSelectedVariantIdState] = useState(initialVariantId);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const fromUrl = new URLSearchParams(window.location.search).get("variant");
    if (fromUrl && activeVariantIds.includes(fromUrl) && fromUrl !== selectedVariantId) {
      setSelectedVariantIdState(fromUrl);
    }
    // Only sync from URL on initial mount / product change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialVariantId]);

  const setSelectedVariantId = useCallback(
    (variantId: string) => {
      setSelectedVariantIdState(variantId);
      if (typeof window !== "undefined" && activeVariantIds.length > 1) {
        const url = new URL(window.location.href);
        if (variantId) {
          url.searchParams.set("variant", variantId);
        } else {
          url.searchParams.delete("variant");
        }
        window.history.replaceState(window.history.state, "", url.toString());
      }
    },
    [activeVariantIds.length],
  );

  const value = useMemo(
    () => ({
      selectedVariantId,
      setSelectedVariantId,
      variantThumbnails,
    }),
    [selectedVariantId, setSelectedVariantId, variantThumbnails],
  );

  return (
    <ProductVariantContext.Provider value={value}>
      {children}
    </ProductVariantContext.Provider>
  );
}

export function useProductVariant(): ProductVariantContextValue | null {
  return useContext(ProductVariantContext);
}
