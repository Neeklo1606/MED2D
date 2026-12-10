import { ldJson } from "@/lib/seo";

/** Микроразметка schema.org в HTML страницы (видна поисковикам и ИИ-ассистентам без JS). */
export default function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(data) }} />;
}
