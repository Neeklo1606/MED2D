import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { getField } from "@/content/registry";
import Configurator from "@/configurator/Configurator";
import ModelPreload from "@/configurator/ModelPreload";
import CatalogGrid from "@/shop/CatalogGrid";

export const generateMetadata = (): Metadata => pageMeta({ title: getField("catalog.seo.title"), description: getField("catalog.seo.description"), path: "/catalog" });

export default function CatalogPage() {
  return (
    <main><ModelPreload /><Configurator /><CatalogGrid /></main>
  );
}
